-- ============================================================
-- 075: the instructor's approval cannot be gone around
-- ============================================================
-- Migration 050 makes a session a pilot when its template waits for approval,
-- and lets the review columns of a template change only through the review
-- functions. Both rules were enforced at one moment and not at the others:
--
--   1. a session was marked when created, and the mark could be taken off by a
--      later update, by whoever may edit the session;
--   2. the review columns were guarded on update and not on insert, so a
--      template could be created inside an organization already approved, or
--      with the organization's review switched off;
--   3. an approval stayed with the template when it moved to another
--      organization, so one given in an organization of the creator's own
--      counted in the next;
--   4. sharing a template again with its organization put the organization's
--      default in the place of the review the instructor had asked of it;
--   5. an approval was withdrawn for the template a part arrives at, and not for
--      the one it leaves;
--   6. what was recorded in one session could be moved to another, from a pilot
--      to one that counts.
--
-- No screen of the app does any of these. The app creates templates outside
-- organizations and shares them with set_template_org, never writes the mark, and
-- never moves a part of a template or of a session.
--
-- EXISTING DATA
-- Nothing is updated or deleted.
--
-- Rows written by the roles that row-level security does not bind (the service
-- role, the SQL editor, SECURITY DEFINER functions) are left as they are, by the
-- same test as in migration 067, so a mistake can still be repaired there.

-- ── 1. a pilot stays a pilot ────────────────────────────────

CREATE OR REPLACE FUNCTION keep_pilot_mark() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public AS $$
BEGIN
  IF OLD.is_pilot AND NOT NEW.is_pilot AND row_security_active(TG_RELID) THEN
    RAISE EXCEPTION 'a pilot session stays a pilot'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_session_keep_pilot
  BEFORE UPDATE OF is_pilot ON test_sessions
  FOR EACH ROW EXECUTE FUNCTION keep_pilot_mark();

-- ── 2. a new template has not been reviewed ─────────────────

-- Whatever the request says. Created inside an organization, it starts under
-- that organization's review, as one that is shared with it does (051).
CREATE OR REPLACE FUNCTION start_unreviewed() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public AS $$
BEGIN
  IF NOT row_security_active(TG_RELID) THEN
    RETURN NEW;
  END IF;
  NEW.review_mode := COALESCE(
    (SELECT o.default_review_mode FROM organizations o WHERE o.id = NEW.org_id), 'off');
  NEW.review_status           := 'draft';
  NEW.review_note             := NULL;
  NEW.review_submitted_at     := NULL;
  NEW.reviewed_at             := NULL;
  NEW.reviewed_by             := NULL;
  NEW.approval_invalidated_at := NULL;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_template_start_unreviewed
  BEFORE INSERT ON templates
  FOR EACH ROW EXECUTE FUNCTION start_unreviewed();

-- ── 3. an approval counts where it was given ────────────────

-- Taking a template out of an organization and putting it back counts as well:
-- nobody there saw what happened to it in between. An update of its own, so that
-- the history of 054 records the return to draft.
CREATE OR REPLACE FUNCTION drop_review_of_other_org() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
DECLARE
  flag text := COALESCE(current_setting('avalux.review_rpc', true), 'off');
BEGIN
  PERFORM set_config('avalux.review_rpc', 'on', true);
  UPDATE templates
     SET review_status = 'draft', review_note = NULL, review_submitted_at = NULL,
         reviewed_at = NULL, reviewed_by = NULL, approval_invalidated_at = NULL
   WHERE id = NEW.id;
  PERFORM set_config('avalux.review_rpc', flag, true);
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION drop_review_of_other_org() FROM public;

CREATE TRIGGER trg_template_new_org_review
  AFTER UPDATE OF org_id ON templates
  FOR EACH ROW
  WHEN (NEW.org_id IS NOT NULL AND NEW.org_id IS DISTINCT FROM OLD.org_id)
  EXECUTE FUNCTION drop_review_of_other_org();

-- ── 4. sharing again lowers no review ───────────────────────

-- As in 060, but for review_mode: it stays as it is when the organization does
-- not change, and one that comes with a review keeps it where the default asks
-- for less. An owner can still lower it, with set_template_review_mode.
CREATE OR REPLACE FUNCTION set_template_org(template_id_in uuid, org_id_in uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  o record;
  current_org uuid;
  is_creator boolean;
BEGIN
  SELECT org_id, user_id = auth.uid()
    INTO current_org, is_creator
    FROM templates WHERE id = template_id_in;

  IF current_org IS NULL AND is_creator IS NULL THEN
    RETURN false;             -- no such template
  END IF;

  -- Only the creator may place a template into an organization. Removing it
  -- from one is also open to an owner of that organization.
  IF NOT COALESCE(is_creator, false) THEN
    IF org_id_in IS NOT NULL
       OR current_org IS NULL
       OR NOT is_org_owner(current_org) THEN
      RETURN false;
    END IF;
  END IF;

  IF org_id_in IS NOT NULL AND NOT is_org_member(org_id_in) THEN
    RETURN false;
  END IF;

  UPDATE templates
     SET org_id = org_id_in,
         -- A group belongs to one organization, so the link cannot survive a
         -- change of organization in either direction.
         org_group_id = CASE
           WHEN org_id_in IS DISTINCT FROM current_org THEN NULL
           ELSE org_group_id
         END
   WHERE id = template_id_in;

  UPDATE test_sessions SET org_id = org_id_in WHERE template_id = template_id_in;

  -- Student scoping is an organization concept. Leaving one drops it, so that
  -- coming back later starts from nobody assigned rather than from a list that
  -- may name people who have since been removed.
  IF org_id_in IS DISTINCT FROM current_org THEN
    DELETE FROM template_members WHERE template_id = template_id_in;
  END IF;

  IF org_id_in IS NOT NULL THEN
    SELECT default_review_mode, default_consent_text, default_instruments
      INTO o FROM organizations WHERE id = org_id_in;

    PERFORM set_config('avalux.review_rpc', 'on', true);
    UPDATE templates t
       SET review_mode = CASE
             WHEN org_id_in IS NOT DISTINCT FROM current_org THEN t.review_mode
             WHEN 'required' IN (t.review_mode, o.default_review_mode) THEN 'required'
             WHEN 'advisory' IN (t.review_mode, o.default_review_mode) THEN 'advisory'
             ELSE 'off'
           END,
           consent_text = COALESCE(NULLIF(btrim(t.consent_text), ''),
                                   o.default_consent_text),
           instruments = CASE
             WHEN cardinality(t.instruments) = 0 THEN o.default_instruments
             ELSE t.instruments
           END
     WHERE t.id = template_id_in;
    PERFORM set_config('avalux.review_rpc', 'off', true);
  END IF;

  RETURN true;
END $$;

-- ── 5. an approved protocol keeps its parts ─────────────────

-- As in 050, for the template a part had and for the one it has now.
CREATE OR REPLACE FUNCTION invalidate_template_approval() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
DECLARE
  parents uuid[] := '{}';
BEGIN
  IF TG_TABLE_NAME = 'task_questions' THEN
    IF TG_OP <> 'INSERT' THEN parents := parents || OLD.task_id; END IF;
    IF TG_OP <> 'DELETE' THEN parents := parents || NEW.task_id; END IF;
    SELECT array_agg(template_id) INTO parents FROM template_tasks WHERE id = ANY (parents);
  ELSE
    IF TG_OP <> 'INSERT' THEN parents := parents || OLD.template_id; END IF;
    IF TG_OP <> 'DELETE' THEN parents := parents || NEW.template_id; END IF;
  END IF;

  PERFORM set_config('avalux.review_rpc', 'on', true);
  UPDATE templates
     SET review_status = 'draft',
         approval_invalidated_at = now()
   WHERE id = ANY (parents)
     AND review_mode <> 'off'
     AND review_status IN ('approved', 'submitted');
  PERFORM set_config('avalux.review_rpc', 'off', true);

  RETURN NULL;
END $$;

-- ── 6. what was recorded stays in its session ───────────────

CREATE OR REPLACE FUNCTION keep_recorded_place() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public AS $$
BEGIN
  IF to_jsonb(NEW) -> TG_ARGV[0] IS DISTINCT FROM to_jsonb(OLD) -> TG_ARGV[0]
     AND row_security_active(TG_RELID) THEN
    RAISE EXCEPTION 'what was recorded in a session stays in it'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['task_results', 'interview_answers', 'sus_answers', 'instrument_answers',
                           'auto_events', 'rater_scores', 'session_reflections'] LOOP
    EXECUTE format('CREATE TRIGGER trg_keep_session BEFORE UPDATE OF session_id ON %I
                    FOR EACH ROW EXECUTE FUNCTION keep_recorded_place(''session_id'')', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['error_logs', 'hesitation_logs', 'task_question_answers'] LOOP
    EXECUTE format('CREATE TRIGGER trg_keep_task_result BEFORE UPDATE OF task_result_id ON %I
                    FOR EACH ROW EXECUTE FUNCTION keep_recorded_place(''task_result_id'')', t);
  END LOOP;
END $$;

COMMENT ON FUNCTION keep_recorded_place() IS
  'Refuses to move an answer or a measure to another session (migration 075).';
COMMENT ON FUNCTION keep_pilot_mark() IS
  'Refuses to turn a pilot session into one that counts (migration 075).';
COMMENT ON FUNCTION start_unreviewed() IS
  'A template created by a user starts as a draft, under the review mode of its organization (migration 075).';
COMMENT ON FUNCTION drop_review_of_other_org() IS
  'A template that enters an organization starts there as a draft (migration 075).';
