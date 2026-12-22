-- ============================================================
-- Load-test seed — run in the Supabase SQL editor before testing
-- ============================================================
-- Creates a clearly-namespaced synthetic template ('[LOADTEST] …'),
-- three tasks (one practice), task/interview questions, one participant
-- field, and three shared invitations:
--   loadtest1  — uncapped, shuffled order  (participant-journey)
--   loadspike1 — max_responses = 25, fixed (join-spike atomicity test)
--   loadscreen1: asks how often you take the bus; accepts Every day (no
--                limit) and Never (limit 4) (join-spike, screened)
--
-- Idempotent: re-running wipes previous load-test data first: the owner's
-- '[LOADTEST] Synthetic checkout' template with its sessions, and the
-- owner's participants named as the scripts name them that are left with
-- no session. Nothing of another account is touched.
-- Edit the email below if the template should belong to another account.

DO $$
DECLARE
  owner_id uuid;
  tpl_id   uuid;
  t_warm   uuid;
  t_find   uuid;
  t_pay    uuid;
  f_bus    uuid;
  inv_scr  uuid;
BEGIN
  SELECT id INTO owner_id FROM auth.users WHERE email = 'you@example.com';
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Owner account not found — edit the email in loadtests/seed.sql';
  END IF;

  -- ── Reset previous load-test data (this account's only) ──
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

  -- ── Template + tasks ──
  INSERT INTO templates (user_id, name, description, instruments)
  VALUES (owner_id, '[LOADTEST] Synthetic checkout',
          'Synthetic template created by loadtests/seed.sql — safe to delete.',
          '{sus}')
  RETURNING id INTO tpl_id;

  INSERT INTO template_tasks
    (template_id, sort_order, name, description,
     optimal_time_seconds, optimal_actions, is_practice)
  VALUES (tpl_id, 0, 'Warm-up: explore the store',
          'Practice task — excluded from metrics.', 30, 3, true)
  RETURNING id INTO t_warm;

  INSERT INTO template_tasks
    (template_id, sort_order, name, description,
     optimal_time_seconds, optimal_actions, is_practice)
  VALUES (tpl_id, 1, 'Find a specific product',
          'Locate the blue backpack via search or categories.', 45, 5, false)
  RETURNING id INTO t_find;

  INSERT INTO template_tasks
    (template_id, sort_order, name, description,
     optimal_time_seconds, optimal_actions, is_practice)
  VALUES (tpl_id, 2, 'Complete the checkout',
          'Add to cart and finish payment with the test card.', 120, 12, false)
  RETURNING id INTO t_pay;

  -- ── Per-task questions (one rating, one open) ──
  INSERT INTO task_questions (task_id, sort_order, question_text, question_type, rating_min, rating_max)
  VALUES (t_find, 0, 'How easy was finding the product?', 'rating', 1, 5),
         (t_pay,  0, 'Describe any friction during checkout.', 'open', NULL, NULL);

  -- ── Interview questions ──
  INSERT INTO template_questions (template_id, sort_order, question_text)
  VALUES (tpl_id, 0, 'What are your overall impressions?'),
         (tpl_id, 1, 'Would you use this product again?');

  -- ── Shared invitations ──
  INSERT INTO session_invitations
    (code, template_id, user_id, evaluator_name, selected_task_ids,
     collected_fields, task_order_strategy, max_responses)
  VALUES
    ('loadtest1',  tpl_id, owner_id, 'LOADTEST', ARRAY[t_warm, t_find, t_pay],
     '{name}', 'shuffled', NULL),
    ('loadspike1', tpl_id, owner_id, 'LOADTEST', ARRAY[t_warm, t_find, t_pay],
     '{name}', 'fixed', 25);

  -- ── The screened invitation ──
  INSERT INTO template_participant_fields
    (template_id, sort_order, label, field_type, options)
  VALUES (tpl_id, 0, '[LOADTEST] How often do you take the bus', 'select',
          '["Every day", "Every week", "Never"]')
  RETURNING id INTO f_bus;

  -- The questions go in with the link itself (migration 071).
  INSERT INTO session_invitations
    (code, template_id, user_id, evaluator_name, selected_task_ids,
     collected_fields, task_order_strategy, max_responses, screening_field_ids)
  VALUES
    ('loadscreen1', tpl_id, owner_id, 'LOADTEST', ARRAY[t_warm, t_find, t_pay],
     '{name}', 'fixed', NULL, ARRAY[f_bus])
  RETURNING id INTO inv_scr;

  INSERT INTO invitation_accepted_answers (invitation_id, field_id, answer, cap)
  VALUES (inv_scr, f_bus, 'Every day', NULL),
         (inv_scr, f_bus, 'Never', 4);

  RAISE NOTICE 'Load-test data seeded: template %, codes loadtest1 / loadspike1 / loadscreen1', tpl_id;
END $$;
