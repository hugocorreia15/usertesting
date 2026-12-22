-- ============================================================
-- 068 - Instructor review of a completed session
-- ============================================================
-- The instructor gate (050, 054) answers the protocol once, before the study.
-- Formative feedback is iterative: gap C in
-- docs/pedagogical-coverage-and-gaps.md asks for a response to what a team then
-- did with a participant, and RQ9 of docs/classroom-study-design.md (how often
-- and how early the instructor intervenes) gets a dated record instead of a log
-- kept by hand.
--
-- WHY NOT observer_notes
--   1. An author can delete their own note (045), and a decision must be kept.
--   2. Any note marks a session as observed in the class overview, so an
--      instructor's comment would fake that evidence.
--   3. Students see notes inside the reflection form as "Noted by someone
--      watching", which is reading feedback before reflecting, what 053 exists
--      to prevent.
--   4. The session-summary function sends observer notes to a model as
--      observations.
--   5. task_index is a position in that session's task order, not a task.
--   6. A note has no author role and no decision.
--
-- WHO READS, AND WHY IT MIRRORS 053
-- The instructor, the owner of the session's organization, reads and writes at
-- any time. Everyone else who can read the session reads the thread only after
-- submitting their own reflection on it, so nobody writes theirs after reading
-- what the instructor thought. Until then session_review_count() says that
-- something is there, never what it says.
--
-- EACH POST BELONGS TO THE ORGANIZATION IT WAS WRITTEN IN
-- test_sessions.org_id is not the instructor's to guard: whoever ran a session
-- can update it, and a template's creator can move it with set_template_org()
-- or set_template_group(). A student could put a session in an organization
-- they own, which makes them its "instructor", read the thread without
-- reflecting, post a decision and move it back. So every post keeps the
-- organization it was written in, and is read and counted only while the
-- session is in that one. It comes back if the session returns. A session in no
-- organization shows the whole thread to the team that reflected.
--
-- SHAPE
-- One row per post, append-only. A decision is a post with `decision` set, and
-- the current one is the latest by `seq`, because now() cannot order two rows
-- of one transaction. There is no insert, update or delete policy:
-- post_session_review() is the only way in and stamps the author and role.
--
-- Nothing here reads or writes any existing row.

-- The foreign keys lock the tables they point at, and everything else on those
-- queues behind that wait. Give up after five seconds and run it again later.
-- SET LOCAL lasts for the transaction the file is run in; outside one it only
-- warns, and there is no limit.
SET LOCAL lock_timeout = '5s';

CREATE TABLE session_review_messages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq           bigint GENERATED ALWAYS AS IDENTITY,
  session_id    uuid NOT NULL REFERENCES test_sessions(id) ON DELETE CASCADE,
  -- The session's organization when this was written, stamped by the function.
  -- The session's own org_id can change later, and its owner with it.
  org_id        uuid REFERENCES organizations(id) ON DELETE SET NULL,
  author_id     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_role   text NOT NULL CHECK (author_role IN ('instructor', 'team')),
  body          text NOT NULL DEFAULT '' CHECK (length(body) <= 4000),
  decision      text CHECK (decision IN ('fine', 'redo', 'discuss')),
  task_id       uuid REFERENCES template_tasks(id) ON DELETE SET NULL,
  -- NaN sorts above every number, so the upper bound keeps it out too.
  timer_seconds numeric(8, 1) CHECK (timer_seconds >= 0 AND timer_seconds <= 86400),
  created_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (decision IS NULL OR author_role = 'instructor'),
  -- Not `decision = 'fine'`: with no decision that is NULL, and a CHECK passes on NULL.
  -- Not btrim(), which strips spaces only and would count a line break as text.
  CHECK (body ~ '\S' OR decision IS NOT DISTINCT FROM 'fine')
);

CREATE INDEX idx_session_review_messages_session ON session_review_messages(session_id, seq);

COMMENT ON TABLE session_review_messages IS
  'Instructor review of a completed session. Append-only, written only by post_session_review().';

-- ── helpers ─────────────────────────────────────────────────

CREATE FUNCTION on_session_team(sid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM test_sessions ts
    JOIN templates t ON t.id = ts.template_id
    WHERE ts.id = sid
      AND (ts.user_id = auth.uid()
           OR t.user_id = auth.uid()
           OR EXISTS (SELECT 1 FROM template_members tm
                      WHERE tm.template_id = t.id AND tm.user_id = auth.uid())
           OR EXISTS (SELECT 1 FROM org_group_members gm
                      WHERE gm.group_id = t.org_group_id AND gm.user_id = auth.uid())));
$$;

-- Anybody signed in can call this, so it says no to someone who cannot read the
-- session, rather than confirm that it exists and which organization it is in.
CREATE FUNCTION review_post_counts(sid uuid, post_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT (instructs_session(sid) OR can_read_session(sid))
     AND EXISTS (SELECT 1 FROM test_sessions ts
                 WHERE ts.id = sid AND (ts.org_id IS NULL OR ts.org_id = post_org));
$$;

CREATE FUNCTION session_review_count(sid uuid)
RETURNS int LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT CASE
    WHEN instructs_session(sid) OR can_read_session(sid)
      THEN (SELECT count(*)::int FROM session_review_messages m
            WHERE m.session_id = sid AND review_post_counts(sid, m.org_id))
    ELSE 0
  END;
$$;

-- ── posting ─────────────────────────────────────────────────

CREATE FUNCTION post_session_review(
  sid              uuid,
  body_in          text,
  decision_in      text    DEFAULT NULL,
  task_in          uuid    DEFAULT NULL,
  timer_seconds_in numeric DEFAULT NULL
) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
DECLARE
  s      record;
  v_role text;
  v_body text := regexp_replace(coalesce(body_in, ''), '^\s+|\s+$', '', 'g');
  v_id   uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not signed in';
  END IF;

  -- One answer for "no such session" and "not yours to read".
  SELECT org_id, status INTO s FROM test_sessions WHERE id = sid;
  IF NOT FOUND OR NOT (instructs_session(sid) OR can_read_session(sid)) THEN
    RAISE EXCEPTION 'session not found';
  END IF;
  IF s.org_id IS NULL THEN
    RAISE EXCEPTION 'this session is not part of an organization, so it has no instructor review';
  END IF;
  IF s.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'a session can be reviewed once it is completed';
  END IF;

  -- The instructor first: an owner who ran a session posts as instructor.
  -- instructs_session() would read org_id again, and the session can move in
  -- between: the role and the organization stamped come from the one read above.
  IF is_org_owner(s.org_id) THEN
    v_role := 'instructor';
  ELSIF on_session_team(sid) THEN
    v_role := 'team';
  ELSE
    RAISE EXCEPTION 'only the instructor and the team that ran this session can write here'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_role = 'team' AND NOT has_submitted_reflection(sid) THEN
    RAISE EXCEPTION 'submit your reflection on this session before writing here';
  END IF;

  IF decision_in IS NOT NULL THEN
    IF v_role = 'team' THEN
      RAISE EXCEPTION 'only the instructor can give a decision';
    END IF;
    IF decision_in NOT IN ('fine', 'redo', 'discuss') THEN
      RAISE EXCEPTION 'decision must be fine, redo or discuss';
    END IF;
  END IF;

  IF length(v_body) > 4000 THEN
    RAISE EXCEPTION 'keep it under 4000 characters';
  END IF;
  IF v_body = '' AND decision_in IS NULL THEN
    RAISE EXCEPTION 'write something first';
  END IF;
  IF v_body = '' AND decision_in IN ('redo', 'discuss') THEN
    RAISE EXCEPTION 'say why before asking to run it again or to discuss it in class';
  END IF;

  IF task_in IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM task_results WHERE session_id = sid AND task_id = task_in) THEN
    RAISE EXCEPTION 'that task is not part of this session';
  END IF;
  IF timer_seconds_in IS NOT NULL AND task_in IS NULL THEN
    RAISE EXCEPTION 'a time needs a task';
  END IF;
  IF timer_seconds_in = 'NaN' THEN
    RAISE EXCEPTION 'a time must be a number';
  END IF;
  IF timer_seconds_in < 0 THEN
    RAISE EXCEPTION 'a time cannot be negative';
  END IF;
  IF timer_seconds_in > 86400 THEN
    RAISE EXCEPTION 'a time cannot be longer than a day';
  END IF;

  INSERT INTO session_review_messages
    (session_id, org_id, author_id, author_role, body, decision, task_id, timer_seconds)
  VALUES
    (sid, s.org_id, auth.uid(), v_role, v_body, decision_in, task_in, timer_seconds_in)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- anon has its own default grant, which revoking from public does not remove.
REVOKE ALL ON FUNCTION on_session_team(uuid)      FROM public, anon;
REVOKE ALL ON FUNCTION review_post_counts(uuid, uuid) FROM public, anon;
REVOKE ALL ON FUNCTION session_review_count(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION post_session_review(uuid, text, text, uuid, numeric) FROM public, anon;
GRANT EXECUTE ON FUNCTION on_session_team(uuid)      TO authenticated;
GRANT EXECUTE ON FUNCTION review_post_counts(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION session_review_count(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION post_session_review(uuid, text, text, uuid, numeric) TO authenticated;

-- ── row-level security ──────────────────────────────────────

ALTER TABLE session_review_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY session_review_messages_read ON session_review_messages
  FOR SELECT TO authenticated
  USING (
    review_post_counts(session_id, org_id)
    AND (instructs_session(session_id)
         OR (has_submitted_reflection(session_id) AND can_read_session(session_id)))
  );
