-- ============================================================
-- Verification for migration 067 (a session names a template its creator may run)
-- ============================================================
-- Paste into the Supabase SQL editor and run. Scratch organizations, templates,
-- invitations, participants and sessions; PASS/FAIL table; everything it made
-- is deleted.
--
--   A  owns the other templates and every scratch organization
--   B  the evaluator under test, who reaches each template a different way
--
-- Two accounts are enough because it is the template that changes and not the
-- person: B owns one, is a member of the organization of another, is a student
-- assigned to a third and a student in the group of a fourth, and a fifth is
-- public. The last three are A's and closed to B.
--
-- The property under test is that everybody who runs sessions today still can,
-- and that nobody can attach a session or an invitation to a template that is
-- closed to them, whether by naming it at the start or by changing it later.
-- Checks 31 to 39 are the same property for the session's organization, which
-- follows its template: whoever could set it could make themselves the
-- instructor of the session (053). Checks 40 to 49 are the same again for the
-- template's own organization and group, which the session follows.
--
-- A refusal passes only on its own message. The SQLSTATE is not enough: a
-- refused row, a missing grant on a function and the consent trigger all raise
-- 42501, and a missing grant would mean the join flow is broken, not safe.
--
-- set_config(..., true) lasts for the whole transaction, across role changes,
-- so every block sets both request.headers and request.jwt.claims for itself.
-- Role changes happen at the top level rather than inside a DO block, because
-- PL/pgSQL is not a reliable place to change roles.
--
-- Run against a database without 067, checks 6 to 8, 10 to 12, 15, 16, 18, 19,
-- 24, 26, 27, 28, 31, 40, 41, 43, 49 and 50 fail.
-- Those are the holes. The others pass with and without it.

BEGIN;

CREATE TEMP TABLE _result(seq int, check_name text, outcome text, detail text) ON COMMIT DROP;
CREATE TEMP TABLE _fx(k text PRIMARY KEY, v text) ON COMMIT DROP;
GRANT ALL ON _result TO anon, authenticated, service_role;
GRANT ALL ON _fx TO anon, authenticated, service_role;

-- ── setup, as the SQL editor's role ─────────────────────────
DO $fx$
DECLARE
  v_a uuid; v_b uuid; v_p uuid; v_id uuid; v_grp uuid; v_task uuid; v_q uuid;
  v_org_m uuid; v_org_s uuid; v_org_x uuid; v_org_l uuid; v_org_b uuid; v_grp_b uuid;
  v_own uuid; v_own2 uuid; v_member uuid; v_assigned uuid; v_group uuid;
  v_public uuid; v_private uuid; v_foreign uuid; v_unassigned uuid; v_left uuid;
BEGIN
  SELECT id INTO v_a FROM auth.users ORDER BY created_at LIMIT 1;
  SELECT id INTO v_b FROM auth.users WHERE id <> v_a ORDER BY created_at LIMIT 1;
  IF v_b IS NULL THEN
    INSERT INTO _result VALUES (0, 'setup', 'SKIP', 'needs two accounts');
    RETURN;
  END IF;

  INSERT INTO organizations (name, created_by) VALUES ('ZZ access member', v_a) RETURNING id INTO v_org_m;
  INSERT INTO organizations (name, created_by, default_consent_text)
    VALUES ('ZZ access student', v_a, 'The text of the class.') RETURNING id INTO v_org_s;
  INSERT INTO organizations (name, created_by) VALUES ('ZZ access outside', v_a) RETURNING id INTO v_org_x;
  INSERT INTO organizations (name, created_by) VALUES ('ZZ access left', v_a) RETURNING id INTO v_org_l;
  -- One B made for themselves, which makes them its owner.
  INSERT INTO organizations (name, created_by) VALUES ('ZZ access made by B', v_b) RETURNING id INTO v_org_b;
  INSERT INTO organization_members (org_id, user_id, role) VALUES
    (v_org_b, v_b, 'owner'), (v_org_m, v_a, 'owner'), (v_org_s, v_a, 'owner'), (v_org_x, v_a, 'owner'), (v_org_l, v_a, 'owner'),
    (v_org_m, v_b, 'member'), (v_org_s, v_b, 'student'), (v_org_l, v_b, 'member');
  INSERT INTO org_groups (org_id, name) VALUES (v_org_s, 'ZZ group') RETURNING id INTO v_grp;
  INSERT INTO org_group_members (group_id, user_id) VALUES (v_grp, v_b);
  INSERT INTO org_groups (org_id, name) VALUES (v_org_b, 'ZZ group made by B') RETURNING id INTO v_grp_b;

  INSERT INTO templates (name, user_id, consent_text)
    VALUES ('ZZ access own', v_b, 'Taking part is voluntary.') RETURNING id INTO v_own;
  INSERT INTO templates (name, user_id) VALUES ('ZZ access own, second', v_b) RETURNING id INTO v_own2;
  INSERT INTO templates (name, user_id, org_id)
    VALUES ('ZZ access member', v_a, v_org_m) RETURNING id INTO v_member;
  INSERT INTO templates (name, user_id, org_id)
    VALUES ('ZZ access assigned', v_a, v_org_s) RETURNING id INTO v_assigned;
  INSERT INTO template_members (template_id, user_id) VALUES (v_assigned, v_b);
  INSERT INTO templates (name, user_id, org_id, org_group_id)
    VALUES ('ZZ access group', v_a, v_org_s, v_grp) RETURNING id INTO v_group;
  INSERT INTO templates (name, user_id, is_public)
    VALUES ('ZZ access public', v_a, true) RETURNING id INTO v_public;
  INSERT INTO templates (name, user_id, consent_text)
    VALUES ('ZZ access private', v_a, 'A text B should never read.') RETURNING id INTO v_private;
  INSERT INTO templates (name, user_id, org_id)
    VALUES ('ZZ access outside', v_a, v_org_x) RETURNING id INTO v_foreign;
  INSERT INTO templates (name, user_id, org_id)
    VALUES ('ZZ access unassigned', v_a, v_org_s) RETURNING id INTO v_unassigned;
  INSERT INTO templates (name, user_id, org_id, consent_text)
    VALUES ('ZZ access left', v_a, v_org_l, 'Taking part is voluntary.') RETURNING id INTO v_left;

  -- What a participant answers on B's own study.
  INSERT INTO template_tasks (template_id, name, sort_order)
    VALUES (v_own, 'ZZ task', 0) RETURNING id INTO v_task;
  INSERT INTO task_questions (task_id, question_text, question_type, sort_order)
    VALUES (v_task, 'ZZ question', 'open', 0) RETURNING id INTO v_q;
  INSERT INTO template_questions (template_id, question_text, sort_order)
    VALUES (v_own, 'ZZ interview question', 0) RETURNING id INTO v_id;

  v_p := gen_random_uuid();
  INSERT INTO participants (id, name, user_id) VALUES (v_p, 'ZZ access participant', v_b);

  INSERT INTO _fx VALUES ('A', v_a::text), ('B', v_b::text), ('p', v_p::text),
    ('org_m', v_org_m::text), ('org_s', v_org_s::text), ('org_x', v_org_x::text), ('org_l', v_org_l::text),
    ('org_b', v_org_b::text), ('grp', v_grp::text), ('grp_b', v_grp_b::text),
    ('own', v_own::text), ('own2', v_own2::text), ('member', v_member::text),
    ('assigned', v_assigned::text), ('group', v_group::text), ('public', v_public::text),
    ('private', v_private::text), ('foreign', v_foreign::text),
    ('unassigned', v_unassigned::text), ('left', v_left::text),
    ('task', v_task::text), ('q', v_q::text), ('iq', v_id::text),
    ('code', 'zzacc' || substr(md5(random()::text), 1, 8)),
    ('code_public', 'zzacp' || substr(md5(random()::text), 1, 8)),
    ('code_left', 'zzacl' || substr(md5(random()::text), 1, 8));
END $fx$;

-- ── as B, signed in, creating sessions and invitations ──────
SET LOCAL ROLE authenticated;

DO $creator$
DECLARE
  v_b uuid; v_p uuid; v_tpl uuid; v_id uuid; v_left_s uuid; r record; n int; v_msg text;
  c_session constant text := 'new row violates row-level security policy for table "test_sessions"';
  c_invite  constant text := 'new row violates row-level security policy for table "session_invitations"';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  SELECT v::uuid INTO v_b FROM _fx WHERE k = 'B';
  SELECT v::uuid INTO v_p FROM _fx WHERE k = 'p';
  PERFORM set_config('request.headers', '{}', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_b::text)::text, true);

  -- ── 1 to 5. everybody who runs sessions today still can ───
  -- RETURNING, because the client reads the row back.
  FOR r IN SELECT * FROM (VALUES
      (1, 'own',      'the owner creates a session on their template'),
      (2, 'member',   'an organization member creates a session on its template'),
      (3, 'assigned', 'a student assigned to the template creates a session'),
      (4, 'group',    'a student in the group of the template creates a session'),
      (5, 'public',   'a public template of another person can be run')
    ) AS x(seq, k, name) ORDER BY x.seq LOOP
    BEGIN
      SELECT v::uuid INTO v_tpl FROM _fx WHERE k = r.k;
      INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
        VALUES (v_tpl, v_p, 'ZZ evaluator', v_b, 'planned') RETURNING id INTO v_id;
      INSERT INTO _fx VALUES ('s_' || r.k, v_id::text);
      INSERT INTO _result VALUES (r.seq, r.name, 'PASS', 'created');
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO _result VALUES (r.seq, r.name, 'FAIL', SQLERRM);
    END;
  END LOOP;

  -- ── 6 to 8. a template that is closed to B ────────────────
  FOR r IN SELECT * FROM (VALUES
      (6, 'private',    'a private template of another person is refused'),
      (7, 'foreign',    'a template of an organization B is not in is refused'),
      (8, 'unassigned', 'a template the student is not assigned to is refused')
    ) AS x(seq, k, name) ORDER BY x.seq LOOP
    BEGIN
      SELECT v::uuid INTO v_tpl FROM _fx WHERE k = r.k;
      INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
        VALUES (v_tpl, v_p, 'ZZ evaluator', v_b, 'planned');
      INSERT INTO _result VALUES (r.seq, r.name, 'FAIL', 'insert succeeded');
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO _result VALUES (r.seq, r.name,
        CASE WHEN SQLERRM = c_session THEN 'PASS' ELSE 'FAIL' END, SQLERRM);
    END;
  END LOOP;

  -- ── 9. invitations to the same five templates ─────────────
  BEGIN
    n := 0;
    FOR r IN SELECT k, v::uuid AS tpl FROM _fx
              WHERE k IN ('own', 'member', 'assigned', 'group', 'public') LOOP
      INSERT INTO session_invitations
          (template_id, user_id, code, evaluator_name, selected_task_ids)
        VALUES (r.tpl, v_b,
                CASE r.k WHEN 'own' THEN (SELECT v FROM _fx WHERE k = 'code')
                         WHEN 'public' THEN (SELECT v FROM _fx WHERE k = 'code_public')
                         ELSE 'zzac' || substr(md5(random()::text), 1, 10) END,
                'ZZ evaluator', '{}'::uuid[])
        RETURNING id INTO v_id;
      n := n + 1;
    END LOOP;
    INSERT INTO _result VALUES (9, 'the same five templates can be shared by link',
      CASE WHEN n = 5 THEN 'PASS' ELSE 'FAIL' END, 'invitations=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (9, 'the same five templates can be shared by link', 'FAIL', SQLERRM);
  END;

  -- ── 10. a link to a closed template ───────────────────────
  -- With one, B could read the template and send participants into it.
  v_msg := NULL; n := 0;
  FOR r IN SELECT k, v::uuid AS tpl FROM _fx WHERE k IN ('private', 'foreign', 'unassigned') LOOP
    BEGIN
      INSERT INTO session_invitations
          (template_id, user_id, code, evaluator_name, selected_task_ids)
        VALUES (r.tpl, v_b, 'zzac' || substr(md5(random()::text), 1, 10), 'ZZ evaluator', '{}'::uuid[]);
      v_msg := coalesce(v_msg || ', ', 'insert succeeded: ') || r.k;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = c_invite THEN n := n + 1; ELSE v_msg := SQLERRM; END IF;
    END;
  END LOOP;
  INSERT INTO _result VALUES (10, 'an invitation to a closed template is refused',
    CASE WHEN n = 3 THEN 'PASS' ELSE 'FAIL' END, coalesce(v_msg, 'refused=' || n));

  -- ── 11. nor by moving a link that exists ──────────────────
  BEGIN
    INSERT INTO session_invitations
        (template_id, user_id, code, evaluator_name, selected_task_ids)
      VALUES ((SELECT v::uuid FROM _fx WHERE k = 'own'), v_b,
              'zzac' || substr(md5(random()::text), 1, 10), 'ZZ evaluator', '{}'::uuid[])
      RETURNING id INTO v_id;
    UPDATE session_invitations SET template_id = (SELECT v::uuid FROM _fx WHERE k = 'private')
     WHERE id = v_id;
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO _result VALUES (11, 'an invitation cannot be moved to another template',
      'FAIL', 'update succeeded, rows=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (11, 'an invitation cannot be moved to another template',
      CASE WHEN SQLERRM = 'the template of an invitation cannot be changed' THEN 'PASS' ELSE 'FAIL' END,
      SQLERRM);
  END;

  -- ── 12. a session cannot be moved, not even to B's own ────
  n := 0; v_msg := NULL;
  FOR r IN SELECT k, v::uuid AS tpl FROM _fx WHERE k IN ('private', 'own2') LOOP
    BEGIN
      INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
        VALUES ((SELECT v::uuid FROM _fx WHERE k = 'own'), v_p, 'ZZ evaluator', v_b, 'planned')
        RETURNING id INTO v_id;
      UPDATE test_sessions SET template_id = r.tpl WHERE id = v_id;
      v_msg := coalesce(v_msg || ', ', 'update succeeded: ') || r.k;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'the template of a session cannot be changed' THEN n := n + 1;
      ELSE v_msg := SQLERRM; END IF;
    END;
  END LOOP;
  INSERT INTO _result VALUES (12, 'a session cannot be moved to another template',
    CASE WHEN n = 2 THEN 'PASS' ELSE 'FAIL' END, coalesce(v_msg, 'refused=' || n));

  -- ── 13. saving a whole session, template included ─────────
  BEGIN
    UPDATE test_sessions SET template_id = template_id, status = 'in_progress', notes = 'ZZ'
     WHERE id = (SELECT v::uuid FROM _fx WHERE k = 's_own');
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO _result VALUES (13, 'an update that repeats the same template is fine',
      CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'rows=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (13, 'an update that repeats the same template is fine', 'FAIL', SQLERRM);
  END;

  -- For checks 20 to 22: a session and a link made while B was a member.
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'left';
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
    VALUES (v_tpl, v_p, 'ZZ evaluator', v_b, 'in_progress') RETURNING id INTO v_left_s;
  INSERT INTO session_invitations (template_id, user_id, code, evaluator_name, selected_task_ids)
    VALUES (v_tpl, v_b, (SELECT v FROM _fx WHERE k = 'code_left'), 'ZZ evaluator', '{}'::uuid[]);
  INSERT INTO _fx VALUES ('s_left', v_left_s::text);

  -- ── 17, 18. consent the evaluator records ─────────────────
  -- The insert is refused; the session page's update, on the same study, works.
  BEGIN
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status,
                               consent_method, consent_text)
      VALUES ((SELECT v::uuid FROM _fx WHERE k = 'own'), v_p, 'ZZ evaluator', v_b, 'planned',
              'recorded_by_evaluator', 'Taking part is voluntary.');
    INSERT INTO _result VALUES (18, 'recorded_by_evaluator consent is refused on insert', 'FAIL', 'insert succeeded');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (18, 'recorded_by_evaluator consent is refused on insert',
      CASE WHEN SQLERRM = 'recorded_by_evaluator consent is recorded on an existing session'
           THEN 'PASS' ELSE 'FAIL' END, SQLERRM);
  END;
  BEGIN
    UPDATE test_sessions
       SET consent_method = 'recorded_by_evaluator', consent_text = 'Taking part is voluntary.'
     WHERE id = (SELECT v::uuid FROM _fx WHERE k = 's_own')
     RETURNING consent_text_kept, consent_method INTO r;
    INSERT INTO _result VALUES (17, 'recorded_by_evaluator consent works on update',
      CASE WHEN r.consent_text_kept AND r.consent_method = 'recorded_by_evaluator'
           THEN 'PASS' ELSE 'FAIL' END, 'kept=' || coalesce(r.consent_text_kept::text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (17, 'recorded_by_evaluator consent works on update', 'FAIL', SQLERRM);
  END;
END $creator$;

RESET ROLE;

-- ── as an anonymous participant holding B's invitation code ─
SET LOCAL ROLE anon;

DO $join$
DECLARE
  v_b uuid; v_own uuid; v_code text; v_jc text; v_p uuid; v_s uuid; v_tr uuid; v_task uuid;
  v_ok boolean; v_step text; r record; n int; v_msg text;
  c_session constant text := 'new row violates row-level security policy for table "test_sessions"';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  SELECT v::uuid INTO v_b FROM _fx WHERE k = 'B';
  SELECT v::uuid INTO v_own FROM _fx WHERE k = 'own';
  SELECT v::uuid INTO v_task FROM _fx WHERE k = 'task';
  SELECT v INTO v_code FROM _fx WHERE k = 'code';
  PERFORM set_config('request.jwt.claims', '{}', true);

  -- ── 14. the whole join flow, with the headers the client sends ──
  -- The page puts the code of the link in both headers. After the participant
  -- is written the join header becomes the new session's own code.
  v_p := gen_random_uuid();
  v_jc := 'zzacj' || substr(md5(random()::text), 1, 10);
  BEGIN
    v_step := 'participant';
    PERFORM set_config('request.headers',
      json_build_object('x-invite-code', v_code, 'x-join-code', v_code)::text, true);
    INSERT INTO participants (id, name, user_id, is_anonymous) VALUES (v_p, 'ZZ access joiner', v_b, false);
    v_step := 'session';
    PERFORM set_config('request.headers',
      json_build_object('x-invite-code', v_code, 'x-join-code', v_jc)::text, true);
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status,
                               join_code, consent_method, consent_text)
      VALUES (v_own, v_p, 'ZZ evaluator', v_b, 'planned', v_jc, 'join_form', 'Taking part is voluntary.')
      RETURNING id INTO v_s;
    v_step := 'skeletons';
    INSERT INTO task_results (session_id, task_id, sort_order) VALUES (v_s, v_task, 0);
    INSERT INTO interview_answers (session_id, question_id)
      VALUES (v_s, (SELECT v::uuid FROM _fx WHERE k = 'iq'));
    v_step := 'consume';
    v_ok := consume_invitation(v_code);
    v_step := 'answers';
    SELECT id INTO v_tr FROM task_results WHERE session_id = v_s;
    INSERT INTO task_question_answers (task_result_id, question_id, answer_text)
      VALUES (v_tr, (SELECT v::uuid FROM _fx WHERE k = 'q'), 'ZZ answer');
    UPDATE interview_answers SET answer_text = 'ZZ interview answer' WHERE session_id = v_s;
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO _result VALUES (14, 'an anonymous participant joins by link and answers',
      CASE WHEN v_ok AND n = 1 AND v_tr IS NOT NULL THEN 'PASS' ELSE 'FAIL' END,
      'consumed=' || coalesce(v_ok::text, 'null') || ' interview rows=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (14, 'an anonymous participant joins by link and answers',
      'FAIL', v_step || ': ' || SQLERRM);
  END;

  -- ── 15. the code opens only the template it was made for ──
  n := 0; v_msg := NULL;
  FOR r IN SELECT k, v::uuid AS tpl FROM _fx WHERE k IN ('private', 'foreign', 'own2') LOOP
    v_jc := 'zzacj' || substr(md5(random()::text), 1, 10);
    PERFORM set_config('request.headers',
      json_build_object('x-invite-code', v_code, 'x-join-code', v_jc)::text, true);
    BEGIN
      INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status, join_code)
        VALUES (r.tpl, (SELECT v::uuid FROM _fx WHERE k = 'p'), 'ZZ evaluator', v_b, 'planned', v_jc);
      v_msg := coalesce(v_msg || ', ', 'insert succeeded: ') || r.k;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = c_session THEN n := n + 1; ELSE v_msg := SQLERRM; END IF;
    END;
  END LOOP;
  INSERT INTO _result VALUES (15, 'an invitation code used with another template is refused',
    CASE WHEN n = 3 THEN 'PASS' ELSE 'FAIL' END, coalesce(v_msg, 'refused=' || n));

  -- ── 23. a link to somebody else's public template ─────────
  v_jc := (SELECT v FROM _fx WHERE k = 'code_public');
  BEGIN
    PERFORM set_config('request.headers',
      json_build_object('x-invite-code', v_jc, 'x-join-code', 'zz3' || v_jc)::text, true);
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status, join_code)
      VALUES ((SELECT v::uuid FROM _fx WHERE k = 'public'), (SELECT v::uuid FROM _fx WHERE k = 'p'),
              'ZZ evaluator', v_b, 'planned', 'zz3' || v_jc)
      RETURNING id INTO v_s;
    INSERT INTO _result VALUES (23, 'a participant joins by a link to a public template', 'PASS', 'created');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (23, 'a participant joins by a link to a public template', 'FAIL', SQLERRM);
  END;
END $join$;

RESET ROLE;

-- ── as A, signed in, opening B's link like any participant ──
SET LOCAL ROLE authenticated;

DO $signedin$
DECLARE
  v_a uuid; v_b uuid; v_code text; v_jc text; v_s uuid;
  c_session constant text := 'new row violates row-level security policy for table "test_sessions"';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  SELECT v::uuid INTO v_a FROM _fx WHERE k = 'A';
  SELECT v::uuid INTO v_b FROM _fx WHERE k = 'B';
  SELECT v INTO v_code FROM _fx WHERE k = 'code';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);

  -- ── 25. somebody signed in can take part too ──────────────
  v_jc := 'zzacj' || substr(md5(random()::text), 1, 10);
  PERFORM set_config('request.headers',
    json_build_object('x-invite-code', v_code, 'x-join-code', v_jc)::text, true);
  BEGIN
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status, join_code)
      VALUES ((SELECT v::uuid FROM _fx WHERE k = 'own'), (SELECT v::uuid FROM _fx WHERE k = 'p'),
              'ZZ evaluator', v_b, 'planned', v_jc)
      RETURNING id INTO v_s;
    INSERT INTO _result VALUES (25, 'somebody signed in joins by link', 'PASS', 'created');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (25, 'somebody signed in joins by link', 'FAIL', SQLERRM);
  END;

  -- ── 16. signed in, the code still opens only its own template ──
  -- A signed-in caller is checked by both insert policies, so both must refuse.
  -- The template is A's own: A may run it, but not in B's name.
  v_jc := 'zzacj' || substr(md5(random()::text), 1, 10);
  PERFORM set_config('request.headers',
    json_build_object('x-invite-code', v_code, 'x-join-code', v_jc)::text, true);
  BEGIN
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status, join_code)
      VALUES ((SELECT v::uuid FROM _fx WHERE k = 'private'), (SELECT v::uuid FROM _fx WHERE k = 'p'),
              'ZZ evaluator', v_b, 'planned', v_jc);
    INSERT INTO _result VALUES (16, 'signed in, a code used with another template is refused',
      'FAIL', 'insert succeeded');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (16, 'signed in, a code used with another template is refused',
      CASE WHEN SQLERRM = c_session THEN 'PASS' ELSE 'FAIL' END, SQLERRM);
  END;

  -- ── 24. holding a code does not let them run the study ────
  BEGIN
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
      VALUES ((SELECT v::uuid FROM _fx WHERE k = 'own'), (SELECT v::uuid FROM _fx WHERE k = 'p'),
              'ZZ evaluator', v_a, 'planned');
    INSERT INTO _result VALUES (24, 'holding a code does not make its template one to run',
      'FAIL', 'insert succeeded');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (24, 'holding a code does not make its template one to run',
      CASE WHEN SQLERRM = c_session THEN 'PASS' ELSE 'FAIL' END, SQLERRM);
  END;
END $signedin$;

RESET ROLE;

-- ── B leaves the organization in the middle of a session ────
DO $leave$
BEGIN
  DELETE FROM organization_members
   WHERE org_id = (SELECT v::uuid FROM _fx WHERE k = 'org_l')
     AND user_id = (SELECT v::uuid FROM _fx WHERE k = 'B');
END $leave$;

SET LOCAL ROLE authenticated;

DO $after$
DECLARE
  v_b uuid; v_s uuid; v_tpl uuid; n int; r record;
  c_session constant text := 'new row violates row-level security policy for table "test_sessions"';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  SELECT v::uuid INTO v_b FROM _fx WHERE k = 'B';
  SELECT v::uuid INTO v_s FROM _fx WHERE k = 's_left';
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'left';
  PERFORM set_config('request.headers', '{}', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_b::text)::text, true);

  -- ── 19. no new session there ──────────────────────────────
  BEGIN
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
      VALUES (v_tpl, (SELECT v::uuid FROM _fx WHERE k = 'p'), 'ZZ evaluator', v_b, 'planned');
    INSERT INTO _result VALUES (19, 'after leaving, a new session there is refused', 'FAIL', 'insert succeeded');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (19, 'after leaving, a new session there is refused',
      CASE WHEN SQLERRM = c_session THEN 'PASS' ELSE 'FAIL' END, SQLERRM);
  END;

  -- ── 20. but the one already running can be finished ───────
  BEGIN
    UPDATE test_sessions SET status = 'completed', completed_at = now(), notes = 'ZZ finished'
     WHERE id = v_s;
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO _result VALUES (20, 'a moderator who lost access still finishes the session',
      CASE WHEN n = 1 AND (SELECT status FROM test_sessions WHERE id = v_s) = 'completed'
           THEN 'PASS' ELSE 'FAIL' END, 'rows=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (20, 'a moderator who lost access still finishes the session', 'FAIL', SQLERRM);
  END;

  -- ── 21. with the consent given on paper ───────────────────
  BEGIN
    UPDATE test_sessions
       SET consent_method = 'recorded_by_evaluator', consent_text = 'Taking part is voluntary.'
     WHERE id = v_s
     RETURNING consent_method, consent_text_kept INTO r;
    INSERT INTO _result VALUES (21, 'and still records the consent of that session',
      CASE WHEN r.consent_text_kept THEN 'PASS' ELSE 'FAIL' END,
      'method=' || coalesce(r.consent_method, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (21, 'and still records the consent of that session', 'FAIL', SQLERRM);
  END;

  -- ── 22. and can switch off the link they had shared ───────
  BEGIN
    UPDATE session_invitations SET is_active = false
     WHERE code = (SELECT v FROM _fx WHERE k = 'code_left');
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO _result VALUES (22, 'and can switch off the link they had shared',
      CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'rows=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (22, 'and can switch off the link they had shared', 'FAIL', SQLERRM);
  END;
END $after$;

RESET ROLE;

-- ── who may call what ───────────────────────────────────────
DO $grants$
DECLARE v_open text; v_shut text; f regprocedure; g regprocedure;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;

  -- ── 26. only signed-in users need these ───────────────────
  SELECT string_agg(x, ', ') INTO v_open
    FROM unnest(ARRAY['set_participant_text_ai(uuid,boolean)', 'session_participant_text_allowed(uuid)',
                      'sessions_with_participant_text_ai(uuid)', 'template_ai_enabled(uuid)',
                      'template_synthesis_started(uuid)']) x
   WHERE has_function_privilege('anon', x, 'EXECUTE');
  SELECT string_agg(x, ', ') INTO v_shut
    FROM unnest(ARRAY['set_participant_text_ai(uuid,boolean)', 'session_participant_text_allowed(uuid)',
                      'sessions_with_participant_text_ai(uuid)', 'template_ai_enabled(uuid)',
                      'template_synthesis_started(uuid)']) x
   WHERE NOT has_function_privilege('authenticated', x, 'EXECUTE')
      OR NOT has_function_privilege('service_role', x, 'EXECUTE');
  INSERT INTO _result VALUES (26, 'the functions of 059 and 066 for signed-in users are closed to anon',
    CASE WHEN v_open IS NULL AND v_shut IS NULL THEN 'PASS' ELSE 'FAIL' END,
    'open to anon: ' || coalesce(v_open, 'none') || '; lost by the rest: ' || coalesce(v_shut, 'none'));

  -- ── 27. the new helper too ────────────────────────────────
  f := to_regprocedure('public.can_run_template(uuid)');
  INSERT INTO _result VALUES (27, 'anon cannot ask can_run_template, a signed-in user can',
    CASE WHEN f IS NOT NULL AND NOT has_function_privilege('anon', f, 'EXECUTE')
          AND has_function_privilege('authenticated', f, 'EXECUTE')
         THEN 'PASS' ELSE 'FAIL' END,
    CASE WHEN f IS NULL THEN 'the function does not exist' ELSE 'exists' END);

  -- ── 28. what a participant needs stays open ───────────────
  -- ── 50. and the one the templates insert policy asks ──────
  g := to_regprocedure('public.can_create_template_in(uuid,uuid)');
  INSERT INTO _result VALUES (50, 'anon cannot ask can_create_template_in, a signed-in user can',
    CASE WHEN g IS NOT NULL AND NOT has_function_privilege('anon', g, 'EXECUTE')
          AND has_function_privilege('authenticated', g, 'EXECUTE')
         THEN 'PASS' ELSE 'FAIL' END,
    CASE WHEN g IS NULL THEN 'the function does not exist' ELSE 'exists' END);

  INSERT INTO _result VALUES (28, 'anon keeps the consent clause and the join helpers',
    CASE WHEN has_function_privilege('anon', 'ai_consent_clause()', 'EXECUTE')
          AND has_function_privilege('anon', 'anon_invite_owner()', 'EXECUTE')
          AND has_function_privilege('anon', 'anon_can_read_template(uuid)', 'EXECUTE')
          -- 067's own helper, missing without it: false there, not an error.
          AND coalesce(has_function_privilege('anon', to_regprocedure('public.anon_invite_is_for_template(uuid)'), 'EXECUTE'), false)
          AND has_function_privilege('anon', 'consume_invitation(text)', 'EXECUTE')
         THEN 'PASS' ELSE 'FAIL' END, '');
END $grants$;

-- ── as the service role, which row-level security leaves alone ─
SET LOCAL ROLE service_role;

DO $service$
DECLARE v_s uuid; v_to uuid; n int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  -- ── 29. an administrator can still repair a row ───────────
  BEGIN
    SELECT v::uuid INTO v_s FROM _fx WHERE k = 's_member';
    SELECT v::uuid INTO v_to FROM _fx WHERE k = 'private';
    UPDATE test_sessions SET template_id = v_to WHERE id = v_s;
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO _result VALUES (29, 'the service role can still move a session',
      CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'rows=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (29, 'the service role can still move a session', 'FAIL', SQLERRM);
  END;
END $service$;

RESET ROLE;

DO $owner_role$
DECLARE v_s uuid; v_to uuid; n int; v_org uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  -- ── 30. so can the SQL editor, and deleting an organization ──
  -- The foreign key clears org_id on the session. The template goes with it,
  -- as templates.org_id does the same.
  BEGIN
    SELECT v::uuid INTO v_s FROM _fx WHERE k = 's_assigned';
    SELECT v::uuid INTO v_to FROM _fx WHERE k = 'own2';
    UPDATE test_sessions SET template_id = v_to WHERE id = v_s;
    GET DIAGNOSTICS n = ROW_COUNT;
    DELETE FROM organizations WHERE id = (SELECT v::uuid FROM _fx WHERE k = 'org_l');
    SELECT org_id INTO v_org FROM test_sessions WHERE id = (SELECT v::uuid FROM _fx WHERE k = 's_left');
    INSERT INTO _result VALUES (30, 'the SQL editor can move a session, and deleting an organization works',
      CASE WHEN n = 1 AND v_org IS NULL THEN 'PASS' ELSE 'FAIL' END,
      'rows=' || n || ' org=' || coalesce(v_org::text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (30, 'the SQL editor can move a session, and deleting an organization works',
      'FAIL', SQLERRM);
  END;
END $owner_role$;

-- ── the organization of a session, as B, signed in ──────────
SET LOCAL ROLE authenticated;

DO $org_b$
DECLARE
  v_b uuid; v_p uuid; v_s uuid; v_was uuid; v_now uuid; v_now2 uuid; n int; v_msg text; r record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  SELECT v::uuid INTO v_b FROM _fx WHERE k = 'B';
  SELECT v::uuid INTO v_p FROM _fx WHERE k = 'p';
  SELECT v::uuid INTO v_s FROM _fx WHERE k = 's_group';
  PERFORM set_config('request.headers', '{}', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_b::text)::text, true);

  -- ── 31. whoever ran it cannot move it to an organization ──
  -- To their own, which would make them its instructor; to a stranger's; to none.
  n := 0; v_msg := NULL;
  FOR r IN SELECT * FROM (VALUES ('org_b'), ('org_x'), ('none')) AS x(k) LOOP
    BEGIN
      UPDATE test_sessions SET org_id = (SELECT v::uuid FROM _fx WHERE k = r.k) WHERE id = v_s;
      v_msg := coalesce(v_msg || ', ', 'update succeeded: ') || r.k
        || CASE WHEN instructs_session(v_s) THEN ' (now its instructor)' ELSE '' END;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'the organization of a session follows its template' THEN n := n + 1;
      ELSE v_msg := SQLERRM; END IF;
    END;
  END LOOP;
  INSERT INTO _result VALUES (31, 'whoever ran a session cannot change its organization',
    CASE WHEN n = 3 AND NOT instructs_session(v_s) THEN 'PASS' ELSE 'FAIL' END,
    coalesce(v_msg, 'refused=' || n));

  -- ── 32. saving a whole session, organization included ─────
  BEGIN
    UPDATE test_sessions SET org_id = org_id, notes = 'ZZ' WHERE id = v_s;
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO _result VALUES (32, 'an update that repeats the same organization is fine',
      CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'rows=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (32, 'an update that repeats the same organization is fine', 'FAIL', SQLERRM);
  END;

  -- ── 33. on insert the template decides, not the client ────
  BEGIN
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, org_id)
      VALUES ((SELECT v::uuid FROM _fx WHERE k = 'member'), v_p, 'ZZ evaluator', v_b,
              (SELECT v::uuid FROM _fx WHERE k = 'org_b')) RETURNING id, org_id INTO v_s, v_now;
    INSERT INTO _fx VALUES ('s_org_m', v_s::text);
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, org_id)
      VALUES ((SELECT v::uuid FROM _fx WHERE k = 'own'), v_p, 'ZZ evaluator', v_b,
              (SELECT v::uuid FROM _fx WHERE k = 'org_b')) RETURNING org_id INTO v_now2;
    INSERT INTO _result VALUES (33, 'an organization sent on insert is replaced by that of the template',
      CASE WHEN v_now = (SELECT v::uuid FROM _fx WHERE k = 'org_m') AND v_now2 IS NULL
           THEN 'PASS' ELSE 'FAIL' END, 'of a template without one: ' || coalesce(v_now2::text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (33, 'an organization sent on insert is replaced by that of the template', 'FAIL', SQLERRM);
  END;

  -- ── 34. set_template_org moves the sessions, in and out ───
  BEGIN
    SELECT v::uuid INTO v_s FROM _fx WHERE k = 's_own';
    PERFORM set_template_org((SELECT v::uuid FROM _fx WHERE k = 'own'), (SELECT v::uuid FROM _fx WHERE k = 'org_m'));
    SELECT org_id INTO v_was FROM test_sessions WHERE id = v_s;
    PERFORM set_template_org((SELECT v::uuid FROM _fx WHERE k = 'own'), NULL);
    SELECT org_id INTO v_now FROM test_sessions WHERE id = v_s;
    INSERT INTO _result VALUES (34, 'sharing a template and taking it back move its sessions',
      CASE WHEN v_was = (SELECT v::uuid FROM _fx WHERE k = 'org_m') AND v_now IS NULL
           THEN 'PASS' ELSE 'FAIL' END,
      'shared=' || (v_was IS NOT NULL) || ' taken back=' || (v_now IS NULL));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (34, 'sharing a template and taking it back move its sessions', 'FAIL', SQLERRM);
  END;

  -- ── 35. leaving an organization ───────────────────────────
  BEGIN
    DELETE FROM organization_members
     WHERE org_id = (SELECT v::uuid FROM _fx WHERE k = 'org_m') AND user_id = v_b;
    GET DIAGNOSTICS n = ROW_COUNT;
    SELECT org_id INTO v_now FROM test_sessions WHERE id = (SELECT v::uuid FROM _fx WHERE k = 's_org_m');
    INSERT INTO _result VALUES (35, 'leaving an organization works and leaves the session in it',
      CASE WHEN n = 1 AND v_now = (SELECT v::uuid FROM _fx WHERE k = 'org_m') THEN 'PASS' ELSE 'FAIL' END,
      'rows=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (35, 'leaving an organization works and leaves the session in it', 'FAIL', SQLERRM);
  END;
END $org_b$;

-- ── and as A, who owns the organizations ────────────────────
DO $org_a$
DECLARE v_a uuid; v_s uuid; v_was uuid; v_now uuid; n int; v_ok boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  SELECT v::uuid INTO v_a FROM _fx WHERE k = 'A';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);

  -- ── 36. set_template_group, on a template without an organization ──
  BEGIN
    v_ok := set_template_group((SELECT v::uuid FROM _fx WHERE k = 'public'), (SELECT v::uuid FROM _fx WHERE k = 'grp'));
    SELECT v::uuid INTO v_s FROM _fx WHERE k = 's_public';
    SELECT org_id INTO v_now FROM test_sessions WHERE id = v_s;
    INSERT INTO _result VALUES (36, 'putting a template in a group moves its sessions',
      CASE WHEN v_ok AND v_now = (SELECT v::uuid FROM _fx WHERE k = 'org_s') THEN 'PASS' ELSE 'FAIL' END,
      'returned=' || coalesce(v_ok::text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (36, 'putting a template in a group moves its sessions', 'FAIL', SQLERRM);
  END;

  -- ── 37. the owner deletes the organization, as the page does ──
  -- The foreign key clears org_id on the session.
  BEGIN
    DELETE FROM organizations WHERE id = (SELECT v::uuid FROM _fx WHERE k = 'org_m');
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO _fx VALUES ('deleted', n::text);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (37, 'the owner deletes an organization and its sessions stay', 'FAIL', SQLERRM);
  END;
END $org_a$;

RESET ROLE;

DO $org_editor$
DECLARE v_s uuid; v_to uuid; v_now uuid; n int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  -- Read here, because A can no longer see the session.
  IF EXISTS (SELECT 1 FROM _fx WHERE k = 'deleted') THEN
    SELECT count(*) INTO n FROM test_sessions
     WHERE id = (SELECT v::uuid FROM _fx WHERE k = 's_org_m') AND org_id IS NULL;
    INSERT INTO _result VALUES (37, 'the owner deletes an organization and its sessions stay',
      CASE WHEN n = 1 AND (SELECT v FROM _fx WHERE k = 'deleted') = '1' THEN 'PASS' ELSE 'FAIL' END,
      'sessions without an organization=' || n);
  END IF;

  -- ── 38. the SQL editor can still repair a row ─────────────
  BEGIN
    SELECT v::uuid INTO v_s FROM _fx WHERE k = 's_org_m';
    SELECT v::uuid INTO v_to FROM _fx WHERE k = 'org_s';
    UPDATE test_sessions SET org_id = v_to WHERE id = v_s RETURNING org_id INTO v_now;
    INSERT INTO _result VALUES (38, 'the SQL editor can still set the organization of a session',
      CASE WHEN v_now = v_to THEN 'PASS' ELSE 'FAIL' END, '');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (38, 'the SQL editor can still set the organization of a session', 'FAIL', SQLERRM);
  END;
END $org_editor$;

SET LOCAL ROLE service_role;

DO $org_service$
DECLARE n int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  -- ── 39. and the service role ──────────────────────────────
  BEGIN
    UPDATE test_sessions SET org_id = NULL WHERE id = (SELECT v::uuid FROM _fx WHERE k = 's_org_m');
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO _result VALUES (39, 'so can the service role',
      CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'rows=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (39, 'so can the service role', 'FAIL', SQLERRM);
  END;
END $org_service$;

RESET ROLE;

-- ── the organization of a template, as B, signed in ─────────
SET LOCAL ROLE authenticated;

DO $tpl_b$
DECLARE
  v_b uuid; v_tpl uuid; v_id uuid; v_org_s uuid; n int; v_msg text; v_ok boolean; r record;
  c_msg constant text := 'a template changes organization or group only through set_template_org and set_template_group';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  SELECT v::uuid INTO v_b FROM _fx WHERE k = 'B';
  SELECT v::uuid INTO v_org_s FROM _fx WHERE k = 'org_s';
  PERFORM set_config('request.headers', '{}', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_b::text)::text, true);

  -- ── 40. an assigned student takes the project to an organization of their own ──
  -- The policy of 042 lets them edit the template. Once it is in their
  -- organization, set_template_group would bring the sessions along.
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'assigned';
  BEGIN
    UPDATE templates SET org_id = (SELECT v::uuid FROM _fx WHERE k = 'org_b') WHERE id = v_tpl;
    v_ok := set_template_group(v_tpl, (SELECT v::uuid FROM _fx WHERE k = 'grp_b'));
    -- Raised so that the block undoes it and the later checks start clean.
    RAISE EXCEPTION 'update succeeded, then set_template_group=%', v_ok;
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (40, 'an assigned student cannot take the project to their own organization',
      CASE WHEN SQLERRM = c_msg
            AND NOT set_template_group(v_tpl, (SELECT v::uuid FROM _fx WHERE k = 'grp_b'))
           THEN 'PASS' ELSE 'FAIL' END, SQLERRM);
  END;

  -- ── 49. nor by becoming its creator first ─────────────────
  -- set_template_org asks who created the template, so taking that over would
  -- open the same way by the front door.
  BEGIN
    UPDATE templates SET user_id = v_b WHERE id = v_tpl;
    v_ok := set_template_org(v_tpl, (SELECT v::uuid FROM _fx WHERE k = 'org_b'));
    RAISE EXCEPTION 'update succeeded, then set_template_org=%', v_ok;
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (49, 'an assigned student cannot make themselves the creator',
      CASE WHEN SQLERRM = 'the creator of a template cannot be changed' THEN 'PASS' ELSE 'FAIL' END, SQLERRM);
  END;

  -- ── 41. nor the group, nor an owner their own template ────
  -- Each on a template B may edit: own is B's, group is the class's.
  n := 0; v_msg := NULL;
  FOR r IN SELECT * FROM (VALUES ('own', 'org_x', 'none'), ('group', 'org_s', 'grp_b'),
                                 ('group', 'org_s', 'none')) AS x(tpl, org, grp) LOOP
    BEGIN
      UPDATE templates SET org_id = (SELECT v::uuid FROM _fx WHERE k = r.org),
                           org_group_id = (SELECT v::uuid FROM _fx WHERE k = r.grp)
       WHERE id = (SELECT v::uuid FROM _fx WHERE k = r.tpl);
      RAISE EXCEPTION 'update succeeded: % to %/%', r.tpl, r.org, r.grp;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = c_msg THEN n := n + 1; ELSE v_msg := concat_ws(', ', v_msg, SQLERRM); END IF;
    END;
  END LOOP;
  INSERT INTO _result VALUES (41, 'nor put a template in a stranger''s organization, or change its group',
    CASE WHEN n = 3 THEN 'PASS' ELSE 'FAIL' END, coalesce(v_msg, 'refused=' || n));

  -- ── 42. the rest of a shared template stays editable ──────
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'unassigned';
  BEGIN
    UPDATE templates SET description = 'ZZ edited', org_id = org_id, org_group_id = org_group_id
     WHERE id = (SELECT v::uuid FROM _fx WHERE k = 'group') OR id = v_tpl;
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO _result VALUES (42, 'a student still edits their project, and only theirs',
      CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'rows=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (42, 'a student still edits their project, and only theirs', 'FAIL', SQLERRM);
  END;

  -- ── 43. a template cannot be born where B does not belong ──
  -- A stranger's organization, a group without its organization, and a group
  -- of another organization than the one named.
  n := 0; v_msg := NULL;
  FOR r IN SELECT * FROM (VALUES ('org_x', 'none'), ('none', 'grp'), ('org_b', 'grp')) AS x(org, grp) LOOP
    BEGIN
      INSERT INTO templates (name, user_id, org_id, org_group_id)
        VALUES ('ZZ access born inside', v_b, (SELECT v::uuid FROM _fx WHERE k = r.org),
                (SELECT v::uuid FROM _fx WHERE k = r.grp));
      RAISE EXCEPTION 'insert succeeded: %/%', r.org, r.grp;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = 'new row violates row-level security policy for table "templates"' THEN n := n + 1;
      ELSE v_msg := concat_ws(', ', v_msg, SQLERRM); END IF;
    END;
  END LOOP;
  INSERT INTO _result VALUES (43, 'a new template cannot name an organization or group B is not in',
    CASE WHEN n = 3 THEN 'PASS' ELSE 'FAIL' END, coalesce(v_msg, 'refused=' || n));

  -- ── 48. where they do belong, it can ──────────────────────
  BEGIN
    INSERT INTO templates (name, user_id, org_id) VALUES
      ('ZZ access born inside', v_b, (SELECT v::uuid FROM _fx WHERE k = 'org_b')) RETURNING id INTO v_id;
    INSERT INTO _fx VALUES ('made own org', v_id::text);
    INSERT INTO templates (name, user_id, org_id, org_group_id) VALUES
      ('ZZ access born inside', v_b, v_org_s, (SELECT v::uuid FROM _fx WHERE k = 'grp')) RETURNING id INTO v_id;
    INSERT INTO _fx VALUES ('made own group', v_id::text);
    INSERT INTO _result VALUES (48, 'a new template can name an organization and group B is in', 'PASS', 'created');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (48, 'a new template can name an organization and group B is in', 'FAIL', SQLERRM);
  END;

  -- ── 44. create, then share, as the pages do ───────────────
  BEGIN
    INSERT INTO templates (name, user_id) VALUES ('ZZ access shared', v_b) RETURNING id INTO v_id;
    INSERT INTO _fx VALUES ('made shared', v_id::text);
    v_ok := set_template_org(v_id, v_org_s);
    SELECT org_id, consent_text INTO r FROM templates WHERE id = v_id;
    INSERT INTO _result VALUES (44, 'creating and then sharing works, and takes the defaults of 051',
      CASE WHEN v_ok AND r.org_id = v_org_s AND r.consent_text = 'The text of the class.' THEN 'PASS' ELSE 'FAIL' END,
      'returned=' || coalesce(v_ok::text, 'null') || ' text=' || coalesce(r.consent_text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (44, 'creating and then sharing works, and takes the defaults of 051', 'FAIL', SQLERRM);
  END;
END $tpl_b$;

-- ── and as A, who owns the organization of the class ────────
DO $tpl_a$
DECLARE v_a uuid; v_tpl uuid; v_grp uuid; v_org uuid; v_in uuid; n int; v_ok1 boolean; v_ok2 boolean; v_ok3 boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  SELECT v::uuid INTO v_a FROM _fx WHERE k = 'A';
  SELECT v::uuid INTO v_grp FROM _fx WHERE k = 'grp';
  SELECT v::uuid INTO v_org FROM _fx WHERE k = 'org_s';
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'made shared';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);

  -- ── 45. the owner groups, ungroups and removes a student's template ──
  BEGIN
    v_ok1 := set_template_group(v_tpl, v_grp);
    SELECT org_group_id INTO v_in FROM templates WHERE id = v_tpl;
    v_ok2 := set_template_group(v_tpl, NULL);
    n := apply_org_defaults(v_org, false, true, false);
    v_ok3 := set_template_org(v_tpl, NULL);
    INSERT INTO _result VALUES (45, 'the owner of the organization groups, ungroups and removes a template',
      CASE WHEN v_ok1 AND v_in = v_grp AND v_ok2 AND n > 0 AND v_ok3 THEN 'PASS' ELSE 'FAIL' END,
      'defaults applied to ' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (45, 'the owner of the organization groups, ungroups and removes a template', 'FAIL', SQLERRM);
  END;

  -- ── 46. deleting the group, then the organization ─────────
  -- A created these templates, so A still reads them afterwards.
  BEGIN
    SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'group';
    DELETE FROM org_groups WHERE id = v_grp;
    SELECT org_group_id IS NULL AND org_id = v_org INTO v_ok1 FROM templates WHERE id = v_tpl;
    DELETE FROM organizations WHERE id = v_org;
    SELECT org_id IS NULL INTO v_ok2 FROM templates WHERE id = v_tpl;
    INSERT INTO _result VALUES (46, 'deleting a group and an organization lets go of the template',
      CASE WHEN v_ok1 AND v_ok2 THEN 'PASS' ELSE 'FAIL' END,
      'group=' || coalesce(v_ok1::text, 'null') || ' organization=' || coalesce(v_ok2::text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (46, 'deleting a group and an organization lets go of the template', 'FAIL', SQLERRM);
  END;
END $tpl_a$;

RESET ROLE;
SET LOCAL ROLE service_role;

DO $tpl_service$
DECLARE n int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'B') THEN RETURN; END IF;
  -- ── 47. the service role can still repair a template ──────
  BEGIN
    UPDATE templates SET org_id = (SELECT v::uuid FROM _fx WHERE k = 'org_x')
     WHERE id = (SELECT v::uuid FROM _fx WHERE k = 'own2');
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO _result VALUES (47, 'the service role can still move a template',
      CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'rows=' || n);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (47, 'the service role can still move a template', 'FAIL', SQLERRM);
  END;
END $tpl_service$;

RESET ROLE;

DO $clean$
DECLARE v_tpls uuid[]; v_orgs uuid[];
BEGIN
  SELECT array_agg(v::uuid) INTO v_tpls FROM _fx
   WHERE k IN ('own', 'own2', 'member', 'assigned', 'group', 'public', 'private',
               'foreign', 'unassigned', 'left')
      OR k LIKE 'made%';
  SELECT array_agg(v::uuid) INTO v_orgs FROM _fx WHERE k IN ('org_m', 'org_s', 'org_x', 'org_l', 'org_b');
  -- The participants of these sessions are all this script's own: the fixture's
  -- and the one that joined. test_sessions.template_id does not cascade, so the
  -- sessions go before the templates.
  DELETE FROM participants WHERE id IN
    (SELECT participant_id FROM test_sessions WHERE template_id = ANY (v_tpls));
  DELETE FROM test_sessions WHERE template_id = ANY (v_tpls);
  DELETE FROM participants WHERE id = (SELECT v::uuid FROM _fx WHERE k = 'p');
  DELETE FROM session_invitations WHERE template_id = ANY (v_tpls);
  DELETE FROM templates WHERE id = ANY (v_tpls);
  DELETE FROM organizations WHERE id = ANY (v_orgs);
END $clean$;

SELECT seq, check_name, outcome, left(detail, 100) AS detail FROM _result ORDER BY seq;

COMMIT;
