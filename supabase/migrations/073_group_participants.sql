-- ============================================================
-- 073 – Who reads a session reads its participant
-- ============================================================
-- WHY
-- 047 gave the members of a group the projects of that group, by extending
-- can_access_org_template and can_read_org_session. can_read_org_participant
-- (043) holds its own copy of the same conditions, and 047 did not extend it.
-- So a student who reaches a project only through its group reads its sessions,
-- and not who took part: no name, no age, no answer to the participant fields.
--
-- WHAT
-- The participant check asks can_read_org_session, as can_read_org_task_result
-- does, so the two cannot differ again. Everybody who could read a participant
-- still can, and the members of the group are added. The policies that call the
-- function (043: participants, participant_field_values) stay as they are, and
-- both only allow reading.
--
-- Can be applied before or after the site: no code depends on it.

CREATE OR REPLACE FUNCTION can_read_org_participant(pid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM test_sessions ts
    WHERE ts.participant_id = pid AND ts.org_id IS NOT NULL
      AND can_read_org_session(ts.id)
  );
$$;

-- CREATE OR REPLACE keeps the grants of 043; said again for a reader.
REVOKE ALL ON FUNCTION can_read_org_participant(uuid) FROM public;
GRANT EXECUTE ON FUNCTION can_read_org_participant(uuid) TO authenticated;
