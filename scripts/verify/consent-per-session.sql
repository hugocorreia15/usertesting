-- ============================================================
-- Verification for migration 066 (the consent text kept per session)
-- ============================================================
-- Paste into the Supabase SQL editor and run. Scratch organization, three
-- templates, an invitation, a participant and sessions; PASS/FAIL table;
-- everything it made is deleted.
--
--   A  an org owner, running the study
--   C  someone outside the organization
--
-- The property under test is that a session keeps the exact consent text the
-- database read when consent was given, on the server's clock, and that the
-- record cannot be rewritten afterwards. The study's text ends in a newline and
-- two spaces on purpose: the kept text must equal it byte for byte, and a
-- participant who was shown exactly that text must never be refused for it.
--
-- Checks 1 to 3 and 16 run as `anon`, presenting the invitation code and the
-- session's join code the way PostgREST does, in request.headers. Checks 6 to
-- 15, 17, 18 and 20 to 22 run as `authenticated` with a forged request.jwt.claims. The
-- others run as the SQL editor's role, which is where triggers are tested
-- (they fire for every role). Check 19 needs a superuser to write a row the
-- way it looked before 066, and says SKIP where the role is not one.
--
-- set_config(..., true) lasts for the whole transaction, across role changes,
-- so every block sets both request.headers and request.jwt.claims for itself.
-- Role changes happen at the top level rather than inside a DO block, because
-- PL/pgSQL is not a reliable place to change roles.
--
-- Run against a database without 066 this does not reach check 1: the fixture
-- reads test_sessions.consent_text and aborts there, before writing anything.

BEGIN;

CREATE TEMP TABLE _result(seq int, check_name text, outcome text, detail text) ON COMMIT DROP;
CREATE TEMP TABLE _fx(k text PRIMARY KEY, v text) ON COMMIT DROP;
GRANT ALL ON _result TO anon, authenticated;
GRANT ALL ON _fx TO anon, authenticated;

-- ── setup, as the SQL editor's role ─────────────────────────
DO $fx$
DECLARE
  v_a uuid; v_c uuid; v_org uuid; v_tpl uuid; v_tpl2 uuid; v_tpl3 uuid; v_p uuid;
  v_s6 uuid; v_nocon uuid; v_s12 uuid; v_s21 uuid; v_code text;
  -- The study's text, with a newline and two spaces at its end.
  v_text constant text := E'Taking part is voluntary.\n  ';
BEGIN
  -- The columns this script is about. Without 066 the script stops here.
  PERFORM consent_text, consent_text_kept FROM test_sessions LIMIT 0;

  SELECT id INTO v_a FROM auth.users ORDER BY created_at LIMIT 1;
  SELECT id INTO v_c FROM auth.users WHERE id <> v_a ORDER BY created_at LIMIT 1;
  IF v_c IS NULL THEN
    INSERT INTO _result VALUES (0, 'setup', 'SKIP', 'needs two accounts');
    RETURN;
  END IF;

  INSERT INTO organizations (name, created_by, ai_suggestions_enabled)
    VALUES ('ZZ consent scratch', v_a, true) RETURNING id INTO v_org;
  INSERT INTO organization_members (org_id, user_id, role) VALUES (v_org, v_a, 'owner');

  INSERT INTO templates (name, user_id, org_id, consent_text)
    VALUES ('ZZ consent template', v_a, v_org, v_text)
    RETURNING id INTO v_tpl;
  INSERT INTO templates (name, user_id, org_id)
    VALUES ('ZZ consent template without text', v_a, v_org)
    RETURNING id INTO v_tpl2;
  -- A text with nothing but whitespace, which counts as no text.
  INSERT INTO templates (name, user_id, org_id, consent_text)
    VALUES ('ZZ consent template with only whitespace', v_a, v_org, E' \n  ')
    RETURNING id INTO v_tpl3;

  v_code := 'zzcons' || substr(md5(random()::text), 1, 8);
  INSERT INTO session_invitations
      (template_id, user_id, code, is_active, evaluator_name, selected_task_ids)
    VALUES (v_tpl, v_a, v_code, true, 'ZZ evaluator', '{}'::uuid[]);

  -- Owned by the evaluator who issued the invitation, as the join flow does it.
  v_p := gen_random_uuid();
  INSERT INTO participants (id, name, user_id) VALUES (v_p, 'ZZ consent participant', v_a);

  -- Sessions created directly, as the in-person tab does: no consent yet.
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id)
    VALUES (v_tpl, v_p, 'ZZ evaluator', v_a) RETURNING id INTO v_s6;
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id)
    VALUES (v_tpl, v_p, 'ZZ evaluator', v_a) RETURNING id INTO v_nocon;
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id)
    VALUES (v_tpl2, v_p, 'ZZ evaluator', v_a) RETURNING id INTO v_s12;
  INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id)
    VALUES (v_tpl3, v_p, 'ZZ evaluator', v_a) RETURNING id INTO v_s21;

  INSERT INTO _fx VALUES ('A', v_a::text), ('C', v_c::text), ('org', v_org::text),
    ('tpl', v_tpl::text), ('tpl2', v_tpl2::text), ('tpl3', v_tpl3::text),
    ('p', v_p::text), ('code', v_code),
    ('s6', v_s6::text), ('nocon', v_nocon::text), ('s12', v_s12::text),
    ('s21', v_s21::text), ('text', v_text);
END $fx$;

-- ── as an anonymous participant joining by invitation ───────
SET LOCAL ROLE anon;

DO $anon1$
DECLARE
  v_a uuid; v_tpl uuid; v_p uuid; v_code text; v_text text;
  v_jc text; r record; n int; v_detail text; v_ok boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'C') THEN RETURN; END IF;
  SELECT v::uuid INTO v_a FROM _fx WHERE k = 'A';
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'tpl';
  SELECT v::uuid INTO v_p FROM _fx WHERE k = 'p';
  SELECT v INTO v_code FROM _fx WHERE k = 'code';
  SELECT v INTO v_text FROM _fx WHERE k = 'text';
  PERFORM set_config('request.jwt.claims', '{}', true);

  -- ── 1. the old client: no text, and its own clock ─────────
  v_jc := 'zzc1' || substr(md5(random()::text), 1, 10);
  PERFORM set_config('request.headers',
    json_build_object('x-invite-code', v_code, 'x-join-code', v_jc)::text, true);
  BEGIN
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id,
                               status, join_code, consent_accepted_at, consent_method)
      VALUES (v_tpl, v_p, 'ZZ evaluator', v_a, 'planned', v_jc, '2001-01-01', 'join_form')
      RETURNING id, consent_text, consent_text_kept, consent_accepted_at INTO r;
    v_ok := r.consent_text_kept
        AND convert_to(r.consent_text, 'UTF8') = convert_to(v_text, 'UTF8')
        AND abs(extract(epoch FROM (clock_timestamp() - r.consent_accepted_at))) < 5;
    INSERT INTO _result VALUES (1, 'the database keeps the text and the time, not the client',
      CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END,
      'kept=' || r.consent_text_kept || ' len=' || coalesce(length(r.consent_text), -1)
        || ' at=' || r.consent_accepted_at::text);
    INSERT INTO _fx VALUES ('s1', r.id::text), ('jc1', v_jc);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (1, 'the database keeps the text and the time, not the client',
      'FAIL', SQLERRM);
  END;

  -- ── 2. the text as shown, spaces and newline included ─────
  v_jc := 'zzc2' || substr(md5(random()::text), 1, 10);
  PERFORM set_config('request.headers',
    json_build_object('x-invite-code', v_code, 'x-join-code', v_jc)::text, true);
  BEGIN
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id,
                               status, join_code, consent_method, consent_text)
      VALUES (v_tpl, v_p, 'ZZ evaluator', v_a, 'planned', v_jc, 'join_form', v_text)
      RETURNING id, consent_text, consent_text_kept INTO r;
    INSERT INTO _result VALUES (2, 'the text as shown is accepted and kept byte for byte',
      CASE WHEN r.consent_text_kept
            AND convert_to(r.consent_text, 'UTF8') = convert_to(v_text, 'UTF8')
            AND right(r.consent_text, 3) = E'\n  '
           THEN 'PASS' ELSE 'FAIL' END,
      'len=' || coalesce(length(r.consent_text), -1) || ' of ' || length(v_text));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (2, 'the text as shown is accepted and kept byte for byte',
      'FAIL', SQLERRM);
  END;

  -- ── 3. a text that is not the study's is refused ──────────
  v_jc := 'zzc3' || substr(md5(random()::text), 1, 10);
  PERFORM set_config('request.headers',
    json_build_object('x-invite-code', v_code, 'x-join-code', v_jc)::text, true);
  BEGIN
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id,
                               status, join_code, consent_method, consent_text)
      VALUES (v_tpl, v_p, 'ZZ evaluator', v_a, 'planned', v_jc, 'join_form',
              'Taking part is voluntary.');
    INSERT INTO _result VALUES (3, 'a different text is refused and nothing is written',
      'FAIL', 'insert succeeded');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_detail = PG_EXCEPTION_DETAIL;
    -- The header still carries this code, so the row would be visible here.
    SELECT count(*) INTO n FROM test_sessions WHERE join_code = v_jc;
    INSERT INTO _result VALUES (3, 'a different text is refused and nothing is written',
      CASE WHEN v_detail = 'consent_text_changed' AND n = 0 THEN 'PASS' ELSE 'FAIL' END,
      'detail=' || coalesce(v_detail, 'null') || ' rows=' || n);
  END;
END $anon1$;

-- ── back to the SQL editor's role, to edit the study ────────
RESET ROLE;

DO $study$
DECLARE
  v_a uuid; v_tpl uuid; v_p uuid; v_s1 uuid; v_text text; v_kept text; v_detail text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'C') THEN RETURN; END IF;
  SELECT v::uuid INTO v_a FROM _fx WHERE k = 'A';
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'tpl';
  SELECT v::uuid INTO v_p FROM _fx WHERE k = 'p';
  SELECT v::uuid INTO v_s1 FROM _fx WHERE k = 's1';
  SELECT v INTO v_text FROM _fx WHERE k = 'text';

  -- ── 4. editing the study leaves a kept text alone ─────────
  UPDATE templates SET consent_text = 'Taking part is voluntary. You may stop at any time.'
   WHERE id = v_tpl;
  SELECT consent_text INTO v_kept FROM test_sessions WHERE id = v_s1;
  INSERT INTO _result VALUES (4, 'a later edit of the study does not change a kept text',
    CASE WHEN convert_to(v_kept, 'UTF8') = convert_to(v_text, 'UTF8') THEN 'PASS' ELSE 'FAIL' END,
    'kept len=' || coalesce(length(v_kept), -1) || ' of ' || length(v_text));

  -- ── 5. a study whose text was cleared accepts no join consent ──
  UPDATE templates SET consent_text = NULL WHERE id = v_tpl;
  BEGIN
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id,
                               consent_accepted_at, consent_method)
      VALUES (v_tpl, v_p, 'ZZ evaluator', v_a, clock_timestamp(), 'join_form');
    INSERT INTO _result VALUES (5, 'join consent on a study with no text is refused',
      'FAIL', 'insert succeeded');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_detail = PG_EXCEPTION_DETAIL;
    INSERT INTO _result VALUES (5, 'join consent on a study with no text is refused',
      CASE WHEN v_detail = 'consent_text_changed' THEN 'PASS' ELSE 'FAIL' END,
      'detail=' || coalesce(v_detail, 'null'));
  END;
  UPDATE templates SET consent_text = v_text WHERE id = v_tpl;
END $study$;

-- ── as the owner, recording consent obtained in person ──────
SET LOCAL ROLE authenticated;

DO $owner1$
DECLARE
  v_a uuid; v_c uuid; v_tpl uuid; v_s1 uuid; v_s6 uuid; v_nocon uuid; v_s12 uuid;
  v_now text; r record; r2 record; n int; v_at timestamptz; v_ok boolean; v_anon boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'C') THEN RETURN; END IF;
  SELECT v::uuid INTO v_a FROM _fx WHERE k = 'A';
  SELECT v::uuid INTO v_c FROM _fx WHERE k = 'C';
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'tpl';
  SELECT v::uuid INTO v_s1 FROM _fx WHERE k = 's1';
  SELECT v::uuid INTO v_s6 FROM _fx WHERE k = 's6';
  SELECT v::uuid INTO v_nocon FROM _fx WHERE k = 'nocon';
  SELECT v::uuid INTO v_s12 FROM _fx WHERE k = 's12';
  PERFORM set_config('request.headers', '{}', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);

  -- The study's text as the owner's page would show it now.
  SELECT consent_text INTO v_now FROM templates WHERE id = v_tpl;

  -- ── 6. recording consent keeps the current text ───────────
  BEGIN
    UPDATE test_sessions
       SET consent_method = 'recorded_by_evaluator', consent_text = v_now,
           consent_accepted_at = '2001-01-01'
     WHERE id = v_s6;
    SELECT * INTO r FROM test_sessions WHERE id = v_s6;
    v_ok := r.consent_text_kept AND r.consent_method = 'recorded_by_evaluator'
        AND convert_to(r.consent_text, 'UTF8') = convert_to(v_now, 'UTF8')
        AND abs(extract(epoch FROM (clock_timestamp() - r.consent_accepted_at))) < 5;
    INSERT INTO _result VALUES (6, 'recording consent keeps the current text on the server clock',
      CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END,
      'kept=' || coalesce(r.consent_text_kept::text, 'null')
        || ' at=' || coalesce(r.consent_accepted_at::text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (6, 'recording consent keeps the current text on the server clock',
      'FAIL', SQLERRM);
  END;
  SELECT consent_accepted_at INTO v_at FROM test_sessions WHERE id = v_s6;

  -- ── 7. a second press changes nothing and is no error ─────
  PERFORM pg_sleep(0.05);
  BEGIN
    UPDATE test_sessions
       SET consent_method = 'recorded_by_evaluator', consent_text = v_now
     WHERE id = v_s6;
    GET DIAGNOSTICS n = ROW_COUNT;
    SELECT * INTO r2 FROM test_sessions WHERE id = v_s6;
    INSERT INTO _result VALUES (7, 'pressing record twice keeps the first time',
      CASE WHEN n = 1 AND r2.consent_accepted_at = v_at THEN 'PASS' ELSE 'FAIL' END,
      'rows=' || n || ' at=' || coalesce(r2.consent_accepted_at::text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (7, 'pressing record twice keeps the first time', 'FAIL', SQLERRM);
  END;

  -- ── 8. the kept text cannot be rewritten ──────────────────
  BEGIN
    UPDATE test_sessions SET consent_text = 'Something else entirely.' WHERE id = v_s6;
    INSERT INTO _result VALUES (8, 'the kept text cannot be rewritten', 'FAIL', 'update succeeded');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (8, 'the kept text cannot be rewritten',
      CASE WHEN SQLERRM = 'a recorded consent cannot be changed' THEN 'PASS' ELSE 'FAIL' END,
      SQLERRM);
  END;

  -- ── 9. nor the time ───────────────────────────────────────
  BEGIN
    UPDATE test_sessions SET consent_accepted_at = clock_timestamp() - interval '1 day'
     WHERE id = v_s6;
    INSERT INTO _result VALUES (9, 'the time of a recorded consent cannot be moved', 'FAIL', 'update succeeded');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (9, 'the time of a recorded consent cannot be moved',
      CASE WHEN SQLERRM = 'a recorded consent cannot be changed' THEN 'PASS' ELSE 'FAIL' END,
      SQLERRM);
  END;

  -- ── 10. the rest of the session stays editable ────────────
  BEGIN
    UPDATE test_sessions SET status = 'in_progress' WHERE id = v_s6;
    INSERT INTO _result VALUES (10, 'the rest of a consented session can still change',
      CASE WHEN (SELECT status FROM test_sessions WHERE id = v_s6) = 'in_progress'
           THEN 'PASS' ELSE 'FAIL' END,
      'status=' || coalesce((SELECT status FROM test_sessions WHERE id = v_s6), 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (10, 'the rest of a consented session can still change', 'FAIL', SQLERRM);
  END;

  -- ── 11. an owner cannot label their record a participant's ──
  BEGIN
    UPDATE test_sessions SET consent_method = 'join_form' WHERE id = v_nocon;
    INSERT INTO _result VALUES (11, 'join_form consent cannot be written by an update', 'FAIL', 'update succeeded');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (11, 'join_form consent cannot be written by an update',
      CASE WHEN SQLERRM = 'only the join form records join_form consent' THEN 'PASS' ELSE 'FAIL' END,
      SQLERRM);
  END;

  -- ── 12. a study with no text keeps the date only ──────────
  BEGIN
    UPDATE test_sessions
       SET consent_method = 'recorded_by_evaluator', consent_text = ''
     WHERE id = v_s12;
    SELECT * INTO r FROM test_sessions WHERE id = v_s12;
    INSERT INTO _result VALUES (12, 'consent on a study with no text is kept without a text',
      CASE WHEN r.consent_text_kept AND r.consent_text IS NULL
            AND r.consent_method = 'recorded_by_evaluator'
           THEN 'PASS' ELSE 'FAIL' END,
      'kept=' || coalesce(r.consent_text_kept::text, 'null')
        || ' text=' || coalesce(r.consent_text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (12, 'consent on a study with no text is kept without a text',
      'FAIL', SQLERRM);
  END;

  -- ── 13. a text without a method is not a consent ──────────
  BEGIN
    UPDATE test_sessions SET consent_text = 'Taking part is voluntary.' WHERE id = v_nocon;
    INSERT INTO _result VALUES (13, 'a consent text without a method is refused', 'FAIL', 'update succeeded');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (13, 'a consent text without a method is refused',
      CASE WHEN SQLERRM = 'consent is recorded with its method' THEN 'PASS' ELSE 'FAIL' END,
      SQLERRM);
  END;

  -- ── 14. anonymizing the participant keeps the record ──────
  BEGIN
    SELECT consent_accepted_at, consent_method, consent_text, consent_text_kept
      INTO r FROM test_sessions WHERE id = v_s1;
    PERFORM anonymize_session(v_s1);
    SELECT consent_accepted_at, consent_method, consent_text, consent_text_kept
      INTO r2 FROM test_sessions WHERE id = v_s1;
    SELECT p.is_anonymous INTO v_anon
      FROM participants p JOIN test_sessions s ON s.participant_id = p.id
     WHERE s.id = v_s1;
    v_ok := r.consent_method IS NOT NULL
        AND r2.consent_accepted_at IS NOT DISTINCT FROM r.consent_accepted_at
        AND r2.consent_method IS NOT DISTINCT FROM r.consent_method
        AND r2.consent_text IS NOT DISTINCT FROM r.consent_text
        AND r2.consent_text_kept IS NOT DISTINCT FROM r.consent_text_kept;
    INSERT INTO _result VALUES (14, 'anonymizing the participant keeps the consent record',
      CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END,
      'participant anonymous=' || coalesce(v_anon::text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (14, 'anonymizing the participant keeps the consent record',
      'FAIL', SQLERRM);
  END;

  -- ── 15. someone outside the organization sees nothing ─────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_c::text)::text, true);
  SELECT count(*) INTO n FROM test_sessions WHERE id = v_s1;
  INSERT INTO _result VALUES (15, 'someone outside the organization cannot read the kept text',
    CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END, 'visible=' || n);
END $owner1$;

RESET ROLE;

-- ── as the participant, holding the session's join code ─────
SET LOCAL ROLE anon;

DO $anon2$
DECLARE v_jc1 text; v_text text; n int; v_seen text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'C') THEN RETURN; END IF;
  SELECT v INTO v_jc1 FROM _fx WHERE k = 'jc1';
  SELECT v INTO v_text FROM _fx WHERE k = 'text';
  PERFORM set_config('request.jwt.claims', '{}', true);

  -- ── 16. the join code reads its own session, and only that ──
  PERFORM set_config('request.headers', json_build_object('x-join-code', v_jc1)::text, true);
  SELECT count(*), max(consent_text) INTO n, v_seen FROM test_sessions;
  IF n = 1 AND convert_to(v_seen, 'UTF8') = convert_to(v_text, 'UTF8') THEN
    PERFORM set_config('request.headers',
      json_build_object('x-join-code', 'zz-not-a-code')::text, true);
    SELECT count(*) INTO n FROM test_sessions;
    INSERT INTO _result VALUES (16, 'the join code reads its own kept text, a wrong code nothing',
      CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END, 'with a wrong code visible=' || n);
  ELSE
    INSERT INTO _result VALUES (16, 'the join code reads its own kept text, a wrong code nothing',
      'FAIL', 'with the code visible=' || n);
  END IF;
END $anon2$;

RESET ROLE;

-- ── as the owner, with participant text turned on ───────────
SET LOCAL ROLE authenticated;

DO $owner2$
DECLARE
  v_a uuid; v_tpl uuid; v_p uuid; v_text text; v_with text;
  v_s17 uuid; v_s18 uuid; v_from timestamptz; v_on boolean; r record;
  v_in17 boolean; v_in18 boolean; v_allowed18 boolean;
  v_early uuid; v_allowed_early boolean; v_in_early boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'C') THEN RETURN; END IF;
  SELECT v::uuid INTO v_a FROM _fx WHERE k = 'A';
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'tpl';
  SELECT v::uuid INTO v_p FROM _fx WHERE k = 'p';
  SELECT v INTO v_text FROM _fx WHERE k = 'text';
  PERFORM set_config('request.headers', '{}', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);

  -- The sessions below are written by the owner rather than through the anon
  -- join path: the trigger is the same for every role, and the anon path is
  -- what checks 1 to 3 cover.

  -- ── 17. a kept text with the clause qualifies ─────────────
  BEGIN
    v_with := v_text || ai_consent_clause();
    UPDATE templates SET consent_text = v_with WHERE id = v_tpl;
    -- For check 22: a participant accepts the text with the clause while
    -- participant text is still off.
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id,
                               join_code, consent_method, consent_text)
      VALUES (v_tpl, v_p, 'ZZ evaluator', v_a,
              'zzc22' || substr(md5(random()::text), 1, 10), 'join_form', v_with)
      RETURNING id INTO v_early;
    PERFORM pg_sleep(0.05);
    PERFORM set_participant_text_ai(v_tpl, true);
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id,
                               join_code, consent_method, consent_text)
      VALUES (v_tpl, v_p, 'ZZ evaluator', v_a,
              'zzc17' || substr(md5(random()::text), 1, 10), 'join_form', v_with)
      RETURNING id INTO v_s17;
    INSERT INTO _result VALUES (17, 'a session whose kept text has the clause qualifies',
      CASE WHEN session_participant_text_allowed(v_s17) THEN 'PASS' ELSE 'FAIL' END, '');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (17, 'a session whose kept text has the clause qualifies',
      'FAIL', SQLERRM);
  END;

  -- ── 22. accepting the clause before it was turned on is not enough (Q1) ──
  -- The kept text has the clause, so only the time can exclude this session:
  -- the kept text proves what was read, not that it was read after the study
  -- decided to send participant text anywhere.
  BEGIN
    SELECT s.consent_text_kept, s.consent_text, s.consent_accepted_at, s.is_pilot,
           t.ai_participant_text_enabled, t.ai_participant_text_from
      INTO r
      FROM test_sessions s JOIN templates t ON t.id = s.template_id
     WHERE s.id = v_early;
    IF NOT FOUND THEN
      INSERT INTO _result VALUES (22, 'a session that accepted the text with the clause before participant text was turned on stays excluded (Q1)',
        'FAIL', 'the early session was not written');
    ELSE
      v_allowed_early := session_participant_text_allowed(v_early);
      v_in_early := EXISTS (SELECT 1 FROM sessions_with_participant_text_ai(v_tpl) WHERE session_id = v_early);
      -- The positive control: the list does work, and session 17 is on it.
      v_in17 := EXISTS (SELECT 1 FROM sessions_with_participant_text_ai(v_tpl) WHERE session_id = v_s17);
      INSERT INTO _result VALUES (22, 'a session that accepted the text with the clause before participant text was turned on stays excluded (Q1)',
        CASE WHEN r.consent_text_kept AND position(ai_consent_clause() in r.consent_text) > 0
              AND r.ai_participant_text_enabled AND NOT r.is_pilot
              AND r.consent_accepted_at < r.ai_participant_text_from
              AND NOT v_allowed_early AND NOT v_in_early AND v_in17
             THEN 'PASS' ELSE 'FAIL' END,
        'before from=' || coalesce((r.consent_accepted_at < r.ai_participant_text_from)::text, 'null')
          || ' allowed=' || coalesce(v_allowed_early::text, 'null')
          || ' listed=' || v_in_early || ' 17 listed=' || v_in17);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (22, 'a session that accepted the text with the clause before participant text was turned on stays excluded (Q1)',
      'FAIL', SQLERRM);
  END;

  -- ── 18. the clause edited away, the setting still on ──────
  BEGIN
    UPDATE templates SET consent_text = v_text WHERE id = v_tpl;
    SELECT ai_participant_text_enabled, ai_participant_text_from INTO v_on, v_from
      FROM templates WHERE id = v_tpl;
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id,
                               join_code, consent_method, consent_text)
      VALUES (v_tpl, v_p, 'ZZ evaluator', v_a,
              'zzc18' || substr(md5(random()::text), 1, 10), 'join_form', v_text)
      RETURNING id, is_pilot, consent_accepted_at INTO r;
    v_s18 := r.id;
    v_allowed18 := session_participant_text_allowed(v_s18);
    v_in18 := EXISTS (SELECT 1 FROM sessions_with_participant_text_ai(v_tpl) WHERE session_id = v_s18);
    -- The positive control: the list does work, and session 17 is still on it.
    v_in17 := EXISTS (SELECT 1 FROM sessions_with_participant_text_ai(v_tpl) WHERE session_id = v_s17);
    INSERT INTO _result VALUES (18, 'consent under a text without the clause stays excluded',
      CASE WHEN v_on AND NOT r.is_pilot AND r.consent_accepted_at >= v_from
            AND NOT v_allowed18 AND NOT v_in18 AND v_in17
           THEN 'PASS' ELSE 'FAIL' END,
      'on=' || coalesce(v_on::text, 'null')
        || ' after from=' || coalesce((r.consent_accepted_at >= v_from)::text, 'null')
        || ' allowed=' || coalesce(v_allowed18::text, 'null')
        || ' listed=' || v_in18 || ' 17 listed=' || v_in17);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (18, 'consent under a text without the clause stays excluded',
      'FAIL', SQLERRM);
  END;
END $owner2$;

RESET ROLE;

-- ── a session recorded before 066, as the SQL editor's role ─
DO $legacy$
DECLARE
  v_a uuid; v_tpl uuid; v_p uuid; v_leg uuid; v_skip text; r record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'C') THEN RETURN; END IF;
  SELECT v::uuid INTO v_a FROM _fx WHERE k = 'A';
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'tpl';
  SELECT v::uuid INTO v_p FROM _fx WHERE k = 'p';

  -- ── 19. an old session is judged by its time, as before ───
  -- 'replica' turns ordinary triggers off for one insert, which is how a row
  -- written before 066 looks: method and time from the client, nothing kept.
  -- Only a superuser may set it.
  BEGIN
    PERFORM set_config('session_replication_role', 'replica', true);
  EXCEPTION WHEN insufficient_privilege THEN
    v_skip := SQLERRM;
  END;

  IF v_skip IS NOT NULL THEN
    INSERT INTO _result VALUES (19, 'a session from before 066 is judged as before', 'SKIP', v_skip);
    RETURN;
  END IF;

  BEGIN
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, user_id,
                               consent_accepted_at, consent_method)
      VALUES (v_tpl, v_p, 'ZZ legacy', v_a, clock_timestamp(), 'join_form')
      RETURNING id INTO v_leg;
    PERFORM set_config('session_replication_role', 'origin', true);
    SELECT consent_text_kept, consent_text INTO r FROM test_sessions WHERE id = v_leg;
    INSERT INTO _result VALUES (19, 'a session from before 066 is judged as before',
      CASE WHEN NOT r.consent_text_kept AND r.consent_text IS NULL
            AND session_participant_text_allowed(v_leg)
           THEN 'PASS' ELSE 'FAIL' END,
      'kept=' || r.consent_text_kept || ' allowed=' || session_participant_text_allowed(v_leg));
  EXCEPTION WHEN OTHERS THEN
    -- Leaving the block undoes the setting as well; this says so explicitly.
    PERFORM set_config('session_replication_role', 'origin', true);
    INSERT INTO _result VALUES (19, 'a session from before 066 is judged as before', 'FAIL', SQLERRM);
  END;
END $legacy$;

-- ── as the owner, pressing record again on a study without text ─
SET LOCAL ROLE authenticated;

DO $owner3$
DECLARE
  v_a uuid; v_s12 uuid; v_s21 uuid; v_ws text; v_at timestamptz; n int; r record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _fx WHERE k = 'C') THEN RETURN; END IF;
  SELECT v::uuid INTO v_a FROM _fx WHERE k = 'A';
  SELECT v::uuid INTO v_s12 FROM _fx WHERE k = 's12';
  SELECT v::uuid INTO v_s21 FROM _fx WHERE k = 's21';
  PERFORM set_config('request.headers', '{}', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);

  -- ── 20. a second press sending '' on the study of check 12 ─
  -- The page sends '' for a study without text; the record keeps null.
  BEGIN
    SELECT consent_accepted_at INTO v_at FROM test_sessions WHERE id = v_s12;
    UPDATE test_sessions
       SET consent_method = 'recorded_by_evaluator', consent_text = ''
     WHERE id = v_s12;
    GET DIAGNOSTICS n = ROW_COUNT;
    SELECT * INTO r FROM test_sessions WHERE id = v_s12;
    INSERT INTO _result VALUES (20, 'a second press on a study without text changes nothing',
      CASE WHEN n = 1 AND v_at IS NOT NULL AND r.consent_text IS NULL
            AND r.consent_accepted_at = v_at
           THEN 'PASS' ELSE 'FAIL' END,
      'rows=' || n || ' text=' || coalesce(r.consent_text, 'null')
        || ' same time=' || coalesce((r.consent_accepted_at = v_at)::text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (20, 'a second press on a study without text changes nothing',
      'FAIL', SQLERRM);
  END;

  -- ── 21. the same on a study whose text is only whitespace ──
  BEGIN
    SELECT t.consent_text INTO v_ws
      FROM test_sessions s JOIN templates t ON t.id = s.template_id
     WHERE s.id = v_s21;
    UPDATE test_sessions
       SET consent_method = 'recorded_by_evaluator', consent_text = v_ws
     WHERE id = v_s21;
    SELECT consent_accepted_at INTO v_at FROM test_sessions WHERE id = v_s21;
    PERFORM pg_sleep(0.05);
    UPDATE test_sessions
       SET consent_method = 'recorded_by_evaluator', consent_text = v_ws
     WHERE id = v_s21;
    GET DIAGNOSTICS n = ROW_COUNT;
    SELECT * INTO r FROM test_sessions WHERE id = v_s21;
    INSERT INTO _result VALUES (21, 'a second press on a whitespace-only text changes nothing',
      CASE WHEN n = 1 AND r.consent_text_kept AND r.consent_text IS NULL
            AND r.consent_accepted_at = v_at
           THEN 'PASS' ELSE 'FAIL' END,
      'rows=' || n || ' kept=' || coalesce(r.consent_text_kept::text, 'null')
        || ' text=' || coalesce(replace(replace(r.consent_text, E'\n', '\n'), ' ', '_'), 'null')
        || ' same time=' || coalesce((r.consent_accepted_at = v_at)::text, 'null'));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (21, 'a second press on a whitespace-only text changes nothing',
      'FAIL', SQLERRM);
  END;
END $owner3$;

RESET ROLE;

DO $clean$
DECLARE v_org uuid; v_tpl uuid; v_tpl2 uuid; v_tpl3 uuid; v_p uuid;
BEGIN
  SELECT v::uuid INTO v_org FROM _fx WHERE k = 'org';
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'tpl';
  SELECT v::uuid INTO v_tpl2 FROM _fx WHERE k = 'tpl2';
  SELECT v::uuid INTO v_tpl3 FROM _fx WHERE k = 'tpl3';
  SELECT v::uuid INTO v_p FROM _fx WHERE k = 'p';
  -- test_sessions.template_id has no ON DELETE CASCADE, so the sessions go
  -- first, before the templates they point at.
  DELETE FROM session_invitations WHERE template_id IN (v_tpl, v_tpl2, v_tpl3);
  DELETE FROM test_sessions WHERE template_id IN (v_tpl, v_tpl2, v_tpl3);
  DELETE FROM templates WHERE id IN (v_tpl, v_tpl2, v_tpl3);
  IF v_org IS NOT NULL THEN DELETE FROM organizations WHERE id = v_org; END IF;
  IF v_p IS NOT NULL THEN DELETE FROM participants WHERE id = v_p; END IF;
END $clean$;

SELECT seq, check_name, outcome, left(detail, 90) AS detail FROM _result ORDER BY seq;

COMMIT;
