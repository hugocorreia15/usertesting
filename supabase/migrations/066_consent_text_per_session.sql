-- ============================================================
-- 066 – Each session keeps the consent text it accepted
-- ============================================================
-- WHY
-- A session records when and how consent was given (050), but the text itself
-- lives on the template, where anyone who edits the study can change it and
-- apply_org_defaults (051) can replace it with the organization's. Once it has
-- changed, nothing says what an earlier participant read, and an ethics
-- committee asking what participant 4 agreed to gets no answer. This is gap F
-- in docs/pedagogical-coverage-and-gaps.md: store the consent text with the
-- session, not just the timestamp.
--
-- Two smaller faults go with it. consent_accepted_at is written by the
-- participant's browser or the evaluator's, so a tablet with a wrong clock
-- moves the time that 059 compares against ai_participant_text_from. And
-- set_participant_text_ai checks for the automated-processing clause only when
-- participant text is turned on: an owner can remove the clause afterwards,
-- and sessions that consent to the shorter text still qualify, because the
-- rule is a timestamp only.
--
-- WHAT
-- test_sessions gains consent_text and consent_text_kept. A BEFORE INSERT OR
-- UPDATE trigger fills them whenever consent is recorded: it reads the study's
-- text at that moment, keeps it as it is (spaces and newlines included), and
-- stamps consent_accepted_at with the server's clock, whatever the client sent.
-- clock_timestamp() rather than now(), for the reason given in 065.
--
-- The client says which text it showed, and the trigger refuses the write when
-- the study's text has changed since, with DETAIL 'consent_text_changed', so
-- that nobody is recorded as accepting a text they did not read. Both sides go
-- through consent_text_or_null, which only turns a text with nothing but
-- whitespace into null; it does not trim, so a text sent exactly as received
-- always matches. A client that sends no text, as every client before this one,
-- gets the study's text kept for it.
--
-- A recorded consent is write-once, and 'join_form' can only be written by an
-- INSERT. An owner has UPDATE on their sessions (002), so without this they
-- could rewrite the record or relabel their own attestation as a participant's
-- tick.
--
-- consent_text_kept separates a session whose text was not kept (recorded
-- before this migration) from one whose study had no text. The two 059
-- functions now also require a kept text to contain ai_consent_clause(); a
-- session without a kept text is judged by its timestamp, exactly as before.
-- The rule only gets narrower: the timestamp condition stays.
--
-- anonymize_session (036) touches only participants and their field values, so
-- the record of consent survives it. No policy changes: the session's existing
-- policies already decide who may read the new columns.
--
-- ROLLOUT ORDER: THIS MIGRATION FIRST, THEN THE CLIENT
-- The opposite of 048. The new client sends consent_text in the session insert,
-- and against a database without the column PostgREST rejects it, so every
-- consenting participant would fail to join. The old client works against the
-- new database: the trigger fills everything in and ignores its clock.
--
-- EXISTING DATA
-- Nothing is updated or deleted; adding a column with a default fires no row
-- trigger. Sessions recorded before this migration read consent_text_kept =
-- false. There is no backfill: templates.updated_at is set only by the
-- client's save, and the organization defaults change consent_text without
-- touching it, so nothing can prove an old session saw the current text.

-- ── 1. the columns ───────────────────────────────────────────

ALTER TABLE test_sessions ADD COLUMN consent_text text;
ALTER TABLE test_sessions ADD COLUMN consent_text_kept boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN test_sessions.consent_text IS
  'The study''s consent text as the database read it when consent was recorded, kept exactly. Written by trg_session_consent, never by a client. Null with consent_text_kept true means the study had no consent text at that moment.';
COMMENT ON COLUMN test_sessions.consent_text_kept IS
  'Set by trg_session_consent when consent is recorded. False with a consent_method means consent was recorded before consent texts were kept (migration 066), so the wording is not on file.';
COMMENT ON COLUMN test_sessions.consent_accepted_at IS
  'When consent was recorded, on the server''s clock (trg_session_consent, from migration 066). Before 066 it was the clock of the participant''s or the evaluator''s browser.';

-- ── 2. the one comparison both sides go through ──────────────

-- A text with nothing but whitespace is no text. Anything else is kept as it
-- is: trimming here would make the kept text differ from what was shown.
CREATE OR REPLACE FUNCTION consent_text_or_null(t text) RETURNS text
  LANGUAGE sql IMMUTABLE
  SET search_path = public AS $$
  SELECT CASE WHEN t ~ '\S' THEN t END;
$$;

-- ── 3. the trigger ───────────────────────────────────────────

CREATE OR REPLACE FUNCTION stamp_session_consent() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public AS $$
DECLARE
  v_text text;
BEGIN
  -- 1. A recorded consent is a record. Sending the same values again (a second
  --    press, a second tab) changes nothing and is not an error. The text is
  --    compared the way step 5 compares it, because a study without a text is
  --    kept as null while the page sends '' (or the whitespace it showed); the
  --    stored value stays exactly as it was.
  IF TG_OP = 'UPDATE' AND OLD.consent_method IS NOT NULL THEN
    IF NEW.consent_accepted_at IS DISTINCT FROM OLD.consent_accepted_at
       OR NEW.consent_method IS DISTINCT FROM OLD.consent_method
       OR consent_text_or_null(NEW.consent_text) IS DISTINCT FROM OLD.consent_text
       OR NEW.consent_text_kept IS DISTINCT FROM OLD.consent_text_kept THEN
      RAISE EXCEPTION 'a recorded consent cannot be changed'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    NEW.consent_text := OLD.consent_text;
    RETURN NEW;
  END IF;

  -- 2. Without a method there is no consent, so none of its parts either.
  IF NEW.consent_method IS NULL THEN
    IF NEW.consent_accepted_at IS NOT NULL
       OR NEW.consent_text IS NOT NULL
       OR NEW.consent_text_kept THEN
      RAISE EXCEPTION 'consent is recorded with its method';
    END IF;
    RETURN NEW;
  END IF;

  -- 3. A participant's tick is written by the join form's INSERT. An UPDATE is
  --    the evaluator's page, which records its own attestation.
  IF TG_OP = 'UPDATE' AND NEW.consent_method = 'join_form' THEN
    RAISE EXCEPTION 'only the join form records join_form consent'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- 4. The study's text at this moment.
  SELECT consent_text INTO v_text FROM templates WHERE id = NEW.template_id;

  -- 5. The client showed a different text from the one the study has now.
  IF NEW.consent_text IS NOT NULL
     AND consent_text_or_null(NEW.consent_text) IS DISTINCT FROM consent_text_or_null(v_text) THEN
    RAISE EXCEPTION 'consent text changed since it was shown'
      USING DETAIL = 'consent_text_changed';
  END IF;

  -- 6. A join form only asks for consent when the study has a text, so a join
  --    consent on a study without one was shown a text that is gone.
  IF NEW.consent_method = 'join_form' AND consent_text_or_null(v_text) IS NULL THEN
    RAISE EXCEPTION 'consent text changed since it was shown'
      USING DETAIL = 'consent_text_changed';
  END IF;

  -- 7. Keep it, on the server's clock.
  NEW.consent_text := consent_text_or_null(v_text);
  NEW.consent_text_kept := true;
  NEW.consent_accepted_at := clock_timestamp();
  RETURN NEW;
END $$;

CREATE TRIGGER trg_session_consent
  BEFORE INSERT OR UPDATE OF consent_accepted_at, consent_method, consent_text, consent_text_kept
  ON test_sessions
  FOR EACH ROW EXECUTE FUNCTION stamp_session_consent();

-- ── 4. participant text needs the clause in the kept text ────

-- A session without a kept text is judged by its timestamp alone, as in 059.
-- A kept text has to contain the clause, whatever the time.
CREATE OR REPLACE FUNCTION consent_allows_participant_text(kept boolean, accepted text)
RETURNS boolean LANGUAGE sql IMMUTABLE
SET search_path = public AS $$
  SELECT NOT kept OR position(ai_consent_clause() in coalesce(accepted, '')) > 0;
$$;

REVOKE ALL ON FUNCTION consent_allows_participant_text(boolean, text) FROM public;
GRANT EXECUTE ON FUNCTION consent_allows_participant_text(boolean, text) TO authenticated;

-- The two 059 functions, unchanged except for the last condition.
CREATE OR REPLACE FUNCTION session_participant_text_allowed(sid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
      FROM test_sessions s
      JOIN templates t ON t.id = s.template_id
     WHERE s.id = sid
       AND t.ai_participant_text_enabled
       AND t.ai_participant_text_from IS NOT NULL
       AND s.consent_accepted_at IS NOT NULL
       AND s.consent_accepted_at >= t.ai_participant_text_from
       -- A pilot is excluded from every other template-level aggregate; a
       -- summary of what the study found is no different.
       AND NOT s.is_pilot
       -- 066: a kept text must carry the clause.
       AND consent_allows_participant_text(s.consent_text_kept, s.consent_text)
  );
$$;

REVOKE ALL ON FUNCTION session_participant_text_allowed(uuid) FROM public;
GRANT EXECUTE ON FUNCTION session_participant_text_allowed(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION sessions_with_participant_text_ai(tid uuid)
RETURNS TABLE (session_id uuid) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT s.id
    FROM test_sessions s
    JOIN templates t ON t.id = s.template_id
   WHERE s.template_id = tid
     AND t.ai_participant_text_enabled
     AND t.ai_participant_text_from IS NOT NULL
     AND s.consent_accepted_at IS NOT NULL
     AND s.consent_accepted_at >= t.ai_participant_text_from
     AND NOT s.is_pilot
     -- 066: a kept text must carry the clause.
     AND consent_allows_participant_text(s.consent_text_kept, s.consent_text);
$$;

REVOKE ALL ON FUNCTION sessions_with_participant_text_ai(uuid) FROM public;
GRANT EXECUTE ON FUNCTION sessions_with_participant_text_ai(uuid) TO authenticated;
