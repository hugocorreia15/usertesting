-- ============================================================
-- 065 – Answers given while a task is running
-- ============================================================
-- WHY
-- Today every question is asked after the task, from memory. A participant who
-- is asked to read a meter at each step cannot do that afterwards: the number
-- is gone and the order it changed in is gone with it. The participant's
-- tablet will now show one field per step while the task runs and save each
-- tap as it is made. This migration is the database half and changes no
-- behaviour by itself: every existing question stays "after".
--
-- WHAT
-- task_questions gains a 'number' type and answer_timing ('after' | 'during').
-- A table CHECK refuses 'during' on anything but a number, so SQL cannot create
-- a field the participant's screen cannot show.
--
-- task_question_answers gains number_value (rating_value is an integer and
-- cannot hold 1.5), not_understood, three times (first tapped, last changed,
-- received) and corrected_at, which the evaluator sets when correcting a number
-- afterwards. A cleared field keeps its row with null values.
--
-- task_results gains closed_at, reset_at and during_question_ids. The last is
-- what makes a blank certain: the template can change after a session, so
-- blanks cannot be worked out from it at export time, and empty answer rows
-- would be counted as answers by template_answer_counts.
--
-- A BLANK MUST SURVIVE A TEMPLATE EDIT
-- A field shown on screen and left blank in every session has no answer row, so
-- template_answer_counts (063) would call it a draft and the next template edit
-- would delete or reword it, taking the blank with it. The function is
-- replaced at the end: for a task question it counts the answer rows plus the
-- task results that list the question in during_question_ids without an answer
-- to it. Such a field is then archived, like an answered one.
--
-- HOW THE TIMES CAN BE TRUSTED
-- A tablet's clock may be wrong, so the client sends the tap times and its own
-- clock at the moment of sending, in received_at. A BEFORE INSERT OR UPDATE
-- trigger moves the tap times onto the server's clock by the difference. In an
-- upsert the INSERT trigger runs first and its output is what the UPDATE
-- trigger sees; the shift is safe to apply twice because the second one is only
-- the microseconds between the two. clock_timestamp() is used rather than
-- now() because now() is fixed for a transaction and two writes in one
-- transaction must count as two.
--
-- ORDER FROM ONE DEVICE
-- A request the tablet gave up on (15 s) can still reach the server after a
-- newer one, and the shifted times cannot tell them apart because the shift
-- includes the delay. Each write therefore also carries sender_id (one per
-- device and task) and sender_order (the device's time of the change in
-- milliseconds, raised by one when needed so that it always rises within the
-- task, also after a clock goes back); on UPDATE a write from the stored sender
-- whose order is not higher is dropped.
-- Two devices have different clocks, so order is never compared across senders.
--
-- Writes with no received_at, or an unchanged one on UPDATE, are the
-- evaluator's and are left alone, sender_id and sender_order included. The
-- functions are SECURITY DEFINER because they read task_results from inside a trigger without depending on the
-- caller's own policies (the lesson of 043); no policy changes, 048 already
-- limits a participant to their own session.
--
-- EXISTING DATA
-- Nothing is updated or deleted. Adding columns with defaults fires no row
-- trigger, so approved templates keep their approval.

-- ── task_questions ───────────────────────────────────────────

ALTER TABLE task_questions DROP CONSTRAINT task_questions_question_type_check;
ALTER TABLE task_questions ADD CONSTRAINT task_questions_question_type_check
  CHECK (question_type IN ('open', 'single_choice', 'multiple_choice', 'rating',
                           'audio', 'video', 'photo', 'number'));

ALTER TABLE task_questions
  ADD COLUMN answer_timing text NOT NULL DEFAULT 'after'
    CHECK (answer_timing IN ('after', 'during'));

ALTER TABLE task_questions
  ADD CONSTRAINT task_questions_during_is_number
  CHECK (answer_timing = 'after' OR question_type = 'number');

-- ── task_question_answers ────────────────────────────────────

ALTER TABLE task_question_answers
  ADD COLUMN number_value       numeric,
  ADD COLUMN not_understood     boolean NOT NULL DEFAULT false,
  ADD COLUMN first_answered_at  timestamptz,
  ADD COLUMN last_changed_at    timestamptz,
  ADD COLUMN received_at        timestamptz,
  ADD COLUMN corrected_at       timestamptz,
  ADD COLUMN sender_id          uuid,
  ADD COLUMN sender_order       bigint;

ALTER TABLE task_question_answers
  ADD CONSTRAINT task_question_answers_not_understood_no_number
  CHECK (NOT (not_understood AND number_value IS NOT NULL));

COMMENT ON COLUMN task_question_answers.received_at IS
  'Written by the participant client as its own clock at the moment of sending; the trigger replaces it with the server time. Null until a participant write; an evaluator correction leaves the participant''s value in place.';
COMMENT ON COLUMN task_question_answers.corrected_at IS
  'Set when the evaluator corrects a number afterwards; from then on a participant write to the row is dropped.';

COMMENT ON COLUMN task_question_answers.sender_id IS
  'Made by the participant''s device for each task it stores answers for. Null on an evaluator write or from a client that does not send it.';
COMMENT ON COLUMN task_question_answers.sender_order IS
  'The device''s time of the change in milliseconds, raised by one when needed so that it always rises within the task, also after a clock goes back. A time and not a counter, because two tabs on one device would count separately. Only compared within one sender_id, because two devices have different clocks.';

-- ── task_results ─────────────────────────────────────────────

ALTER TABLE task_results
  ADD COLUMN closed_at           timestamptz,
  ADD COLUMN reset_at            timestamptz,
  ADD COLUMN during_question_ids uuid[];

COMMENT ON COLUMN task_results.during_question_ids IS
  'The during-task questions that were on screen. Written when the cockpit closes the task with a SEQ rating, cleared by Reset task.';

CREATE OR REPLACE FUNCTION stamp_task_result() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
BEGIN
  IF NEW.completion_status IS NULL THEN
    NEW.closed_at := NULL;
  ELSIF OLD.completion_status IS NULL THEN
    NEW.closed_at := clock_timestamp();
  ELSE
    -- The status did not cross null: closed_at is not for a client to write.
    NEW.closed_at := OLD.closed_at;
  END IF;

  IF NEW.reset_at IS DISTINCT FROM OLD.reset_at AND NEW.reset_at IS NOT NULL THEN
    NEW.reset_at := clock_timestamp();
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER trg_stamp_task_result
  BEFORE UPDATE ON task_results
  FOR EACH ROW EXECUTE FUNCTION stamp_task_result();

-- ── participant writes ───────────────────────────────────────

CREATE OR REPLACE FUNCTION stamp_participant_answer() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
DECLARE
  v_now   timestamptz;
  v_delta double precision;  -- seconds, so a multi-day skew is right in any time zone
  v_reset timestamptz;
BEGIN
  -- 1. An evaluator's write carries no received_at, or leaves it as it was.
  IF NEW.received_at IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.received_at IS NOT DISTINCT FROM OLD.received_at THEN
    RETURN NEW;
  END IF;

  -- 2. Put the tap times on the server's clock.
  v_now   := clock_timestamp();
  v_delta := extract(epoch FROM (v_now - NEW.received_at));
  NEW.first_answered_at := NEW.first_answered_at + v_delta * interval '1 second';
  NEW.last_changed_at   := NEW.last_changed_at + v_delta * interval '1 second';
  NEW.received_at       := v_now;

  -- 3. A tap older than the task's reset must not bring old answers back.
  -- FOR SHARE waits for a Reset task that is writing at this moment.
  SELECT reset_at INTO v_reset FROM task_results WHERE id = NEW.task_result_id FOR SHARE;
  IF v_reset IS NOT NULL
     AND COALESCE(NEW.last_changed_at, NEW.first_answered_at) < v_reset THEN
    RETURN NULL;
  END IF;
  -- A field first tapped before the reset and changed after it: the answer
  -- stands, but its first time cannot predate the reset.
  IF v_reset IS NOT NULL AND NEW.first_answered_at < v_reset THEN
    NEW.first_answered_at := NEW.last_changed_at;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- 4. The evaluator's correction wins.
    IF OLD.corrected_at IS NOT NULL THEN
      RETURN NULL;
    END IF;
    -- 5. The first time a field was tapped does not move.
    NEW.first_answered_at := COALESCE(OLD.first_answered_at, NEW.first_answered_at);
    -- 6. A request the tablet gave up on can still arrive after a newer one,
    -- and the shifted times cannot tell them apart (the shift includes the
    -- delay). Within one sender the order can. A repeat of the same change is
    -- dropped too, so received_at keeps the first arrival. A null on either
    -- side means there is nothing to compare, and the write goes through.
    IF OLD.sender_id = NEW.sender_id AND NEW.sender_order <= OLD.sender_order THEN
      RETURN NULL;
    END IF;
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER trg_stamp_participant_answer
  BEFORE INSERT OR UPDATE ON task_question_answers
  FOR EACH ROW EXECUTE FUNCTION stamp_participant_answer();

-- ── the protocol as it stands (054), now with answer_timing ──

CREATE OR REPLACE FUNCTION template_protocol_snapshot(tid uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT jsonb_build_object(
    'name', t.name,
    'instruments', to_jsonb(t.instruments),
    'consent_text', t.consent_text,
    'groups', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'sort_order', g.sort_order)
                       ORDER BY g.sort_order)
        FROM task_groups g WHERE g.template_id = t.id), '[]'::jsonb),
    'tasks', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', k.id,
               'name', k.name,
               'description', k.description,
               'group_id', k.group_id,
               'sort_order', k.sort_order,
               'is_practice', k.is_practice,
               'optimal_time_seconds', k.optimal_time_seconds,
               'optimal_actions', k.optimal_actions,
               'questions', COALESCE((
                 SELECT jsonb_agg(jsonb_build_object(
                          'question_text', q.question_text,
                          'question_type', q.question_type,
                          'answer_timing', q.answer_timing,
                          'options', q.options) ORDER BY q.sort_order)
                   FROM task_questions q WHERE q.task_id = k.id), '[]'::jsonb))
             ORDER BY k.sort_order)
        FROM template_tasks k WHERE k.template_id = t.id), '[]'::jsonb),
    'error_types', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('code', e.code, 'label', e.label) ORDER BY e.code)
        FROM template_error_types e WHERE e.template_id = t.id), '[]'::jsonb),
    'interview_questions', COALESCE((
      SELECT jsonb_agg(q.question_text ORDER BY q.sort_order)
        FROM template_questions q WHERE q.template_id = t.id), '[]'::jsonb)
  )
  FROM templates t WHERE t.id = tid;
$$;

-- 054 revoked this from public only, and anon and authenticated hold their own
-- grants, so anyone with the public key and a template id could read a whole
-- protocol. No client calls it, and the review trigger of 054 runs as the
-- table owner, so nothing depends on those grants.
REVOKE ALL ON FUNCTION template_protocol_snapshot(uuid) FROM public, anon, authenticated;

-- ── the counts see a field that was shown and left blank ─────
-- Same signature, guard and other two branches as 063. A question both listed
-- and answered in one task result counts once, as its answer row.
CREATE OR REPLACE FUNCTION template_answer_counts(tid uuid)
RETURNS TABLE (kind text, ref_id uuid, n bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT 'task_question'::text, c.id, c.n
    FROM (
      SELECT tq.id,
             (SELECT count(*) FROM task_question_answers tqa
               WHERE tqa.question_id = tq.id)
           + (SELECT count(*) FROM task_results tr
               WHERE tr.task_id = tq.task_id
                 AND tq.id = ANY (tr.during_question_ids)
                 AND NOT EXISTS (SELECT 1 FROM task_question_answers tqa
                                  WHERE tqa.task_result_id = tr.id
                                    AND tqa.question_id = tq.id)) AS n
        FROM task_questions tq
        JOIN template_tasks tt ON tt.id = tq.task_id
       WHERE tt.template_id = tid
         AND can_use_template(tid)
    ) c
   WHERE c.n > 0

  UNION ALL

  SELECT 'interview_question'::text, q.id, count(ia.id)
    FROM template_questions q
    LEFT JOIN interview_answers ia ON ia.question_id = q.id
   WHERE q.template_id = tid
     AND can_use_template(tid)
   GROUP BY q.id
  HAVING count(ia.id) > 0

  UNION ALL

  SELECT 'error_type'::text, et.id, count(el.id)
    FROM template_error_types et
    LEFT JOIN error_logs el ON el.error_type_id = et.id
   WHERE et.template_id = tid
     AND can_use_template(tid)
   GROUP BY et.id
  HAVING count(el.id) > 0;
$$;

-- 063 revoked from public only, so anon kept its own grant. The can_use_template
-- guard already returns nothing for anon, but nothing should call it that way.
-- The task_id test keeps the subquery to the task's own results.
REVOKE ALL ON FUNCTION template_answer_counts(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION template_answer_counts(uuid) TO authenticated;
