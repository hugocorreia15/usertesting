-- ============================================================
-- 070 – A reflection belongs to the organization it was written in
-- ============================================================
-- WHY
-- The instructor reads every submitted reflection of a session (053), and the
-- instructor is whoever owns the organization the session is in now. The
-- creator of a template can take it, sessions included, to an organization they
-- own with set_template_org (060), which is ordinary sharing. That made them
-- the instructor of their own team: they could read what teammates had written
-- before writing theirs, the one thing 053 exists to prevent, and then bring
-- the template back. 067 closed the direct writes that led to the same place,
-- not this one.
--
-- WHAT
-- A reflection keeps the organization its session was in when it was begun, and
-- the instructor reads it only while the session is in that organization. After
-- a move the new owner does not read the older ones. If the session returns,
-- the first owner reads them again. Session reviews follow the same rule.
--
-- Reading your own, and teammates reading each other once both have submitted,
-- stay exactly as in 053, wherever the session is.
--
-- WHEN IT IS STAMPED: AT THE FIRST SAVE, AND NEVER AGAIN
-- Stamping at submission would leak. A teammate starts a draft in the class,
-- the creator moves the template, the teammate submits without noticing, and
-- the reflection would carry the creator's organization. The first save is when
-- the author knew whom they were writing for. A draft begun in no organization
-- stays without one, for the same reason: otherwise sharing the template before
-- the teammate submits would open it. An author who wants the present
-- organization to read a draft can delete it and begin again.
--
-- WHAT THIS DOES NOT STOP
-- A reflection begun after the move belongs to the new organization, and its
-- owner reads it.
--
-- WHAT AN INSTRUCTOR WILL NOTICE
-- A project whose reflections were written before it was shared with the class
-- comes in without them: the instructor does not read them, and the class
-- overview counts those sessions as having no reflection it can see.
--
-- ROLLOUT ORDER
-- None. The client does not send org_id, and only receives one column more.
--
-- EXISTING DATA
-- Every reflection takes the organization its session is in today, so nobody
-- loses anything they read now. That is the only write to existing rows: no
-- answer, submitted_at or updated_at changes.

-- ── 1. the column ────────────────────────────────────────────

ALTER TABLE session_reflections
  ADD COLUMN org_id uuid REFERENCES organizations(id) ON DELETE SET NULL;

CREATE INDEX idx_session_reflections_org ON session_reflections(org_id)
  WHERE org_id IS NOT NULL;

COMMENT ON COLUMN session_reflections.org_id IS
  'The organization the session was in when this reflection was begun. Written by trg_reflection_org, never by a client. The instructor reads the reflection only while the session is in it.';

-- ── 2. stamped when the reflection is begun ──────────────────

-- SECURITY DEFINER to read the session whatever the caller may see. It always
-- overwrites, so a value sent by a client counts for nothing.
CREATE OR REPLACE FUNCTION set_reflection_org() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
BEGIN
  NEW.org_id := (SELECT org_id FROM test_sessions WHERE id = NEW.session_id);
  RETURN NEW;
END $$;

CREATE TRIGGER trg_reflection_org
  BEFORE INSERT ON session_reflections
  FOR EACH ROW EXECUTE FUNCTION set_reflection_org();

-- ── 3. and not changed afterwards ────────────────────────────

-- Not SECURITY DEFINER, for the reason given in 067: row_security_active
-- answers for the role that runs the update, so the foreign key, which runs as
-- the table owner, and the backfill below pass.
CREATE OR REPLACE FUNCTION keep_reflection_org() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public AS $$
BEGIN
  IF NEW.org_id IS DISTINCT FROM OLD.org_id
     AND row_security_active(TG_RELID) THEN
    RAISE EXCEPTION 'the organization of a reflection cannot be changed'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_reflection_keep_org
  BEFORE UPDATE OF org_id ON session_reflections
  FOR EACH ROW EXECUTE FUNCTION keep_reflection_org();

-- The function of 053, unchanged except for its first step. Without that step
-- the freeze would refuse ON DELETE SET NULL, and an organization with one
-- submitted reflection could never be deleted.
CREATE OR REPLACE FUNCTION guard_session_reflection() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
DECLARE
  via_rpc boolean := COALESCE(current_setting('avalux.reflection_rpc', true), 'off') = 'on';
BEGIN
  -- 070: the organization alone is not the author's text. Who may change it is
  -- decided by trg_reflection_keep_org.
  IF NEW.org_id IS DISTINCT FROM OLD.org_id
     AND to_jsonb(NEW) - 'org_id' = to_jsonb(OLD) - 'org_id' THEN
    RETURN NEW;
  END IF;

  IF NEW.session_id IS DISTINCT FROM OLD.session_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'a reflection cannot be moved to another session or author';
  END IF;

  IF OLD.submitted_at IS NOT NULL THEN
    RAISE EXCEPTION 'this reflection was submitted and is frozen';
  END IF;

  IF NEW.submitted_at IS DISTINCT FROM OLD.submitted_at AND NOT via_rpc THEN
    RAISE EXCEPTION 'submitted_at changes only through submit_session_reflection()';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- ── 4. existing reflections ──────────────────────────────────

UPDATE session_reflections sr SET org_id = s.org_id
  FROM test_sessions s
 WHERE s.id = sr.session_id
   AND s.org_id IS NOT NULL
   AND sr.org_id IS NULL;

-- ── 5. who reads it as the instructor ────────────────────────

-- instructs_session (053) stays as it is: it answers for the session, and other
-- things ask it. This one answers for a reflection.
CREATE OR REPLACE FUNCTION instructs_reflection(sid uuid, written_in uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM test_sessions ts
                 WHERE ts.id = sid
                   AND ts.org_id = written_in
                   AND is_org_owner(ts.org_id));
$$;

REVOKE ALL ON FUNCTION instructs_reflection(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION instructs_reflection(uuid, uuid) TO authenticated;

COMMENT ON FUNCTION instructs_reflection(uuid, uuid) IS
  'Whether the signed-in user owns the organization the session is in, and the reflection was written in that same organization.';

DROP POLICY IF EXISTS session_reflections_read ON session_reflections;

CREATE POLICY session_reflections_read ON session_reflections
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR (submitted_at IS NOT NULL AND instructs_reflection(session_id, org_id))
    OR (submitted_at IS NOT NULL
        AND has_submitted_reflection(session_id)
        AND can_read_session(session_id))
  );
