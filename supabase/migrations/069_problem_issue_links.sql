-- ============================================================
-- 069 – The issue a problem was sent to
-- ============================================================
-- A team that decides to fix a problem opens an issue for it on the forge. A
-- person does that there: Avalux opens no issue and holds no token. It keeps
-- only the address of the issue, so that the retest can find it again.
--
-- https only, so a stored link can never be a script when it is rendered as a
-- link.
--
-- Two nullable columns. No policy changes: the existing write policies
-- (inspection_problems_write of 052, test_problems_all of 056) already decide
-- who may update a problem.
--
-- And one function. The text of an issue is checked for the names of the
-- study's participants, so the app must know that it was given every session:
-- row security hides the ones the reader may not see without saying so.

-- SET LOCAL lasts until the end of the transaction, so run the file in one:
-- outside it, this line does nothing but warn.
SET LOCAL lock_timeout = '5s';

ALTER TABLE inspection_problems
  ADD COLUMN issue_url text
  CONSTRAINT inspection_problems_issue_url_https
    CHECK (issue_url IS NULL OR (issue_url ~ '^https://\S+$' AND length(issue_url) <= 500));

ALTER TABLE test_problems
  ADD COLUMN issue_url text
  CONSTRAINT test_problems_issue_url_https
    CHECK (issue_url IS NULL OR (issue_url ~ '^https://\S+$' AND length(issue_url) <= 500));

COMMENT ON COLUMN inspection_problems.issue_url IS
  'Address of the issue for this problem in the team''s tracker, pasted by a person. Any forge, https only.';

COMMENT ON COLUMN test_problems.issue_url IS
  'Address of the issue for this problem in the team''s tracker, pasted by a person. Any forge, https only.';

-- How many sessions a study has, all of them, to whoever may read its problems
-- (can_use_template, as test_problems_all and, through can_use_inspection, the
-- inspection's problems). NULL to everybody else and for no such study.
CREATE FUNCTION study_session_count(tid uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT CASE WHEN can_use_template(tid)
    THEN (SELECT count(*)::integer FROM test_sessions WHERE template_id = tid)
  END
$$;

-- anon by name too: it holds its own grant on a new function.
REVOKE ALL ON FUNCTION study_session_count(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION study_session_count(uuid) TO authenticated;
