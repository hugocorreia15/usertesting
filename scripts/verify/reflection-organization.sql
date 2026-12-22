-- ============================================================
-- Verification for migration 070 (a reflection keeps its organization)
-- ============================================================
-- Paste into the SQL editor of a test database and run. Two scratch
-- organizations, a template, sessions and reflections; PASS/FAIL table;
-- everything it made is deleted.
--
--   A  created the template, is a member of the class, and owns an organization
--      of their own
--   B  a teammate, who ran the sessions
--   C  the instructor, who owns the class
--
-- The property under test is that taking a template to another organization does
-- not make its owner the reader of reflections written before, and that nothing
-- else about who reads a reflection (053) has changed.
--
-- A stamp is read through to_jsonb, so that the script runs to its end on a
-- database without 070. There, checks 2, 6, 8, 9, 10, 12, 15 and 16 fail. 2, 6
-- and 8 are the holes, 12 is the rule that a reflection stays with the
-- organization it was written in, and the others ask for what 070 adds. The
-- rest pass with and without it.

BEGIN;

CREATE TEMP TABLE _result(seq int, check_name text, outcome text, detail text) ON COMMIT DROP;
CREATE TEMP TABLE _fx(k text PRIMARY KEY, v uuid) ON COMMIT DROP;
GRANT ALL ON _result TO authenticated;
GRANT ALL ON _fx TO authenticated;

DO $fx$
DECLARE
  v_a uuid; v_b uuid; v_c uuid; v_class uuid; v_own uuid; v_tpl uuid; v_p uuid; v_s uuid; k text;
  long constant text := 'The participant looked for the menu first, not the button.';
BEGIN
  SELECT id INTO v_a FROM auth.users ORDER BY created_at LIMIT 1;
  SELECT id INTO v_b FROM auth.users WHERE id <> v_a ORDER BY created_at LIMIT 1;
  SELECT id INTO v_c FROM auth.users WHERE id NOT IN (v_a, v_b) ORDER BY created_at LIMIT 1;
  IF v_c IS NULL THEN
    INSERT INTO _result VALUES (0, 'setup', 'SKIP', 'needs three accounts');
    RETURN;
  END IF;

  INSERT INTO organizations (name, created_by) VALUES ('ZZ stamp class', v_c) RETURNING id INTO v_class;
  INSERT INTO organizations (name, created_by) VALUES ('ZZ stamp own', v_a) RETURNING id INTO v_own;
  INSERT INTO organization_members (org_id, user_id, role) VALUES
    (v_class, v_c, 'owner'), (v_class, v_a, 'member'), (v_class, v_b, 'member'), (v_own, v_a, 'owner');
  INSERT INTO templates (name, user_id, org_id) VALUES ('ZZ stamp template', v_a, v_class) RETURNING id INTO v_tpl;
  INSERT INTO participants (name, user_id) VALUES ('ZZ stamp participant', v_b) RETURNING id INTO v_p;

  INSERT INTO _fx VALUES ('A', v_a), ('B', v_b), ('C', v_c), ('class', v_class), ('own', v_own),
    ('tpl', v_tpl), ('p', v_p);
  -- One session for each story below.
  FOREACH k IN ARRAY ARRAY['s_done', 's_draft', 's_none', 's_away', 's_old'] LOOP
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id, status)
      VALUES (v_tpl, v_p, 'ZZ evaluator', v_b, 'completed') RETURNING id INTO v_s;
    INSERT INTO _fx VALUES (k, v_s);
  END LOOP;
  -- For the backfill: submitted long ago. Only updates are guarded.
  INSERT INTO session_reflections
      (session_id, user_id, surprised, protocol_change, may_have_led, submitted_at, created_at, updated_at)
    VALUES (v_s, v_b, long, long, long, '2026-01-02', '2026-01-01', '2026-01-03');
END $fx$;

SET LOCAL ROLE authenticated;

DO $rls$
DECLARE
  v_a uuid; v_b uuid; v_c uuid; v_class uuid; v_own uuid; v_tpl uuid;
  v_done uuid; v_draft uuid; v_none uuid; v_away uuid; n int; m int; v_txt text; r record;
  as_a text; as_b text; as_c text;
  long constant text := 'The participant looked for the menu first, not the button.';
  c_msg constant text := 'the organization of a reflection cannot be changed';
BEGIN
  SELECT v INTO v_c FROM _fx WHERE k = 'C';
  IF v_c IS NULL THEN RETURN; END IF;
  SELECT v INTO v_a FROM _fx WHERE k = 'A';
  SELECT v INTO v_b FROM _fx WHERE k = 'B';
  SELECT v INTO v_class FROM _fx WHERE k = 'class';
  SELECT v INTO v_own FROM _fx WHERE k = 'own';
  SELECT v INTO v_tpl FROM _fx WHERE k = 'tpl';
  SELECT v INTO v_done FROM _fx WHERE k = 's_done';
  SELECT v INTO v_draft FROM _fx WHERE k = 's_draft';
  SELECT v INTO v_none FROM _fx WHERE k = 's_none';
  SELECT v INTO v_away FROM _fx WHERE k = 's_away';
  as_a := json_build_object('sub', v_a)::text;
  as_b := json_build_object('sub', v_b)::text;
  as_c := json_build_object('sub', v_c)::text;

  -- ── in the class ──────────────────────────────────────────
  PERFORM set_config('request.jwt.claims', as_b, true);
  INSERT INTO session_reflections (session_id, user_id, surprised, protocol_change, may_have_led)
    VALUES (v_done, v_b, long, long, long), (v_draft, v_b, long, long, long);
  PERFORM submit_session_reflection(v_done);

  PERFORM set_config('request.jwt.claims', as_c, true);
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_done;
  SELECT count(*) INTO m FROM session_reflections WHERE session_id = v_draft;
  INSERT INTO _result VALUES (1, 'the instructor reads what was submitted in the class, and no draft',
    CASE WHEN n = 1 AND m = 0 THEN 'PASS' ELSE 'FAIL' END, 'submitted=' || n || ' draft=' || m);

  -- ── 9. a client does not choose the organization ──────────
  -- On a session of its own, deleted again so that s_away starts empty.
  PERFORM set_config('request.jwt.claims', as_b, true);
  BEGIN
    INSERT INTO session_reflections (session_id, user_id, surprised, org_id)
      VALUES (v_away, v_b, long, v_own);
    SELECT to_jsonb(x) ->> 'org_id' INTO v_txt FROM session_reflections x
     WHERE session_id = v_away AND user_id = v_b;
    DELETE FROM session_reflections WHERE session_id = v_away AND user_id = v_b;
    INSERT INTO _result VALUES (9, 'an organization sent on insert is replaced by that of the session',
      CASE WHEN v_txt = v_class::text THEN 'PASS' ELSE 'FAIL' END, coalesce(v_txt, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (9, 'an organization sent on insert is replaced by that of the session', 'FAIL', SQLERRM);
  END;

  -- ── 10. nor change it, on a draft or afterwards ───────────
  n := 0; v_txt := NULL;
  FOR r IN SELECT x.s, x.org FROM (VALUES (v_draft, v_own), (v_draft, NULL), (v_done, v_own), (v_done, NULL)) AS x(s, org) LOOP
    BEGIN
      UPDATE session_reflections SET org_id = r.org WHERE session_id = r.s AND user_id = v_b;
      v_txt := 'update succeeded';
    EXCEPTION WHEN OTHERS THEN
      -- On a submitted one the freeze of 053 may speak first.
      IF SQLERRM = c_msg OR (r.s = v_done AND SQLERRM = 'this reflection was submitted and is frozen')
      THEN n := n + 1; ELSE v_txt := SQLERRM; END IF;
    END;
  END LOOP;
  INSERT INTO _result VALUES (10, 'the author cannot change the organization of a reflection',
    CASE WHEN n = 4 THEN 'PASS' ELSE 'FAIL' END, coalesce(v_txt, 'refused=' || n));

  -- ── 13. a draft can still be written, a submitted one not ──
  BEGIN
    UPDATE session_reflections SET surprised = long || ' Twice.' WHERE session_id = v_draft AND user_id = v_b;
    GET DIAGNOSTICS n = ROW_COUNT;
    v_txt := 'edited';
    BEGIN
      UPDATE session_reflections SET surprised = 'rewritten afterwards, at length' WHERE session_id = v_done AND user_id = v_b;
    EXCEPTION WHEN OTHERS THEN v_txt := SQLERRM;
    END;
    INSERT INTO _result VALUES (13, 'a draft is still editable and a submitted reflection still frozen',
      CASE WHEN n = 1 AND v_txt = 'this reflection was submitted and is frozen' THEN 'PASS' ELSE 'FAIL' END,
      'rows=' || n || ' ' || v_txt);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (13, 'a draft is still editable and a submitted reflection still frozen', 'FAIL', SQLERRM);
  END;

  -- ── A takes the template to an organization of their own ──
  PERFORM set_config('request.jwt.claims', as_a, true);
  SELECT count(*) INTO m FROM session_reflections WHERE session_id = v_done;
  PERFORM set_template_org(v_tpl, v_own);
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_done;
  INSERT INTO _result VALUES (2, 'taking the template away does not open the reflections of the class',
    CASE WHEN m = 0 AND n = 0 AND instructs_session(v_done) THEN 'PASS' ELSE 'FAIL' END,
    'visible before=' || m || ' after=' || n || ' instructs=' || instructs_session(v_done));

  PERFORM set_config('request.jwt.claims', as_c, true);
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_done;
  INSERT INTO _result VALUES (3, 'the owner of the class does not read them while the session is away',
    CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);

  -- B ran the sessions, so B still writes there: the draft from the class is
  -- submitted, and a new one is begun and submitted.
  PERFORM set_config('request.jwt.claims', as_b, true);
  PERFORM submit_session_reflection(v_draft);
  INSERT INTO session_reflections (session_id, user_id, surprised, protocol_change, may_have_led)
    VALUES (v_away, v_b, long, long, long);
  PERFORM submit_session_reflection(v_away);
  SELECT count(*) INTO n FROM session_reflections WHERE user_id = v_b AND session_id IN (v_done, v_draft, v_away);
  INSERT INTO _result VALUES (11, 'an author reads their own wherever the session is',
    CASE WHEN n = 3 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);

  PERFORM set_config('request.jwt.claims', as_a, true);
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_draft;
  INSERT INTO _result VALUES (6, 'a draft begun in the class and submitted elsewhere is not opened there',
    CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_away;
  INSERT INTO _result VALUES (17, 'one begun there is read by the owner of that organization',
    CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);

  -- ── 8. the way round, through no organization at all ──────
  PERFORM set_template_org(v_tpl, NULL);
  -- Meanwhile B writes about a session that is in no organization.
  PERFORM set_config('request.jwt.claims', as_b, true);
  INSERT INTO session_reflections (session_id, user_id, surprised, protocol_change, may_have_led)
    VALUES (v_none, v_b, long, long, long);
  PERFORM submit_session_reflection(v_none);
  PERFORM set_config('request.jwt.claims', as_a, true);
  SELECT count(*) INTO m FROM session_reflections WHERE session_id = v_none;
  PERFORM set_template_org(v_tpl, v_own);
  SELECT count(*) INTO n FROM session_reflections WHERE session_id IN (v_done, v_draft);
  INSERT INTO _result VALUES (8, 'taking the template out first and then away opens nothing of the class',
    CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);

  -- ── back in the class ─────────────────────────────────────
  PERFORM set_template_org(v_tpl, v_class);
  PERFORM set_config('request.jwt.claims', as_c, true);
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_done;
  INSERT INTO _result VALUES (4, 'back in the class, its owner reads them again',
    CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_draft;
  INSERT INTO _result VALUES (7, 'and the one submitted while it was away',
    CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_away;
  INSERT INTO _result VALUES (12, 'but not the one written in the other organization',
    CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);

  -- ── 19. written before the project joined the class ───────
  -- Nobody read it while the session was in no organization (m, above).
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_none;
  INSERT INTO _result VALUES (19, 'one written in no organization is read once the project is shared',
    CASE WHEN m = 0 AND n = 1 THEN 'PASS' ELSE 'FAIL' END, 'before=' || m || ' shared=' || n);

  -- ── 5. teammates, once both have submitted ────────────────
  PERFORM set_config('request.jwt.claims', as_a, true);
  SELECT count(*) INTO m FROM session_reflections WHERE session_id = v_done;
  INSERT INTO session_reflections (session_id, user_id, surprised, protocol_change, may_have_led)
    VALUES (v_done, v_a, long, long, long);
  PERFORM submit_session_reflection(v_done);
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_done;
  PERFORM set_config('request.jwt.claims', as_b, true);
  SELECT count(*) AS count INTO r FROM session_reflections WHERE session_id = v_done;
  INSERT INTO _result VALUES (5, 'teammates read each other once both have submitted',
    CASE WHEN m = 0 AND n = 2 AND r.count = 2 THEN 'PASS' ELSE 'FAIL' END,
    'A before=' || m || ' A after=' || n || ' B=' || r.count);

  -- ── 14. and still do after the session moves ──────────────
  PERFORM set_config('request.jwt.claims', as_a, true);
  PERFORM set_template_org(v_tpl, v_own);
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_done;
  PERFORM set_template_org(v_tpl, v_class);
  INSERT INTO _result VALUES (14, 'and the move takes nothing from somebody who has submitted',
    CASE WHEN n = 2 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);
END $rls$;

RESET ROLE;

-- ── the backfill, on a row from before 070 ──────────────────
DO $backfill$
DECLARE v_s uuid; b jsonb; a jsonb; n int;
BEGIN
  SELECT v INTO v_s FROM _fx WHERE k = 's_old';
  IF v_s IS NULL THEN RETURN; END IF;
  -- ── 15. the statement of the migration, on this row alone ──
  BEGIN
    UPDATE session_reflections SET org_id = NULL WHERE session_id = v_s;
    SELECT to_jsonb(x) INTO b FROM session_reflections x WHERE session_id = v_s;
    UPDATE session_reflections sr SET org_id = s.org_id
      FROM test_sessions s
     WHERE s.id = sr.session_id AND s.org_id IS NOT NULL AND sr.org_id IS NULL AND s.id = v_s;
    GET DIAGNOSTICS n = ROW_COUNT;
    SELECT to_jsonb(x) INTO a FROM session_reflections x WHERE session_id = v_s;
    INSERT INTO _result VALUES (15, 'the backfill stamps a submitted reflection and changes nothing else',
      CASE WHEN n = 1 AND b ->> 'org_id' IS NULL
            AND a ->> 'org_id' = (SELECT v::text FROM _fx WHERE k = 'class')
            AND a - 'org_id' = b - 'org_id'
            AND (a ->> 'updated_at')::timestamptz = '2026-01-03'
           THEN 'PASS' ELSE 'FAIL' END, 'rows=' || n || ' updated_at=' || (a ->> 'updated_at'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (15, 'the backfill stamps a submitted reflection and changes nothing else', 'FAIL', SQLERRM);
  END;

  -- ── 16. the new functions are closed to anon ──────────────
  INSERT INTO _result
    SELECT 16, 'anon cannot ask instructs_reflection, a signed-in user can',
      CASE WHEN f IS NOT NULL AND NOT has_function_privilege('anon', f, 'EXECUTE')
            AND has_function_privilege('authenticated', f, 'EXECUTE') THEN 'PASS' ELSE 'FAIL' END,
      CASE WHEN f IS NULL THEN 'the function does not exist' ELSE 'exists' END
      FROM (SELECT to_regprocedure('public.instructs_reflection(uuid,uuid)') AS f) q;
END $backfill$;

-- ── the instructor deletes the class, as the page does ──────
SET LOCAL ROLE authenticated;

DO $delete$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'C') THEN RETURN; END IF;
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', (SELECT v FROM _fx WHERE k = 'C'))::text, true);
  -- ── 18. the foreign key passes the freeze ─────────────────
  BEGIN
    DELETE FROM organizations WHERE id = (SELECT v FROM _fx WHERE k = 'class');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (18, 'an organization with submitted reflections can be deleted', 'FAIL', SQLERRM);
  END;
END $delete$;

RESET ROLE;

DO $deleted$
DECLARE n int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'C') OR EXISTS (SELECT 1 FROM _result WHERE seq = 18) THEN RETURN; END IF;
  SELECT count(*) INTO n FROM session_reflections x
   WHERE session_id = (SELECT v FROM _fx WHERE k = 's_old')
     AND to_jsonb(x) ->> 'org_id' IS NULL AND submitted_at = '2026-01-02' AND updated_at = '2026-01-03';
  INSERT INTO _result VALUES (18, 'an organization with submitted reflections can be deleted',
    CASE WHEN n = 1 AND NOT EXISTS (SELECT 1 FROM organizations WHERE id = (SELECT v FROM _fx WHERE k = 'class'))
         THEN 'PASS' ELSE 'FAIL' END, 'reflection kept=' || n);
END $deleted$;

-- ── a class that is gone, and a project shared again ────────
SET LOCAL ROLE authenticated;

DO $again$
DECLARE v_s uuid; n int; m int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'C') THEN RETURN; END IF;
  SELECT v INTO v_s FROM _fx WHERE k = 's_old';
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', (SELECT v FROM _fx WHERE k = 'A'))::text, true);
  -- ── 20. its reflections go with the project ───────────────
  SELECT count(*) INTO m FROM session_reflections WHERE session_id = v_s;
  PERFORM set_template_org((SELECT v FROM _fx WHERE k = 'tpl'), (SELECT v FROM _fx WHERE k = 'own'));
  SELECT count(*) INTO n FROM session_reflections WHERE session_id = v_s;
  INSERT INTO _result VALUES (20, 'after a class is deleted, the next one the project joins reads them',
    CASE WHEN m = 0 AND n = 1 THEN 'PASS' ELSE 'FAIL' END, 'before=' || m || ' shared=' || n);
END $again$;

RESET ROLE;

DO $clean$
BEGIN
  -- Sessions cascade to their reflections; RLS does not apply to cascades.
  DELETE FROM test_sessions WHERE template_id = (SELECT v FROM _fx WHERE k = 'tpl');
  DELETE FROM participants WHERE id = (SELECT v FROM _fx WHERE k = 'p');
  DELETE FROM templates WHERE id = (SELECT v FROM _fx WHERE k = 'tpl');
  DELETE FROM organizations WHERE id IN (SELECT v FROM _fx WHERE k IN ('class', 'own'));
END $clean$;

SELECT seq, check_name, outcome, left(detail, 90) AS detail FROM _result ORDER BY seq;

COMMIT;
