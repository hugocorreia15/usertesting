# Answers given during a task: design

Date: 2026-12-14
Status: draft, waiting for approval

## Intent

Today a participant can only answer a task's questions after the evaluator has
closed the task. Some studies need answers while the task is running: the
participant follows numbered steps somewhere else and notes one short number
per step. That is done on paper now. This feature puts the sheet on the
participant's screen.

Running example (generic on purpose, this repository is public): a participant
reads six meters, one after the other, and notes each value.

**Done means:** with a tablet and a laptop, one practice session with six
fields runs from start to finish. The evaluator sees each number arrive, the
tablet goes offline for part of the task and nothing is lost, and the export
tells apart a number, "I didn't catch it" and a blank.

## Goals

1. A question can be marked "during the task". The default stays "at the end".
2. All of a task's fields are visible at once, large and easy to tap. Some
   participants are older.
3. Every tap is saved without a submit button, and survives a reload or a lost
   connection.
4. "I didn't catch it" is one tap, and is not the same as a blank.
5. The times of the first answer and of the last change are kept per field.
6. The evaluator sees answers arrive. The export separates during from after.
7. The editor can create several fields at once.

## Non-goals

- Correct answers and automatic marking. If they are ever added, the correct
  answer must not reach the participant: their client selects
  `task_questions(*)`, so it must not be a column of that table.
- Free text, choices, ratings or media during a task. Numbers only.
- Units. The participant enters "3", not "3 kg".
- Offline support for anything other than these fields.
- Showing these answers on the spectator page (`observe.tsx`).

## Anti-goals

The feature has failed if any of these happens:

- an existing template or session behaves differently
- a blank field stops the evaluator from moving on
- an answer is lost without anyone being told
- the participant has to scroll to reach the keypad

## Approaches considered

| | Trade-off |
|---|---|
| **A. Extend the existing questions (chosen)** | The editor, export, permissions and archiving already exist. It touches several working places, so it needs tests. |
| B. As A, but save through a database function | More control over late writes, but more server code, and a network failure could lead to good answers being refused. |
| C. A separate "sheet" with its own tables | Leaves current questions alone, but repeats the editor, export and permissions. |

A was chosen because an answer given during a task is still an answer to a
question.

## Decided with the project owner

- Number keypad only, drawn on the page, not the system keyboard.
- Keys: 0 to 9, ½, ¼, ¾, delete, "I didn't catch it", and a large "Next".
- Keep both what was tapped ("1½") and its value (1.5).
- The selection never moves by itself, because "15" and "1½" take several taps.
  The participant taps "Next" or another field.
- A filled field can be tapped again and corrected.
- Fields close when the evaluator records the ease rating (SEQ), not when they
  press complete, so the participant has time to finish the last step.
- If the connection drops, answers wait on the tablet and are sent later with
  the time of the tap. One that arrives after the task closed is kept and
  marked late.

## Data: migration 065

`task_questions`

| Column | Definition |
|---|---|
| `question_type` | CHECK gains `'number'` |
| `answer_timing` | `text NOT NULL DEFAULT 'after'`, CHECK in (`'after'`, `'during'`) |

Table CHECK: `answer_timing = 'after' OR question_type = 'number'`, so SQL
cannot create a field the participant's screen cannot show. A number question
may also be asked at the end.

`task_question_answers`

| Column | Definition |
|---|---|
| `number_value` | `numeric`. `rating_value` is an integer and cannot hold 1.5. |
| `not_understood` | `boolean NOT NULL DEFAULT false` |
| `first_answered_at` | `timestamptz` |
| `last_changed_at` | `timestamptz` |
| `received_at` | `timestamptz`, see below |
| `received_late` | `boolean NOT NULL DEFAULT false` |

CHECK: `NOT (not_understood AND number_value IS NOT NULL)`. The tapped text goes
in the existing `answer_text`. A cleared field keeps its row with null values.

`task_results`

| Column | Definition |
|---|---|
| `reset_at` | `timestamptz`, set by "Reset task". Compared for equality only. |

### Times

The tablet's clock may be wrong, so the client sends the tap times plus its own
clock at the moment of sending, in `received_at`. A `BEFORE INSERT OR UPDATE`
trigger on `task_question_answers`:

1. does nothing if `received_at` is null, or on UPDATE is unchanged. That is an
   evaluator's write, and must not alter the times or the late mark
2. shifts both tap times by `now() - received_at`, which puts them on the
   server's clock, then sets `received_at := now()`
3. sets `received_late` if the task result already has a `completion_status`
4. on UPDATE, keeps the old `first_answered_at` when there is one

With `INSERT ... ON CONFLICT DO UPDATE`, the INSERT trigger runs first and the
UPDATE trigger then sees its output. Step 2 is safe to run twice because `now()`
is constant within a transaction, so the second shift is zero. The SQL
verification script must cover this path.

The lookup in step 3 runs inside a `SECURITY DEFINER` function (the lesson from
migration 043). No RLS policy changes: 048 already limits participants to their
own session.

`template_protocol_snapshot` (054) is replaced so that it includes
`answer_timing`. Adding columns with defaults fires no row trigger, so approved
templates keep their approval.

## Behaviour

### Participant

Shown while the session is in progress, on the evaluator's current task, if that
task has active during-task questions and no `completion_status`. Otherwise
today's screen is shown unchanged.

```
Task 2 of 4
Read the meters
Go through the six meters and note each value.

 Meter 1   [ 3        ]         1    2    3    ½
 Meter 2   [ 1½       ]         4    5    6    ¼
 Meter 3   [ _        ] <       7    8    9    ¾
 Meter 4   [          ]         ⌫    0    I didn't catch it
 Meter 5   [          ]         [       Next        ]
 Meter 6   [          ]
                                Saved
```

- Landscape and tablet: fields beside the keypad. Phone: the keypad is fixed at
  the bottom, and the list scrolls to keep the selected field visible.
- Eight fields and the keypad fit without scrolling at 1024x768 and 768x1024,
  with a two-line description.
- Keys are at least 64 px, fields at least 56 px high, text at least 20 px.
- The first empty field is selected when the task opens. "Next" selects the
  following field; on the last one it clears the selection.
- A value is up to four digits, optionally followed by one fraction, or a
  fraction alone. Keys that would make it invalid do nothing.
- When a filled field has just been selected, a digit replaces its value and a
  fraction is added to it, so "1" can still become "1½".
- "I didn't catch it" clears the number. A number clears "I didn't catch it".
- Status line: "Saved", "Saving", or "No connection. Your answers are kept on
  this device."
- Text in Portuguese and English, through the existing dictionary.

Fields appear when the evaluator moves to the task, not when the timer starts,
because the timer exists only in the evaluator's browser. The client polls every
2.5 s, so opening and closing can lag by that much.

### Saving

- Each tap is written to `localStorage` at once, under the task result id, with
  its time and a "not sent" mark.
- Unsent fields go in one upsert, about 400 ms after the last tap, and at once
  on changing field or leaving the page.
- Only one request runs at a time, so an older value cannot overwrite a newer.
- After a failure, retry every 5 s and when the browser comes back online. First
  refetch the live data, to notice a reset.
- Sending lives in the participant view, not in the fields, so it continues
  after the fields close.
- For a field with a local entry, the local value is shown. Polled data never
  replaces it. Fields without one show the server's value.
- Local data is deleted once the task is closed and everything has been sent.
- If `reset_at` differs from the one stored with the local data, the local data
  is discarded. Otherwise a reset task would get its old answers back.
- If `localStorage` is unavailable, values are kept in memory.

### Blocking rule

`hasUnansweredQuestions` stays the single rule. It ignores during-task questions
and their answers, including in its count-based fallback. The participant's own
`answeredByParticipant` counter, which compares raw lengths, moves to this rule.

The end-of-task form shows and submits only "after" questions. Today it would
submit every question and overwrite the during-task answers with nulls.

### Evaluator

- **Cockpit:** a panel lists the current task's fields with each number, "Didn't
  catch it" or a dash. It has its own query, limited to the current task
  result's answers, every 2 s. It must not poll `useSession`, whose nested
  select is the kind that hit statement timeouts in the load tests. The panel is
  shown only in join-code sessions with during-task questions.
- **Stepping back** to a closed task does not reopen its fields. "Reset task"
  does, empty.
- **Direct sessions** have no participant device. The fields appear in the
  evaluator's end-of-task dialog under their own heading. Blank ones are not
  saved, and no times are recorded.
- **Editing a session:** numbers and "didn't catch it" can be corrected. This
  does not change the recorded times.

### Editor

- Question type gains "Number". A number question gets a choice of "During the
  task" or "At the end". Changing to another type sets it to "At the end".
- "Add step fields" asks for how many (1 to 20, default 6) and a name (default
  "Step"), and adds "Step 1" to "Step 6" as number questions during the task.
  Numbering continues from existing fields with the same name.
- Changing the timing of an answered question archives it and creates a new one,
  as rewording does.

### Reports

- **CSV/Excel:** `task_question_answers` gains columns, after the existing ones:
  `answer_timing`, `number_value`, `not_understood`, `answer_state`
  (`answered`, `not_understood`, `blank`), `first_answered_at`,
  `last_changed_at`, `received_late`.
- A during-task question with no row, on a task that was run, is exported as
  `blank`. Archived questions and skipped tasks are not filled in this way.
- **Session page and PDF** show the number, "Didn't catch it" or "Blank", and
  which answers were given during the task.
- The `session-summary` function leaves number answers out of the text it sends
  to the model.

## Places that list columns or types by hand

Each one silently drops or ignores the new data if it is missed:

- `src/types/database.ts` and the second `QuestionType` in
  `task-question-editor.tsx`
- `template-form.tsx`, `template-edit-tab.tsx`, `routes/templates/new.tsx`
- `task-list-editor.tsx` (default question)
- `use-templates.ts`: input type, `syncTaskQuestions` select and comparison,
  template duplication
- `use-participant-sessions.ts`: `fetchParticipantLive` lists `task_results`
  columns, so `reset_at` must be added; `useSubmitParticipantAnswers`
- `use-sessions.ts`: `useUpsertTaskQuestionAnswer`, `useResetTaskResult`
- `task-questions.tsx`, `routes/sessions/$sessionId/edit.tsx` and `index.tsx`
- `export-data.ts`, `export-report-pdf.ts`
- `supabase/functions/session-summary/index.ts`
- `loadtests/scenarios/participant-journey.js`, which should skip during-task
  questions, and `scripts/help-screenshots/fixtures.ts`

## Existing problem to fix on the way

From reading the code, not yet reproduced: `TaskQuestionsDialog` builds its
answer state once, from the first task's questions, and stays mounted. In a
direct session, the second task with questions would find no state for them.
Reproduce it with a test first. If confirmed, give the dialog a key per task
result.

## Testing

- Unit: composing and parsing numbers, local storage and sending (order, retry,
  reset, reload), the blocking rule, export rows.
- Component: participant view (during, closing, end-of-task form), the editor's
  "Add step fields".
- SQL: `scripts/verify/during-task-answers.sql`, in the style of the existing
  scripts, covering the trigger on insert, upsert, evaluator edit, late arrival
  and wrong client clock, plus the CHECK constraints.
- By hand: the session described under "Done means", on a real tablet.
- All existing tests pass without changes to what they expect.

## Rollout

Each step that reaches production needs the owner's explicit yes.

1. Work on a branch, and test migration 065 on a disposable database.
2. Apply 065 to production **before** the new client. The old client keeps
   working with it, while the new one cannot save templates without it.
3. Run the verification script.
4. Merge to `master`, which deploys the site.
5. Deploy the `session-summary` function. Until then, numbers appear in its
   input, which is harmless.
6. Update the help page and `FEATURES.md`.

## Left to the builder

File and component names, how the local storage hook is split, exact spacing and
colours within the sizes above, and the wording of evaluator-side labels.
