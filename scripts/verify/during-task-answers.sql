-- ============================================================
-- Verification for migration 065 (answers given during a task)
-- ============================================================
-- Paste into the Supabase SQL editor and run. Scratch template, invitation-free
-- session and participant; everything it makes is deleted.
--
-- The property under test is that a participant's tablet can write a number
-- per step while the task runs, with a clock that may be wrong, and that what
-- is stored is trustworthy afterwards: tap times on the server's clock, the
-- evaluator's correction not overwritten by a participant write, nothing coming back from before a
-- reset, and the time the task closed recorded by the server and not by anyone
-- who could get it wrong. Where a client could still write a time or a value
-- directly, the checks say so.
--
-- Checks 4 to 13 run as the superuser, which is where triggers are tested (they
-- fire for every role). Checks 14 and 15 switch to `anon` and present the
-- session's join code the way PostgREST does, in request.headers. Run against
-- a database without 065 this does not reach check 1: the fixture writes
-- answer_timing, so it aborts there on the missing column.
--
-- Every write below is an upsert, because that is what the client sends, and
-- in an upsert the BEFORE INSERT trigger runs first and its changes reach the
-- BEFORE UPDATE trigger.

BEGIN;

CREATE TEMP TABLE _result(seq int, check_name text, outcome text, detail text) ON COMMIT DROP;
CREATE TEMP TABLE _fx(k text PRIMARY KEY, v text) ON COMMIT DROP;
GRANT ALL ON _result TO anon;
GRANT ALL ON _fx TO anon;

DO $fx$
DECLARE
  v_a uuid; v_tpl uuid; v_task uuid; v_p uuid; v_sess uuid; v_tr uuid;
  v_q1 uuid; v_q2 uuid; v_q3 uuid; v_q4 uuid; v_q5 uuid; v_open uuid; v_code text;
BEGIN
  SELECT id INTO v_a FROM auth.users ORDER BY created_at LIMIT 1;

  INSERT INTO templates (name, user_id) VALUES ('ZZ during template', v_a)
    RETURNING id INTO v_tpl;
  INSERT INTO template_tasks (template_id, name, sort_order)
    VALUES (v_tpl, 'ZZ task', 0) RETURNING id INTO v_task;

  -- Created without answer_timing, which is how every question made before 065
  -- reads.
  INSERT INTO task_questions (task_id, question_text, question_type, sort_order)
    VALUES (v_task, 'ZZ open question', 'open', 0) RETURNING id INTO v_open;

  INSERT INTO task_questions (task_id, question_text, question_type, answer_timing, sort_order)
    VALUES (v_task, 'Meter 1', 'number', 'during', 1) RETURNING id INTO v_q1;
  INSERT INTO task_questions (task_id, question_text, question_type, answer_timing, sort_order)
    VALUES (v_task, 'Meter 2', 'number', 'during', 2) RETURNING id INTO v_q2;
  INSERT INTO task_questions (task_id, question_text, question_type, answer_timing, sort_order)
    VALUES (v_task, 'Meter 3', 'number', 'during', 3) RETURNING id INTO v_q3;

  INSERT INTO task_questions (task_id, question_text, question_type, answer_timing, sort_order)
    VALUES (v_task, 'Meter 4', 'number', 'during', 4) RETURNING id INTO v_q4;

  INSERT INTO task_questions (task_id, question_text, question_type, answer_timing, sort_order)
    VALUES (v_task, 'Meter 5', 'number', 'during', 5) RETURNING id INTO v_q5;

  INSERT INTO participants (name) VALUES ('ZZ during participant') RETURNING id INTO v_p;
  v_code := 'zzdur' || substr(md5(random()::text), 1, 10);
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, join_code)
    VALUES (v_tpl, v_p, 'ZZ evaluator', v_code) RETURNING id INTO v_sess;
  INSERT INTO task_results (session_id, task_id) VALUES (v_sess, v_task)
    RETURNING id INTO v_tr;

  INSERT INTO _fx VALUES ('tpl', v_tpl::text), ('task', v_task::text), ('p', v_p::text),
    ('tr', v_tr::text), ('q1', v_q1::text), ('q2', v_q2::text), ('q3', v_q3::text), ('q4', v_q4::text), ('q5', v_q5::text),
    ('open', v_open::text), ('code', v_code);
END $fx$;

DO $checks$
DECLARE
  v_task uuid; v_tr uuid; v_q1 uuid; v_q2 uuid; v_q3 uuid; v_q4 uuid; v_open uuid; v_tpl uuid;
  r record; r0 record;
  v_sent timestamptz;   -- what the tablet's clock said when it sent
  v_closed timestamptz; v_reset timestamptz; v_srv timestamptz;
  v_n int; v_txt text; v_ok boolean;
BEGIN
  SELECT v::uuid INTO v_tpl  FROM _fx WHERE k = 'tpl';
  SELECT v::uuid INTO v_task FROM _fx WHERE k = 'task';
  SELECT v::uuid INTO v_tr   FROM _fx WHERE k = 'tr';
  SELECT v::uuid INTO v_q1   FROM _fx WHERE k = 'q1';
  SELECT v::uuid INTO v_q2   FROM _fx WHERE k = 'q2';
  SELECT v::uuid INTO v_q3   FROM _fx WHERE k = 'q3';
  SELECT v::uuid INTO v_q4   FROM _fx WHERE k = 'q4';
  SELECT v::uuid INTO v_open FROM _fx WHERE k = 'open';

  -- ── 1. a field the screen cannot show cannot be created ───
  BEGIN
    INSERT INTO task_questions (task_id, question_text, question_type, answer_timing, sort_order)
      VALUES (v_task, 'ZZ impossible', 'open', 'during', 9);
    INSERT INTO _result VALUES (1, 'answer_timing during on an open question is refused', 'FAIL', 'insert succeeded');
  EXCEPTION WHEN check_violation THEN
    INSERT INTO _result VALUES (1, 'answer_timing during on an open question is refused', 'PASS', SQLERRM);
  END;

  -- ── 2. not understood and a number cannot both be stored ──
  BEGIN
    INSERT INTO task_question_answers (task_result_id, question_id, not_understood, number_value)
      VALUES (v_tr, v_open, true, 3);
    INSERT INTO _result VALUES (2, 'not understood with a number is refused', 'FAIL', 'insert succeeded');
  EXCEPTION WHEN check_violation THEN
    INSERT INTO _result VALUES (2, 'not understood with a number is refused', 'PASS', SQLERRM);
  END;

  -- ── 3. old questions keep being asked at the end ──────────
  SELECT answer_timing INTO v_txt FROM task_questions WHERE id = v_open;
  INSERT INTO _result VALUES (3, 'a question made without answer_timing reads after',
    CASE WHEN v_txt = 'after' THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_txt, 'null'));

  -- ── 4. a tablet an hour behind lands on the server's clock ──
  -- The tap happened 10 s before sending; the tablet thinks it is an hour
  -- earlier than it is.
  v_sent := clock_timestamp() - interval '1 hour';
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at)
    VALUES (v_tr, v_q1, '4', 4, false,
       v_sent - interval '10 seconds', v_sent - interval '10 seconds', v_sent)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at;
  SELECT * INTO r0 FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q1;
  v_ok := abs(extract(epoch FROM (r0.last_changed_at - (clock_timestamp() - interval '10 seconds')))) < 1
      AND abs(extract(epoch FROM (r0.first_answered_at - (clock_timestamp() - interval '10 seconds')))) < 1
      AND abs(extract(epoch FROM (r0.received_at - clock_timestamp()))) < 1;
  INSERT INTO _result VALUES (4, 'a tap from a slow clock is stored on the server clock',
    CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END,
    'last_changed_at=' || r0.last_changed_at::text);

  -- ── 5. a second upsert changes the value, not the first time ──
  v_sent := clock_timestamp() - interval '1 hour';
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at)
    VALUES (v_tr, v_q1, '5', 5, false,
       v_sent - interval '5 seconds', v_sent - interval '5 seconds', v_sent)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at;
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q1;
  INSERT INTO _result VALUES (5, 'an upsert changes the value and keeps the first time',
    CASE WHEN r.number_value = 5
          AND r.first_answered_at = r0.first_answered_at
          AND r.last_changed_at > r0.last_changed_at
          AND abs(extract(epoch FROM (r.last_changed_at - (clock_timestamp() - interval '5 seconds')))) < 1
         THEN 'PASS' ELSE 'FAIL' END,
    'value=' || r.number_value || ' first_kept=' || (r.first_answered_at = r0.first_answered_at)
      || ' last_later=' || (r.last_changed_at > r0.last_changed_at));
  r0 := r;

  -- ── 6. the evaluator's correction touches no time ─────────
  -- No received_at in the write: the trigger must leave it alone.
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood, corrected_at)
    VALUES (v_tr, v_q1, '7', 7, false, clock_timestamp())
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood, corrected_at = EXCLUDED.corrected_at;
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q1;
  INSERT INTO _result VALUES (6, 'a correction without received_at changes the value only',
    CASE WHEN r.number_value = 7 AND r.corrected_at IS NOT NULL
          AND r.first_answered_at = r0.first_answered_at
          AND r.last_changed_at = r0.last_changed_at
          AND r.received_at = r0.received_at
         THEN 'PASS' ELSE 'FAIL' END,
    'value=' || r.number_value);
  r0 := r;

  -- ── 7. and the participant cannot overwrite it afterwards ──
  v_sent := clock_timestamp();
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at)
    VALUES (v_tr, v_q1, '9', 9, false, v_sent, v_sent, v_sent)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at;
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q1;
  INSERT INTO _result VALUES (7, 'a participant write after a correction is dropped',
    CASE WHEN r.number_value = 7 AND r.received_at = r0.received_at THEN 'PASS' ELSE 'FAIL' END,
    'value=' || r.number_value);

  -- ── 8. the task closing is stamped by the server, once ────
  UPDATE task_results SET completion_status = 'success' WHERE id = v_tr;
  SELECT closed_at INTO v_closed FROM task_results WHERE id = v_tr;
  PERFORM pg_sleep(0.02);
  UPDATE task_results SET completion_status = 'partial' WHERE id = v_tr;
  SELECT count(*) INTO v_n FROM task_results WHERE id = v_tr AND closed_at = v_closed;
  INSERT INTO _result VALUES (8, 'closed_at is set when the status is first given and kept after',
    CASE WHEN v_closed IS NOT NULL AND v_n = 1
          AND abs(extract(epoch FROM (v_closed - clock_timestamp()))) < 2
         THEN 'PASS' ELSE 'FAIL' END,
    'closed_at=' || COALESCE(v_closed::text, 'null') || ' kept=' || (v_n = 1));

  -- ── 17. closed_at is not for a client to write ────────────
  UPDATE task_results SET closed_at = '2001-01-01 00:00:00+00' WHERE id = v_tr;
  SELECT count(*) INTO v_n FROM task_results WHERE id = v_tr AND closed_at = v_closed;
  INSERT INTO _result VALUES (17, 'closed_at written directly on a closed task is ignored',
    CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, '');

  -- ── 9. an answer sent after the close is kept, and shows it ──
  v_sent := clock_timestamp();
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at)
    VALUES (v_tr, v_q2, '2', 2, false,
       v_sent - interval '5 seconds', v_sent - interval '5 seconds', v_sent)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at;
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q2;
  INSERT INTO _result VALUES (9, 'an answer tapped before the close but sent after is stored and reads as late',
    CASE WHEN r.id IS NOT NULL AND r.received_at > v_closed AND r.last_changed_at < v_closed
         THEN 'PASS' ELSE 'FAIL' END,
    'received_after=' || (r.received_at > v_closed) || ' tapped_before=' || (r.last_changed_at < v_closed));

  -- ── 10. a reset time cannot be chosen by the writer ───────
  UPDATE task_results SET reset_at = '2001-01-01 00:00:00+00' WHERE id = v_tr;
  SELECT reset_at INTO v_reset FROM task_results WHERE id = v_tr;
  INSERT INTO _result VALUES (10, 'reset_at is replaced by the server time',
    CASE WHEN abs(extract(epoch FROM (v_reset - clock_timestamp()))) < 2 THEN 'PASS' ELSE 'FAIL' END,
    'reset_at=' || v_reset::text);

  -- ── 11. what was tapped before the reset cannot come back ──
  -- From a tablet an hour ahead: unshifted, the tap would look later than the
  -- reset, so this only passes if the shift comes before the comparison.
  v_sent := clock_timestamp() + interval '1 hour';
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at)
    VALUES (v_tr, v_q3, '6', 6, false,
       v_sent - interval '30 seconds', v_sent - interval '30 seconds', v_sent)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at;
  SELECT count(*) INTO v_n FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q3;
  INSERT INTO _result VALUES (11, 'an answer tapped before the reset is dropped',
    CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, 'rows=' || v_n);

  -- ── 12. and what was tapped after it is kept ──────────────
  -- From a tablet an hour behind: unshifted, the tap would look earlier than
  -- the reset.
  PERFORM pg_sleep(0.02);
  v_sent := clock_timestamp() - interval '1 hour';
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at)
    VALUES (v_tr, v_q3, '6', 6, false, v_sent, v_sent, v_sent)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at;
  SELECT count(*) INTO v_n FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q3;
  INSERT INTO _result VALUES (12, 'an answer tapped after the reset is stored',
    CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, 'rows=' || v_n);

  -- ── 18. first tapped before the reset, changed after it ───
  v_sent := clock_timestamp();
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at)
    VALUES (v_tr, v_q4, '1', 1, false, v_sent - interval '30 seconds', v_sent, v_sent)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at;
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q4;
  SELECT reset_at INTO v_reset FROM task_results WHERE id = v_tr;
  INSERT INTO _result VALUES (18, 'a first tap from before the reset is raised to the change after it',
    CASE WHEN r.id IS NOT NULL AND r.first_answered_at >= v_reset THEN 'PASS' ELSE 'FAIL' END,
    CASE WHEN r.id IS NULL THEN 'no row' ELSE 'first>=reset=' || (r.first_answered_at >= v_reset) END);

  -- ── 13. reopening the task clears the close time ──────────
  UPDATE task_results SET completion_status = NULL WHERE id = v_tr;
  SELECT count(*) INTO v_n FROM task_results WHERE id = v_tr AND closed_at IS NULL;
  INSERT INTO _result VALUES (13, 'closed_at is cleared when the status goes back to null',
    CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, '');

  -- ── 16. approved templates see the timing in their snapshot ──
  SELECT template_protocol_snapshot(v_tpl) #>> '{tasks,0,questions,1,answer_timing}' INTO v_txt;
  INSERT INTO _result VALUES (16, 'the protocol snapshot carries answer_timing',
    CASE WHEN v_txt = 'during' THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_txt, 'missing'));

  -- ── 19. the snapshot is not open to the public key ───────
  INSERT INTO _result VALUES (19, 'anon and authenticated cannot execute template_protocol_snapshot',
    CASE WHEN NOT has_function_privilege('anon', 'template_protocol_snapshot(uuid)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'template_protocol_snapshot(uuid)', 'EXECUTE')
         THEN 'PASS' ELSE 'FAIL' END, '');

  -- A clean slate for the anonymous checks.
  DELETE FROM task_question_answers WHERE task_result_id = v_tr;
END $checks$;

-- ── as an anonymous participant holding the join code ───────
SET LOCAL ROLE anon;

DO $anon$
DECLARE v_tr uuid; v_q1 uuid; v_code text; v_sent timestamptz;
BEGIN
  SELECT v::uuid INTO v_tr FROM _fx WHERE k = 'tr';
  SELECT v::uuid INTO v_q1 FROM _fx WHERE k = 'q1';
  SELECT v INTO v_code FROM _fx WHERE k = 'code';
  v_sent := clock_timestamp();

  -- ── 14. with the right code ───────────────────────────────
  PERFORM set_config('request.headers', json_build_object('x-join-code', v_code)::text, true);
  BEGIN
    INSERT INTO task_question_answers
        (task_result_id, question_id, answer_text, number_value, not_understood,
         first_answered_at, last_changed_at, received_at)
      VALUES (v_tr, v_q1, '3', 3, false, v_sent, v_sent, v_sent)
      ON CONFLICT (task_result_id, question_id) DO UPDATE SET
         answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
         last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at;
    INSERT INTO _result VALUES (14, 'a participant with the join code can write', 'PASS', '');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (14, 'a participant with the join code can write', 'FAIL', SQLERRM);
  END;

  -- ── 15. with a wrong one ──────────────────────────────────
  PERFORM set_config('request.headers', json_build_object('x-join-code', 'zz-not-a-code')::text, true);
  BEGIN
    INSERT INTO task_question_answers
        (task_result_id, question_id, answer_text, number_value, not_understood,
         first_answered_at, last_changed_at, received_at)
      VALUES (v_tr, v_q1, '8', 8, false, v_sent, v_sent, v_sent)
      ON CONFLICT (task_result_id, question_id) DO UPDATE SET
         answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
         last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at;
    INSERT INTO _result VALUES (15, 'a wrong join code is refused', 'FAIL', 'write succeeded');
  EXCEPTION
    WHEN insufficient_privilege THEN
      INSERT INTO _result VALUES (15, 'a wrong join code is refused', 'PASS', SQLERRM);
    WHEN OTHERS THEN
      INSERT INTO _result VALUES (15, 'a wrong join code is refused', 'FAIL', 'other error: ' || SQLERRM);
  END;
END $anon$;

RESET ROLE;

-- ── order from one device (checks 20 to 26) ─────────────────
-- A request the tablet gave up on can arrive after a newer one; the shifted
-- times cannot tell them apart, sender_order can. Everything here goes through
-- the real upsert as anon.
SET LOCAL ROLE anon;

DO $order$
DECLARE
  v_tr uuid; v_q5 uuid; v_s1 uuid := gen_random_uuid(); v_s2 uuid := gen_random_uuid();
  v_sent timestamptz; r record; r0 record;
BEGIN
  SELECT v::uuid INTO v_tr FROM _fx WHERE k = 'tr';
  SELECT v::uuid INTO v_q5 FROM _fx WHERE k = 'q5';
  INSERT INTO _fx VALUES ('s1', v_s1::text);
  -- check 15 left a wrong code in the header
  PERFORM set_config('request.headers',
    json_build_object('x-join-code', (SELECT v FROM _fx WHERE k = 'code'))::text, true);

  -- the first write: sender 1, order 100, value 1
  v_sent := clock_timestamp();
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at, sender_id, sender_order)
    VALUES (v_tr, v_q5, '1', 1, false, v_sent, v_sent, v_sent, v_s1, 100)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at,
       sender_id = EXCLUDED.sender_id, sender_order = EXCLUDED.sender_order;
  SELECT * INTO r0 FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q5;

  -- 20. a lower order from the same sender, arriving later
  PERFORM pg_sleep(0.02);
  v_sent := clock_timestamp();
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at, sender_id, sender_order)
    VALUES (v_tr, v_q5, '2', 2, false, v_sent, v_sent, v_sent, v_s1, 50)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at,
       sender_id = EXCLUDED.sender_id, sender_order = EXCLUDED.sender_order;
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q5;
  INSERT INTO _result VALUES (20, 'an older answer from the same sender does not replace a newer one',
    CASE WHEN r.number_value = 1 AND r.last_changed_at = r0.last_changed_at
          AND r.received_at = r0.received_at AND r.sender_order = 100
         THEN 'PASS' ELSE 'FAIL' END, 'value=' || r.number_value);

  -- 21. the same order sent again
  PERFORM pg_sleep(0.02);
  v_sent := clock_timestamp();
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at, sender_id, sender_order)
    VALUES (v_tr, v_q5, '1', 1, false, v_sent, v_sent, v_sent, v_s1, 100)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at,
       sender_id = EXCLUDED.sender_id, sender_order = EXCLUDED.sender_order;
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q5;
  INSERT INTO _result VALUES (21, 'a repeat of the same change keeps the first arrival',
    CASE WHEN r.received_at = r0.received_at THEN 'PASS' ELSE 'FAIL' END, '');

  -- 22. a higher order from the same sender
  PERFORM pg_sleep(0.02);
  v_sent := clock_timestamp();
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at, sender_id, sender_order)
    VALUES (v_tr, v_q5, '3', 3, false, v_sent, v_sent, v_sent, v_s1, 101)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at,
       sender_id = EXCLUDED.sender_id, sender_order = EXCLUDED.sender_order;
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q5;
  INSERT INTO _result VALUES (22, 'a higher order from the same sender is accepted',
    CASE WHEN r.number_value = 3 AND r.sender_order = 101 THEN 'PASS' ELSE 'FAIL' END,
    'value=' || r.number_value);

  -- 23. another sender, much lower order (a slow clock)
  PERFORM pg_sleep(0.02);
  v_sent := clock_timestamp();
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at, sender_id, sender_order)
    VALUES (v_tr, v_q5, '4', 4, false, v_sent, v_sent, v_sent, v_s2, 1)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at,
       sender_id = EXCLUDED.sender_id, sender_order = EXCLUDED.sender_order;
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q5;
  INSERT INTO _result VALUES (23, 'another sender is never compared, whatever its order',
    CASE WHEN r.number_value = 4 AND r.sender_id = v_s2 THEN 'PASS' ELSE 'FAIL' END,
    'value=' || r.number_value);

  -- 24. no sender_id over a row that has one
  PERFORM pg_sleep(0.02);
  v_sent := clock_timestamp();
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at, sender_id, sender_order)
    VALUES (v_tr, v_q5, '5', 5, false, v_sent, v_sent, v_sent, NULL, NULL)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       not_understood = EXCLUDED.not_understood,
       first_answered_at = EXCLUDED.first_answered_at,
       last_changed_at = EXCLUDED.last_changed_at, received_at = EXCLUDED.received_at,
       sender_id = EXCLUDED.sender_id, sender_order = EXCLUDED.sender_order;
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q5;
  INSERT INTO _result VALUES (24, 'a write with no sender is accepted over a row that has one',
    CASE WHEN r.number_value = 5 THEN 'PASS' ELSE 'FAIL' END, 'value=' || r.number_value);
END $order$;

-- ── 25. after a reset deleted the row, the same sender starts again ──
RESET ROLE;
DELETE FROM task_question_answers
 WHERE task_result_id = (SELECT v::uuid FROM _fx WHERE k = 'tr')
   AND question_id = (SELECT v::uuid FROM _fx WHERE k = 'q5');
SET LOCAL ROLE anon;

DO $order2$
DECLARE v_tr uuid; v_q5 uuid; v_s1 uuid; v_sent timestamptz; v_n int;
BEGIN
  SELECT v::uuid INTO v_tr FROM _fx WHERE k = 'tr';
  SELECT v::uuid INTO v_q5 FROM _fx WHERE k = 'q5';
  SELECT v::uuid INTO v_s1 FROM _fx WHERE k = 's1';
  v_sent := clock_timestamp();
  INSERT INTO task_question_answers
      (task_result_id, question_id, answer_text, number_value, not_understood,
       first_answered_at, last_changed_at, received_at, sender_id, sender_order)
    VALUES (v_tr, v_q5, '7', 7, false, v_sent, v_sent, v_sent, v_s1, 102)
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       number_value = EXCLUDED.number_value, received_at = EXCLUDED.received_at,
       sender_id = EXCLUDED.sender_id, sender_order = EXCLUDED.sender_order;
  SELECT count(*) INTO v_n FROM task_question_answers
   WHERE task_result_id = v_tr AND question_id = v_q5 AND number_value = 7;
  INSERT INTO _result VALUES (25, 'after the row was deleted the same sender inserts again',
    CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, 'rows=' || v_n);
END $order2$;

RESET ROLE;

-- ── 26. an evaluator's correction leaves both columns alone ──
DO $corr$
DECLARE v_tr uuid; v_q5 uuid; r0 record; r record;
BEGIN
  SELECT v::uuid INTO v_tr FROM _fx WHERE k = 'tr';
  SELECT v::uuid INTO v_q5 FROM _fx WHERE k = 'q5';
  SELECT * INTO r0 FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q5;
  INSERT INTO task_question_answers (task_result_id, question_id, answer_text, number_value, corrected_at)
    VALUES (v_tr, v_q5, '8', 8, clock_timestamp())
    ON CONFLICT (task_result_id, question_id) DO UPDATE SET
       answer_text = EXCLUDED.answer_text, number_value = EXCLUDED.number_value,
       corrected_at = EXCLUDED.corrected_at;
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q5;
  INSERT INTO _result VALUES (26, 'a correction leaves sender_id and sender_order as they were',
    CASE WHEN r.number_value = 8 AND r.sender_id = r0.sender_id AND r.sender_order = r0.sender_order
         THEN 'PASS' ELSE 'FAIL' END, '');
END $corr$;

-- ── 27 to 29. a field shown and left blank is not a draft ───
-- With no answer row it would count as nothing, and the next template edit would
-- delete or reword it. template_answer_counts is guarded by can_use_template,
-- which reads auth.uid(), so the caller has to be the template's owner.
DO $blank$
DECLARE
  v_tpl uuid; v_task2 uuid; v_tr uuid; v_sess uuid; v_owner uuid;
  v_listed uuid; v_both uuid; v_idle uuid; v_n bigint; v_rows int;
BEGIN
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'tpl';
  SELECT user_id INTO v_owner FROM templates WHERE id = v_tpl;
  SELECT id INTO v_sess FROM test_sessions WHERE template_id = v_tpl LIMIT 1;

  INSERT INTO template_tasks (template_id, name, sort_order)
    VALUES (v_tpl, 'ZZ blank task', 1) RETURNING id INTO v_task2;
  INSERT INTO task_questions (task_id, question_text, question_type, answer_timing, sort_order)
    VALUES (v_task2, 'Listed, no answer', 'number', 'during', 0) RETURNING id INTO v_listed;
  INSERT INTO task_questions (task_id, question_text, question_type, answer_timing, sort_order)
    VALUES (v_task2, 'Listed and answered', 'number', 'during', 1) RETURNING id INTO v_both;
  INSERT INTO task_questions (task_id, question_text, question_type, answer_timing, sort_order)
    VALUES (v_task2, 'Neither', 'number', 'during', 2) RETURNING id INTO v_idle;

  INSERT INTO task_results (session_id, task_id, during_question_ids)
    VALUES (v_sess, v_task2, ARRAY[v_listed, v_both]) RETURNING id INTO v_tr;
  INSERT INTO task_question_answers (task_result_id, question_id, answer_text, number_value)
    VALUES (v_tr, v_both, '2', 2);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::text)::text, true);

  SELECT n INTO v_n FROM template_answer_counts(v_tpl) WHERE ref_id = v_listed;
  INSERT INTO _result VALUES (27, 'a field listed without an answer is counted',
    CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, 'n=' || COALESCE(v_n::text, 'null'));

  SELECT n INTO v_n FROM template_answer_counts(v_tpl) WHERE ref_id = v_both;
  INSERT INTO _result VALUES (28, 'a field both listed and answered counts once',
    CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, 'n=' || COALESCE(v_n::text, 'null'));

  SELECT count(*) INTO v_rows FROM template_answer_counts(v_tpl) WHERE ref_id = v_idle;
  INSERT INTO _result VALUES (29, 'a field neither listed nor answered is not returned',
    CASE WHEN v_rows = 0 THEN 'PASS' ELSE 'FAIL' END, 'rows=' || v_rows);

  INSERT INTO _result VALUES (30, 'anon cannot execute template_answer_counts',
    CASE WHEN NOT has_function_privilege('anon', 'template_answer_counts(uuid)', 'EXECUTE')
          AND has_function_privilege('authenticated', 'template_answer_counts(uuid)', 'EXECUTE')
         THEN 'PASS' ELSE 'FAIL' END, '');
END $blank$;

DO $after$
DECLARE v_tr uuid; v_q1 uuid; r record;
BEGIN
  SELECT v::uuid INTO v_tr FROM _fx WHERE k = 'tr';
  SELECT v::uuid INTO v_q1 FROM _fx WHERE k = 'q1';
  SELECT * INTO r FROM task_question_answers WHERE task_result_id = v_tr AND question_id = v_q1;
  -- 14 and 15 each recorded what the database said; confirm the stored value
  -- agrees: the right code's write is there and the wrong code's is not.
  UPDATE _result SET outcome = 'FAIL', detail = 'stored value=' || COALESCE(r.number_value::text, 'none')
   WHERE seq = 14 AND outcome = 'PASS' AND r.number_value IS DISTINCT FROM 3;
  UPDATE _result SET outcome = 'FAIL', detail = 'stored value=' || r.number_value
   WHERE seq = 15 AND outcome = 'PASS' AND r.number_value = 8;
END $after$;

DO $clean$
DECLARE v_tpl uuid; v_p uuid;
BEGIN
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'tpl';
  SELECT v::uuid INTO v_p FROM _fx WHERE k = 'p';
  DELETE FROM test_sessions WHERE template_id = v_tpl;
  DELETE FROM templates WHERE id = v_tpl;
  DELETE FROM participants WHERE id = v_p;
END $clean$;

SELECT seq, check_name, outcome, left(detail, 90) AS detail FROM _result ORDER BY seq;

COMMIT;
