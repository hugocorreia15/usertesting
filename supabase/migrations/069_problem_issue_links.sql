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
