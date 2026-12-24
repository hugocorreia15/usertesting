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
--      counted in the next.
--
-- No screen of the app does any of these. The app creates templates outside
-- organizations and shares them with set_template_org, and never writes the mark.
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

COMMENT ON FUNCTION keep_pilot_mark() IS
  'Refuses to turn a pilot session into one that counts (migration 075).';
COMMENT ON FUNCTION start_unreviewed() IS
  'A template created by a user starts as a draft, under the review mode of its organization (migration 075).';
COMMENT ON FUNCTION drop_review_of_other_org() IS
  'A template that enters an organization starts there as a draft (migration 075).';
