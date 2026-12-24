-- ============================================================
-- Verification for migration 075 (the instructor's approval cannot be gone around)
-- ============================================================
-- Paste into the Supabase SQL editor and run. Scratch organizations, templates,
-- participants and sessions; PASS/FAIL table; everything it made is deleted.
--
--   A  owns the class, whose templates need approval
--   B  a student of the class, who also owns an organization of their own
--
-- Checks 1 to 8 and 19 to 24 are what B or a participant must not be able to do,
-- and the others what has to go on working. Without 075, checks 1 to 3, 5 to 8
-- and 19 to 24 fail.
-- Role changes happen at the top level: PL/pgSQL is not a reliable place for them.

BEGIN;

CREATE TEMP TABLE _result(seq int, check_name text, outcome text, detail text) ON COMMIT DROP;
CREATE TEMP TABLE _fx(k text PRIMARY KEY, v uuid) ON COMMIT DROP;
GRANT ALL ON _result, _fx TO anon, authenticated;

CREATE FUNCTION pg_temp.fx(name text) RETURNS uuid LANGUAGE sql AS 'SELECT v FROM _fx WHERE k = name';
CREATE FUNCTION pg_temp.act_as(who text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.headers', '{}', true),
         set_config('request.jwt.claims', json_build_object('sub', pg_temp.fx(who), 'role', 'authenticated')::text, true);
  SELECT NULL::void;
$$;
CREATE FUNCTION pg_temp.check_that(seq int, name text, ok boolean, detail text) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO _result VALUES (seq, name, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, detail) $$;

DO $fx$
DECLARE v_a uuid; v_b uuid; v_class uuid; v_own uuid; v_t uuid; v_p uuid; v_s uuid;
BEGIN
  SELECT id INTO v_a FROM auth.users ORDER BY created_at, id LIMIT 1;
  SELECT id INTO v_b FROM auth.users WHERE id <> v_a ORDER BY created_at, id LIMIT 1;
  IF v_b IS NULL THEN
    RAISE EXCEPTION 'this check needs two accounts';
  END IF;
  INSERT INTO organizations (name, created_by, default_review_mode) VALUES ('ZZ gate class', v_a, 'required') RETURNING id INTO v_class;
  INSERT INTO organizations (name, created_by, default_review_mode) VALUES ('ZZ gate own', v_b, 'required') RETURNING id INTO v_own;
  INSERT INTO organization_members (org_id, user_id, role) VALUES
    (v_class, v_a, 'owner'), (v_class, v_b, 'student'), (v_own, v_b, 'owner');
  INSERT INTO templates (name, user_id, org_id, review_mode) VALUES ('ZZ gate study', v_b, v_class, 'required') RETURNING id INTO v_t;
  INSERT INTO participants (name, user_id) VALUES ('ZZ gate participant', v_b) RETURNING id INTO v_p;
  INSERT INTO test_sessions (template_id, participant_id, user_id, evaluator_name, status, join_code)
    VALUES (v_t, v_p, v_b, 'ZZ', 'in_progress', 'zzgate' || substr(md5(random()::text), 1, 8)) RETURNING id INTO v_s;
  INSERT INTO _fx VALUES ('A', v_a), ('B', v_b), ('class', v_class), ('own', v_own), ('study', v_t), ('p', v_p), ('s', v_s);
END $fx$;

SET LOCAL ROLE authenticated;

DO $student$
DECLARE v_id uuid; r record; n int;
BEGIN
  PERFORM pg_temp.act_as('B');
  SELECT is_pilot INTO r FROM test_sessions WHERE id = pg_temp.fx('s');
  PERFORM pg_temp.check_that(9, 'a session before approval is a pilot', r.is_pilot, '');

  BEGIN
    UPDATE test_sessions SET is_pilot = false WHERE id = pg_temp.fx('s');
    PERFORM pg_temp.check_that(1, 'the student cannot take the pilot mark off', false, 'changed');
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM pg_temp.check_that(1, 'the student cannot take the pilot mark off', SQLERRM = 'a pilot session stays a pilot', SQLERRM);
  END;

  INSERT INTO templates (name, user_id, org_id, review_mode, review_status, reviewed_by, reviewed_at)
    VALUES ('ZZ gate born approved', pg_temp.fx('B'), pg_temp.fx('class'), 'required', 'approved', pg_temp.fx('A'), now())
    RETURNING id INTO v_id;
  SELECT review_mode, review_status, reviewed_by INTO r FROM templates WHERE id = v_id;
  PERFORM pg_temp.check_that(2, 'a template is not created approved',
    r.review_mode = 'required' AND r.review_status = 'draft' AND r.reviewed_by IS NULL, r::text);

  INSERT INTO templates (name, user_id, org_id, review_mode)
    VALUES ('ZZ gate born open', pg_temp.fx('B'), pg_temp.fx('class'), 'off') RETURNING id INTO v_id;
  SELECT review_mode INTO r FROM templates WHERE id = v_id;
  PERFORM pg_temp.check_that(3, 'a template in the class starts under its review', r.review_mode = 'required', r.review_mode);

  BEGIN
    UPDATE templates SET review_status = 'approved' WHERE id = pg_temp.fx('study');
    PERFORM pg_temp.check_that(4, 'a student cannot approve by an update', false, 'changed');
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM pg_temp.check_that(4, 'a student cannot approve by an update', true, SQLERRM);
  END;

  -- Approved by B in B's own organization, and then moved to the class.
  INSERT INTO templates (name, user_id) VALUES ('ZZ gate carried', pg_temp.fx('B')) RETURNING id INTO v_id;
  INSERT INTO _fx VALUES ('carried', v_id);
  SELECT review_mode, review_status INTO r FROM templates WHERE id = v_id;
  PERFORM pg_temp.check_that(10, 'a template outside organizations needs no approval', r.review_mode = 'off' AND r.review_status = 'draft', r::text);
  PERFORM set_template_org(v_id, pg_temp.fx('own'));
  PERFORM request_template_review(v_id);
  PERFORM review_template(v_id, 'approved', 'fine');
  SELECT review_status INTO r FROM templates WHERE id = v_id;
  PERFORM pg_temp.check_that(11, 'an owner approves in their own organization', r.review_status = 'approved', r.review_status);
  PERFORM set_template_org(v_id, pg_temp.fx('own'));
  SELECT review_status INTO r FROM templates WHERE id = v_id;
  PERFORM pg_temp.check_that(12, 'sharing again with the same organization keeps its approval', r.review_status = 'approved', r.review_status);
  PERFORM set_template_org(v_id, pg_temp.fx('class'));
  SELECT review_mode, review_status, reviewed_by, review_note INTO r FROM templates WHERE id = v_id;
  PERFORM pg_temp.check_that(5, 'an approval does not follow the template to the class',
    r.review_mode = 'required' AND r.review_status = 'draft' AND r.reviewed_by IS NULL AND r.review_note IS NULL, r::text);
  SELECT count(*) INTO n FROM template_review_events WHERE template_id = v_id AND event = 'returned_to_draft';
  PERFORM pg_temp.check_that(6, 'the history says that it went back to draft', n = 1, 'events=' || n);
  PERFORM pg_temp.check_that(7, 'and recruiting waits', NOT template_recruiting_allowed(v_id), '');

  UPDATE test_sessions SET status = 'completed', is_pilot = is_pilot WHERE id = pg_temp.fx('s');
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM pg_temp.check_that(13, 'a pilot session goes on being edited', n = 1, 'rows=' || n);
  UPDATE test_sessions SET status = 'in_progress' WHERE id = pg_temp.fx('s');
END $student$;

DO $owner$
DECLARE r record; v_s uuid;
BEGIN
  PERFORM pg_temp.act_as('B');
  PERFORM request_template_review(pg_temp.fx('study'));
  PERFORM pg_temp.act_as('A');
  PERFORM review_template(pg_temp.fx('study'), 'approved', NULL);
  SELECT review_status INTO r FROM templates WHERE id = pg_temp.fx('study');
  PERFORM pg_temp.check_that(14, 'the instructor approves as before', r.review_status = 'approved', r.review_status);
  PERFORM pg_temp.act_as('B');
  INSERT INTO test_sessions (template_id, participant_id, user_id, evaluator_name, status)
    VALUES (pg_temp.fx('study'), pg_temp.fx('p'), pg_temp.fx('B'), 'ZZ', 'planned') RETURNING id INTO v_s;
  SELECT is_pilot INTO r FROM test_sessions WHERE id = v_s;
  PERFORM pg_temp.check_that(15, 'a session after approval counts', NOT r.is_pilot, '');
  UPDATE test_sessions SET is_pilot = true WHERE id = v_s;
  SELECT is_pilot INTO r FROM test_sessions WHERE id = v_s;
  PERFORM pg_temp.check_that(16, 'a session can be made a pilot', r.is_pilot, '');
END $owner$;

-- A template whose review the instructor asked for where the class does not, and
-- an approved protocol, whose parts B tries to take away.
DO $reshare$
DECLARE r record; v_easy uuid; v_t uuid; v_task uuid; v_q uuid; v_own uuid; v_own_task uuid; v_pilot uuid; v_real uuid; v_tr uuid; n int;
BEGIN
  PERFORM pg_temp.act_as('A');
  UPDATE organizations SET default_review_mode = 'off' WHERE id = pg_temp.fx('class');
  PERFORM pg_temp.act_as('B');
  INSERT INTO templates (name, user_id) VALUES ('ZZ gate asked', pg_temp.fx('B')) RETURNING id INTO v_t;
  PERFORM set_template_org(v_t, pg_temp.fx('class'));
  SELECT review_mode INTO r FROM templates WHERE id = v_t;
  PERFORM pg_temp.check_that(25, 'a new share takes the default of the organization', r.review_mode = 'off', r.review_mode);
  PERFORM pg_temp.act_as('A');
  PERFORM set_template_review_mode(v_t, 'required');
  PERFORM pg_temp.act_as('B');
  PERFORM set_template_org(v_t, pg_temp.fx('class'));
  SELECT review_mode INTO r FROM templates WHERE id = v_t;
  PERFORM pg_temp.check_that(19, 'sharing again does not lift the review', r.review_mode = 'required', r.review_mode);
  PERFORM set_template_org(v_t, NULL);
  PERFORM set_template_org(v_t, pg_temp.fx('class'));
  SELECT review_mode INTO r FROM templates WHERE id = v_t;
  PERFORM pg_temp.check_that(20, 'nor does taking it out and back', r.review_mode = 'required', r.review_mode);

  -- Asked for again, so that what follows says the same without 075.
  PERFORM pg_temp.act_as('A');
  PERFORM set_template_review_mode(v_t, 'required');
  PERFORM pg_temp.act_as('B');

  INSERT INTO template_tasks (template_id, name, sort_order) VALUES (v_t, 'ZZ task', 0) RETURNING id INTO v_task;
  INSERT INTO task_questions (task_id, question_text, question_type, sort_order) VALUES (v_task, 'ZZ question', 'open', 0) RETURNING id INTO v_q;
  INSERT INTO test_sessions (template_id, participant_id, user_id, evaluator_name, status)
    VALUES (v_t, pg_temp.fx('p'), pg_temp.fx('B'), 'ZZ', 'planned') RETURNING id INTO v_pilot;
  INSERT INTO task_results (session_id, task_id, sort_order) VALUES (v_pilot, v_task, 0) RETURNING id INTO v_tr;
  INSERT INTO templates (name, user_id) VALUES ('ZZ gate scratch', pg_temp.fx('B')) RETURNING id INTO v_own;
  INSERT INTO _fx VALUES ('scratch', v_own);
  INSERT INTO template_tasks (template_id, name, sort_order) VALUES (v_own, 'ZZ other task', 0) RETURNING id INTO v_own_task;

  PERFORM request_template_review(v_t);
  PERFORM pg_temp.act_as('A');
  PERFORM review_template(v_t, 'approved', NULL);
  PERFORM pg_temp.act_as('B');
  UPDATE task_questions SET task_id = v_own_task WHERE id = v_q;
  SELECT review_status INTO r FROM templates WHERE id = v_t;
  PERFORM pg_temp.check_that(21, 'a question taken away withdraws the approval', r.review_status = 'draft', r.review_status);
  IF r.review_status = 'draft' THEN PERFORM request_template_review(v_t); END IF;
  PERFORM pg_temp.act_as('A');
  PERFORM review_template(v_t, 'approved', NULL);
  PERFORM pg_temp.act_as('B');
  INSERT INTO test_sessions (template_id, participant_id, user_id, evaluator_name, status)
    VALUES (v_t, pg_temp.fx('p'), pg_temp.fx('B'), 'ZZ', 'planned') RETURNING id INTO v_real;
  BEGIN
    UPDATE task_results SET session_id = v_real WHERE id = v_tr;
    PERFORM pg_temp.check_that(23, 'a result of a pilot stays in the pilot', false, 'moved');
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM pg_temp.check_that(23, 'a result of a pilot stays in the pilot', true, SQLERRM);
  END;
  INSERT INTO sus_answers (session_id, question_number, score) VALUES (v_pilot, 1, 3);
  BEGIN
    UPDATE sus_answers SET session_id = v_real WHERE session_id = v_pilot;
    PERFORM pg_temp.check_that(24, 'and so does an answer', false, 'moved');
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM pg_temp.check_that(24, 'and so does an answer', true, SQLERRM);
  END;
  INSERT INTO sus_answers (session_id, question_number, score) VALUES (v_pilot, 1, 4)
    ON CONFLICT (session_id, question_number) DO UPDATE SET session_id = EXCLUDED.session_id, score = EXCLUDED.score;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM pg_temp.check_that(26, 'an answer sent again is still saved', n = 1, 'rows=' || n);
  UPDATE template_tasks SET template_id = v_own WHERE id = v_task;
  SELECT review_status INTO r FROM templates WHERE id = v_t;
  PERFORM pg_temp.check_that(22, 'a task taken away withdraws the approval', r.review_status = 'draft', r.review_status);
END $reshare$;

RESET ROLE;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true),
       set_config('request.headers', json_build_object('x-join-code', (SELECT join_code FROM test_sessions WHERE id = pg_temp.fx('s')))::text, true);
SET LOCAL ROLE anon;

DO $participant$
DECLARE n int := 0;
BEGIN
  BEGIN
    UPDATE test_sessions SET is_pilot = false WHERE id = pg_temp.fx('s');
    GET DIAGNOSTICS n = ROW_COUNT;
    PERFORM pg_temp.check_that(17, 'the participant cannot take the mark off', n = 0, 'rows=' || n);
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM pg_temp.check_that(17, 'the participant cannot take the mark off', true, SQLERRM);
  END;
END $participant$;

RESET ROLE;

DO $repair$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM test_sessions WHERE id = pg_temp.fx('s') AND is_pilot;
  PERFORM pg_temp.check_that(8, 'after all of this the first session is still a pilot', n = 1, '');
  UPDATE test_sessions SET is_pilot = false WHERE id = pg_temp.fx('s');
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM pg_temp.check_that(18, 'the SQL editor can still correct a mark', n = 1, 'rows=' || n);

  DELETE FROM test_sessions WHERE template_id IN (SELECT id FROM templates WHERE org_id IN (pg_temp.fx('class'), pg_temp.fx('own')));
  DELETE FROM participants WHERE id = pg_temp.fx('p');
  DELETE FROM templates WHERE org_id IN (pg_temp.fx('class'), pg_temp.fx('own')) OR id IN (pg_temp.fx('carried'), pg_temp.fx('scratch'));
  DELETE FROM organizations WHERE id IN (pg_temp.fx('class'), pg_temp.fx('own'));
END $repair$;

SELECT seq, check_name, outcome, left(detail, 90) AS detail FROM _result ORDER BY seq;

COMMIT;
