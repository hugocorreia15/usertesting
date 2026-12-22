-- ============================================================
-- Verification for migration 071 (screening questions and limits)
-- ============================================================
-- Paste into the Supabase SQL editor and run. Scratch templates, invitations,
-- participants and sessions; PASS/FAIL table; everything it made is deleted.
--
-- The property under test is that a link lets in the people it was set up for
-- and no more of them than it asked for, that somebody turned away leaves
-- nothing behind but a number, and that a participant cannot read which answers
-- are accepted or how many of each are wanted.
--
--   main      asks "ZZ bus"; accepts Every day (no limit) and Never (limit 2);
--             five people in all
--   empty     asks the same, and its accepted answers were deleted
--   inactive, expired    screen nobody, and are closed
--   single    no questions, one person: the path of a personal link
--   total     no questions, two people
--
-- Calls are made as `anon`, with the code in request.headers the way PostgREST
-- presents it. What anon may not see is read by pg_temp.zz_state, which runs as
-- the SQL editor's role. set_config(..., true) lasts for the whole transaction,
-- across role changes, so every block sets the headers and claims it needs.
--
-- Simultaneous calls are screening-race.sh. Run against a database without 071
-- this does not reach check 1: the fixture writes screening_field_ids, so it
-- aborts there on the missing column.

BEGIN;

CREATE TEMP TABLE _result(seq int, check_name text, outcome text, detail text) ON COMMIT DROP;
CREATE TEMP TABLE _fx(k text PRIMARY KEY, v text) ON COMMIT DROP;
GRANT ALL ON _result TO anon, authenticated;
GRANT ALL ON _fx TO anon, authenticated;

-- ── setup, as the SQL editor's role ─────────────────────────
DO $fx$
DECLARE
  v_a uuid; v_b uuid; v_tpl uuid; v_tpl2 uuid; v_bus uuid; v_text uuid; v_foreign uuid;
  v_id uuid; v_day uuid; v_never uuid; v_tag text := substr(md5(random()::text), 1, 8);
BEGIN
  SELECT id INTO v_a FROM auth.users ORDER BY created_at LIMIT 1;
  SELECT id INTO v_b FROM auth.users WHERE id <> v_a ORDER BY created_at LIMIT 1;

  INSERT INTO templates (name, user_id) VALUES ('ZZ screening', v_a) RETURNING id INTO v_tpl;
  INSERT INTO templates (name, user_id) VALUES ('ZZ screening, another', v_a) RETURNING id INTO v_tpl2;
  INSERT INTO template_participant_fields (template_id, label, field_type, options, sort_order)
    VALUES (v_tpl, 'ZZ bus', 'select', '["Every day", "Every week", "Never"]', 0)
    RETURNING id INTO v_bus;
  INSERT INTO template_participant_fields (template_id, label, field_type, sort_order)
    VALUES (v_tpl, 'ZZ city', 'text', 1) RETURNING id INTO v_text;
  INSERT INTO template_participant_fields (template_id, label, field_type, options, sort_order)
    VALUES (v_tpl2, 'ZZ bus', 'select', '["Every day"]', 0) RETURNING id INTO v_foreign;

  INSERT INTO session_invitations (template_id, user_id, code, evaluator_name,
                                   selected_task_ids, screening_field_ids, max_responses)
    VALUES (v_tpl, v_a, 'zzscm' || v_tag, 'ZZ evaluator', '{}', ARRAY[v_bus], 5)
    RETURNING id INTO v_id;
  INSERT INTO invitation_accepted_answers (invitation_id, field_id, answer)
    VALUES (v_id, v_bus, 'Every day') RETURNING id INTO v_day;
  INSERT INTO invitation_accepted_answers (invitation_id, field_id, answer, cap)
    VALUES (v_id, v_bus, 'Never', 2) RETURNING id INTO v_never;
  INSERT INTO _fx VALUES ('main', v_id::text), ('day', v_day::text), ('never', v_never::text);

  INSERT INTO session_invitations (template_id, user_id, code, evaluator_name,
                                   selected_task_ids, screening_field_ids)
    VALUES (v_tpl, v_a, 'zzsce' || v_tag, 'ZZ evaluator', '{}', ARRAY[v_bus])
    RETURNING id INTO v_id;
  INSERT INTO invitation_accepted_answers (invitation_id, field_id, answer)
    SELECT v_id, v_bus, o FROM unnest(ARRAY['Every day', 'Every week', 'Never']) AS o;
  DELETE FROM invitation_accepted_answers WHERE invitation_id = v_id;
  INSERT INTO _fx VALUES ('empty', v_id::text);

  INSERT INTO session_invitations (template_id, user_id, code, evaluator_name,
                                   selected_task_ids, is_active)
    VALUES (v_tpl, v_a, 'zzsci' || v_tag, 'ZZ evaluator', '{}', false);
  INSERT INTO session_invitations (template_id, user_id, code, evaluator_name,
                                   selected_task_ids, expires_at)
    VALUES (v_tpl, v_a, 'zzscx' || v_tag, 'ZZ evaluator', '{}', now() - interval '1 minute');
  INSERT INTO session_invitations (template_id, user_id, code, evaluator_name,
                                   selected_task_ids, max_responses)
    VALUES (v_tpl, v_a, 'zzscs' || v_tag, 'ZZ evaluator', '{}', 1) RETURNING id INTO v_id;
  INSERT INTO _fx VALUES ('single', v_id::text);
  INSERT INTO session_invitations (template_id, user_id, code, evaluator_name,
                                   selected_task_ids, max_responses)
    VALUES (v_tpl, v_a, 'zzsct' || v_tag, 'ZZ evaluator', '{}', 2) RETURNING id INTO v_id;
  INSERT INTO _fx VALUES ('total', v_id::text);

  INSERT INTO _fx VALUES ('A', v_a::text), ('B', v_b::text), ('tpl', v_tpl::text),
    ('tpl2', v_tpl2::text), ('bus', v_bus::text), ('text', v_text::text),
    ('foreign', v_foreign::text), ('tag', v_tag),
    ('p', gen_random_uuid()::text), ('s', gen_random_uuid()::text);
END $fx$;

-- Everything the function can change on a link, in one line of text.
CREATE FUNCTION pg_temp.zz_state(p_link text) RETURNS text
  LANGUAGE sql SECURITY DEFINER AS $$
  SELECT format('claims=%s responses=%s active=%s out=%s full=%s',
           (SELECT count(*) FROM public.invitation_claims c WHERE c.invitation_id = si.id),
           si.response_count, si.is_active, si.screened_out_count,
           (SELECT coalesce(sum(a.full_count), 0) FROM public.invitation_accepted_answers a
             WHERE a.invitation_id = si.id))
    FROM public.session_invitations si
   WHERE si.id = (SELECT v::uuid FROM pg_temp._fx WHERE k = p_link);
$$;

-- One call with the caller's own rights. p_link is the letter in the code.
CREATE FUNCTION pg_temp.zz_screen(p_link text, p_answers jsonb, p_attempt uuid, p_place boolean)
  RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  RETURN public.screen_invitation(
    'zzsc' || p_link || (SELECT v FROM pg_temp._fx WHERE k = 'tag'), p_answers, p_attempt, p_place);
EXCEPTION WHEN OTHERS THEN
  RETURN 'error: ' || SQLERRM;
END $$;

CREATE FUNCTION pg_temp.zz_bus(p_answer text) RETURNS jsonb
  LANGUAGE sql AS $$
  SELECT jsonb_build_object((SELECT v FROM pg_temp._fx WHERE k = 'bus'), p_answer);
$$;

-- ── as a participant without an account, holding the code ───
SET LOCAL ROLE anon;

DO $anon$
DECLARE
  v_out text; v_before text; v_after text; v_a1 uuid := gen_random_uuid(); n int; v_bad text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.headers', json_build_object('x-invite-code',
    'zzscm' || (SELECT v FROM _fx WHERE k = 'tag'))::text, true);

  -- ── 1 to 4. only asking ───────────────────────────────────
  v_out := pg_temp.zz_screen('m', pg_temp.zz_bus('Every day'), NULL, false);
  v_after := pg_temp.zz_state('main');
  INSERT INTO _result VALUES (1, 'an accepted answer is admitted, and asking takes no place',
    CASE WHEN v_out = 'admitted' AND v_after = 'claims=0 responses=0 active=t out=0 full=0'
         THEN 'PASS' ELSE 'FAIL' END, v_out || ' ' || v_after);

  v_out := pg_temp.zz_screen('m', pg_temp.zz_bus('Every week'), NULL, false);
  v_after := pg_temp.zz_state('main');
  INSERT INTO _result VALUES (2, 'an answer the link does not accept leaves only a number',
    CASE WHEN v_out = 'not_eligible' AND v_after = 'claims=0 responses=0 active=t out=1 full=0'
         THEN 'PASS' ELSE 'FAIL' END, v_out || ' ' || v_after);

  -- No answer, no answers at all, and answers that are not an object.
  v_out := concat_ws(',', pg_temp.zz_screen('m', '{}', NULL, false),
    pg_temp.zz_screen('m', NULL, NULL, false), pg_temp.zz_screen('m', '["Every day"]', NULL, false),
    pg_temp.zz_screen('m', '"Every day"', NULL, false));
  v_after := pg_temp.zz_state('main');
  INSERT INTO _result VALUES (3, 'a missing answer is not eligible',
    CASE WHEN v_out = 'not_eligible,not_eligible,not_eligible,not_eligible'
          AND v_after = 'claims=0 responses=0 active=t out=5 full=0'
         THEN 'PASS' ELSE 'FAIL' END, v_out || ' ' || v_after);

  v_out := pg_temp.zz_screen('m', pg_temp.zz_bus('Sometimes'), NULL, false);
  INSERT INTO _result VALUES (4, 'an answer that is not an option is not eligible',
    CASE WHEN v_out = 'not_eligible' THEN 'PASS' ELSE 'FAIL' END, v_out);

  -- ── 5, 6. taking a place, and the retry ───────────────────
  -- Without an attempt id a retry could not be told apart, so it is refused.
  v_bad := pg_temp.zz_screen('m', pg_temp.zz_bus('Every day'), NULL, true);
  v_out := pg_temp.zz_screen('m', pg_temp.zz_bus('Every day'), v_a1, true);
  v_after := pg_temp.zz_state('main');
  INSERT INTO _fx VALUES ('attempt', v_a1::text);
  INSERT INTO _result VALUES (5, 'taking a place counts once and leaves the link open',
    CASE WHEN v_out = 'admitted' AND v_after = 'claims=1 responses=1 active=t out=6 full=0'
          AND v_bad = 'error: taking a place needs an attempt id'
         THEN 'PASS' ELSE 'FAIL' END, v_out || ' ' || v_after || ' ' || v_bad);

  v_out := pg_temp.zz_screen('m', pg_temp.zz_bus('Every day'), v_a1, true);
  v_after := pg_temp.zz_state('main');
  INSERT INTO _result VALUES (6, 'the same attempt again does not take a second place',
    CASE WHEN v_out = 'admitted' AND v_after = 'claims=1 responses=1 active=t out=6 full=0'
         THEN 'PASS' ELSE 'FAIL' END, v_out || ' ' || v_after);

  -- ── 7, 8. a group that is full ────────────────────────────
  v_out := concat_ws(',', pg_temp.zz_screen('m', pg_temp.zz_bus('Never'), gen_random_uuid(), true),
    pg_temp.zz_screen('m', pg_temp.zz_bus('Never'), gen_random_uuid(), true),
    pg_temp.zz_screen('m', pg_temp.zz_bus('Never'), gen_random_uuid(), true));
  v_after := pg_temp.zz_state('main');
  INSERT INTO _result VALUES (7, 'the third of a group of two is refused',
    CASE WHEN v_out = 'admitted,admitted,group_full'
          AND v_after = 'claims=3 responses=3 active=t out=6 full=1'
         THEN 'PASS' ELSE 'FAIL' END, v_out || ' ' || v_after);

  v_out := pg_temp.zz_screen('m', pg_temp.zz_bus('Never'), NULL, false);
  v_after := pg_temp.zz_state('main');
  INSERT INTO _result VALUES (8, 'asking about a full group says so',
    CASE WHEN v_out = 'group_full' AND v_after = 'claims=3 responses=3 active=t out=6 full=2'
         THEN 'PASS' ELSE 'FAIL' END, v_out || ' ' || v_after);

  -- ── 9. the link as a whole ────────────────────────────────
  v_out := concat_ws(',', pg_temp.zz_screen('m', pg_temp.zz_bus('Every day'), gen_random_uuid(), true),
    pg_temp.zz_screen('m', pg_temp.zz_bus('Every day'), gen_random_uuid(), true),
    pg_temp.zz_screen('m', pg_temp.zz_bus('Every day'), gen_random_uuid(), true),
    pg_temp.zz_screen('m', pg_temp.zz_bus('Every day'), NULL, false));
  v_after := pg_temp.zz_state('main');
  INSERT INTO _result VALUES (9, 'a full link says so and stays open',
    CASE WHEN v_out = 'admitted,admitted,link_full,link_full'
          AND v_after = 'claims=5 responses=5 active=t out=6 full=2'
         THEN 'PASS' ELSE 'FAIL' END, v_out || ' ' || v_after);

  -- ── 10. links that are closed ─────────────────────────────
  v_out := concat_ws(',', pg_temp.zz_screen('i', '{}', NULL, false),
    pg_temp.zz_screen('x', '{}', gen_random_uuid(), true),
    pg_temp.zz_screen('-no-such-link-', '{}', NULL, false),
    public.screen_invitation(NULL, '{}', NULL, false));
  INSERT INTO _result VALUES (10, 'an inactive, a past and an unknown link are closed',
    CASE WHEN v_out = 'closed,closed,closed,closed' THEN 'PASS' ELSE 'FAIL' END, v_out);

  -- ── 11. a link whose accepted answers are gone ────────────
  v_out := concat_ws(',', pg_temp.zz_screen('e', pg_temp.zz_bus('Every day'), NULL, false),
    pg_temp.zz_screen('e', pg_temp.zz_bus('Every week'), NULL, false),
    pg_temp.zz_screen('e', pg_temp.zz_bus('Never'), gen_random_uuid(), true));
  v_after := pg_temp.zz_state('empty');
  INSERT INTO _result VALUES (11, 'a link that accepts no answer turns everyone away',
    CASE WHEN v_out = 'not_eligible,not_eligible,not_eligible'
          AND v_after = 'claims=0 responses=0 active=t out=3 full=0'
         THEN 'PASS' ELSE 'FAIL' END, v_out || ' ' || v_after);

  -- ── 12, 13. what the code lets a participant read ─────────
  v_bad := '';
  BEGIN
    SELECT count(*) INTO n FROM invitation_accepted_answers;
    v_bad := v_bad || 'answers=' || n;
  EXCEPTION WHEN insufficient_privilege THEN n := 0; v_bad := v_bad || 'answers refused';
  END;
  IF n = 0 THEN
    BEGIN
      SELECT count(*) INTO n FROM invitation_claims;
      v_bad := v_bad || ', claims=' || n;
    EXCEPTION WHEN insufficient_privilege THEN n := 0; v_bad := v_bad || ', claims refused';
    END;
  END IF;
  INSERT INTO _result VALUES (12, 'a participant reads neither the accepted answers nor the claims',
    CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END, v_bad);

  SELECT count(*) INTO n FROM session_invitations
   WHERE screening_field_ids = ARRAY[(SELECT v::uuid FROM _fx WHERE k = 'bus')];
  INSERT INTO _result VALUES (13, 'a participant reads which questions to ask, on their link only',
    CASE WHEN n = 1 THEN 'PASS' ELSE 'FAIL' END, 'links=' || n);

  -- ── 17. the path of a personal link ───────────────────────
  v_out := public.consume_invitation('zzscs' || (SELECT v FROM _fx WHERE k = 'tag'))::text;
  v_after := pg_temp.zz_state('single');
  INSERT INTO _result VALUES (17, 'consume_invitation still closes a link for one',
    CASE WHEN v_out = 'true' AND v_after = 'claims=0 responses=1 active=f out=0 full=0'
         THEN 'PASS' ELSE 'FAIL' END, v_out || ' ' || v_after);

  -- ── 18. the last person in can finish joining ─────────────
  -- The link has been full since check 9. The three inserts of the join form,
  -- with the headers it sends; 067 asks for the template of the invitation.
  v_before := pg_temp.zz_state('main');
  PERFORM set_config('request.headers', json_build_object(
    'x-invite-code', 'zzscm' || (SELECT v FROM _fx WHERE k = 'tag'),
    'x-join-code', 'zzscj' || (SELECT v FROM _fx WHERE k = 'tag'))::text, true);
  BEGIN
    INSERT INTO participants (id, name, user_id)
      SELECT p.v::uuid, 'ZZ last one in', a.v::uuid FROM _fx p, _fx a WHERE p.k = 'p' AND a.k = 'A';
    INSERT INTO participant_field_values (participant_id, field_id, value)
      SELECT p.v::uuid, f.v::uuid, 'Every day' FROM _fx p, _fx f WHERE p.k = 'p' AND f.k = 'bus';
    INSERT INTO test_sessions (id, template_id, participant_id, evaluator_name, user_id, status, join_code)
      SELECT s.v::uuid, t.v::uuid, p.v::uuid, 'ZZ evaluator', a.v::uuid, 'planned',
             'zzscj' || (SELECT v FROM _fx WHERE k = 'tag')
        FROM _fx s, _fx t, _fx p, _fx a
       WHERE s.k = 's' AND t.k = 'tpl' AND p.k = 'p' AND a.k = 'A';
    v_after := pg_temp.zz_state('main');
    INSERT INTO _result VALUES (18, 'whoever took the last place can still join',
      CASE WHEN v_after = v_before AND v_after LIKE 'claims=5 responses=5 active=t%'
           THEN 'PASS' ELSE 'FAIL' END, v_after);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (18, 'whoever took the last place can still join', 'FAIL', SQLERRM);
  END;

  -- ── 19. a total without questions ─────────────────────────
  v_out := concat_ws(',', pg_temp.zz_screen('t', '{}', gen_random_uuid(), true),
    pg_temp.zz_screen('t', '{}', gen_random_uuid(), true),
    pg_temp.zz_screen('t', '{}', gen_random_uuid(), true));
  v_after := pg_temp.zz_state('total');
  INSERT INTO _fx VALUES ('out19', v_out || ' ' || v_after);
END $anon$;

RESET ROLE;

-- What a claim holds, and check 19, which anon cannot see for itself.
DO $claims$
DECLARE v_ids uuid[]; n int; v_out text;
BEGIN
  SELECT answer_ids INTO v_ids FROM invitation_claims
   WHERE invitation_id = (SELECT v::uuid FROM _fx WHERE k = 'main')
     AND attempt_id = (SELECT v::uuid FROM _fx WHERE k = 'attempt');
  IF v_ids IS DISTINCT FROM ARRAY[(SELECT v::uuid FROM _fx WHERE k = 'day')] THEN
    UPDATE _result SET outcome = 'FAIL', detail = 'answer_ids=' || coalesce(v_ids::text, 'none')
     WHERE seq = 5;
  END IF;

  -- zz_state adds the groups of a link together; both refusals and two of the
  -- claims belong to Never.
  SELECT format('Never: full=%s claims=%s', a.full_count,
           (SELECT count(*) FROM invitation_claims c
             WHERE c.invitation_id = a.invitation_id AND a.id = ANY (c.answer_ids)))
    INTO v_out FROM invitation_accepted_answers a WHERE a.id = (SELECT v::uuid FROM _fx WHERE k = 'never');
  IF v_out <> 'Never: full=2 claims=2' THEN
    UPDATE _result SET outcome = 'FAIL', detail = v_out WHERE seq IN (7, 8);
  END IF;

  SELECT count(*) INTO n FROM invitation_claims
   WHERE invitation_id = (SELECT v::uuid FROM _fx WHERE k = 'total') AND answer_ids = '{}';
  SELECT v INTO v_out FROM _fx WHERE k = 'out19';
  INSERT INTO _result VALUES (19, 'a link with only a total stops at it',
    CASE WHEN n = 2 AND v_out = 'admitted,admitted,link_full claims=2 responses=2 active=t out=0 full=0'
         THEN 'PASS' ELSE 'FAIL' END, v_out || ' without answers=' || n);
END $claims$;

-- ── as the owner of the links, signed in ────────────────────
SET LOCAL ROLE authenticated;

DO $owner$
DECLARE r record; n int; m int; v_msg text := ''; v_main uuid;
  c_refused constant text :=
    'new row violates row-level security policy for table "invitation_accepted_answers"';
BEGIN
  SELECT v::uuid INTO v_main FROM _fx WHERE k = 'main';
  PERFORM set_config('request.headers', '{}', true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', (SELECT v FROM _fx WHERE k = 'A'))::text, true);

  SELECT count(*) INTO n FROM invitation_accepted_answers WHERE invitation_id = v_main;
  SELECT count(*) INTO m FROM invitation_claims WHERE invitation_id = v_main;
  INSERT INTO _fx VALUES ('owner_sees', 'answers=' || n || ' claims=' || m);

  -- ── 15. only options of a Single Choice field of the template ──
  n := 0;
  FOR r IN SELECT * FROM (VALUES ('bus', 'Sometimes'), ('text', 'Every day'), ('foreign', 'Every day'))
             AS x(field, answer) LOOP
    BEGIN
      INSERT INTO invitation_accepted_answers (invitation_id, field_id, answer)
        VALUES (v_main, (SELECT v::uuid FROM _fx WHERE k = r.field), r.answer);
      v_msg := v_msg || r.field || ' accepted; ';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM = c_refused THEN n := n + 1; ELSE v_msg := v_msg || SQLERRM || '; '; END IF;
    END;
  END LOOP;
  -- And the refusals are about the answer: a real option goes in, and its limit
  -- can be changed.
  BEGIN
    INSERT INTO invitation_accepted_answers (invitation_id, field_id, answer, cap)
      VALUES (v_main, (SELECT v::uuid FROM _fx WHERE k = 'bus'), 'Every week', 1);
    UPDATE invitation_accepted_answers SET cap = 3 WHERE invitation_id = v_main AND answer = 'Every week';
    GET DIAGNOSTICS m = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN m := 0; v_msg := v_msg || SQLERRM;
  END;
  INSERT INTO _result VALUES (15, 'only an option of a Single Choice field of the template is accepted',
    CASE WHEN n = 3 AND m = 1 THEN 'PASS' ELSE 'FAIL' END, 'refused=' || n || ' changed=' || m || ' ' || v_msg);
END $owner$;

-- ── as somebody else with an account, holding the code ──────
DO $other$
DECLARE n int; m int; u int; v_main uuid; v_sees text;
BEGIN
  SELECT v INTO v_sees FROM _fx WHERE k = 'owner_sees';
  IF (SELECT v FROM _fx WHERE k = 'B') IS NULL THEN
    INSERT INTO _result VALUES
      (14, 'only the owner sees the accepted answers and the claims', 'SKIP', 'needs two accounts'),
      (16, 'nobody else adds an accepted answer to the link', 'SKIP', 'needs two accounts');
    RETURN;
  END IF;
  SELECT v::uuid INTO v_main FROM _fx WHERE k = 'main';
  PERFORM set_config('request.headers', json_build_object('x-invite-code',
    'zzscm' || (SELECT v FROM _fx WHERE k = 'tag'))::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', (SELECT v FROM _fx WHERE k = 'B'))::text, true);

  SELECT count(*) INTO n FROM invitation_accepted_answers WHERE invitation_id = v_main;
  SELECT count(*) INTO m FROM invitation_claims WHERE invitation_id = v_main;
  INSERT INTO _result VALUES (14, 'only the owner sees the accepted answers and the claims',
    CASE WHEN v_sees = 'answers=2 claims=5' AND n = 0 AND m = 0 THEN 'PASS' ELSE 'FAIL' END,
    'owner: ' || v_sees || '; other: answers=' || n || ' claims=' || m);

  UPDATE invitation_accepted_answers SET cap = 99 WHERE invitation_id = v_main;
  GET DIAGNOSTICS u = ROW_COUNT;
  BEGIN
    -- On the link that accepts nothing, so that no answer is there already.
    INSERT INTO invitation_accepted_answers (invitation_id, field_id, answer)
      VALUES ((SELECT v::uuid FROM _fx WHERE k = 'empty'), (SELECT v::uuid FROM _fx WHERE k = 'bus'), 'Never');
    INSERT INTO _result VALUES (16, 'nobody else adds an accepted answer to the link', 'FAIL', 'insert succeeded');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _result VALUES (16, 'nobody else adds an accepted answer to the link',
      CASE WHEN u = 0 AND SQLERRM =
        'new row violates row-level security policy for table "invitation_accepted_answers"'
           THEN 'PASS' ELSE 'FAIL' END, 'changed=' || u || ' ' || SQLERRM);
  END;
END $other$;

RESET ROLE;

-- ── 20. the template changed after the link was made ────────
-- First the option is removed from the field, then the field changes type. Room
-- is made first, so that a full link is not what refuses.
UPDATE session_invitations SET max_responses = NULL WHERE id = (SELECT v::uuid FROM _fx WHERE k = 'main');
UPDATE template_participant_fields SET options = '["Every week", "Never"]'
 WHERE id = (SELECT v::uuid FROM _fx WHERE k = 'bus');
SET LOCAL ROLE anon;
INSERT INTO _fx SELECT 'out20', pg_temp.zz_screen('m', pg_temp.zz_bus('Every day'), gen_random_uuid(), true);
RESET ROLE;
UPDATE template_participant_fields SET options = '["Every day", "Every week", "Never"]'
 WHERE id = (SELECT v::uuid FROM _fx WHERE k = 'bus');
SET LOCAL ROLE anon;
UPDATE _fx SET v = v || ',' || pg_temp.zz_screen('m', pg_temp.zz_bus('Every day'), gen_random_uuid(), true)
 WHERE k = 'out20';
RESET ROLE;
UPDATE template_participant_fields SET field_type = 'text' WHERE id = (SELECT v::uuid FROM _fx WHERE k = 'bus');
SET LOCAL ROLE anon;
UPDATE _fx SET v = v || ',' || pg_temp.zz_screen('m', pg_temp.zz_bus('Every day'), gen_random_uuid(), true)
 WHERE k = 'out20';
RESET ROLE;
INSERT INTO _result
  SELECT 20, 'a question that is no longer Single Choice, or an option removed, admits nobody',
         CASE WHEN v = 'not_eligible,admitted,not_eligible' THEN 'PASS' ELSE 'FAIL' END,
         'removed, back, text: ' || v
    FROM _fx WHERE k = 'out20';

-- ── clean up ────────────────────────────────────────────────
DO $clean$
DECLARE v_tpl uuid; v_tpl2 uuid; v_p uuid;
BEGIN
  SELECT v::uuid INTO v_tpl FROM _fx WHERE k = 'tpl';
  SELECT v::uuid INTO v_tpl2 FROM _fx WHERE k = 'tpl2';
  SELECT v::uuid INTO v_p FROM _fx WHERE k = 'p';
  -- The accepted answers and the claims go with their invitation.
  DELETE FROM session_invitations WHERE template_id = v_tpl;
  DELETE FROM test_sessions WHERE template_id = v_tpl;
  DELETE FROM templates WHERE id IN (v_tpl, v_tpl2);
  DELETE FROM participants WHERE id = v_p;
END $clean$;

DROP FUNCTION pg_temp.zz_bus(text);
DROP FUNCTION pg_temp.zz_screen(text, jsonb, uuid, boolean);
DROP FUNCTION pg_temp.zz_state(text);

SELECT seq, check_name, outcome, left(detail, 110) AS detail FROM _result ORDER BY seq;

COMMIT;
