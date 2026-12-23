-- ============================================================
-- 071 – Screening questions and limits on shared links
-- ============================================================
-- WHY
-- An evaluator who recruits through one shared link had no way to say who the
-- study is for, or how many people of each kind it needs. For a transit ticket
-- app: twelve people, at most four of whom hardly ever take the bus.
--
-- WHAT
-- A link may name Single Choice participant fields of its template to ask
-- before joining (screening_field_ids). The answers it accepts, each with an
-- optional limit, are rows of invitation_accepted_answers. screen_invitation
-- compares, counts, and answers with one of five words:
--
--   admitted       the person fits, and there is room
--   not_eligible   an answer is not one the link accepts
--   group_full     as many people as wanted already gave one of the answers
--   link_full      the link has all the people it wanted
--   closed         no such link, or it is closed or past its date
--
-- The accepted answers are not columns of the invitation because the join page
-- reads that whole row (048): they would be an answer key. The invitation says
-- only which questions to ask. That column is written in the same insert as
-- the link, so a link whose accepted answers were never saved turns everybody
-- away instead of letting everybody in.
--
-- WHY A NEW FUNCTION AND NOT consume_invitation
-- Every insert of the join flow asks anon_invite_owner() (048, 064), and since
-- 067 the session also asks anon_invite_is_for_template(). Both need the
-- invitation to be active. consume_invitation (035) closes the link when the
-- last place goes, so it has to run after those inserts: run first, it would
-- make the person who took the last place fail row-level security on their own
-- participant row.
--
-- A limit has to be asked before anything of the person is written. So
-- screen_invitation takes the place first and never touches is_active; when
-- the total is reached it answers link_full. consume_invitation is unchanged,
-- and links that do not take the place first still use it.
--
-- WHAT IS KEPT
-- Of somebody turned away, nothing: no answer, no time, no row. Two counters go
-- up, one for the link and one for a group that was full. Of somebody admitted,
-- a claim: which accepted answers they matched, under an id their page made
-- once, so that a retry after a dropped connection does not take a second
-- place. It names no participant and has no time, and no client reads it: next
-- to the list of sessions, a time or only the order of the rows would say whose
-- answers they were, also after the session was anonymized (036). The owner of
-- the link gets a number per accepted answer from invitation_answer_counts.
--
-- ROLLOUT ORDER
-- This file first, then the client. The client running today never calls the
-- new function and is not affected by it.
--
-- EXISTING DATA
-- Every link gets no screening questions and a zero counter. Nothing else
-- changes.

-- Adding columns, and foreign keys to existing tables, waits for locks, and
-- everything else on those tables queues behind that wait. Give up after five
-- seconds and run it again later. SET LOCAL lasts for the transaction the file
-- is run in; outside one it only warns, and there is no limit.
SET LOCAL lock_timeout = '5s';

-- ── 1. what a link asks, and what it accepts ─────────────────

ALTER TABLE session_invitations
  ADD COLUMN screening_field_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN screened_out_count int NOT NULL DEFAULT 0;

COMMENT ON COLUMN session_invitations.screening_field_ids IS
  'template_participant_fields to ask before joining, in this order. Empty: the link does not screen.';
COMMENT ON COLUMN session_invitations.screened_out_count IS
  'How many times screen_invitation answered not_eligible. A number only: neither who nor what they answered is kept.';

CREATE TABLE invitation_accepted_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id uuid NOT NULL REFERENCES session_invitations(id) ON DELETE CASCADE,
  field_id uuid NOT NULL REFERENCES template_participant_fields(id) ON DELETE CASCADE,
  answer text NOT NULL,
  cap int CHECK (cap IS NULL OR cap >= 1),
  full_count int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (invitation_id, field_id, answer)
);

CREATE INDEX idx_invitation_accepted_answers_field ON invitation_accepted_answers(field_id);

COMMENT ON TABLE invitation_accepted_answers IS
  'The answers a screened link accepts. Claims point at these ids, so change a limit by updating the row: one deleted and made again starts counting from zero.';
COMMENT ON COLUMN invitation_accepted_answers.cap IS
  'How many people with this answer may join. Null: no limit.';
COMMENT ON COLUMN invitation_accepted_answers.full_count IS
  'How many times screen_invitation answered group_full because of this row.';

CREATE TABLE invitation_claims (
  invitation_id uuid NOT NULL REFERENCES session_invitations(id) ON DELETE CASCADE,
  attempt_id uuid NOT NULL,
  answer_ids uuid[] NOT NULL,
  PRIMARY KEY (invitation_id, attempt_id)
);

COMMENT ON TABLE invitation_claims IS
  'One row per place taken on a link. Written only by screen_invitation, and read by no client: the owner gets counts from invitation_answer_counts. attempt_id is made by the join page; answer_ids are the invitation_accepted_answers the person matched. It has no time on purpose, because a time would lead back to the session.';

-- ── 2. who may see and change them ───────────────────────────

CREATE OR REPLACE FUNCTION owns_invitation(p_invitation_id uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM session_invitations si
                 WHERE si.id = p_invitation_id AND si.user_id = auth.uid());
$$;

COMMENT ON FUNCTION owns_invitation(uuid) IS
  'Whether the signed-in user created this invitation.';

-- options is a jsonb array. On anything else ? would look for a key.
CREATE OR REPLACE FUNCTION accepted_answer_fits(p_invitation_id uuid, p_field_id uuid, p_answer text)
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
      FROM session_invitations si
      JOIN template_participant_fields f ON f.template_id = si.template_id
     WHERE si.id = p_invitation_id
       AND f.id = p_field_id
       AND f.field_type = 'select'
       AND jsonb_typeof(f.options) = 'array'
       AND f.options ? p_answer);
$$;

COMMENT ON FUNCTION accepted_answer_fits(uuid, uuid, text) IS
  'Whether this is one of the options of a Single Choice participant field of the template of this invitation, as the template is now.';

-- By name as well: the default privileges give anon EXECUTE, and
-- REVOKE ... FROM public does not take that away.
REVOKE ALL ON FUNCTION owns_invitation(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION accepted_answer_fits(uuid, uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION owns_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION accepted_answer_fits(uuid, uuid, text) TO authenticated;

ALTER TABLE invitation_accepted_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitation_claims ENABLE ROW LEVEL SECURITY;

-- Nobody without an account reads either table, with or without a code. No
-- client at all touches the claims, so that table has no policy either. A client
-- adds an accepted answer without a count of its own, and of one that exists it
-- changes the limit and nothing else.
REVOKE ALL ON invitation_accepted_answers FROM anon;
REVOKE ALL ON invitation_claims FROM anon, authenticated;
REVOKE INSERT, UPDATE ON invitation_accepted_answers FROM authenticated;
GRANT INSERT (invitation_id, field_id, answer, cap) ON invitation_accepted_answers TO authenticated;
GRANT UPDATE (cap) ON invitation_accepted_answers TO authenticated;

CREATE POLICY "Owners read the accepted answers of their links"
  ON invitation_accepted_answers FOR SELECT TO authenticated
  USING (owns_invitation(invitation_id));

CREATE POLICY "Owners add accepted answers to their links"
  ON invitation_accepted_answers FOR INSERT TO authenticated
  WITH CHECK (owns_invitation(invitation_id)
              AND accepted_answer_fits(invitation_id, field_id, answer));

-- Only the owner, and not whether the answer still fits: the limit of an answer
-- the template no longer offers can be changed too.
CREATE POLICY "Owners change the limits of their links"
  ON invitation_accepted_answers FOR UPDATE TO authenticated
  USING (owns_invitation(invitation_id))
  WITH CHECK (owns_invitation(invitation_id));

CREATE POLICY "Owners remove accepted answers from their links"
  ON invitation_accepted_answers FOR DELETE TO authenticated
  USING (owns_invitation(invitation_id));

-- What the owner sees of the claims: numbers, never a row.
CREATE OR REPLACE FUNCTION invitation_answer_counts(p_invitation_id uuid)
  RETURNS TABLE (answer_id uuid, joined integer)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public AS $$
  SELECT a.id,
         (SELECT count(*)::integer FROM invitation_claims c
           WHERE c.invitation_id = a.invitation_id
             AND c.answer_ids @> ARRAY[a.id])
    FROM invitation_accepted_answers a
   WHERE a.invitation_id = p_invitation_id
     AND owns_invitation(p_invitation_id);
$$;

REVOKE ALL ON FUNCTION invitation_answer_counts(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION invitation_answer_counts(uuid) TO authenticated;

COMMENT ON FUNCTION invitation_answer_counts(uuid) IS
  'How many places were taken with each accepted answer of a link, zero included. Nothing for anybody but the owner of the link.';

-- ── 3. the gate ──────────────────────────────────────────────

-- Called twice by the join page: with take_place false after the screening
-- questions, and with take_place true as the first request of joining.
CREATE OR REPLACE FUNCTION screen_invitation(
  invitation_code text, answers jsonb, attempt uuid, take_place boolean
) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
DECLARE
  v_inv session_invitations%ROWTYPE;
  v_field uuid;
  v_row uuid;
  v_matched uuid[] := '{}';
BEGIN
  -- 1. The lock makes simultaneous calls on one link take turns. It is a
  --    statement of its own so that every count below is made after the wait,
  --    and sees the places taken meanwhile.
  SELECT * INTO v_inv FROM session_invitations
   WHERE code = invitation_code
     FOR UPDATE;
  IF NOT FOUND OR NOT v_inv.is_active OR v_inv.expires_at <= now() THEN
    RETURN 'closed';
  END IF;

  -- 2. The same attempt again: the place is already theirs.
  IF take_place THEN
    IF attempt IS NULL THEN
      RAISE EXCEPTION 'taking a place needs an attempt id';
    END IF;
    IF EXISTS (SELECT 1 FROM invitation_claims
                WHERE invitation_id = v_inv.id AND attempt_id = attempt) THEN
      RETURN 'admitted';
    END IF;
  END IF;

  -- 3. Every question needs an accepted answer that the template still offers.
  --    ->> gives null for a missing answer, and for anything but an object.
  FOREACH v_field IN ARRAY v_inv.screening_field_ids LOOP
    SELECT a.id INTO v_row
      FROM invitation_accepted_answers a
     WHERE a.invitation_id = v_inv.id
       AND a.field_id = v_field
       AND a.answer = answers ->> v_field::text
       AND accepted_answer_fits(a.invitation_id, a.field_id, a.answer);
    IF NOT FOUND THEN
      UPDATE session_invitations SET screened_out_count = screened_out_count + 1
       WHERE id = v_inv.id;
      RETURN 'not_eligible';
    END IF;
    v_matched := v_matched || v_row;
  END LOOP;

  -- 4. The first group, in the order of the questions, with no room left.
  SELECT a.id INTO v_row
    FROM unnest(v_matched) WITH ORDINALITY AS m(id, n)
    JOIN invitation_accepted_answers a ON a.id = m.id
   WHERE a.cap <= (SELECT count(*) FROM invitation_claims c
                    WHERE c.invitation_id = v_inv.id
                      AND c.answer_ids @> ARRAY[a.id])
   ORDER BY m.n
   LIMIT 1;
  IF FOUND THEN
    UPDATE invitation_accepted_answers SET full_count = full_count + 1
     WHERE id = v_row;
    RETURN 'group_full';
  END IF;

  -- 5. The link as a whole.
  IF v_inv.response_count >= v_inv.max_responses THEN
    RETURN 'link_full';
  END IF;

  -- 6. Only asking. A null take_place is only asking too.
  IF take_place IS NOT TRUE THEN
    RETURN 'admitted';
  END IF;

  -- 7. is_active stays as it is, or this person could not finish joining.
  INSERT INTO invitation_claims (invitation_id, attempt_id, answer_ids)
    VALUES (v_inv.id, attempt, v_matched);
  UPDATE session_invitations SET response_count = response_count + 1
   WHERE id = v_inv.id;
  RETURN 'admitted';
END $$;

REVOKE ALL ON FUNCTION screen_invitation(text, jsonb, uuid, boolean) FROM public;
GRANT EXECUTE ON FUNCTION screen_invitation(text, jsonb, uuid, boolean) TO anon, authenticated;

COMMENT ON FUNCTION screen_invitation(text, jsonb, uuid, boolean) IS
  'Whether somebody with these answers (field id to answer) may join through this link: admitted, not_eligible, group_full, link_full or closed. With take_place it also takes the place, once per attempt id.';
