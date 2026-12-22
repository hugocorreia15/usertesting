-- ============================================================
-- Load-test cleanup — removes ALL load-test data (SQL editor)
-- ============================================================
-- Deletes every synthetic row: sessions, participants, and the
-- [LOADTEST] template (cascading its tasks, questions, participant field
-- and all three invitations). The account is the one that holds the
-- load-test codes. Only its '[LOADTEST] Synthetic checkout' template, and
-- its participants named as the scripts name them that are left with no
-- session, are touched. Run this when done load testing.

DO $$
DECLARE
  owner_id uuid;
BEGIN
  SELECT si.user_id INTO owner_id
    FROM session_invitations si
    JOIN templates t ON t.id = si.template_id AND t.user_id = si.user_id
   WHERE si.code IN ('loadtest1', 'loadspike1', 'loadscreen1')
     AND t.name = '[LOADTEST] Synthetic checkout'
   LIMIT 1;
  IF owner_id IS NULL THEN
    RAISE NOTICE 'No load-test codes found: nothing removed.';
    RETURN;
  END IF;

  DELETE FROM test_sessions
   WHERE template_id IN (SELECT id FROM templates
                          WHERE user_id = owner_id
                            AND name = '[LOADTEST] Synthetic checkout');
  -- Named as the k6 scripts name them, and in no other study
  DELETE FROM participants p
   WHERE p.user_id = owner_id
     AND p.name ~ '^LT-([0-9]+-[0-9]+|spike-[0-9]+|screen-[0-9]+)-[a-z0-9]{1,8}$'
     AND NOT EXISTS (SELECT 1 FROM test_sessions s WHERE s.participant_id = p.id);
  DELETE FROM templates
   WHERE user_id = owner_id AND name = '[LOADTEST] Synthetic checkout';

  RAISE NOTICE 'All load-test data removed.';
END $$;
