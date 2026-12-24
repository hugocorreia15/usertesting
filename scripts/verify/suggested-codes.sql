-- ============================================================
-- Verification for migration 074 (a suggested code says so)
-- ============================================================
-- Paste into the SQL editor of a test database and run. A scratch study with
-- one coded answer; PASS/FAIL table; everything it made is deleted.
--
-- Against a database without 074 it stops at the first insert that names the
-- column, which is what the page would meet too.

BEGIN;

CREATE TEMP TABLE _result(seq int, check_name text, outcome text, detail text) ON COMMIT DROP;
GRANT ALL ON _result TO authenticated;

DO $v$
DECLARE
  v_a uuid; v_b uuid; v_tpl uuid; v_q uuid; v_p uuid; v_s uuid; v_ans uuid;
  v_c uuid[] := '{}'; v_id uuid; n int; got text;
BEGIN
  SELECT id INTO v_a FROM auth.users ORDER BY created_at LIMIT 1;
  SELECT id INTO v_b FROM auth.users WHERE id <> v_a ORDER BY created_at LIMIT 1;
  IF v_b IS NULL THEN
    INSERT INTO _result VALUES (0, 'setup', 'SKIP', 'needs two accounts');
    RETURN;
  END IF;
  INSERT INTO templates (name, user_id) VALUES ('ZZ coded', v_a) RETURNING id INTO v_tpl;
  INSERT INTO template_questions (template_id, question_text, sort_order) VALUES (v_tpl, 'ZZ?', 0) RETURNING id INTO v_q;
  INSERT INTO participants (name, user_id) VALUES ('ZZ participant', v_a) RETURNING id INTO v_p;
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
    VALUES (v_tpl, v_p, 'ZZ evaluator', v_a, 'completed') RETURNING id INTO v_s;
  INSERT INTO interview_answers (session_id, question_id, answer_text) VALUES (v_s, v_q, 'ZZ answer') RETURNING id INTO v_ans;
  FOR n IN 1..4 LOOP
    INSERT INTO template_codes (template_id, code) VALUES (v_tpl, 'ZZ' || n) RETURNING id INTO v_id;
    v_c := v_c || v_id;
  END LOOP;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  INSERT INTO answer_codes (code_id, interview_answer_id) VALUES (v_c[1], v_ans) RETURNING suggested_by INTO got;
  INSERT INTO _result VALUES (1, 'a code applied by hand has no model', CASE WHEN got IS NULL THEN 'PASS' ELSE 'FAIL' END, got);

  INSERT INTO answer_codes (code_id, interview_answer_id, suggested_by) VALUES (v_c[2], v_ans, 'some-model:8b')
    RETURNING id, suggested_by INTO v_id, got;
  INSERT INTO _result VALUES (2, 'an accepted proposal keeps the model', CASE WHEN got = 'some-model:8b' THEN 'PASS' ELSE 'FAIL' END, got);

  BEGIN
    INSERT INTO answer_codes (code_id, interview_answer_id, suggested_by) VALUES (v_c[3], v_ans, '');
    INSERT INTO _result VALUES (3, 'an empty name is refused', 'FAIL', 'stored');
  EXCEPTION WHEN check_violation THEN INSERT INTO _result VALUES (3, 'an empty name is refused', 'PASS', ''); END;

  BEGIN
    INSERT INTO answer_codes (code_id, interview_answer_id, suggested_by) VALUES (v_c[4], v_ans, repeat('x', 101));
    INSERT INTO _result VALUES (4, 'a name over 100 characters is refused', 'FAIL', 'stored');
  EXCEPTION WHEN check_violation THEN INSERT INTO _result VALUES (4, 'a name over 100 characters is refused', 'PASS', ''); END;

  RESET ROLE;
  -- As the database owner, so that the trigger is what refuses, not a policy.
  BEGIN
    UPDATE answer_codes SET suggested_by = NULL WHERE id = v_id;
    INSERT INTO _result VALUES (5, 'the mark cannot be taken off', 'FAIL', 'changed');
  EXCEPTION WHEN check_violation THEN INSERT INTO _result VALUES (5, 'the mark cannot be taken off', 'PASS', ''); END;
  BEGIN
    UPDATE answer_codes SET suggested_by = 'some-model:8b' WHERE code_id = v_c[1];
    INSERT INTO _result VALUES (6, 'the mark cannot be added later', 'FAIL', 'changed');
  EXCEPTION WHEN check_violation THEN INSERT INTO _result VALUES (6, 'the mark cannot be added later', 'PASS', ''); END;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM answer_codes WHERE interview_answer_id = v_ans;
  INSERT INTO _result VALUES (7, 'an outsider still reads no codes', CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END, 'read=' || n);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  DELETE FROM answer_codes WHERE id = v_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO _result VALUES (8, 'an accepted code can be removed', CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'removed=' || n);
  RESET ROLE;

  DELETE FROM test_sessions WHERE id = v_s;
  DELETE FROM participants WHERE id = v_p;
  DELETE FROM templates WHERE id = v_tpl;
END $v$;

SELECT seq, check_name, outcome, left(detail, 90) AS detail FROM _result ORDER BY seq;

COMMIT;
