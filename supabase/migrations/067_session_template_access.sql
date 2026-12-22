-- ============================================================
-- 067 – A session belongs to a template its creator may run
-- ============================================================
-- WHY
-- The policies that let a session be created check who the row belongs to, and
-- not which template it names:
--
--   test_sessions_insert (002)    auth.uid() = user_id
--   the join flow (048)           the owner of the invitation and the join code
--   test_sessions_update (002)    auth.uid() = user_id
--   invitations, insert (050)     the owner, and the instructor gate
--   invitations, update (050)     the owner
--
-- So anybody signed in, or holding any invitation code, could attach a session
-- to a stranger's template by its id: at the start, or by changing template_id
-- afterwards. The session takes that organization's id from the 041 trigger,
-- enters the study's analytics, and since 066 copies its consent text into a
-- row the stranger can read. An invitation to a stranger's template was
-- accepted too, and through its code the whole template could be read (048).
--
-- org_id had the same hole. The 041 trigger sets it from the template, but only
-- on INSERT, so whoever ran a session could afterwards move it to an
-- organization they had just created. That makes them its instructor to
-- instructs_session (053), who reads teammates' reflections before writing one.
-- The template offered the same way round: whoever may edit it, an assigned
-- student included (042), could write its org_id directly, take the project to
-- an organization of their own, and let set_template_group bring the sessions.
-- Or write its user_id, and as its creator use set_template_org.
-- A new template could also name an organization its creator is not in.
--
-- WHAT
-- can_run_template says who may run a template: whoever can_use_template (052)
-- admits, which is its owner, the organization's members, and the students it
-- is assigned to or whose group it belongs to; and anybody, when the template
-- is public. Running other people's public templates is by design since 002.
--
-- Creating a session yourself, and creating an invitation, now require it. A
-- session created by joining must be for the template of the invitation being
-- redeemed. The template of a session, and of an invitation, is fixed once the
-- row exists; no screen changes either. The organization of a session follows
-- its template: only the 041 trigger, set_template_org (060), set_template_group
-- (047) and the foreign key, when an organization is deleted, write it. The
-- organization and group of a template change only through those two functions
-- as well, which check who is asking, and a new template can only name an
-- organization and a group its creator is in. Who created it does not change.
--
-- Editing does NOT ask can_run_template. A moderator whose template leaves the
-- organization in the middle of a session must still be able to finish it, and
-- must still be able to switch off a link they shared.
--
-- Two smaller things go with it. 'recorded_by_evaluator' consent is refused on
-- INSERT, because it is what the evaluator records on the session page, which
-- is an UPDATE; 066 already has the mirror rule for 'join_form'. And the
-- functions of 059 and 066 meant for signed-in users are closed to anon:
-- REVOKE ... FROM public does not remove the EXECUTE that Supabase's default
-- privileges give anon by name.
--
-- ROLLOUT ORDER
-- None. The client is unchanged and already does only what is allowed here.
--
-- EXISTING DATA
-- Nothing is read or updated. Sessions and invitations that already exist stay
-- as they are, and an active invitation still admits participants to the
-- template it names, whoever may run that template today.

-- Changing policies and triggers waits for exclusive locks, and everything else
-- on those tables queues behind that wait. Give up after five seconds and run it again
-- later. SET LOCAL lasts for the transaction the file is run in; outside one it
-- only warns, and there is no limit.
SET LOCAL lock_timeout = '5s';

-- ── 1. who may run a template ────────────────────────────────

CREATE OR REPLACE FUNCTION can_run_template(tid uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public AS $$
  SELECT can_use_template(tid)
      OR EXISTS (SELECT 1 FROM templates t WHERE t.id = tid AND t.is_public);
$$;

REVOKE ALL ON FUNCTION can_run_template(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION can_run_template(uuid) TO authenticated;

COMMENT ON FUNCTION can_run_template(uuid) IS
  'Whether the signed-in user may create sessions and invitations for this template: can_use_template, or the template is public.';

-- ── 2. the template of the invitation being redeemed ─────────

-- Narrower than anon_can_read_template (048), which also says yes to the
-- template of a session whose join code the request carries.
CREATE OR REPLACE FUNCTION anon_invite_is_for_template(tid uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM session_invitations si
     WHERE current_invite_code() IS NOT NULL
       AND si.code = current_invite_code()
       AND si.is_active = true
       AND si.template_id = tid
  );
$$;

REVOKE ALL ON FUNCTION anon_invite_is_for_template(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION anon_invite_is_for_template(uuid) TO anon, authenticated;

COMMENT ON FUNCTION anon_invite_is_for_template(uuid) IS
  'Whether the invitation whose code this request carries is for this template. Used by the join-flow insert on test_sessions.';

-- ── 3. creating a session ────────────────────────────────────

-- TO authenticated, where 002 named no role. Anon never passed this check, as
-- it has no auth.uid(), but it did evaluate it: every insert policy that
-- applies to a role is evaluated, and anon may not execute can_run_template,
-- so without the role every anonymous join would fail.
DROP POLICY IF EXISTS "test_sessions_insert" ON test_sessions;

CREATE POLICY "test_sessions_insert"
  ON test_sessions FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND can_run_template(template_id));

DROP POLICY IF EXISTS "Join flow creates the session it just generated a code for" ON test_sessions;

CREATE POLICY "Join flow creates the session it just generated a code for"
  ON test_sessions FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    user_id = anon_invite_owner()
    AND anon_invite_is_for_template(template_id)
    AND join_code IS NOT NULL
    AND join_code = current_join_code()
  );

-- ── 4. creating an invitation ────────────────────────────────

DROP POLICY IF EXISTS "Recruiting waits for approval on gated templates" ON session_invitations;

CREATE POLICY "Recruiting waits for approval on gated templates"
  ON session_invitations FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND can_run_template(template_id)
    AND template_recruiting_allowed(template_id)
  );

-- ── 5. the template of an existing row is fixed ──────────────

-- Deliberately not SECURITY DEFINER: row_security_active answers for the role
-- that runs the update. It is true for anon and authenticated, and false for
-- the roles row-level security does not bind: the service role, the SQL editor,
-- and the table owner, which is who foreign key actions and the SECURITY
-- DEFINER functions run as. Those can still repair a row. An update that leaves
-- template_id as it was passes for everybody.
CREATE OR REPLACE FUNCTION keep_template_id() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public AS $$
BEGIN
  IF NEW.template_id IS DISTINCT FROM OLD.template_id
     AND row_security_active(TG_RELID) THEN
    RAISE EXCEPTION 'the template of % cannot be changed', TG_ARGV[0]
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_session_keep_template
  BEFORE UPDATE OF template_id ON test_sessions
  FOR EACH ROW EXECUTE FUNCTION keep_template_id('a session');

CREATE TRIGGER trg_invitation_keep_template
  BEFORE UPDATE OF template_id ON session_invitations
  FOR EACH ROW EXECUTE FUNCTION keep_template_id('an invitation');

-- The organization of a session, by the same rule. set_template_org and
-- set_template_group are SECURITY DEFINER and move the sessions along with the
-- template, and ON DELETE SET NULL runs as the table owner, so all three pass.
CREATE OR REPLACE FUNCTION keep_session_org() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public AS $$
BEGIN
  IF NEW.org_id IS DISTINCT FROM OLD.org_id
     AND row_security_active(TG_RELID) THEN
    RAISE EXCEPTION 'the organization of a session follows its template'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_session_keep_org
  BEFORE UPDATE OF org_id ON test_sessions
  FOR EACH ROW EXECUTE FUNCTION keep_session_org();

-- And the organization and group of a template, where the policies of 002 and
-- 042 let whoever may edit the template write any column. Deleting a group or
-- an organization clears them through the foreign key, as the table owner. The
-- creator is kept too, because set_template_org trusts it; nothing writes it.
CREATE OR REPLACE FUNCTION keep_template_org() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public AS $$
BEGIN
  IF (NEW.org_id IS DISTINCT FROM OLD.org_id
      OR NEW.org_group_id IS DISTINCT FROM OLD.org_group_id)
     AND row_security_active(TG_RELID) THEN
    RAISE EXCEPTION 'a template changes organization or group only through set_template_org and set_template_group'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     AND row_security_active(TG_RELID) THEN
    RAISE EXCEPTION 'the creator of a template cannot be changed'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_template_keep_org
  BEFORE UPDATE OF org_id, org_group_id, user_id ON templates
  FOR EACH ROW EXECUTE FUNCTION keep_template_org();

-- A new template: no organization, or one its creator is in, which is what
-- set_template_org asks. A group has to be of that organization, and the
-- creator in it or an owner. The app creates without either and shares after.
CREATE OR REPLACE FUNCTION can_create_template_in(org uuid, grp uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public AS $$
  SELECT (org IS NULL OR is_org_member(org))
     AND (grp IS NULL OR EXISTS (
           SELECT 1 FROM org_groups g
            WHERE g.id = grp AND g.org_id = org
              AND (is_org_owner(org) OR is_group_member(grp))));
$$;

REVOKE ALL ON FUNCTION can_create_template_in(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION can_create_template_in(uuid, uuid) TO authenticated;

COMMENT ON FUNCTION can_create_template_in(uuid, uuid) IS
  'Whether the signed-in user may create a template already in this organization and group. Both null is always allowed.';

-- TO authenticated for the reason given in section 3.
DROP POLICY IF EXISTS "templates_insert" ON templates;

CREATE POLICY "templates_insert"
  ON templates FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND can_create_template_in(org_id, org_group_id));

-- ── 6. an evaluator's record of consent is an update ─────────

-- The function of 066, unchanged except for the second half of step 3.
CREATE OR REPLACE FUNCTION stamp_session_consent() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
DECLARE
  v_text text;
BEGIN
  -- 1. A recorded consent is a record. Sending the same values again (a second
  --    press, a second tab) changes nothing and is not an error. The text is
  --    compared the way step 5 compares it, because a study without a text is
  --    kept as null while the page sends '' (or the whitespace it showed); the
  --    stored value stays exactly as it was.
  IF TG_OP = 'UPDATE' AND OLD.consent_method IS NOT NULL THEN
    IF NEW.consent_accepted_at IS DISTINCT FROM OLD.consent_accepted_at
       OR NEW.consent_method IS DISTINCT FROM OLD.consent_method
       OR consent_text_or_null(NEW.consent_text) IS DISTINCT FROM OLD.consent_text
       OR NEW.consent_text_kept IS DISTINCT FROM OLD.consent_text_kept THEN
      RAISE EXCEPTION 'a recorded consent cannot be changed'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    NEW.consent_text := OLD.consent_text;
    RETURN NEW;
  END IF;

  -- 2. Without a method there is no consent, so none of its parts either.
  IF NEW.consent_method IS NULL THEN
    IF NEW.consent_accepted_at IS NOT NULL
       OR NEW.consent_text IS NOT NULL
       OR NEW.consent_text_kept THEN
      RAISE EXCEPTION 'consent is recorded with its method';
    END IF;
    RETURN NEW;
  END IF;

  -- 3. A participant's tick is written by the join form's INSERT. An UPDATE is
  --    the evaluator's page, which records its own attestation.
  IF TG_OP = 'UPDATE' AND NEW.consent_method = 'join_form' THEN
    RAISE EXCEPTION 'only the join form records join_form consent'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  --    067: and the other way round. The evaluator's attestation is made on the
  --    session page, about a session that exists, so no INSERT carries it.
  IF TG_OP = 'INSERT' AND NEW.consent_method = 'recorded_by_evaluator' THEN
    RAISE EXCEPTION 'recorded_by_evaluator consent is recorded on an existing session'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- 4. The study's text at this moment.
  SELECT consent_text INTO v_text FROM templates WHERE id = NEW.template_id;

  -- 5. The client showed a different text from the one the study has now.
  IF NEW.consent_text IS NOT NULL
     AND consent_text_or_null(NEW.consent_text) IS DISTINCT FROM consent_text_or_null(v_text) THEN
    RAISE EXCEPTION 'consent text changed since it was shown'
      USING DETAIL = 'consent_text_changed';
  END IF;

  -- 6. A join form only asks for consent when the study has a text, so a join
  --    consent on a study without one was shown a text that is gone.
  IF NEW.consent_method = 'join_form' AND consent_text_or_null(v_text) IS NULL THEN
    RAISE EXCEPTION 'consent text changed since it was shown'
      USING DETAIL = 'consent_text_changed';
  END IF;

  -- 7. Keep it, on the server's clock.
  NEW.consent_text := consent_text_or_null(v_text);
  NEW.consent_text_kept := true;
  NEW.consent_accepted_at := clock_timestamp();
  RETURN NEW;
END $$;

-- ── 7. functions only signed-in users need ───────────────────

-- ai_consent_clause() stays open to anon, as 059 granted it.
REVOKE EXECUTE ON FUNCTION set_participant_text_ai(uuid, boolean) FROM anon;
REVOKE EXECUTE ON FUNCTION session_participant_text_allowed(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION sessions_with_participant_text_ai(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION template_ai_enabled(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION template_synthesis_started(uuid) FROM anon;
