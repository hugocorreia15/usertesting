-- ============================================================
-- Verification for migration 072 (questionnaires an evaluator writes)
-- ============================================================
-- Paste into the Supabase SQL editor and run. Scratch organization, templates,
-- questionnaires, participants and sessions; PASS/FAIL table; everything it
-- made is deleted.
--
--   A  owns both templates, one of them private and in no organization
--   B  a stranger to the private one, and the owner of the organization of
--      the other
--   C  a student in the group of the second template; without a third account
--      that part is skipped, and check 21 says so
--
-- The property under test is that an answer always stands next to the wording
-- it was given under: an answered questionnaire cannot be reworded or deleted,
-- and an answer to wording that has changed since is refused.
--
-- A refusal passes only on the name of its constraint, or on its own message
-- where a trigger or a policy refuses. The SQLSTATE is not enough: the triggers
-- and the CHECKs all raise 23514, and the trigger runs first. For the same
-- reason every bad row here is valid in all but the one thing under test.
--
-- Run against a database without 072 this does not reach check 1: the fixture
-- writes a questionnaire, so it aborts there on the missing table.

BEGIN;

CREATE TEMP TABLE _result(seq int, check_name text, outcome text, detail text) ON COMMIT DROP;
CREATE TEMP TABLE _fx(k text PRIMARY KEY, v text) ON COMMIT DROP;
GRANT ALL ON _result TO anon, authenticated;
GRANT ALL ON _fx TO anon, authenticated;

-- ── helpers, dropped at the end ─────────────────────────────

-- A fixture value, or null.
CREATE FUNCTION pg_temp.fx(p_key text) RETURNS text LANGUAGE sql AS $fn$
  SELECT v FROM _fx WHERE k = p_key;
$fn$;

-- n valid items.
CREATE FUNCTION pg_temp.items(n int) RETURNS jsonb LANGUAGE sql AS $fn$
  SELECT jsonb_agg(jsonb_build_object(
           'number', i, 'text', 'ZZ item ' || i, 'reversed', false,
           'subscale', NULL, 'low_anchor', NULL, 'high_anchor', NULL) ORDER BY i)
    FROM generate_series(1, n) AS i;
$fn$;

CREATE FUNCTION pg_temp.make(
  p_id uuid, p_tpl uuid, p_items jsonb, p_min int DEFAULT 1, p_max int DEFAULT 5,
  p_sort int DEFAULT 0, p_revision int DEFAULT 1
) RETURNS uuid LANGUAGE plpgsql AS $fn$
BEGIN
  INSERT INTO custom_instruments
      (id, template_id, sort_order, name, language, scale_min, scale_max,
       low_anchor, high_anchor, scoring, items, revision)
    VALUES (p_id, p_tpl, p_sort, 'ZZ paying for a ticket', 'en', p_min, p_max,
            'Strongly disagree', 'Strongly agree', 'mean', p_items, p_revision);
  RETURN p_id;
END $fn$;

CREATE FUNCTION pg_temp.answer(
  p_session uuid, p_questionnaire uuid, p_item int, p_score numeric, p_revision int,
  p_instrument text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql AS $fn$
BEGIN
  INSERT INTO instrument_answers
      (session_id, instrument, item_number, score, custom_instrument_id, custom_revision)
    VALUES (p_session, COALESCE(p_instrument, 'custom:' || p_questionnaire),
            p_item, p_score, p_questionnaire, p_revision);
END $fn$;

-- The revision as it is stored. Where it starts is chance, so no check names it.
CREATE FUNCTION pg_temp.rev(p_id uuid) RETURNS int LANGUAGE sql AS $fn$
  SELECT revision FROM custom_instruments WHERE id = p_id;
$fn$;

-- What became of a statement: 'rows=n', the constraint that refused it, or the
-- message.
CREATE FUNCTION pg_temp.attempt(p_sql text) RETURNS text LANGUAGE plpgsql AS $fn$
DECLARE n int; v_constraint text;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN 'rows=' || n;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
  RETURN COALESCE(NULLIF(v_constraint, ''), SQLERRM);
END $fn$;

-- One row of the result: every outcome has to be the expected one.
CREATE FUNCTION pg_temp.expect(p_seq int, p_name text, p_got text[], p_want text[])
RETURNS void LANGUAGE sql AS $fn$
  INSERT INTO _result VALUES (p_seq, p_name,
    CASE WHEN p_got IS NOT DISTINCT FROM p_want THEN 'PASS' ELSE 'FAIL' END,
    CASE WHEN p_got IS NOT DISTINCT FROM p_want
         THEN (SELECT string_agg(DISTINCT g, '; ') FROM unnest(p_got) AS g)
         ELSE 'got ' || COALESCE(p_got::text, 'null') || ', wanted ' || p_want::text END);
$fn$;

-- ── setup, as the SQL editor's role ─────────────────────────
DO $fx$
DECLARE
  v_a uuid; v_b uuid; v_c uuid; v_org uuid; v_grp uuid; v_tpl uuid; v_class uuid;
  v_p uuid; v_id uuid; i int;
BEGIN
  SELECT id INTO v_a FROM auth.users ORDER BY created_at LIMIT 1;
  SELECT id INTO v_b FROM auth.users WHERE id <> v_a ORDER BY created_at LIMIT 1;
  SELECT id INTO v_c FROM auth.users WHERE id NOT IN (v_a, v_b) ORDER BY created_at LIMIT 1;
  IF v_b IS NULL THEN
    INSERT INTO _result VALUES (0, 'setup', 'SKIP', 'needs two accounts');
    RETURN;
  END IF;

  INSERT INTO organizations (name, created_by) VALUES ('ZZ questionnaires', v_b) RETURNING id INTO v_org;
  INSERT INTO organization_members (org_id, user_id, role)
    VALUES (v_org, v_b, 'owner'), (v_org, v_a, 'member');
  INSERT INTO org_groups (org_id, name) VALUES (v_org, 'ZZ group') RETURNING id INTO v_grp;
  IF v_c IS NOT NULL THEN
    INSERT INTO organization_members (org_id, user_id, role) VALUES (v_org, v_c, 'student');
    INSERT INTO org_group_members (group_id, user_id) VALUES (v_grp, v_c);
  END IF;

  INSERT INTO templates (name, user_id) VALUES ('ZZ questionnaires private', v_a)
    RETURNING id INTO v_tpl;
  INSERT INTO templates (name, user_id, org_id, org_group_id)
    VALUES ('ZZ questionnaires class', v_a, v_org, v_grp) RETURNING id INTO v_class;

  INSERT INTO _fx VALUES ('A', v_a::text), ('B', v_b::text), ('C', v_c::text),
    ('org', v_org::text), ('tpl', v_tpl::text), ('class', v_class::text);

  -- Three sessions of the private template.
  FOR i IN 1..3 LOOP
    INSERT INTO participants (name) VALUES ('ZZ questionnaires participant') RETURNING id INTO v_p;
    INSERT INTO test_sessions (template_id, participant_id, evaluator_name, join_code)
      VALUES (v_tpl, v_p, 'ZZ evaluator', 'zzcq' || substr(md5(random()::text), 1, 10))
      RETURNING id INTO v_id;
    INSERT INTO _fx VALUES ('p' || i, v_p::text), ('s' || i, v_id::text);
  END LOOP;
  INSERT INTO _fx SELECT 'code', join_code FROM test_sessions WHERE id = pg_temp.fx('s3')::uuid;

  -- And an open invitation to it.
  INSERT INTO _fx VALUES ('invite', 'zzcq' || substr(md5(random()::text), 1, 10));
  INSERT INTO session_invitations (template_id, user_id, code, evaluator_name, selected_task_ids)
    VALUES (v_tpl, v_a, pg_temp.fx('invite'), 'ZZ evaluator', '{}');

  -- Sent with revision 7, which is not for a client to choose.
  INSERT INTO _fx VALUES
    ('main',  pg_temp.make(gen_random_uuid(), v_tpl, pg_temp.items(4), p_revision => 7)::text),
    ('draft', pg_temp.make(gen_random_uuid(), v_tpl, pg_temp.items(2), p_sort => 2)::text),
    ('gone',  pg_temp.make(gen_random_uuid(), v_tpl, pg_temp.items(2), p_sort => 3)::text),
    ('other', pg_temp.make(gen_random_uuid(), v_class, pg_temp.items(4))::text);
END $fx$;

-- ── as the SQL editor's role: CHECKs and triggers hold for everybody ──
DO $checks$
DECLARE
  v_tpl uuid; v_class uuid; v_main uuid; v_draft uuid; v_gone uuid; v_other uuid; v_new uuid;
  v_s1 uuid; v_s2 uuid; two jsonb := pg_temp.items(2);
  got text[]; r record; v_items jsonb; v_set text; v_n bigint; v_rows int;
  v_rev int; v_draft_rev int; v_new_rev int; v_back uuid := gen_random_uuid();
BEGIN
  IF pg_temp.fx('B') IS NULL THEN RETURN; END IF;
  v_tpl := pg_temp.fx('tpl');     v_class := pg_temp.fx('class');
  v_main := pg_temp.fx('main');   v_draft := pg_temp.fx('draft');
  v_gone := pg_temp.fx('gone');   v_other := pg_temp.fx('other');
  v_s1 := pg_temp.fx('s1');       v_s2 := pg_temp.fx('s2');
  v_rev := pg_temp.rev(v_main);

  -- ── 1 to 3. what is not a questionnaire ───────────────────
  got := '{}';
  FOREACH v_n IN ARRAY ARRAY[1, 51] LOOP
    got := got || pg_temp.attempt(format('SELECT pg_temp.make(gen_random_uuid(), %L, pg_temp.items(%s))', v_tpl, v_n));
  END LOOP;
  PERFORM pg_temp.expect(1, 'one item is too few and 51 are too many', got,
    array_fill('custom_instruments_items_valid'::text, ARRAY[2]));

  got := '{}';
  FOR r IN SELECT * FROM (VALUES (1, 1), (1, 12), (2, 5)) AS s(lo, hi) LOOP
    got := got || pg_temp.attempt(format('SELECT pg_temp.make(gen_random_uuid(), %L, pg_temp.items(2), %s, %s)', v_tpl, r.lo, r.hi));
  END LOOP;
  PERFORM pg_temp.expect(2, 'scales 1 to 1, 1 to 12 and 2 to 5 are refused', got,
    array_fill('custom_instruments_scale'::text, ARRAY[3]));

  got := '{}';
  FOREACH v_items IN ARRAY ARRAY[
    two #- '{0,reversed}',
    jsonb_set(two, '{1,number}', '3'),
    two #- '{1,subscale}',
    jsonb_set(two, '{0,weight}', '1'),
    '{"number": 1}',
    -- and the rest of the rule
    '"text"', 'null',
    '[1, 2]',
    jsonb_set(two, '{0,number}', '"1"'),
    jsonb_set(two, '{0,text}', 'null'),
    jsonb_set(two, '{0,text}', to_jsonb(repeat('x', 301))),
    jsonb_set(two, '{0,reversed}', '"no"'),
    jsonb_set(two, '{0,subscale}', '""'),
    jsonb_set(two, '{0,low_anchor}', '5'),
    jsonb_set(two, '{0,high_anchor}', to_jsonb(repeat('x', 61)))
  ]::jsonb[] LOOP
    got := got || pg_temp.attempt(format('SELECT pg_temp.make(gen_random_uuid(), %L, %L)', v_tpl, v_items));
  END LOOP;
  PERFORM pg_temp.expect(3, 'items of any other shape are refused, 15 kinds', got,
    array_fill('custom_instruments_items_valid'::text, ARRAY[15]));

  -- ── 4. what is one ────────────────────────────────────────
  SELECT ARRAY[(archived_at IS NULL)::text, (revision <> 7 AND revision BETWEEN 1 AND 2000000000)::text] INTO got
    FROM custom_instruments WHERE id = v_main;
  -- The limits themselves, taken away again.
  v_items := jsonb_set(jsonb_set(pg_temp.items(50), '{0,text}', to_jsonb(repeat('x', 300))),
                       '{0,subscale}', to_jsonb(repeat('x', 60)));
  FOR r IN SELECT * FROM (VALUES (0, 10), (1, 11), (0, 1)) AS s(lo, hi) LOOP
    got := got || pg_temp.attempt(format(
      'SELECT pg_temp.make(gen_random_uuid(), %L, %L, %s, %s)', v_class, v_items, r.lo, r.hi));
  END LOOP;
  DELETE FROM custom_instruments WHERE template_id = v_class AND id <> v_other;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  PERFORM pg_temp.expect(4, 'a valid one is stored, active and with a revision of its own; so are the limits',
    got || v_rows::text, ARRAY['true', 'true', 'rows=1', 'rows=1', 'rows=1', '3']);

  -- ── 5 to 8. answers ───────────────────────────────────────
  got := '{}';
  FOR i IN 1..4 LOOP
    got := got || pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, %s, %s, %s)', v_s1, v_main, i, i + 1, v_rev));
  END LOOP;
  got := got || pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 1, 1, %s)', v_s2, v_main, v_rev));
  SELECT count(*) INTO v_n FROM instrument_answers
   WHERE custom_instrument_id = v_main AND instrument = 'custom:' || v_main AND custom_revision = v_rev;
  PERFORM pg_temp.expect(5, 'answers to it are stored', got || v_n::text,
    ARRAY['rows=1', 'rows=1', 'rows=1', 'rows=1', 'rows=1', '5']);

  PERFORM pg_temp.expect(6, 'the key has to name the same questionnaire, and the revision has to be there', ARRAY[
      pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 2, 3, %s, %L)', v_s2, v_main, v_rev, 'custom:' || v_draft)),
      pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 2, 3, NULL)', v_s2, v_main))],
    array_fill('instrument_answers_instrument_kind'::text, ARRAY[2]));

  PERFORM pg_temp.expect(7, 'a score off the scale or not whole, and an item that is not there', ARRAY[
      pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 2, 6, %s)', v_s2, v_main, v_rev)),
      pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 2, 0, %s)', v_s2, v_main, v_rev)),
      pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 2, 2.5, %s)', v_s2, v_main, v_rev)),
      pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 2, ''NaN'', %s)', v_s2, v_main, v_rev)),
      pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 5, 3, %s)', v_s2, v_main, v_rev)),
      pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 0, 3, %s)', v_s2, v_main, v_rev))],
    array_fill('score not on the scale'::text, ARRAY[4])
      || array_fill('no such item'::text, ARRAY[2]));

  PERFORM pg_temp.expect(8, 'the questionnaire of another template is refused',
    ARRAY[pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 1, 3, %s)', v_s2, v_other, pg_temp.rev(v_other)))],
    ARRAY['questionnaire of another template']);

  -- ── 9 to 13. frozen once answered ─────────────────────────
  got := '{}';
  FOREACH v_set IN ARRAY ARRAY[
    'items = pg_temp.items(3)', 'name = ''ZZ reworded''', 'instructions = ''ZZ''',
    'source = ''ZZ''', 'language = ''pt''', 'scale_min = 0', 'scale_max = 6',
    'low_anchor = ''ZZ''', 'high_anchor = ''ZZ''', 'scoring = ''sum'''
  ] LOOP
    got := got || pg_temp.attempt(format('UPDATE custom_instruments SET %s WHERE id = %L', v_set, v_main));
  END LOOP;
  PERFORM pg_temp.expect(9, 'an answered one keeps its wording and scoring, all 10 columns', got,
    array_fill('Somebody has just answered "ZZ paying for a ticket". Save again to keep your change as a new version.'::text, ARRAY[10]));

  v_new := pg_temp.make(gen_random_uuid(), v_tpl, pg_temp.items(4), p_sort => 1);
  v_new_rev := pg_temp.rev(v_new);
  INSERT INTO _fx VALUES ('new', v_new::text), ('new_rev', v_new_rev::text);
  got := ARRAY[
    pg_temp.attempt(format('UPDATE custom_instruments SET sort_order = 5 WHERE id = %L', v_main)),
    pg_temp.attempt(format('UPDATE custom_instruments SET archived_at = now(), superseded_by = %L WHERE id = %L', v_new, v_main))];
  SELECT got || ARRAY[sort_order::text, (archived_at IS NOT NULL AND superseded_by = v_new)::text, (revision = v_rev)::text]
    INTO got FROM custom_instruments WHERE id = v_main;
  PERFORM pg_temp.expect(10, 'it can still be moved, and archived for a new version', got,
    ARRAY['rows=1', 'rows=1', '5', 'true', 'true']);

  got := ARRAY[pg_temp.attempt(format(
    'UPDATE custom_instruments SET template_id = template_id, name = name || '''', instructions = NULL,
            source = NULL, language = ''en'', scale_min = 1, scale_max = 5, low_anchor = ''Strongly disagree'',
            high_anchor = ''Strongly agree'', scoring = ''mean'', items = pg_temp.items(4) WHERE id = %L', v_main))];
  SELECT got || (revision = v_rev)::text INTO got FROM custom_instruments WHERE id = v_main;
  PERFORM pg_temp.expect(11, 'saving it as it is changes nothing', got, ARRAY['rows=1', 'true']);

  got := ARRAY[pg_temp.attempt(format('UPDATE custom_instruments SET items = pg_temp.items(3) WHERE id = %L', v_gone))];
  SELECT got || jsonb_array_length(items)::text INTO got FROM custom_instruments WHERE id = v_gone;
  PERFORM pg_temp.expect(12, 'an unanswered one can be rewritten', got, ARRAY['rows=1', '3']);

  PERFORM pg_temp.expect(13, 'an answered one cannot be deleted',
    ARRAY[pg_temp.attempt(format('DELETE FROM custom_instruments WHERE id = %L', v_main))],
    ARRAY['instrument_answers_custom_instrument_id_fkey']);

  -- ── 14. the validated ones are as before ──────────────────
  PERFORM pg_temp.expect(14, 'NASA-TLX is stored as before, and an unknown name refused', ARRAY[
      pg_temp.attempt(format('INSERT INTO instrument_answers (session_id, instrument, item_number, score) VALUES (%L, ''nasa_tlx'', 1, 55)', v_s1)),
      pg_temp.attempt(format('INSERT INTO instrument_answers (session_id, instrument, item_number, score) VALUES (%L, ''sus'', 1, 3)', v_s1))],
    ARRAY['rows=1', 'instrument_answers_instrument_kind']);

  -- ── 15. the counts the editor asks for ────────────────────
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.fx('A'))::text, true);
  SELECT array_agg(c.kind || ' ' || (c.ref_id = v_main) || ' ' || c.n) INTO got
    FROM template_answer_counts(v_tpl) c;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.fx('B'))::text, true);
  SELECT got || count(*)::text INTO got FROM template_answer_counts(v_tpl);
  PERFORM pg_temp.expect(15, 'the count is of sessions, and a stranger gets none', got,
    ARRAY['custom_instrument true 2', '0']);

  -- ── 16. an approved protocol ──────────────────────────────
  PERFORM set_template_review_mode(v_class, 'advisory');
  PERFORM review_template(v_class, 'approved', 'ok');
  SELECT ARRAY[review_status] INTO got FROM templates WHERE id = v_class;
  PERFORM pg_temp.make(gen_random_uuid(), v_class, pg_temp.items(2));
  SELECT got || review_status INTO got FROM templates WHERE id = v_class;
  FOREACH v_set IN ARRAY ARRAY[
    'UPDATE custom_instruments SET name = ''ZZ reworded'' WHERE template_id = %L AND id <> %L',
    'DELETE FROM custom_instruments WHERE template_id = %L AND id <> %L'
  ] LOOP
    PERFORM review_template(v_class, 'approved', 'ok');
    SELECT got || review_status INTO got FROM templates WHERE id = v_class;
    got := got || pg_temp.attempt(format(v_set, v_class, v_other));
    SELECT got || review_status INTO got FROM templates WHERE id = v_class;
  END LOOP;
  PERFORM pg_temp.expect(16, 'adding, changing or removing one takes the approval away', got,
    ARRAY['approved', 'draft', 'approved', 'rows=1', 'draft', 'approved', 'rows=1', 'draft']);

  -- ── 22. twice ─────────────────────────────────────────────
  got := ARRAY[pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 1, 5, %s)', v_s1, v_main, v_rev))];
  SELECT got || score::text INTO got FROM instrument_answers
   WHERE session_id = v_s1 AND custom_instrument_id = v_main AND item_number = 1;
  -- The unique constraint: SQLSTATE 23505.
  PERFORM pg_temp.expect(22, 'the first answer to an item stays', got,
    ARRAY['instrument_answers_session_id_instrument_item_number_key', '2']);

  -- ── 23 and 24. the revision ───────────────────────────────
  v_draft_rev := pg_temp.rev(v_draft);
  UPDATE custom_instruments SET name = 'ZZ paying, reworded' WHERE id = v_draft;
  SELECT ARRAY[(revision - v_draft_rev)::text] INTO got FROM custom_instruments WHERE id = v_draft;
  UPDATE custom_instruments SET revision = 9 WHERE id = v_draft;
  SELECT got || (revision - v_draft_rev)::text INTO got FROM custom_instruments WHERE id = v_draft;
  PERFORM pg_temp.expect(23, 'new wording raises the revision by one, and nobody writes it', got, ARRAY['1', '1']);

  PERFORM pg_temp.expect(24, 'an answer to the wording before is refused', ARRAY[
      pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 1, 3, %s)', v_s1, v_draft, v_draft_rev)),
      pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 1, 3, %s)', v_s1, v_draft, v_draft_rev + 1))],
    ARRAY['questionnaire changed', 'rows=1']);

  -- ── 25 and 26. removed, and archived ──────────────────────
  PERFORM pg_temp.expect(25, 'an unanswered one can be deleted, and then not answered', ARRAY[
      pg_temp.attempt(format('DELETE FROM custom_instruments WHERE id = %L', v_gone)),
      pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 1, 3, 2)', v_s1, v_gone))],
    ARRAY['rows=1', 'questionnaire removed']);

  PERFORM pg_temp.expect(26, 'an archived one takes the answer of whoever was reading it',
    ARRAY[pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 2, 4, %s)', v_s2, v_main, v_rev))],
    ARRAY['rows=1']);

  -- ── 17. what a reviewer gets, after all of the above ──────
  SELECT array_agg(q.v ->> 'id' ORDER BY q.n) INTO got
    FROM jsonb_array_elements(template_protocol_snapshot(v_tpl) -> 'custom_instruments')
         WITH ORDINALITY AS q(v, n);
  INSERT INTO _result VALUES (17, 'the protocol holds the active ones, in their order',
    CASE WHEN got = ARRAY[v_new::text, v_draft::text] THEN 'PASS' ELSE 'FAIL' END,
    'ids=' || COALESCE(array_length(got, 1), 0));

  -- ── 28. deleted, and put back under its old id ────────────
  -- Somebody may still have the first wording on the screen.
  PERFORM pg_temp.make(v_back, v_tpl, pg_temp.items(2));
  v_n := pg_temp.rev(v_back);
  DELETE FROM custom_instruments WHERE id = v_back;
  PERFORM pg_temp.make(v_back, v_tpl, pg_temp.items(3));
  PERFORM pg_temp.expect(28, 'put back under its old id, it takes no answer to the wording before',
    ARRAY[pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 1, 3, %s)', v_s1, v_back, v_n))],
    ARRAY['questionnaire changed']);

  -- ── 29. its id and its template are for good ──────────────
  -- The first four on one without answers, the next two on one with answers.
  -- The last deletes an answered one and puts another under its id in a single
  -- statement, which the foreign key allows: at the end of it the id is there.
  v_back := pg_temp.make(gen_random_uuid(), v_tpl, pg_temp.items(2));
  got := '{}';
  FOREACH v_set IN ARRAY ARRAY[
    format('id = id, template_id = %L WHERE id = %L', v_tpl, v_back),
    format('name = ''ZZ reworded'', template_id = %L WHERE id = %L', v_tpl, v_back),
    format('id = gen_random_uuid() WHERE id = %L', v_back),
    format('template_id = %L WHERE id = %L', v_class, v_back),
    format('id = gen_random_uuid() WHERE id = %L', v_main),
    format('template_id = %L WHERE id = %L', v_class, v_main)
  ] LOOP
    got := got || pg_temp.attempt('UPDATE custom_instruments SET ' || v_set);
  END LOOP;
  got := got || pg_temp.attempt(format(
    'WITH gone AS (DELETE FROM custom_instruments WHERE id = %L RETURNING id)
     SELECT pg_temp.make(id, %L, pg_temp.items(4)) FROM gone', v_main, v_tpl));
  PERFORM pg_temp.expect(29, 'its id and its template cannot change, nor its id be given to another', got,
    ARRAY['rows=1', 'rows=1']
      || array_fill('a questionnaire keeps its id and its template'::text, ARRAY[4])
      || ARRAY['this questionnaire id already has answers']);

  -- ── 30. an answer stays where it was given ────────────────
  got := ARRAY[pg_temp.attempt(format(
    'INSERT INTO instrument_answers (session_id, instrument, item_number, score) VALUES (%L, ''ueq_s'', 1, 3)', v_s2))];
  FOREACH v_set IN ARRAY ARRAY[
    format('custom_instrument_id = %L, instrument = %L, custom_revision = %s WHERE session_id = %L AND custom_instrument_id = %L',
           v_new, 'custom:' || v_new, v_new_rev, v_s1, v_draft),
    format('custom_instrument_id = NULL, instrument = ''ueq_s'', custom_revision = NULL WHERE session_id = %L AND custom_instrument_id = %L',
           v_s1, v_draft),
    format('custom_instrument_id = %L, instrument = %L, custom_revision = %s WHERE session_id = %L AND instrument = ''ueq_s''',
           v_new, 'custom:' || v_new, v_new_rev, v_s2),
    format('score = 4 WHERE session_id = %L AND custom_instrument_id = %L', v_s1, v_draft),
    format('score = 99 WHERE session_id = %L AND custom_instrument_id = %L', v_s1, v_draft)
  ] LOOP
    got := got || pg_temp.attempt('UPDATE instrument_answers SET ' || v_set);
  END LOOP;
  PERFORM pg_temp.expect(30, 'an answer cannot move to another questionnaire; its score changes, on the scale', got,
    ARRAY['rows=1'] || array_fill('an answer stays with its questionnaire'::text, ARRAY[3])
      || ARRAY['rows=1', 'score not on the scale']);

  -- ── 31 and 32. rights nothing above would show ────────────
  SELECT array_agg(f.name || ' ' || f.who ORDER BY f.name, f.who) INTO got
    FROM (SELECT p.oid::regproc::text AS name, w.who
            FROM pg_proc p CROSS JOIN (VALUES ('anon'), ('authenticated')) AS w(who)
           WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('template_protocol_snapshot', 'template_answer_counts',
                               'custom_instrument_items_valid', 'guard_custom_instrument',
                               'refuse_answered_instrument_id', 'check_custom_instrument_answer')
             AND has_function_privilege(w.who, p.oid, 'EXECUTE')) f;
  PERFORM pg_temp.expect(31, 'nobody calls the snapshot, and without an account nobody calls the counts', got,
    ARRAY['custom_instrument_items_valid authenticated', 'template_answer_counts authenticated']);

  -- Read from the catalog, because two holes would not show in 20 and 34. A
  -- looser WITH CHECK on the update: no questionnaire changes template (29). And
  -- a looser USING on the update or the delete: a statement that names its rows
  -- needs the right to read them too, and one that names none is not for a
  -- script that runs next to real studies.
  SELECT array_agg(concat_ws(' | ', cmd, array_to_string(roles, ','), qual, with_check)
                   ORDER BY cmd, array_to_string(roles, ',')) INTO got
    FROM pg_policies WHERE schemaname = 'public' AND tablename = 'custom_instruments';
  PERFORM pg_temp.expect(32, 'the policies are these five and ask what they should', got, ARRAY[
    'DELETE | authenticated | can_use_template(template_id)',
    'INSERT | authenticated | can_use_template(template_id)',
    'SELECT | anon,authenticated | anon_can_read_template(template_id)',
    'SELECT | authenticated | can_run_template(template_id)',
    'UPDATE | authenticated | can_use_template(template_id) | can_use_template(template_id)']);
END $checks$;

-- ── as a participant, with a join code ──────────────────────
SET LOCAL ROLE anon;

DO $anon$
DECLARE v_s3 uuid; v_new uuid; v_main uuid; got text[];
BEGIN
  IF pg_temp.fx('B') IS NULL THEN RETURN; END IF;
  v_s3 := pg_temp.fx('s3'); v_new := pg_temp.fx('new'); v_main := pg_temp.fx('main');
  PERFORM set_config('request.jwt.claims', '{}', true);

  -- ── 18. the right code, then a wrong one ──────────────────
  PERFORM set_config('request.headers', json_build_object('x-join-code', pg_temp.fx('code'))::text, true);
  -- The active and the archived version, and nothing of another template.
  SELECT ARRAY[(count(*) FILTER (WHERE id IN (v_new, v_main)))::text,
               (count(*) FILTER (WHERE id = pg_temp.fx('other')::uuid))::text]
    INTO got FROM custom_instruments;
  got := got || pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 1, 3, %s)', v_s3, v_new, pg_temp.fx('new_rev')));
  PERFORM set_config('request.headers', '{"x-join-code": "zz-not-a-code"}', true);
  SELECT got || count(*)::text INTO got FROM custom_instruments;
  got := got || pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 2, 3, %s)', v_s3, v_new, pg_temp.fx('new_rev')));
  PERFORM pg_temp.expect(18, 'the join code opens the questionnaires and the answers; a wrong one does not', got,
    ARRAY['2', '0', 'rows=1', '0',
          'new row violates row-level security policy for table "instrument_answers"']);

  -- ── 19. reading and adding is all ─────────────────────────
  PERFORM set_config('request.headers', json_build_object('x-join-code', pg_temp.fx('code'))::text, true);
  got := ARRAY[
    pg_temp.attempt(format('UPDATE instrument_answers SET score = 1 WHERE session_id = %L', v_s3)),
    pg_temp.attempt(format('DELETE FROM instrument_answers WHERE session_id = %L', v_s3)),
    pg_temp.attempt(format('UPDATE custom_instruments SET sort_order = 9 WHERE id = %L', v_new)),
    pg_temp.attempt(format('DELETE FROM custom_instruments WHERE id = %L', v_new))];
  PERFORM pg_temp.expect(19, 'a participant changes no answer and no questionnaire', got,
    ARRAY['rows=0', 'rows=0', 'permission denied for table custom_instruments',
          'permission denied for table custom_instruments']);

  -- ── 33. somebody invited, who has no session yet ──────────
  PERFORM set_config('request.headers', json_build_object('x-invite-code', pg_temp.fx('invite'))::text, true);
  SELECT ARRAY[(count(*) FILTER (WHERE id IN (v_new, v_main)))::text,
               (count(*) FILTER (WHERE id = pg_temp.fx('other')::uuid))::text]
    INTO got FROM custom_instruments;
  got := got || pg_temp.attempt(format('SELECT pg_temp.answer(%L, %L, 2, 3, %s)', v_s3, v_new, pg_temp.fx('new_rev')));
  PERFORM pg_temp.expect(33, 'an invitation opens the questionnaires, and no answers', got,
    ARRAY['2', '0', 'new row violates row-level security policy for table "instrument_answers"']);
END $anon$;

-- ── as B, a stranger to the private template ────────────────
RESET ROLE;
SET LOCAL ROLE authenticated;

DO $private$
DECLARE got text[];
BEGIN
  IF pg_temp.fx('B') IS NULL THEN RETURN; END IF;
  PERFORM set_config('request.headers', '{}', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.fx('B'))::text, true);
  SELECT ARRAY[count(*)::text] INTO got FROM custom_instruments WHERE template_id = pg_temp.fx('tpl')::uuid;
  INSERT INTO _fx VALUES ('seen_private', got[1]);

  -- ── 34. and cannot write what is closed ───────────────────
  got := ARRAY[
    pg_temp.attempt(format('SELECT pg_temp.make(gen_random_uuid(), %L, pg_temp.items(2))', pg_temp.fx('tpl'))),
    pg_temp.attempt(format('UPDATE custom_instruments SET sort_order = 9 WHERE id = %L', pg_temp.fx('new'))),
    pg_temp.attempt(format('DELETE FROM custom_instruments WHERE id = %L', pg_temp.fx('new')))];
  PERFORM pg_temp.expect(34, 'a stranger adds, changes and removes nothing in a private template', got,
    ARRAY['new row violates row-level security policy for table "custom_instruments"',
          'rows=0', 'rows=0']);

  -- ── 35. nor learn whether one has answers ─────────────────
  -- Under the id of an answered questionnaire, first into A's template and then
  -- into one B may use. The policy refuses the first (42501) and the primary key
  -- the second (23505), as they would for an id without answers.
  got := ARRAY[
    pg_temp.attempt(format('SELECT pg_temp.make(%L, %L, pg_temp.items(2))', pg_temp.fx('main'), pg_temp.fx('tpl'))),
    pg_temp.attempt(format('SELECT pg_temp.make(%L, %L, pg_temp.items(2))', pg_temp.fx('main'), pg_temp.fx('class')))];
  PERFORM pg_temp.expect(35, 'a stranger who knows an id does not learn that it has answers', got,
    ARRAY['new row violates row-level security policy for table "custom_instruments"',
          'custom_instruments_pkey']);
END $private$;

RESET ROLE;
UPDATE templates SET is_public = true WHERE id = pg_temp.fx('tpl')::uuid;
SET LOCAL ROLE authenticated;

DO $public$
DECLARE got text[]; v_new uuid;
BEGIN
  IF pg_temp.fx('B') IS NULL THEN RETURN; END IF;
  v_new := pg_temp.fx('new');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.fx('B'))::text, true);
  SELECT ARRAY[pg_temp.fx('seen_private'), count(*)::text] INTO got FROM custom_instruments WHERE id = v_new;
  got := got
    || pg_temp.attempt(format('SELECT pg_temp.make(gen_random_uuid(), %L, pg_temp.items(2))', pg_temp.fx('tpl')))
    || pg_temp.attempt(format('UPDATE custom_instruments SET sort_order = 9 WHERE id = %L', v_new))
    || pg_temp.attempt(format('DELETE FROM custom_instruments WHERE id = %L', v_new));
  PERFORM pg_temp.expect(20, 'another account reads them only on a public template, and changes nothing', got,
    ARRAY['0', '1', 'new row violates row-level security policy for table "custom_instruments"',
          'rows=0', 'rows=0']);
END $public$;

-- ── 9 and 29 once more, as A signed in ──────────────────────
-- A may write the questionnaire but did not run these sessions, so A cannot see
-- a single answer. The triggers have to see them all the same.
DO $owner$
DECLARE got text[];
BEGIN
  IF pg_temp.fx('B') IS NULL THEN RETURN; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.fx('A'))::text, true);
  SELECT ARRAY[count(*)::text] INTO got FROM instrument_answers
   WHERE custom_instrument_id = pg_temp.fx('main')::uuid;
  got := got || pg_temp.attempt(format(
    'UPDATE custom_instruments SET name = ''ZZ reworded'' WHERE id = %L', pg_temp.fx('main')));
  UPDATE _result SET outcome = 'FAIL', detail = 'as its owner, signed in, got ' || got::text
   WHERE seq = 9 AND outcome = 'PASS'
     AND got IS DISTINCT FROM ARRAY['0',
       'Somebody has just answered "ZZ paying for a ticket". Save again to keep your change as a new version.'];

  got := ARRAY[pg_temp.attempt(format(
    'WITH gone AS (DELETE FROM custom_instruments WHERE id = %L RETURNING id)
     SELECT pg_temp.make(id, %L, pg_temp.items(4)) FROM gone', pg_temp.fx('main'), pg_temp.fx('tpl')))];
  UPDATE _result SET outcome = 'FAIL', detail = 'as its owner, signed in, got ' || got::text
   WHERE seq = 29 AND outcome = 'PASS'
     AND got IS DISTINCT FROM ARRAY['this questionnaire id already has answers'];
END $owner$;

-- ── as the people who may use the template ──────────────────
DO $member$
DECLARE r record; got text[]; v_id uuid; v_class uuid; v_ok boolean := true; v_detail text := '';
BEGIN
  IF pg_temp.fx('B') IS NULL THEN RETURN; END IF;
  v_class := pg_temp.fx('class');
  FOR r IN SELECT * FROM (VALUES
      ('A', 'template owner'), ('B', 'organization owner'), ('C', 'student in the group')) AS w(k, who)
  LOOP
    IF pg_temp.fx(r.k) IS NULL THEN
      v_detail := v_detail || r.who || ': SKIP, no third account; ';
      CONTINUE;
    END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.fx(r.k))::text, true);
    v_id := gen_random_uuid();
    SELECT ARRAY[count(*)::text] INTO got FROM custom_instruments WHERE id = pg_temp.fx('other')::uuid;
    got := got
      || pg_temp.attempt(format('SELECT pg_temp.make(%L, %L, pg_temp.items(2))', v_id, v_class))
      || pg_temp.attempt(format('UPDATE custom_instruments SET items = pg_temp.items(3) WHERE id = %L', v_id));
    SELECT got || jsonb_array_length(items)::text INTO got FROM custom_instruments WHERE id = v_id;
    got := got || pg_temp.attempt(format('DELETE FROM custom_instruments WHERE id = %L', v_id));
    IF got IS DISTINCT FROM ARRAY['1', 'rows=1', 'rows=1', '3', 'rows=1'] THEN
      v_ok := false;
      v_detail := v_detail || r.who || ' got ' || COALESCE(got::text, 'null') || '; ';
    ELSE
      v_detail := v_detail || r.who || ': ok; ';
    END IF;
  END LOOP;
  INSERT INTO _result VALUES (21, 'whoever may use the template reads, adds, changes and removes',
    CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END, v_detail);
END $member$;

RESET ROLE;

-- ── 19 once more, from outside: what the participant tried left no trace ──
UPDATE _result SET outcome = 'FAIL', detail = 'the answer or the questionnaire changed'
 WHERE seq = 19 AND outcome = 'PASS'
   AND NOT EXISTS (SELECT 1 FROM instrument_answers a JOIN custom_instruments c ON c.id = a.custom_instrument_id
                    WHERE a.session_id = pg_temp.fx('s3')::uuid AND a.score = 3 AND c.sort_order = 1);

-- ── 27, and everything goes ─────────────────────────────────
DO $clean$
DECLARE got text[];
BEGIN
  IF pg_temp.fx('B') IS NULL THEN RETURN; END IF;
  got := ARRAY[
    pg_temp.attempt(format('DELETE FROM test_sessions WHERE template_id = %L', pg_temp.fx('tpl'))),
    pg_temp.attempt(format('DELETE FROM templates WHERE id = %L', pg_temp.fx('tpl')))];
  SELECT got || count(*)::text INTO got FROM custom_instruments WHERE template_id = pg_temp.fx('tpl')::uuid;
  SELECT got || count(*)::text INTO got FROM instrument_answers
   WHERE session_id::text IN (pg_temp.fx('s1'), pg_temp.fx('s2'), pg_temp.fx('s3'));
  PERFORM pg_temp.expect(27, 'without its sessions a template goes, and its questionnaires with it', got,
    ARRAY['rows=3', 'rows=1', '0', '0']);

  DELETE FROM templates WHERE id = pg_temp.fx('class')::uuid;
  DELETE FROM organizations WHERE id = pg_temp.fx('org')::uuid;
  DELETE FROM participants WHERE id::text IN (pg_temp.fx('p1'), pg_temp.fx('p2'), pg_temp.fx('p3'));
END $clean$;

DROP FUNCTION pg_temp.expect(int, text, text[], text[]);
DROP FUNCTION pg_temp.attempt(text);
DROP FUNCTION pg_temp.rev(uuid);
DROP FUNCTION pg_temp.answer(uuid, uuid, int, numeric, int, text);
DROP FUNCTION pg_temp.make(uuid, uuid, jsonb, int, int, int, int);
DROP FUNCTION pg_temp.items(int);
DROP FUNCTION pg_temp.fx(text);

SELECT seq, check_name, outcome, left(detail, 90) AS detail FROM _result ORDER BY seq;

COMMIT;
