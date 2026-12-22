-- ============================================================
-- Verification for migration 068 (instructor review of a session)
-- ============================================================
-- Paste the whole file into the Supabase SQL editor and run it. It creates its
-- own scratch organization, templates, participant and sessions, asserts under
-- the `authenticated` role (row-level security does not apply to the editor's
-- superuser), prints PASS/FAIL, and deletes everything it made.
--
-- A refusal passes only with the exact message the function raises (or, for a
-- direct write, the code 42501), so a missing function or a typo in this file
-- cannot score as a refusal. Against a database without 068 it stops at the
-- first statement after BEGIN, before anything is made.
--
-- Roles, played by the four oldest accounts:
--   A  a student assigned to the template, who moderated the session
--   B  an organization member who is on no list
--   C  the instructor (organization owner)
--   D  an account outside the organization. In a second scratch organization D
--      is a student who is on one team list at a time, one template for each.
--      The checks that need D are skipped with three accounts.

BEGIN;

-- Stops here on a database without the migration.
SELECT 'post_session_review(uuid,text,text,uuid,numeric)'::regprocedure;

CREATE TEMP TABLE _result(seq int, check_name text, outcome text, detail text)
  ON COMMIT DROP;
CREATE TEMP TABLE _fx(k text PRIMARY KEY, v uuid) ON COMMIT DROP;
GRANT ALL ON _result TO authenticated;
GRANT ALL ON _fx     TO authenticated;

-- Runs one statement and reports how it was refused; both are null if it ran.
CREATE OR REPLACE FUNCTION pg_temp.refusal(stmt text, OUT code text, OUT msg text)
  LANGUAGE plpgsql AS $try$
BEGIN
  EXECUTE stmt;
EXCEPTION WHEN OTHERS THEN
  code := SQLSTATE;
  msg := SQLERRM;
END $try$;

DO $fx$
DECLARE
  v_a uuid; v_b uuid; v_c uuid; v_d uuid;
  v_org uuid; v_tpl uuid; v_tpl_two uuid; v_tpl_out uuid; v_part uuid;
  v_k_one uuid; v_k_two uuid;
  v_done uuid; v_live uuid; v_pilot uuid; v_other uuid; v_out uuid;
  ids uuid[];
BEGIN
  SELECT array_agg(id ORDER BY created_at, id) INTO ids
    FROM (SELECT id, created_at FROM auth.users ORDER BY created_at, id LIMIT 4) u;
  v_a := ids[1]; v_b := ids[2]; v_c := ids[3]; v_d := ids[4];

  IF v_c IS NULL THEN
    INSERT INTO _result VALUES (0, 'setup', 'SKIP',
      'needs three accounts; found ' || (SELECT count(*) FROM auth.users)::text);
    RETURN;
  END IF;

  INSERT INTO organizations (name, created_by) VALUES ('ZZ review scratch', v_c)
    RETURNING id INTO v_org;
  INSERT INTO organization_members (org_id, user_id, role) VALUES
    (v_org, v_c, 'owner'), (v_org, v_a, 'student'), (v_org, v_b, 'member');

  INSERT INTO templates (name, user_id, org_id)
    VALUES ('ZZ review scratch template', v_a, v_org) RETURNING id INTO v_tpl;
  INSERT INTO templates (name, user_id, org_id)
    VALUES ('ZZ review scratch second template', v_a, v_org) RETURNING id INTO v_tpl_two;
  INSERT INTO templates (name, user_id)
    VALUES ('ZZ review scratch personal template', v_a) RETURNING id INTO v_tpl_out;
  INSERT INTO template_members (template_id, user_id) VALUES (v_tpl, v_a);

  INSERT INTO template_tasks (template_id, name, sort_order)
    VALUES (v_tpl, 'ZZ buy a day ticket', 0) RETURNING id INTO v_k_one;
  INSERT INTO template_tasks (template_id, name, sort_order)
    VALUES (v_tpl, 'ZZ find the last bus', 1) RETURNING id INTO v_k_two;

  INSERT INTO participants (name, user_id) VALUES ('ZZ review participant', v_a)
    RETURNING id INTO v_part;

  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
    VALUES (v_tpl, v_part, 'ZZ', v_a, 'completed') RETURNING id INTO v_done;
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
    VALUES (v_tpl, v_part, 'ZZ', v_a, 'in_progress') RETURNING id INTO v_live;
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status, is_pilot)
    VALUES (v_tpl, v_part, 'ZZ', v_a, 'completed', true) RETURNING id INTO v_pilot;
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
    VALUES (v_tpl_two, v_part, 'ZZ', v_a, 'completed') RETURNING id INTO v_other;
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
    VALUES (v_tpl_out, v_part, 'ZZ', v_a, 'completed') RETURNING id INTO v_out;

  INSERT INTO task_results (session_id, task_id) VALUES (v_done, v_k_one), (v_other, v_k_two);

  INSERT INTO _fx VALUES ('other', v_other), ('A', v_a), ('B', v_b), ('C', v_c), ('D', v_d),
    ('org', v_org), ('tpl', v_tpl), ('tpl_two', v_tpl_two), ('tpl_out', v_tpl_out),
    ('part', v_part), ('k_one', v_k_one), ('k_two', v_k_two), ('done', v_done),
    ('live', v_live), ('pilot', v_pilot), ('out', v_out);
END $fx$;

-- A second organization, so that D stays an outsider to the first. Each of its
-- templates puts D on the team in exactly one way; A moderates every session.
DO $fx_paths$
DECLARE
  v_a uuid; v_c uuid; v_d uuid; v_part uuid;
  v_org uuid; v_group uuid; v_assigned uuid; v_grouped uuid; v_made uuid; v_sid uuid;
BEGIN
  SELECT v INTO v_c FROM _fx WHERE k = 'C';
  IF v_c IS NULL THEN RETURN; END IF;
  SELECT v INTO v_d FROM _fx WHERE k = 'D';
  IF v_d IS NULL THEN RETURN; END IF;
  SELECT v INTO v_a FROM _fx WHERE k = 'A';
  SELECT v INTO v_part FROM _fx WHERE k = 'part';

  INSERT INTO organizations (name, created_by) VALUES ('ZZ review scratch paths', v_c)
    RETURNING id INTO v_org;
  INSERT INTO organization_members (org_id, user_id, role) VALUES
    (v_org, v_c, 'owner'), (v_org, v_d, 'student');
  INSERT INTO org_groups (org_id, name) VALUES (v_org, 'ZZ review scratch group')
    RETURNING id INTO v_group;
  INSERT INTO org_group_members (group_id, user_id) VALUES (v_group, v_d);

  INSERT INTO templates (name, user_id, org_id)
    VALUES ('ZZ review scratch assigned', v_c, v_org) RETURNING id INTO v_assigned;
  INSERT INTO template_members (template_id, user_id) VALUES (v_assigned, v_d);
  INSERT INTO templates (name, user_id, org_id, org_group_id)
    VALUES ('ZZ review scratch grouped', v_c, v_org, v_group) RETURNING id INTO v_grouped;
  INSERT INTO templates (name, user_id, org_id)
    VALUES ('ZZ review scratch made', v_d, v_org) RETURNING id INTO v_made;
  INSERT INTO _fx VALUES ('org_paths', v_org), ('tpl_assigned', v_assigned),
    ('tpl_grouped', v_grouped), ('tpl_made', v_made);

  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
    VALUES (v_assigned, v_part, 'ZZ', v_a, 'completed') RETURNING id INTO v_sid;
  INSERT INTO _fx VALUES ('s_assigned', v_sid);
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
    VALUES (v_grouped, v_part, 'ZZ', v_a, 'completed') RETURNING id INTO v_sid;
  INSERT INTO _fx VALUES ('s_grouped', v_sid);
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
    VALUES (v_made, v_part, 'ZZ', v_a, 'completed') RETURNING id INTO v_sid;
  INSERT INTO _fx VALUES ('s_made', v_sid);
END $fx_paths$;

SET LOCAL ROLE authenticated;

DO $rls$
DECLARE
  v_a uuid; v_b uuid; v_c uuid; v_d uuid;
  v_done uuid; v_live uuid; v_pilot uuid; v_out uuid; v_k_one uuid; v_k_two uuid;
  v_first uuid; v_reply uuid; v_new uuid;
  r record; e record; e_two record; e_three record; e_four record;
  n int; n_two int; total int;
  long text := 'The participant looked for the menu first, not the button.';
BEGIN
  SELECT v INTO v_c FROM _fx WHERE k = 'C';
  IF v_c IS NULL THEN RETURN; END IF;
  SELECT v INTO v_a FROM _fx WHERE k = 'A';
  SELECT v INTO v_b FROM _fx WHERE k = 'B';
  SELECT v INTO v_d FROM _fx WHERE k = 'D';
  SELECT v INTO v_done FROM _fx WHERE k = 'done';
  SELECT v INTO v_live FROM _fx WHERE k = 'live';
  SELECT v INTO v_pilot FROM _fx WHERE k = 'pilot';
  SELECT v INTO v_out FROM _fx WHERE k = 'out';
  SELECT v INTO v_k_one FROM _fx WHERE k = 'k_one';
  SELECT v INTO v_k_two FROM _fx WHERE k = 'k_two';

  -- ── before anything is written ────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  e := pg_temp.refusal(format('SELECT post_session_review(%L, %L)', v_done, 'Could you look at this one?'));
  INSERT INTO _result VALUES (1, 'the team cannot post before reflecting',
    CASE WHEN e.msg = 'submit your reflection on this session before writing here'
      THEN 'PASS' ELSE 'FAIL' END, COALESCE(e.msg, 'it was not refused'));

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  e := pg_temp.refusal(format('SELECT post_session_review(%L, %L)', v_live, 'Too early'));
  INSERT INTO _result VALUES (2, 'a session in progress cannot be reviewed',
    CASE WHEN e.msg = 'a session can be reviewed once it is completed'
      THEN 'PASS' ELSE 'FAIL' END, COALESCE(e.msg, 'it was not refused'));

  -- ── the instructor comments ───────────────────────────────
  v_first := post_session_review(v_done, 'You named the button before the participant found it.',
    NULL, v_k_one, 65.0);
  SELECT count(*) INTO n FROM session_review_messages WHERE session_id = v_done;
  SELECT * INTO r FROM session_review_messages WHERE id = v_first;
  INSERT INTO _result VALUES (3, 'the instructor comments on a task at a time',
    CASE WHEN n = 1 AND r.author_role = 'instructor' AND r.author_id = v_c
          AND r.task_id = v_k_one AND r.timer_seconds = 65.0 THEN 'PASS' ELSE 'FAIL' END,
    'rows=' || n || ' role=' || COALESCE(r.author_role, '-') || ' at=' || COALESCE(r.timer_seconds::text, '-'));

  -- ── the team reads only after reflecting ──────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  SELECT count(*) INTO n FROM session_review_messages WHERE session_id = v_done;
  n_two := session_review_count(v_done);
  INSERT INTO _result VALUES (4, 'before reflecting the team sees the count and no text',
    CASE WHEN n = 0 AND n_two = 1 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n || ' count=' || n_two);

  INSERT INTO session_reflections (session_id, user_id, surprised, protocol_change, may_have_led)
    VALUES (v_done, v_a, long, long, long);
  PERFORM submit_session_reflection(v_done);
  SELECT count(*) INTO n FROM session_review_messages WHERE session_id = v_done;
  INSERT INTO _result VALUES (5, 'after submitting a reflection the team reads it',
    CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);

  v_reply := post_session_review(v_done, 'We will wait longer next time.');
  SELECT * INTO r FROM session_review_messages WHERE id = v_reply;
  INSERT INTO _result VALUES (6, 'a reply is stamped as the team, as yourself',
    CASE WHEN r.author_role = 'team' AND r.author_id = v_a THEN 'PASS' ELSE 'FAIL' END,
    'role=' || COALESCE(r.author_role, '-'));

  e := pg_temp.refusal(format('SELECT post_session_review(%L, %L, %L)', v_done, 'All good', 'fine'));
  INSERT INTO _result VALUES (7, 'the team cannot give a decision',
    CASE WHEN e.msg = 'only the instructor can give a decision' THEN 'PASS' ELSE 'FAIL' END,
    COALESCE(e.msg, 'it was not refused'));

  -- ── nothing is written around the function ────────────────
  e := pg_temp.refusal(format(
    'INSERT INTO session_review_messages (session_id, author_id, author_role, body) VALUES (%L, %L, %L, %L)',
    v_done, v_a, 'instructor', 'Forged'));
  INSERT INTO _result VALUES (8, 'a direct insert is refused',
    CASE WHEN e.code = '42501' THEN 'PASS' ELSE 'FAIL' END, COALESCE(e.msg, 'it was not refused'));

  UPDATE session_review_messages SET body = 'Rewritten' WHERE id = v_reply;
  GET DIAGNOSTICS n = ROW_COUNT;
  SELECT * INTO r FROM session_review_messages WHERE id = v_reply;
  INSERT INTO _result VALUES (9, 'a post cannot be edited, even by its author',
    CASE WHEN n = 0 AND r.body = 'We will wait longer next time.' THEN 'PASS' ELSE 'FAIL' END,
    'changed=' || n);

  DELETE FROM session_review_messages WHERE id = v_reply;
  SELECT count(*) INTO n FROM session_review_messages WHERE id = v_reply;
  INSERT INTO _result VALUES (10, 'a post cannot be deleted, even by its author',
    CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'rows remaining=' || n);

  -- ── decisions ─────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  e := pg_temp.refusal(format('SELECT post_session_review(%L, %L, %L)', v_done, '', 'redo'));
  v_new := post_session_review(v_done, '', 'fine');
  SELECT count(*) INTO n FROM session_review_messages
   WHERE id = v_new AND decision = 'fine' AND body = '';
  INSERT INTO _result VALUES (11, 'run it again needs a reason, fine as it is does not',
    CASE WHEN e.msg = 'say why before asking to run it again or to discuss it in class' AND n = 1
      THEN 'PASS' ELSE 'FAIL' END,
    COALESCE(e.msg, 'redo was not refused') || '; fine stored=' || n);

  PERFORM post_session_review(v_done, 'Run it again without the hint.', 'redo');
  PERFORM post_session_review(v_done, 'On second thoughts, bring it to class.', 'discuss');
  SELECT count(*) INTO n FROM session_review_messages
   WHERE session_id = v_done AND decision IS NOT NULL;
  SELECT string_agg(decision, ' > ' ORDER BY seq) INTO r
    FROM session_review_messages WHERE session_id = v_done AND decision IS NOT NULL;
  SELECT decision INTO e_two FROM session_review_messages
   WHERE session_id = v_done ORDER BY seq DESC LIMIT 1;
  INSERT INTO _result VALUES (12, 'every decision is kept and the latest is the last',
    CASE WHEN n = 3 AND r.string_agg = 'fine > redo > discuss' AND e_two.decision = 'discuss'
      THEN 'PASS' ELSE 'FAIL' END, COALESCE(r.string_agg, 'none'));

  SELECT count(*) INTO total FROM session_review_messages WHERE session_id = v_done;

  -- ── a member who is on no list ────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_b::text)::text, true);
  e := pg_temp.refusal(format('SELECT post_session_review(%L, %L)', v_done, 'From the side'));
  SELECT count(*) INTO n FROM session_review_messages WHERE session_id = v_done;
  INSERT INTO session_reflections (session_id, user_id, surprised, protocol_change, may_have_led)
    VALUES (v_done, v_b, long, long, long);
  PERFORM submit_session_reflection(v_done);
  SELECT count(*) INTO n_two FROM session_review_messages WHERE session_id = v_done;
  INSERT INTO _result VALUES (13, 'a member on no list reads after reflecting and never posts',
    CASE WHEN e.msg = 'only the instructor and the team that ran this session can write here'
          AND e.code = '42501' AND n = 0 AND total = 5 AND n_two = total
      THEN 'PASS' ELSE 'FAIL' END,
    'visible=' || n || ' then ' || n_two || ' of ' || total || '; ' || COALESCE(e.msg, 'post was not refused'));

  -- ── outside the organization ──────────────────────────────
  IF v_d IS NULL THEN
    INSERT INTO _result VALUES (14, 'an outsider learns nothing', 'SKIP', 'needs four accounts');
  ELSE
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_d::text)::text, true);
    SELECT count(*) INTO n FROM session_review_messages WHERE session_id = v_done;
    n_two := session_review_count(v_done);
    -- Asked with the right organization, it would confirm where a session is.
    SELECT review_post_counts(v_done, (SELECT v FROM _fx WHERE k = 'org')) AS yes INTO r;
    e := pg_temp.refusal(format('SELECT post_session_review(%L, %L)', v_done, 'Hello'));
    -- A session that does not exist must answer the same way.
    e_two := pg_temp.refusal(format('SELECT post_session_review(%L, %L)', gen_random_uuid(), 'Hello'));
    INSERT INTO _result VALUES (14, 'an outsider learns nothing',
      CASE WHEN n = 0 AND n_two = 0 AND NOT r.yes
            AND e.msg = 'session not found' AND e_two.msg = 'session not found'
        THEN 'PASS' ELSE 'FAIL' END,
      'visible=' || n || ' count=' || n_two || ' placed=' || r.yes || '; ' || COALESCE(e.msg, 'post was not refused'));
  END IF;

  -- ── what a post may name ──────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  e := pg_temp.refusal(format('SELECT post_session_review(%L, %L, NULL, %L)', v_done, 'Text', v_k_two));
  e_two := pg_temp.refusal(format('SELECT post_session_review(%L, %L, NULL, NULL, 5)', v_done, 'Text'));
  e_three := pg_temp.refusal(format('SELECT post_session_review(%L, %L)', v_done, repeat('x', 4001)));
  e_four := pg_temp.refusal(format('SELECT post_session_review(%L, %L, NULL, %L, -1)', v_done, 'Text', v_k_one));
  INSERT INTO _result VALUES (15, 'another task, a time alone, too long and a negative time are refused',
    CASE WHEN e.msg = 'that task is not part of this session'
          AND e_two.msg = 'a time needs a task'
          AND e_three.msg = 'keep it under 4000 characters'
          AND e_four.msg = 'a time cannot be negative' THEN 'PASS' ELSE 'FAIL' END,
    concat_ws('; ', COALESCE(e.msg, 'ran'), COALESCE(e_two.msg, 'ran'),
                    COALESCE(e_three.msg, 'ran'), COALESCE(e_four.msg, 'ran')));

  -- ── outside any organization ──────────────────────────────
  e := pg_temp.refusal(format('SELECT post_session_review(%L, %L)', v_out, 'Text'));
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  e_two := pg_temp.refusal(format('SELECT post_session_review(%L, %L)', v_out, 'Text'));
  INSERT INTO _result VALUES (16, 'a session outside any organization has no review',
    CASE WHEN e.msg = 'session not found'
          AND e_two.msg = 'this session is not part of an organization, so it has no instructor review'
      THEN 'PASS' ELSE 'FAIL' END,
    COALESCE(e.msg, 'ran') || '; ' || COALESCE(e_two.msg, 'ran'));

  -- ── pilots ────────────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  v_new := post_session_review(v_pilot, 'Useful rehearsal.');
  SELECT count(*) INTO n FROM session_review_messages WHERE id = v_new;
  SELECT count(*) INTO n_two FROM test_sessions WHERE id = v_pilot AND is_pilot;
  INSERT INTO _result VALUES (17, 'a pilot can be reviewed',
    CASE WHEN n = 1 AND n_two = 1 THEN 'PASS' ELSE 'FAIL' END, 'stored=' || n || ' pilot=' || n_two);
END $rls$;

RESET ROLE;

-- ── the template leaves the organization (060) ──────────────
DO $leave$
DECLARE v_done uuid;
BEGIN
  SELECT v INTO v_done FROM _fx WHERE k = 'done';
  IF v_done IS NULL THEN RETURN; END IF;
  UPDATE test_sessions SET org_id = NULL WHERE id = v_done;
  PERFORM set_config('avalux_verify.total',
    (SELECT count(*) FROM session_review_messages WHERE session_id = v_done)::text, true);
END $leave$;

SET LOCAL ROLE authenticated;

DO $after$
DECLARE
  v_a uuid; v_c uuid; v_done uuid;
  e record;
  n int; n_two int; total int;
BEGIN
  SELECT v INTO v_c FROM _fx WHERE k = 'C';
  IF v_c IS NULL THEN RETURN; END IF;
  SELECT v INTO v_a FROM _fx WHERE k = 'A';
  SELECT v INTO v_done FROM _fx WHERE k = 'done';
  total := current_setting('avalux_verify.total')::int;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  SELECT count(*) INTO n_two FROM session_review_messages WHERE session_id = v_done;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  SELECT count(*) INTO n FROM session_review_messages WHERE session_id = v_done;
  e := pg_temp.refusal(format('SELECT post_session_review(%L, %L)', v_done, 'Still here?'));
  INSERT INTO _result VALUES (18, 'once out of the organization the team reads and nobody posts',
    CASE WHEN total = 5 AND n = total AND n_two = 0
          AND e.msg = 'this session is not part of an organization, so it has no instructor review'
      THEN 'PASS' ELSE 'FAIL' END,
    'team=' || n || ' of ' || total || ' former owner=' || n_two || '; ' || COALESCE(e.msg, 'post was not refused'));
END $after$;

RESET ROLE;

DO $table$
DECLARE v_done uuid; e record;
BEGIN
  SELECT v INTO v_done FROM _fx WHERE k = 'done';
  IF v_done IS NULL THEN RETURN; END IF;

  e := pg_temp.refusal(format(
    'INSERT INTO session_review_messages (session_id, author_role) VALUES (%L, %L)',
    v_done, 'instructor'));
  INSERT INTO _result VALUES (19, 'the table itself refuses an empty post with no decision',
    CASE WHEN e.code = '23514' THEN 'PASS' ELSE 'FAIL' END, COALESCE(e.msg, 'it was not refused'));

  SELECT count(*) FILTER (WHERE has_function_privilege('anon', f, 'EXECUTE')) AS anon,
         count(*) FILTER (WHERE has_function_privilege('authenticated', f, 'EXECUTE')) AS signed_in
    INTO e
    FROM unnest(ARRAY['on_session_team(uuid)', 'session_review_count(uuid)',
                      'post_session_review(uuid,text,text,uuid,numeric)',
                      'review_post_counts(uuid,uuid)']) AS f;
  INSERT INTO _result VALUES (20, 'a visitor who is not signed in cannot call the functions',
    CASE WHEN e.anon = 0 AND e.signed_in = 4 THEN 'PASS' ELSE 'FAIL' END,
    'anon=' || e.anon || ' authenticated=' || e.signed_in);
END $table$;

-- ── a time that is no number, and each way onto the team ────
DO $paths$
DECLARE
  v_c uuid; v_d uuid; v_other uuid; v_k_two uuid; v_sid uuid; v_new uuid;
  p record; e record;
  v_role text;
  long text := 'The participant looked for the menu first, not the button.';
BEGIN
  SELECT v INTO v_c FROM _fx WHERE k = 'C';
  IF v_c IS NULL THEN RETURN; END IF;
  SELECT v INTO v_d FROM _fx WHERE k = 'D';
  SELECT v INTO v_other FROM _fx WHERE k = 'other';
  SELECT v INTO v_k_two FROM _fx WHERE k = 'k_two';

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  e := pg_temp.refusal(format('SELECT post_session_review(%L, %L, NULL, %L, %L)',
    v_other, 'Text', v_k_two, 'NaN'));
  INSERT INTO _result VALUES (21, 'a time that is not a number is refused',
    CASE WHEN e.msg = 'a time must be a number' THEN 'PASS' ELSE 'FAIL' END,
    COALESCE(e.msg, 'it was not refused'));

  RESET ROLE;
  e := pg_temp.refusal(format(
    'INSERT INTO session_review_messages (session_id, author_role, body, timer_seconds) VALUES (%L, %L, %L, %L)',
    v_other, 'instructor', 'Text', 'NaN'));
  INSERT INTO _result VALUES (22, 'the table itself refuses a time that is not a number',
    CASE WHEN e.code = '23514' THEN 'PASS' ELSE 'FAIL' END, COALESCE(e.msg, 'it was not refused'));

  SET LOCAL ROLE authenticated;
  FOR p IN SELECT * FROM (VALUES
      (23, 's_assigned', 'an assigned student who did not moderate is on the team'),
      (24, 's_grouped', 'a member of the template group is on the team'),
      (25, 's_made', 'the template creator who did not moderate is on the team')
    ) AS t(n, k, label)
  LOOP
    IF v_d IS NULL THEN
      INSERT INTO _result VALUES (p.n, p.label, 'SKIP', 'needs four accounts');
      CONTINUE;
    END IF;
    SELECT v INTO v_sid FROM _fx WHERE k = p.k;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_d::text)::text, true);
    INSERT INTO session_reflections (session_id, user_id, surprised, protocol_change, may_have_led)
      VALUES (v_sid, v_d, long, long, long);
    PERFORM submit_session_reflection(v_sid);
    e := pg_temp.refusal(format('SELECT post_session_review(%L, %L)', v_sid, 'We ran it as written.'));
    SELECT string_agg(author_role, ',') INTO v_role
      FROM session_review_messages WHERE session_id = v_sid AND author_id = v_d;
    INSERT INTO _result VALUES (p.n, p.label,
      CASE WHEN e.msg IS NULL AND v_role = 'team' THEN 'PASS' ELSE 'FAIL' END,
      COALESCE(e.msg, 'role=' || COALESCE(v_role, '-')));
  END LOOP;
  RESET ROLE;
END $paths$;

-- ── blank text and very long times ──────────────────────────
DO $text$
DECLARE
  v_c uuid; v_other uuid; v_k_two uuid; v_new uuid;
  e record; e_two record; e_three record;
  v_body text;
BEGIN
  SELECT v INTO v_c FROM _fx WHERE k = 'C';
  IF v_c IS NULL THEN RETURN; END IF;
  SELECT v INTO v_other FROM _fx WHERE k = 'other';
  SELECT v INTO v_k_two FROM _fx WHERE k = 'k_two';

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  e := pg_temp.refusal(format('SELECT post_session_review(%L, %L, %L)', v_other, E'\n\n', 'redo'));
  e_two := pg_temp.refusal(format('SELECT post_session_review(%L, %L)', v_other, E' \t\r\n'));
  v_new := post_session_review(v_other, E'\n\t Timed from the second screen. \r\n');
  SELECT body INTO v_body FROM session_review_messages WHERE id = v_new;
  RESET ROLE;
  e_three := pg_temp.refusal(format(
    'INSERT INTO session_review_messages (session_id, author_role, body) VALUES (%L, %L, %L)',
    v_other, 'instructor', E'\n\t\n'));
  INSERT INTO _result VALUES (26, 'line breaks and tabs are not text, and are trimmed off',
    CASE WHEN e.msg = 'say why before asking to run it again or to discuss it in class'
          AND e_two.msg = 'write something first'
          AND v_body = 'Timed from the second screen.'
          AND e_three.code = '23514' THEN 'PASS' ELSE 'FAIL' END,
    concat_ws('; ', COALESCE(e.msg, 'redo ran'), COALESCE(e_two.msg, 'blank ran'),
      'stored length=' || length(v_body), COALESCE(e_three.code, 'insert ran')));

  SET LOCAL ROLE authenticated;
  e := pg_temp.refusal(format('SELECT post_session_review(%L, %L, NULL, %L, 86401)',
    v_other, 'Text', v_k_two));
  e_two := pg_temp.refusal(format('SELECT post_session_review(%L, %L, NULL, %L, 86400)',
    v_other, 'Text', v_k_two));
  RESET ROLE;
  e_three := pg_temp.refusal(format(
    'INSERT INTO session_review_messages (session_id, author_role, body, timer_seconds) VALUES (%L, %L, %L, 86401)',
    v_other, 'instructor', 'Text'));
  INSERT INTO _result VALUES (27, 'a time cannot be longer than a day',
    CASE WHEN e.msg = 'a time cannot be longer than a day' AND e_two.msg IS NULL
          AND e_three.code = '23514' THEN 'PASS' ELSE 'FAIL' END,
    concat_ws('; ', COALESCE(e.msg, 'ran'), COALESCE(e_two.msg, 'a day ran'),
      COALESCE(e_three.code, 'insert ran')));
END $text$;

-- ── a session that moves between organizations ──────────────
-- Without 067 a moderator can move their own session with a direct UPDATE, and
-- a template's creator can move it with set_template_org(). Either way they own
-- the place it lands in. Rows 28 and 29 try both; row 30 is an honest move.
-- With 067 the direct UPDATE is refused, and row 28 passes on that exact text.
DO $moves$
DECLARE
  v_a uuid; v_b uuid; v_c uuid; v_org uuid; v_part uuid;
  v_mine uuid; v_next uuid; v_tpl uuid; v_sid uuid;
  p record; e record;
  early int; early_count int; forged int; counted int; latest text;
  old_seen int; old_count int; new_seen int; new_count int; team_seen int; back int;
  long text := 'The participant looked for the menu first, not the button.';
BEGIN
  SELECT v INTO v_c FROM _fx WHERE k = 'C';
  IF v_c IS NULL THEN RETURN; END IF;
  SELECT v INTO v_a FROM _fx WHERE k = 'A';
  SELECT v INTO v_b FROM _fx WHERE k = 'B';
  SELECT v INTO v_org FROM _fx WHERE k = 'org';
  SELECT v INTO v_part FROM _fx WHERE k = 'part';

  -- One template and session for each row, with the instructor's `redo` on it.
  FOR p IN SELECT * FROM (VALUES (28, 'direct'), (29, 'template'), (30, 'honest')) AS t(n, k)
  LOOP
    INSERT INTO templates (name, user_id, org_id)
      VALUES ('ZZ review scratch move ' || p.k, v_a, v_org) RETURNING id INTO v_tpl;
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
      VALUES (v_tpl, v_part, 'ZZ', v_a, 'completed') RETURNING id INTO v_sid;
    INSERT INTO _fx VALUES ('tpl_' || p.k, v_tpl), ('s_' || p.k, v_sid);
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
    PERFORM post_session_review(v_sid, 'Run it again without the hint.', 'redo');
    RESET ROLE;
  END LOOP;

  -- A makes an organization of their own, as the client can.
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  INSERT INTO organizations (name, created_by) VALUES ('ZZ review scratch own', v_a)
    RETURNING id INTO v_mine;
  INSERT INTO organization_members (org_id, user_id, role) VALUES (v_mine, v_a, 'owner')
    ON CONFLICT DO NOTHING;
  INSERT INTO _fx VALUES ('org_mine', v_mine);

  FOR p IN SELECT * FROM (VALUES
      (28, 'direct', 'moving your own session does not open or forge the review'),
      (29, 'template', 'moving your own template does not open or forge the review')
    ) AS t(n, k, label)
  LOOP
    SELECT v INTO v_sid FROM _fx WHERE k = 's_' || p.k;
    SELECT v INTO v_tpl FROM _fx WHERE k = 'tpl_' || p.k;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
    IF p.k = 'direct' THEN
      e := pg_temp.refusal(format('UPDATE test_sessions SET org_id = %L WHERE id = %L', v_mine, v_sid));
      IF e.msg IS NOT NULL THEN
        INSERT INTO _result VALUES (p.n, p.label,
          CASE WHEN e.msg = 'the organization of a session follows its template' AND e.code = '42501'
            THEN 'PASS' ELSE 'FAIL' END, e.msg);
        CONTINUE;
      END IF;
    ELSE
      PERFORM set_template_org(v_tpl, v_mine);
    END IF;
    SELECT count(*) INTO early FROM session_review_messages WHERE session_id = v_sid;
    early_count := session_review_count(v_sid);
    PERFORM post_session_review(v_sid, '', 'fine');
    IF p.k = 'direct' THEN
      UPDATE test_sessions SET org_id = v_org WHERE id = v_sid;
    ELSE
      PERFORM set_template_org(v_tpl, v_org);
    END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
    SELECT count(*) INTO forged FROM session_review_messages
     WHERE session_id = v_sid AND author_id = v_a;
    counted := session_review_count(v_sid);
    SELECT decision INTO latest FROM session_review_messages
     WHERE session_id = v_sid AND decision IS NOT NULL ORDER BY seq DESC LIMIT 1;
    INSERT INTO _result VALUES (p.n, p.label,
      CASE WHEN early = 0 AND early_count = 0 AND forged = 0 AND counted = 1 AND latest = 'redo'
        THEN 'PASS' ELSE 'FAIL' END,
      'read early=' || early || ' counted early=' || early_count || ' forged=' || forged
        || ' count=' || counted || ' latest=' || COALESCE(latest, '-'));
  END LOOP;
  RESET ROLE;

  -- ── an honest move to another organization ────────────────
  SELECT v INTO v_sid FROM _fx WHERE k = 's_honest';
  SELECT v INTO v_tpl FROM _fx WHERE k = 'tpl_honest';
  INSERT INTO organizations (name, created_by) VALUES ('ZZ review scratch next', v_b)
    RETURNING id INTO v_next;
  INSERT INTO organization_members (org_id, user_id, role) VALUES
    (v_next, v_b, 'owner'), (v_next, v_a, 'student') ON CONFLICT DO NOTHING;
  INSERT INTO _fx VALUES ('org_next', v_next);

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  PERFORM set_template_org(v_tpl, v_next);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_b::text)::text, true);
  SELECT count(*) INTO old_seen FROM session_review_messages WHERE session_id = v_sid;
  old_count := session_review_count(v_sid);
  PERFORM post_session_review(v_sid, 'Bring this one to class.', 'discuss');
  SELECT count(*) INTO new_seen FROM session_review_messages WHERE session_id = v_sid;
  new_count := session_review_count(v_sid);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  INSERT INTO session_reflections (session_id, user_id, surprised, protocol_change, may_have_led)
    VALUES (v_sid, v_a, long, long, long);
  PERFORM submit_session_reflection(v_sid);
  SELECT count(*) INTO team_seen FROM session_review_messages
   WHERE session_id = v_sid AND decision = 'discuss';
  SELECT team_seen * 10 + count(*) INTO team_seen FROM session_review_messages
   WHERE session_id = v_sid;
  PERFORM set_template_org(v_tpl, v_org);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  SELECT count(*) INTO back FROM session_review_messages
   WHERE session_id = v_sid AND decision = 'redo';
  SELECT back * 10 + count(*) INTO back FROM session_review_messages WHERE session_id = v_sid;
  RESET ROLE;

  INSERT INTO _result VALUES (30, 'another organization starts its own thread, and the old one returns',
    CASE WHEN old_seen = 0 AND old_count = 0 AND new_seen = 1 AND new_count = 1
          AND team_seen = 11 AND back = 11 THEN 'PASS' ELSE 'FAIL' END,
    'new owner saw=' || old_seen || ' then ' || new_seen || '; team (discuss, all)=' || team_seen
      || '; old owner after return (redo, all)=' || back);
END $moves$;

DO $clean$
DECLARE v_org uuid; v_part uuid; tpls uuid[]; orgs uuid[];
BEGIN
  SELECT v INTO v_org FROM _fx WHERE k = 'org';
  SELECT v INTO v_part FROM _fx WHERE k = 'part';
  IF v_org IS NOT NULL THEN
    SELECT array_agg(v) INTO orgs FROM _fx WHERE k LIKE 'org%';
    SELECT array_agg(v) INTO tpls FROM _fx WHERE k LIKE 'tpl%';
    -- Sessions cascade to their reflections and reviews.
    DELETE FROM test_sessions WHERE template_id = ANY (tpls);
    DELETE FROM participants WHERE id = v_part;
    DELETE FROM templates WHERE id = ANY (tpls);
    DELETE FROM organizations WHERE id = ANY (orgs);
  END IF;
END $clean$;

SELECT seq, check_name, outcome, left(detail, 90) AS detail
  FROM _result ORDER BY seq;

COMMIT;
