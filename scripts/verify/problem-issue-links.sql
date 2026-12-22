-- ============================================================
-- Verification for migration 069 (the issue a problem was sent to)
-- ============================================================
-- Paste into the Supabase SQL editor and run. Two scratch studies in one
-- scratch organization, the first with one predicted problem and one that only
-- testing found. Assertions under the `authenticated` role; PASS/FAIL table;
-- cleaned up. Needs four accounts.
--
--   A  owns the first study (org owner) and ran every session
--   C  someone outside the organization
--   G  a student who reaches the first study only through its project group
--   K  a student who created the second study and is not assigned to it
--
-- Against a database without 069 it stops at check 1, on the missing column.

BEGIN;

CREATE TEMP TABLE _result(seq int, check_name text, outcome text, detail text) ON COMMIT DROP;
CREATE TEMP TABLE _fx(k text PRIMARY KEY, v uuid) ON COMMIT DROP;
GRANT ALL ON _result TO authenticated;
GRANT ALL ON _fx TO authenticated;
GRANT ALL ON _result TO anon;

DO $fx$
DECLARE
  v_a uuid; v_c uuid; v_g uuid; v_k uuid; v_org uuid; v_grp uuid; v_t uuid; v_t2 uuid;
  v_part uuid; v_ins uuid; v_p uuid; v_tp uuid;
BEGIN
  SELECT id INTO v_a FROM auth.users ORDER BY created_at LIMIT 1;
  SELECT id INTO v_c FROM auth.users WHERE id <> v_a ORDER BY created_at LIMIT 1;
  SELECT id INTO v_g FROM auth.users WHERE id NOT IN (v_a, v_c) ORDER BY created_at LIMIT 1;
  SELECT id INTO v_k FROM auth.users WHERE id NOT IN (v_a, v_c, v_g) ORDER BY created_at LIMIT 1;
  IF v_k IS NULL THEN
    INSERT INTO _result VALUES (0, 'setup', 'SKIP', 'needs four accounts');
    RETURN;
  END IF;
  INSERT INTO organizations (name, created_by) VALUES ('ZZ issue link scratch', v_a) RETURNING id INTO v_org;
  INSERT INTO organization_members (org_id, user_id, role) VALUES (v_org, v_a, 'owner');
  INSERT INTO templates (name, user_id, org_id) VALUES ('ZZ ticket app study', v_a, v_org) RETURNING id INTO v_t;
  INSERT INTO participants (name, user_id) VALUES ('ZZ issue link participant', v_a) RETURNING id INTO v_part;
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
    VALUES (v_t, v_part, 'ZZ', v_a, 'completed');
  -- A pilot and an unfinished session: their participants' names count too.
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status, is_pilot)
    VALUES (v_t, v_part, 'ZZ', v_a, 'completed', true), (v_t, v_part, 'ZZ', v_a, 'in_progress', false);

  INSERT INTO organization_members (org_id, user_id, role) VALUES (v_org, v_g, 'student'), (v_org, v_k, 'student');
  INSERT INTO org_groups (org_id, name) VALUES (v_org, 'ZZ team') RETURNING id INTO v_grp;
  INSERT INTO org_group_members (group_id, user_id) VALUES (v_grp, v_g);
  UPDATE templates SET org_group_id = v_grp WHERE id = v_t;
  INSERT INTO templates (name, user_id, org_id) VALUES ('ZZ map study', v_k, v_org) RETURNING id INTO v_t2;
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
    VALUES (v_t2, v_part, 'ZZ', v_a, 'completed');

  INSERT INTO inspections (template_id, subject_name, created_by) VALUES (v_t, 'Merged', v_a) RETURNING id INTO v_ins;
  -- The status guard (052) refuses direct changes even here; the functions set
  -- this flag, and so must a fixture.
  PERFORM set_config('avalux.inspection_rpc', 'on', true);
  UPDATE inspections SET status = 'consolidating' WHERE id = v_ins;
  PERFORM set_config('avalux.inspection_rpc', 'off', true);
  INSERT INTO inspection_problems (inspection_id, title) VALUES (v_ins, 'No feedback after paying') RETURNING id INTO v_p;
  INSERT INTO test_problems (template_id, title, severity, created_by)
    VALUES (v_t, 'Zone map is missed', 3, v_a) RETURNING id INTO v_tp;

  INSERT INTO _fx VALUES ('A', v_a), ('C', v_c), ('G', v_g), ('K', v_k), ('org', v_org), ('t', v_t), ('t2', v_t2),
    ('part', v_part), ('ins', v_ins), ('p', v_p), ('tp', v_tp);
END $fx$;

SET LOCAL ROLE authenticated;

DO $rls$
DECLARE
  v_a uuid; v_c uuid; v_t uuid; v_ins uuid; v_p uuid; v_tp uuid;
  n int; u text; u2 text; bad record; tbl text; ok boolean; why text;
  link constant text := 'https://github.com/acme/ticket-app/issues/12';
BEGIN
  SELECT v INTO v_c FROM _fx WHERE k = 'C';
  IF v_c IS NULL THEN RETURN; END IF;
  SELECT v INTO v_a FROM _fx WHERE k = 'A';
  SELECT v INTO v_t FROM _fx WHERE k = 't';
  SELECT v INTO v_ins FROM _fx WHERE k = 'ins';
  SELECT v INTO v_p FROM _fx WHERE k = 'p';
  SELECT v INTO v_tp FROM _fx WHERE k = 'tp';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);

  -- ── storing a link ────────────────────────────────────────
  SELECT issue_url INTO u FROM inspection_problems WHERE id = v_p;
  SELECT issue_url INTO u2 FROM test_problems WHERE id = v_tp;
  INSERT INTO _result VALUES (1, 'a new problem has no issue link',
    CASE WHEN u IS NULL AND u2 IS NULL THEN 'PASS' ELSE 'FAIL' END,
    'predicted=' || COALESCE(u, 'null') || ' test-only=' || COALESCE(u2, 'null'));

  UPDATE inspection_problems SET issue_url = link WHERE id = v_p;
  SELECT issue_url INTO u FROM inspection_problems WHERE id = v_p;
  INSERT INTO _result VALUES (2, 'a predicted problem can keep its issue address',
    CASE WHEN u = link THEN 'PASS' ELSE 'FAIL' END, COALESCE(u, 'null'));

  UPDATE test_problems SET issue_url = link WHERE id = v_tp;
  SELECT issue_url INTO u FROM test_problems WHERE id = v_tp;
  INSERT INTO _result VALUES (3, 'so can a problem only testing found',
    CASE WHEN u = link THEN 'PASS' ELSE 'FAIL' END, COALESCE(u, 'null'));

  -- ── what is refused, on both tables ───────────────────────
  FOR bad IN SELECT * FROM (VALUES
    (4, 'a script is not accepted as a link', 'javascript:alert(1)'),
    (5, 'plain http is not accepted', 'http://github.com/acme/ticket-app/issues/12'),
    (6, 'an address with a space is not accepted', 'https://github.com/acme/ticket app/issues/1'),
    (7, 'an address over 500 characters is not accepted', 'https://' || repeat('a', 500))
  ) AS b(seq, name, url) ORDER BY 1
  LOOP
    ok := true; why := '';
    FOREACH tbl IN ARRAY ARRAY['inspection_problems', 'test_problems'] LOOP
      BEGIN
        EXECUTE format('UPDATE %I SET issue_url = $1 WHERE id = $2', tbl)
          USING bad.url, CASE tbl WHEN 'test_problems' THEN v_tp ELSE v_p END;
        ok := false; why := why || tbl || ': update succeeded; ';
      EXCEPTION WHEN check_violation THEN
        why := why || substring(SQLERRM FROM '"([a-z_]+_https)"') || '; ';
      END;
    END LOOP;
    INSERT INTO _result VALUES (bad.seq, bad.name, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, why);
  END LOOP;

  UPDATE inspection_problems SET issue_url = NULL WHERE id = v_p;
  SELECT issue_url INTO u FROM inspection_problems WHERE id = v_p;
  INSERT INTO _result VALUES (8, 'a link can be removed again',
    CASE WHEN u IS NULL THEN 'PASS' ELSE 'FAIL' END, COALESCE(u, 'null'));

  -- ── from outside ──────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  -- Row-level security filters the row rather than raising, so read it back as A.
  UPDATE test_problems SET issue_url = 'https://github.com/acme/ticket-app/issues/99' WHERE id = v_tp;
  UPDATE inspection_problems SET issue_url = 'https://github.com/acme/ticket-app/issues/99' WHERE id = v_p;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  SELECT issue_url INTO u FROM test_problems WHERE id = v_tp;
  SELECT issue_url INTO u2 FROM inspection_problems WHERE id = v_p;
  -- Check 8 took the predicted problem's link away.
  INSERT INTO _result VALUES (9, 'someone outside the organization cannot set a link',
    CASE WHEN u = link AND u2 IS NULL THEN 'PASS' ELSE 'FAIL' END,
    'test-only=' || COALESCE(u, 'null') || ' predicted=' || COALESCE(u2, 'null'));

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  SELECT count(*) INTO n FROM test_problems WHERE template_id = v_t;
  SELECT n + count(*) INTO n FROM inspection_problems WHERE inspection_id = v_ins;
  INSERT INTO _result VALUES (10, 'someone outside the organization cannot read them',
    CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);
END $rls$;

-- ── how many sessions the study has ─────────────────────────
DO $count$
DECLARE
  v_a uuid; v_c uuid; v_g uuid; v_k uuid; v_t uuid; v_t2 uuid; n int; seen int;
BEGIN
  SELECT v INTO v_g FROM _fx WHERE k = 'G';
  IF v_g IS NULL THEN RETURN; END IF;
  SELECT v INTO v_a FROM _fx WHERE k = 'A';
  SELECT v INTO v_c FROM _fx WHERE k = 'C';
  SELECT v INTO v_k FROM _fx WHERE k = 'K';
  SELECT v INTO v_t FROM _fx WHERE k = 't';
  SELECT v INTO v_t2 FROM _fx WHERE k = 't2';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  n := study_session_count(v_t);
  INSERT INTO _result VALUES (11, 'the owner is told every session, pilot and unfinished too',
    CASE WHEN n = 3 THEN 'PASS' ELSE 'FAIL' END, COALESCE(n::text, 'null'));
  n := study_session_count(gen_random_uuid());
  INSERT INTO _result VALUES (12, 'a study that does not exist has no count',
    CASE WHEN n IS NULL THEN 'PASS' ELSE 'FAIL' END, COALESCE(n::text, 'null'));

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_g::text)::text, true);
  n := study_session_count(v_t);
  INSERT INTO _result VALUES (13, 'a member of the project group is told the count',
    CASE WHEN n = 3 THEN 'PASS' ELSE 'FAIL' END, COALESCE(n::text, 'null'));

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_k::text)::text, true);
  n := study_session_count(v_t2);
  SELECT count(*) INTO seen FROM test_sessions WHERE template_id = v_t2;
  INSERT INTO _result VALUES (14, 'the creator, not assigned, is told of sessions they cannot read',
    CASE WHEN n = 1 AND seen = 0 THEN 'PASS' ELSE 'FAIL' END,
    'count=' || COALESCE(n::text, 'null') || ' readable=' || seen);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  n := study_session_count(v_t);
  INSERT INTO _result VALUES (15, 'someone outside the organization is told nothing',
    CASE WHEN n IS NULL THEN 'PASS' ELSE 'FAIL' END, COALESCE(n::text, 'null'));
END $count$;

RESET ROLE;
SET LOCAL ROLE anon;

DO $anon$
BEGIN
  PERFORM study_session_count(gen_random_uuid());
  INSERT INTO _result VALUES (16, 'without an account the count cannot be asked for', 'FAIL', 'it ran');
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO _result VALUES (16, 'without an account the count cannot be asked for', 'PASS', SQLERRM);
END $anon$;

RESET ROLE;

DO $clean$
DECLARE v_org uuid; v_part uuid;
BEGIN
  SELECT v INTO v_org FROM _fx WHERE k = 'org';
  SELECT v INTO v_part FROM _fx WHERE k = 'part';
  IF v_org IS NOT NULL THEN
    DELETE FROM test_sessions WHERE template_id IN (SELECT id FROM templates WHERE org_id = v_org);
    DELETE FROM participants WHERE id = v_part;
    DELETE FROM templates WHERE org_id = v_org;   -- cascades to inspections and problems
    DELETE FROM organizations WHERE id = v_org;
  END IF;
END $clean$;

SELECT seq, check_name, outcome, left(detail, 90) AS detail FROM _result ORDER BY seq;

COMMIT;
