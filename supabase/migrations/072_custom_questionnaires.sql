-- ============================================================
-- 072 – Questionnaires an evaluator writes
-- ============================================================
-- WHY
-- After a session Avalux can ask SUS, NASA-TLX and UEQ-S. An evaluator who
-- needs something else, such as five statements about buying a ticket on a
-- phone, had to ask it on paper and score it by hand.
--
-- WHAT
-- custom_instruments holds the questionnaires of a template: a name, a scale
-- with its two end labels, how it is scored, and 2 to 50 items. One item is
--
--   {"number": 1, "text": "...", "reversed": false, "subscale": null,
--    "low_anchor": null, "high_anchor": null}
--
-- with always these six keys and no other. An active row is asked after the
-- session; templates.instruments still lists only the validated ones.
--
-- The answers go where those of NASA-TLX and UEQ-S go (034). Their instrument
-- is 'custom:' and the id of the questionnaire, so everything keyed by that
-- text keeps working, and custom_instrument_id is the same id as a foreign key.
-- A CHECK keeps the two together.
--
-- AN ANSWER STAYS NEXT TO THE WORDING IT WAS GIVEN UNDER
-- As in 063, what has answers is archived and replaced, never edited. Here the
-- database holds it to that: the foreign key refuses to delete an answered
-- questionnaire, and a trigger refuses to change its wording or scoring.
--
-- That leaves the draft, which is edited in place while a participant may
-- already be reading it. So a change of content raises revision, every answer
-- says which revision was on the screen, and one that is out of date is refused
-- with 'questionnaire changed', or 'questionnaire removed' when the row is
-- gone. The participant's page knows both messages by their exact words.
--
-- The first revision is a random number and not 1. The editor may put a deleted
-- questionnaire back under its old id, and a participant who still had the old
-- wording on the screen would otherwise answer the new one at revision 1. For
-- the same reason a questionnaire keeps its id and its template, an id that has
-- answers is not given to a new one, and an answer keeps its questionnaire.
--
-- An answer and an edit can also arrive in the same instant. The answer locks
-- the questionnaire FOR SHARE, which an edit has to wait for, and the other way
-- round. The lock a foreign key takes (FOR KEY SHARE) would let both through.
--
-- WHO
-- Whoever may use the template (052) reads and writes. Whoever may only run it,
-- because it is public (067), reads. A participant with a code reads every
-- version of that one template (048), because a session may have answered an
-- earlier one. The policies of instrument_answers do not change.
--
-- ROLLOUT ORDER
-- 071 first, then this file, then the site. The site running today does not
-- know the new table, and its answers pass the new CHECK. The new site reads
-- custom_instruments with every template and session, and fails without it.
--
-- EXISTING DATA
-- Nothing is updated or deleted. Every stored answer is one of the two
-- validated questionnaires and passes the new CHECK as it is.

-- Adding columns, and foreign keys to existing tables, waits for locks, and
-- everything else on those tables queues behind that wait. Give up after five
-- seconds and run it again later. SET LOCAL lasts for the transaction the file
-- is run in; outside one it only warns, and there is no limit.
SET LOCAL lock_timeout = '5s';

-- ── 1. the questionnaires ────────────────────────────────────

-- Each test that would fail on another type stands behind a CASE, because the
-- order of an AND is not fixed.
CREATE OR REPLACE FUNCTION custom_instrument_items_valid(items jsonb) RETURNS boolean
  LANGUAGE sql IMMUTABLE
  SET search_path = public AS $$
  SELECT COALESCE(CASE WHEN jsonb_typeof(items) = 'array' THEN (
    SELECT count(*) BETWEEN 2 AND 50
       AND bool_and(COALESCE(CASE WHEN jsonb_typeof(i.item) = 'object' THEN
             i.item ?& ARRAY['number', 'text', 'reversed', 'subscale', 'low_anchor', 'high_anchor']
             AND (SELECT count(*) FROM jsonb_object_keys(i.item)) = 6
             AND i.item -> 'number' = to_jsonb(i.n)
             AND jsonb_typeof(i.item -> 'text') = 'string'
             AND char_length(i.item ->> 'text') <= 300
             AND jsonb_typeof(i.item -> 'reversed') = 'boolean'
             AND (SELECT bool_and(jsonb_typeof(i.item -> k) = 'null'
                                  OR (jsonb_typeof(i.item -> k) = 'string'
                                      AND char_length(i.item ->> k) BETWEEN 1 AND 60))
                    FROM unnest(ARRAY['subscale', 'low_anchor', 'high_anchor']) AS k)
           END, false))
      FROM jsonb_array_elements(items) WITH ORDINALITY AS i(item, n)
  ) END, false);
$$;

COMMENT ON FUNCTION custom_instrument_items_valid(jsonb) IS
  'Whether this is a list of 2 to 50 questionnaire items, numbered from 1 in their order, each with exactly the six keys. False, never an error, for anything else.';

-- A CHECK calls it as whoever writes the row, so authenticated needs it.
REVOKE ALL ON FUNCTION custom_instrument_items_valid(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION custom_instrument_items_valid(jsonb) TO authenticated;

CREATE TABLE custom_instruments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  sort_order int NOT NULL DEFAULT 0,
  name text NOT NULL,
  instructions text,
  source text,
  language text NOT NULL,
  scale_min int NOT NULL,
  scale_max int NOT NULL,
  low_anchor text NOT NULL,
  high_anchor text NOT NULL,
  scoring text NOT NULL,
  items jsonb NOT NULL,
  revision int NOT NULL DEFAULT 1,
  archived_at timestamptz,
  superseded_by uuid REFERENCES custom_instruments(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT custom_instruments_name_length CHECK (char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT custom_instruments_instructions_length CHECK (char_length(instructions) <= 1000),
  CONSTRAINT custom_instruments_source_length CHECK (char_length(source) <= 300),
  CONSTRAINT custom_instruments_language CHECK (language IN ('en', 'pt')),
  CONSTRAINT custom_instruments_scale
    CHECK (scale_min IN (0, 1) AND scale_max - scale_min BETWEEN 1 AND 10),
  CONSTRAINT custom_instruments_anchor_length
    CHECK (char_length(low_anchor) BETWEEN 1 AND 60 AND char_length(high_anchor) BETWEEN 1 AND 60),
  CONSTRAINT custom_instruments_scoring CHECK (scoring IN ('mean', 'sum')),
  CONSTRAINT custom_instruments_items_valid CHECK (custom_instrument_items_valid(items))
);

CREATE INDEX idx_custom_instruments_template ON custom_instruments(template_id);
CREATE INDEX idx_custom_instruments_superseded_by ON custom_instruments(superseded_by);

COMMENT ON TABLE custom_instruments IS
  'Questionnaires an evaluator wrote for a template, asked after the session while archived_at is null. One with answers is archived and superseded, never reworded.';
COMMENT ON COLUMN custom_instruments.revision IS
  'Starts at a random number and is raised by one on every change to the content, by a trigger. An answer names the revision it was given under. Not for a client to write.';
COMMENT ON COLUMN custom_instruments.source IS
  'Where the items come from, in the evaluator''s words. Shown in the report and the export.';

-- ── 2. their answers ─────────────────────────────────────────

ALTER TABLE instrument_answers DROP CONSTRAINT IF EXISTS instrument_answers_instrument_check;

ALTER TABLE instrument_answers
  ADD COLUMN custom_instrument_id uuid REFERENCES custom_instruments(id),
  ADD COLUMN custom_revision int;

ALTER TABLE instrument_answers
  ADD CONSTRAINT instrument_answers_instrument_kind CHECK (
    (custom_instrument_id IS NULL AND custom_revision IS NULL
      AND instrument IN ('nasa_tlx', 'ueq_s'))
    OR
    (custom_instrument_id IS NOT NULL AND custom_revision IS NOT NULL
      AND instrument = 'custom:' || custom_instrument_id::text));

CREATE INDEX idx_instrument_answers_custom ON instrument_answers(custom_instrument_id)
  WHERE custom_instrument_id IS NOT NULL;

COMMENT ON COLUMN instrument_answers.custom_instrument_id IS
  'The questionnaire an evaluator wrote, the same as in instrument. Null for NASA-TLX and UEQ-S. It has no ON DELETE on purpose: an answered questionnaire cannot be deleted.';
COMMENT ON COLUMN instrument_answers.custom_revision IS
  'The revision of the questionnaire that was on the screen.';

-- The messages say nothing about the questionnaire: this runs ahead of the
-- row-level policies, so somebody without access can get to see them.
CREATE OR REPLACE FUNCTION check_custom_instrument_answer() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
DECLARE
  v_def custom_instruments%ROWTYPE;
BEGIN
  -- Before anything else, because moving to or from NASA-TLX or UEQ-S counts too.
  IF TG_OP = 'UPDATE'
     AND NEW.custom_instrument_id IS DISTINCT FROM OLD.custom_instrument_id THEN
    RAISE EXCEPTION 'an answer stays with its questionnaire' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.custom_instrument_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Waits for an edit under way and then reads what it left; an edit waits for
  -- this. Found by id alone, and compared below: a revision in the WHERE would
  -- make a changed questionnaire look like a removed one after the wait.
  SELECT * INTO v_def FROM custom_instruments
   WHERE id = NEW.custom_instrument_id
     FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'questionnaire removed' USING ERRCODE = 'check_violation';
  END IF;

  -- A missing revision is not an outdated one. The table's CHECK refuses it.
  IF NEW.custom_revision <> v_def.revision THEN
    RAISE EXCEPTION 'questionnaire changed' USING ERRCODE = 'check_violation';
  END IF;

  IF (SELECT template_id FROM test_sessions WHERE id = NEW.session_id)
     IS DISTINCT FROM v_def.template_id THEN
    RAISE EXCEPTION 'questionnaire of another template' USING ERRCODE = 'check_violation';
  END IF;

  -- The items are numbered from 1 without a gap (custom_instrument_items_valid).
  IF NEW.item_number NOT BETWEEN 1 AND jsonb_array_length(v_def.items) THEN
    RAISE EXCEPTION 'no such item' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.score NOT BETWEEN v_def.scale_min AND v_def.scale_max
     OR NEW.score <> trunc(NEW.score) THEN
    RAISE EXCEPTION 'score not on the scale' USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER trg_check_custom_instrument_answer
  BEFORE INSERT OR UPDATE ON instrument_answers
  FOR EACH ROW EXECUTE FUNCTION check_custom_instrument_answer();

-- ── 3. frozen once answered, numbered until then ─────────────

-- VOLATILE, which is the default, is written out because it matters: an edit
-- that waited for an answer has to see that answer when it goes on. That holds
-- under read committed, which is the default and what the API uses: under
-- repeatable read or serializable the whole transaction keeps the snapshot it
-- began with, whatever the function is.
CREATE OR REPLACE FUNCTION guard_custom_instrument() RETURNS trigger
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Random, so that an id used again does not come with a revision that was on
    -- somebody's screen before. The largest int is 147 million edits further.
    NEW.revision := 1 + floor(random() * 2000000000)::int;
    RETURN NEW;
  END IF;

  -- Answered or not. The editor sends template_id on every save, and sending
  -- the same one is not a change.
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.template_id IS DISTINCT FROM OLD.template_id THEN
    RAISE EXCEPTION 'a questionnaire keeps its id and its template' USING ERRCODE = 'check_violation';
  END IF;

  IF ROW(NEW.name, NEW.instructions, NEW.source, NEW.language,
         NEW.scale_min, NEW.scale_max, NEW.low_anchor, NEW.high_anchor,
         NEW.scoring, NEW.items)
     IS NOT DISTINCT FROM
     ROW(OLD.name, OLD.instructions, OLD.source, OLD.language,
         OLD.scale_min, OLD.scale_max, OLD.low_anchor, OLD.high_anchor,
         OLD.scoring, OLD.items) THEN
    NEW.revision := OLD.revision;
    RETURN NEW;
  END IF;

  -- The editor shows this message as it is.
  IF EXISTS (SELECT 1 FROM instrument_answers WHERE custom_instrument_id = OLD.id) THEN
    RAISE EXCEPTION 'Somebody has just answered "%". Save again to keep your change as a new version.', OLD.name
      USING ERRCODE = 'check_violation';
  END IF;

  NEW.revision := OLD.revision + 1;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_guard_custom_instrument
  BEFORE INSERT OR UPDATE ON custom_instruments
  FOR EACH ROW EXECUTE FUNCTION guard_custom_instrument();

-- A statement that deletes an answered questionnaire and inserts another under
-- its id passes the foreign key, which looks when the statement ends. RESTRICT
-- would look at once, but it could also stop a deletion that cascades through
-- both tables.
--
-- AFTER, and not in the guard above: a BEFORE trigger runs ahead of the row-level
-- policies and the primary key, so its message would tell a stranger who knows an
-- id that somebody has answered. Here both have already refused them.
CREATE OR REPLACE FUNCTION refuse_answered_instrument_id() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM instrument_answers WHERE custom_instrument_id = NEW.id) THEN
    RAISE EXCEPTION 'this questionnaire id already has answers' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_refuse_answered_instrument_id
  AFTER INSERT ON custom_instruments
  FOR EACH ROW EXECUTE FUNCTION refuse_answered_instrument_id();

-- Triggers run them whoever writes. Nobody calls them.
REVOKE ALL ON FUNCTION check_custom_instrument_answer() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION guard_custom_instrument() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION refuse_answered_instrument_id() FROM public, anon, authenticated;

-- A questionnaire is part of the protocol an instructor approves (050).
CREATE TRIGGER trg_invalidate_approval_custom_instruments
  AFTER INSERT OR UPDATE OR DELETE ON custom_instruments
  FOR EACH ROW EXECUTE FUNCTION invalidate_template_approval();

-- ── 4. who may see and change them ───────────────────────────

ALTER TABLE custom_instruments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON custom_instruments FROM anon, authenticated;
GRANT SELECT ON custom_instruments TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON custom_instruments TO authenticated;

CREATE POLICY custom_instruments_read
  ON custom_instruments FOR SELECT TO authenticated
  USING (can_run_template(template_id));

CREATE POLICY custom_instruments_insert
  ON custom_instruments FOR INSERT TO authenticated
  WITH CHECK (can_use_template(template_id));

CREATE POLICY custom_instruments_update
  ON custom_instruments FOR UPDATE TO authenticated
  USING (can_use_template(template_id))
  WITH CHECK (can_use_template(template_id));

CREATE POLICY custom_instruments_delete
  ON custom_instruments FOR DELETE TO authenticated
  USING (can_use_template(template_id));

CREATE POLICY "Participants read the questionnaires of their template"
  ON custom_instruments FOR SELECT TO anon, authenticated
  USING (anon_can_read_template(template_id));

-- ── 5. the protocol as it stands (065), now with these ───────

CREATE OR REPLACE FUNCTION template_protocol_snapshot(tid uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT jsonb_build_object(
    'name', t.name,
    'instruments', to_jsonb(t.instruments),
    'consent_text', t.consent_text,
    'groups', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'sort_order', g.sort_order)
                       ORDER BY g.sort_order)
        FROM task_groups g WHERE g.template_id = t.id), '[]'::jsonb),
    'tasks', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', k.id,
               'name', k.name,
               'description', k.description,
               'group_id', k.group_id,
               'sort_order', k.sort_order,
               'is_practice', k.is_practice,
               'optimal_time_seconds', k.optimal_time_seconds,
               'optimal_actions', k.optimal_actions,
               'questions', COALESCE((
                 SELECT jsonb_agg(jsonb_build_object(
                          'question_text', q.question_text,
                          'question_type', q.question_type,
                          'answer_timing', q.answer_timing,
                          'options', q.options) ORDER BY q.sort_order)
                   FROM task_questions q WHERE q.task_id = k.id), '[]'::jsonb))
             ORDER BY k.sort_order)
        FROM template_tasks k WHERE k.template_id = t.id), '[]'::jsonb),
    'error_types', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('code', e.code, 'label', e.label) ORDER BY e.code)
        FROM template_error_types e WHERE e.template_id = t.id), '[]'::jsonb),
    'interview_questions', COALESCE((
      SELECT jsonb_agg(q.question_text ORDER BY q.sort_order)
        FROM template_questions q WHERE q.template_id = t.id), '[]'::jsonb),
    'custom_instruments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', c.id,
               'sort_order', c.sort_order,
               'revision', c.revision,
               'name', c.name,
               'instructions', c.instructions,
               'source', c.source,
               'language', c.language,
               'scale_min', c.scale_min,
               'scale_max', c.scale_max,
               'low_anchor', c.low_anchor,
               'high_anchor', c.high_anchor,
               'scoring', c.scoring,
               'items', c.items) ORDER BY c.sort_order)
        FROM custom_instruments c
       WHERE c.template_id = t.id AND c.archived_at IS NULL), '[]'::jsonb)
  )
  FROM templates t WHERE t.id = tid;
$$;

REVOKE ALL ON FUNCTION template_protocol_snapshot(uuid) FROM public, anon, authenticated;

-- ── 6. the counts the editor asks for (065), now with these ──

CREATE OR REPLACE FUNCTION template_answer_counts(tid uuid)
RETURNS TABLE (kind text, ref_id uuid, n bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT 'task_question'::text, c.id, c.n
    FROM (
      SELECT tq.id,
             (SELECT count(*) FROM task_question_answers tqa
               WHERE tqa.question_id = tq.id)
           + (SELECT count(*) FROM task_results tr
               WHERE tr.task_id = tq.task_id
                 AND tq.id = ANY (tr.during_question_ids)
                 AND NOT EXISTS (SELECT 1 FROM task_question_answers tqa
                                  WHERE tqa.task_result_id = tr.id
                                    AND tqa.question_id = tq.id)) AS n
        FROM task_questions tq
        JOIN template_tasks tt ON tt.id = tq.task_id
       WHERE tt.template_id = tid
         AND can_use_template(tid)
    ) c
   WHERE c.n > 0

  UNION ALL

  SELECT 'interview_question'::text, q.id, count(ia.id)
    FROM template_questions q
    LEFT JOIN interview_answers ia ON ia.question_id = q.id
   WHERE q.template_id = tid
     AND can_use_template(tid)
   GROUP BY q.id
  HAVING count(ia.id) > 0

  UNION ALL

  SELECT 'error_type'::text, et.id, count(el.id)
    FROM template_error_types et
    LEFT JOIN error_logs el ON el.error_type_id = et.id
   WHERE et.template_id = tid
     AND can_use_template(tid)
   GROUP BY et.id
  HAVING count(el.id) > 0

  UNION ALL

  -- Sessions and not answers: one participant answers every item.
  SELECT 'custom_instrument'::text, ci.id, count(DISTINCT ia.session_id)
    FROM custom_instruments ci
    JOIN instrument_answers ia ON ia.custom_instrument_id = ci.id
   WHERE ci.template_id = tid
     AND can_use_template(tid)
   GROUP BY ci.id;
$$;

REVOKE ALL ON FUNCTION template_answer_counts(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION template_answer_counts(uuid) TO authenticated;
