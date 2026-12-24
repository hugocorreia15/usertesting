-- ============================================================
-- Verification for migration 073 (group members read participants)
-- ============================================================
-- Paste into the SQL editor of a test database and run. A scratch organization
-- with two groups, a project in the first; PASS/FAIL table; everything it made
-- is deleted.
--
--   A  owns the organization and ran the sessions
--   B  a student in the organization, moved between roles below
--
-- Against a database without 073, checks 3 and 4 fail, which is the reported
-- problem. The others pass with and without it.

BEGIN;

CREATE TEMP TABLE _result(seq int, check_name text, outcome text, detail text) ON COMMIT DROP;
CREATE TEMP TABLE _fx(k text PRIMARY KEY, v uuid) ON COMMIT DROP;
GRANT ALL ON _result TO authenticated;
GRANT ALL ON _fx TO authenticated;

DO $fx$
DECLARE
  v_a uuid; v_b uuid; v_org uuid; v_g1 uuid; v_g2 uuid; v_tpl uuid; v_other uuid;
  v_f uuid; v_p uuid; v_q uuid;
BEGIN
  SELECT id INTO v_a FROM auth.users ORDER BY created_at LIMIT 1;
  SELECT id INTO v_b FROM auth.users WHERE id <> v_a ORDER BY created_at LIMIT 1;
  IF v_b IS NULL THEN
    INSERT INTO _result VALUES (0, 'setup', 'SKIP', 'needs two accounts');
    RETURN;
  END IF;
  INSERT INTO organizations (name, created_by) VALUES ('ZZ group class', v_a) RETURNING id INTO v_org;
  INSERT INTO organization_members (org_id, user_id, role) VALUES (v_org, v_a, 'owner'), (v_org, v_b, 'student');
  INSERT INTO org_groups (org_id, name) VALUES (v_org, 'ZZ one') RETURNING id INTO v_g1;
  INSERT INTO org_groups (org_id, name) VALUES (v_org, 'ZZ two') RETURNING id INTO v_g2;
  INSERT INTO templates (name, user_id, org_id, org_group_id) VALUES ('ZZ project', v_a, v_org, v_g1) RETURNING id INTO v_tpl;
  -- Not shared with anybody: its participant stays closed to the group.
  INSERT INTO templates (name, user_id) VALUES ('ZZ own project', v_a) RETURNING id INTO v_other;
  INSERT INTO template_participant_fields (template_id, label) VALUES (v_tpl, 'ZZ field') RETURNING id INTO v_f;
  INSERT INTO participants (name, user_id) VALUES ('ZZ in the project', v_a) RETURNING id INTO v_p;
  INSERT INTO participants (name, user_id) VALUES ('ZZ elsewhere', v_a) RETURNING id INTO v_q;
  INSERT INTO participant_field_values (participant_id, field_id, value) VALUES (v_p, v_f, 'ZZ value');
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status) VALUES
    (v_tpl, v_p, 'ZZ evaluator', v_a, 'completed'), (v_other, v_q, 'ZZ evaluator', v_a, 'completed');
  INSERT INTO _fx VALUES ('A', v_a), ('B', v_b), ('org', v_org), ('g1', v_g1), ('g2', v_g2),
    ('tpl', v_tpl), ('other', v_other), ('p', v_p), ('q', v_q);
END $fx$;

-- What B reads now: sessions, the participant, the field values, the other one.
CREATE FUNCTION pg_temp.reads() RETURNS text LANGUAGE plpgsql AS $$
DECLARE s int; p int; f int; o int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', (SELECT v FROM _fx WHERE k = 'B'))::text, true);
  SELECT count(*) INTO s FROM test_sessions WHERE template_id = (SELECT v FROM _fx WHERE k = 'tpl');
  SELECT count(*) INTO p FROM participants WHERE id = (SELECT v FROM _fx WHERE k = 'p');
  SELECT count(*) INTO f FROM participant_field_values WHERE participant_id = (SELECT v FROM _fx WHERE k = 'p');
  SELECT count(*) INTO o FROM participants WHERE id = (SELECT v FROM _fx WHERE k = 'q');
  RETURN concat(s, p, f, o);
END $$;
CREATE FUNCTION pg_temp.expect(seq int, what text, expected text, got text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO _result SELECT seq, what, CASE WHEN got = expected THEN 'PASS' ELSE 'FAIL' END,
    'session, participant, values, other = ' || got
   WHERE EXISTS (SELECT 1 FROM _fx);
$$;

SET LOCAL ROLE authenticated;
SELECT pg_temp.expect(1, 'a student in no group reads nothing', '0000', pg_temp.reads());
RESET ROLE;

INSERT INTO org_group_members (group_id, user_id)
  SELECT g.v, b.v FROM _fx g, _fx b WHERE g.k = 'g2' AND b.k = 'B';
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect(2, 'a student of another group reads nothing', '0000', pg_temp.reads());
RESET ROLE;

INSERT INTO org_group_members (group_id, user_id)
  SELECT g.v, b.v FROM _fx g, _fx b WHERE g.k = 'g1' AND b.k = 'B';
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect(3, 'a student of the group reads the participant and the fields, and nobody else', '1110', pg_temp.reads());
DO $write$
DECLARE n int; m int; d int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx) THEN RETURN; END IF;
  SELECT count(*) INTO n FROM participants WHERE id = (SELECT v FROM _fx WHERE k = 'p') AND name = 'ZZ in the project';
  UPDATE participants SET name = 'changed' WHERE id = (SELECT v FROM _fx WHERE k = 'p');
  GET DIAGNOSTICS m = ROW_COUNT;
  DELETE FROM participant_field_values WHERE participant_id = (SELECT v FROM _fx WHERE k = 'p');
  GET DIAGNOSTICS d = ROW_COUNT;
  INSERT INTO _result VALUES (4, 'reading is all it gives: no change and no deletion',
    CASE WHEN n = 1 AND m = 0 AND d = 0 THEN 'PASS' ELSE 'FAIL' END, 'read=' || n || ' changed=' || m || ' deleted=' || d);
END $write$;
RESET ROLE;

DELETE FROM org_group_members WHERE user_id = (SELECT v FROM _fx WHERE k = 'B');
INSERT INTO template_members (template_id, user_id)
  SELECT t.v, b.v FROM _fx t, _fx b WHERE t.k = 'tpl' AND b.k = 'B';
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect(5, 'a student assigned to the project reads as before', '1110', pg_temp.reads());
RESET ROLE;

DELETE FROM template_members WHERE user_id = (SELECT v FROM _fx WHERE k = 'B') AND template_id = (SELECT v FROM _fx WHERE k = 'tpl');
UPDATE organization_members SET role = 'member' WHERE user_id = (SELECT v FROM _fx WHERE k = 'B') AND org_id = (SELECT v FROM _fx WHERE k = 'org');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect(6, 'a member of the organization reads as before', '1110', pg_temp.reads());
RESET ROLE;

DELETE FROM organization_members WHERE user_id = (SELECT v FROM _fx WHERE k = 'B') AND org_id = (SELECT v FROM _fx WHERE k = 'org');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect(7, 'an outsider reads nothing', '0000', pg_temp.reads());
RESET ROLE;

DO $grant$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx) THEN RETURN; END IF;
  INSERT INTO _result VALUES (8, 'signed-in accounts may call it',
    CASE WHEN has_function_privilege('authenticated', 'can_read_org_participant(uuid)', 'EXECUTE')
         THEN 'PASS' ELSE 'FAIL' END, '');
END $grant$;

DO $clean$
BEGIN
  DELETE FROM test_sessions WHERE template_id IN (SELECT v FROM _fx WHERE k IN ('tpl', 'other'));
  DELETE FROM participants WHERE id IN (SELECT v FROM _fx WHERE k IN ('p', 'q'));
  DELETE FROM templates WHERE id IN (SELECT v FROM _fx WHERE k IN ('tpl', 'other'));
  DELETE FROM organizations WHERE id = (SELECT v FROM _fx WHERE k = 'org');
END $clean$;

SELECT seq, check_name, outcome, left(detail, 90) AS detail FROM _result ORDER BY seq;

COMMIT;
