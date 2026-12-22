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
-- A reflection keeps the organization its session was in when it was begun. The
-- instructor reads it while the session is in that organization. After a move
-- the new owner does not read the older ones. If the session returns, the first
-- owner reads them again.
--
-- A reflection with no organization is read by the instructor of whatever class
-- the session is in now, as before. It was written before the project was
-- shared, or the organization it was written in has been deleted. Sharing a
-- finished project with a class is ordinary use, and its reflections come along.
--
-- Reading your own, and teammates reading each other once both have submitted,
-- stay exactly as in 053, wherever the session is.
--
-- WHEN IT IS STAMPED: AT THE FIRST SAVE, AND NEVER AGAIN
-- Stamping at submission would leak. A teammate starts a draft in the class,
-- the creator moves the template, the teammate submits without noticing, and
-- the reflection would carry the creator's organization. The first save is when
-- the author knew whom they were writing for.
--
-- So nothing begun in a class opens elsewhere while that class exists. The
-- stamp is never empty for a session that is in one, no client can empty it,
-- and taking the template out of the class first does not touch it.
--
-- WHAT THIS DOES NOT STOP
-- A reflection begun after the move belongs to the new organization, and its
-- owner reads it. One begun while the template is in no organization is read by
-- the owner of the next one, the creator's own included.
--
-- ROLLOUT ORDER
-- None. The client does not send org_id, and only receives one column more.
--
-- EXISTING DATA
-- Every reflection takes the organization its session is in today, so nobody
-- loses anything they read now. That is the only write to existing rows: no
-- answer, submitted_at or updated_at changes.

-- Adding the column waits for an exclusive lock, and everything else on the
-- table queues behind that wait. Give up after five seconds and run it again
-- later. SET LOCAL lasts for the transaction the file is run in; outside one it
-- only warns, and there is no limit.
SET LOCAL lock_timeout = '5s';

-- ── 1. the column ────────────────────────────────────────────

ALTER TABLE session_reflections
  ADD COLUMN org_id uuid REFERENCES organizations(id) ON DELETE SET NULL;

CREATE INDEX idx_session_reflections_org ON session_reflections(org_id)
  WHERE org_id IS NOT NULL;

COMMENT ON COLUMN session_reflections.org_id IS
  'The organization the session was in when this reflection was begun. Written by trg_reflection_org, never by a client. The instructor reads the reflection only while the session is in it. Null, for a session that was in none or an organization since deleted, does not restrict the instructor.';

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
-- things ask it. This one answers for a reflection. A session in no organization
-- has no instructor, whatever the reflection carries.
CREATE OR REPLACE FUNCTION instructs_reflection(sid uuid, written_in uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM test_sessions ts
                 WHERE ts.id = sid
                   AND (written_in IS NULL OR ts.org_id = written_in)
                   AND is_org_owner(ts.org_id));
$$;

REVOKE ALL ON FUNCTION instructs_reflection(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION instructs_reflection(uuid, uuid) TO authenticated;

COMMENT ON FUNCTION instructs_reflection(uuid, uuid) IS
  'Whether the signed-in user owns the organization the session is in, and the reflection was written in that same organization or in none.';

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
