# Answers given during a task: design

Date: 2026-12-14
Status: approved 2026-12-14. Changed during the build, after a review: `sender_id` and
`sender_order` (see "Participant writes", rule 6) and the reset and deleted-question
rules under "Saving".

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
| `corrected_at` | `timestamptz`, set when the evaluator corrects a number on the edit page |
| `sender_id` | `uuid`, made by the participant's device for each task it stores answers for |
| `sender_order` | `bigint`, the device's time of the change in milliseconds, raised by one when needed so that it always rises within the task, also after a clock goes back. A time and not a counter, because two tabs on one device would count separately |

CHECK: `NOT (not_understood AND number_value IS NOT NULL)`. The tapped text goes
in the existing `answer_text`. A cleared field keeps its row with null values.

`task_results`

| Column | Definition |
|---|---|
| `closed_at` | `timestamptz`. A trigger sets it to the server time when `completion_status` goes from null to a value, and clears it when it goes back to null. |
| `reset_at` | `timestamptz`, written by "Reset task". The same trigger replaces any new value with the server time. |
| `during_question_ids` | `uuid[]`, the during-task questions that were on screen. The cockpit writes it when it closes the task with a SEQ rating, and "Reset task" clears it. |

`during_question_ids` is what makes a blank certain. The template can change
after a session, so working blanks out from the template at export time would
report blanks for fields nobody was asked, and lose real ones when a question is
archived. Storing empty answer rows instead would make `template_answer_counts`
treat them as answers.

A field that was on screen and left blank is still a participant record. With no
answer row, `template_answer_counts` (063) would call it a draft, and the next
template edit would delete or reword it, taking the blank with it. Migration 065
therefore replaces that function: for a task question it counts the answers plus
the task results that list the question in `during_question_ids` without an
answer to it. Such a field is then archived, like an answered one.

### Participant writes

The tablet's clock may be wrong, so the client sends the tap times plus its own
clock at the moment of sending, in `received_at`. A `BEFORE INSERT OR UPDATE`
trigger on `task_question_answers`:

1. does nothing if `received_at` is null, or on UPDATE is unchanged. That is an
   evaluator's write
2. shifts both tap times by `clock_timestamp() - received_at`, which puts them on
   the server's clock, then sets `received_at` to that server time
3. drops the write (returns null) if the tap is older than the task's
   `reset_at`, so a reset task cannot get its old answers back
4. on UPDATE, drops the write if `corrected_at` is set, because the evaluator's
   correction wins
5. on UPDATE, keeps the old `first_answered_at` when there is one
6. on UPDATE, drops the write if `sender_id` is the stored one and `sender_order`
   is not higher than the stored one. A request the tablet gave up on can still
   reach the server, after a newer one. The shifted times cannot tell them apart,
   because the shift includes the delay. Two devices have different clocks, so the
   order is only compared within one sender. A repeat of the same change is dropped
   too, so `received_at` keeps the first arrival

Anything else is accepted, also after the task closed. Two facts follow from the
stored times and are worked out on export, not stored:

- **arrived late:** `received_at` is after `closed_at`
- **changed after close:** `last_changed_at` is after `closed_at`

There is one row per field, so a late answer replaces an earlier one from the
same participant. The times show when that happened.

With `INSERT ... ON CONFLICT DO UPDATE`, the INSERT trigger runs first and the
UPDATE trigger then sees its output. Step 2 is safe to run twice: the second
shift is only the microseconds between the two triggers. `clock_timestamp()` is
used rather than `now()` so that two writes in one transaction still count as
two, which the SQL verification script relies on. The script must cover this
path.

The lookup of `reset_at` runs inside a `SECURITY DEFINER` function (the lesson from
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

Unanswered end-of-task questions from an earlier task come first, as today. If
the fields came first, that form could never be reached and the evaluator, who
is blocked until it is answered, would be stuck. The cockpit already shows
"Waiting for the participant to finish answering the previous task's questions"
during that time. The during-task panel adds that the fields are not on the
participant's screen yet. The timer is not held back.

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
- Eight fields and the keypad fit without scrolling in a usable browser area of
  1024x650 and 768x900, which is about what a 10-inch tablet leaves after its
  toolbars, with a two-line description. Beyond eight, the list scrolls and the
  keypad stays in place.
- The join page (`routes/join/$code.tsx`) adds a title, a language switch, top
  padding and a 672 px maximum width. While the fields are shown it uses a
  compact, wider layout.
- The cookie banner is fixed to the bottom of the screen and must not cover the
  keypad. While the fields are shown, an unanswered banner sits at the top.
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

The tablet reads the fields once, when it joins, and again when the session goes
from planned to in progress, because the template can be edited while it waits.
Until that second read works, the waiting screen stays: the fields as they were
before are never shown in a running session.

### Saving

- Each tap is written to `localStorage` at once, under the task result id, with
  its time and a "not sent" mark.
- Unsent fields go in one upsert, about 400 ms after the last tap, and at once
  on changing field or leaving the page.
- Only one request runs at a time, also when the view is closed and opened again.
  A request without an answer is given up after 15 s. Together with rule 6 above,
  an older value cannot overwrite a newer one.
- Editing the template deletes a question nobody has answered yet. If an answer is
  refused for that reason, the others are sent without it and it is discarded.
  The fields are then read again, so that one leaves the screen.
- A question added in the editor is stored under the id the open form gave it,
  so saving the same form twice does not delete and recreate its field.
- After a failure, retry every 5 s and when the browser comes back online.
- Sending lives in the participant view, not in the fields, so it continues
  after the fields close.
- Two tabs of one device write the same stored copy. Before each write a tab takes
  in the entries another one stored since, by their order, so neither erases the
  other's unsent answer. What a reset discarded does not come back that way.
- For a field with a local entry, the local value is shown. Polled data never
  replaces it. Fields without one show the server's value.
- If anything is still unsent after the fields close, every later screen shows
  "Some answers have not been sent yet. Keep this page open.", and the thank-you
  screen waits until they are sent. The evaluator is not told in the cockpit: an
  offline tablet has no way to tell the server, and it is in the same room.
- Local data is deleted once the task is closed and everything has been sent.
- When `reset_at` changes, what was already sent is discarded and the server's
  values are shown. Unsent data is sent first, so the database decides what is
  older than the reset. The session is then read again, and only after that is
  the data discarded, so an accepted answer never leaves the screen and a refused
  one never stays. A tap made after the reset was noticed is kept.
- If `localStorage` is unavailable, values are kept in memory.

### Blocking rule

`hasUnansweredQuestions` stays the single rule. It ignores during-task questions
and any answer whose `question_id` belongs to one. Answers without ids cannot be
matched, so the count-based fallback ignores the questions only. The app always
selects the ids. The participant's own `answeredByParticipant` counter, which
compares raw lengths, moves to this rule.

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
  sets `corrected_at` and leaves the participant's times alone.
- **Late answers:** only a join-code session with during-task questions is looked
  at for them. The session page and the edit page read such a session again when
  they open, and any other session as before. `useSession` itself is not polled.
  - The session page: a small query (ids and `received_at` only, every 10 s) looks
    for arrivals, and the session is read once for each change it finds.
  - The edit page: it shows "Loading..." until the read on opening is done. After
    that only the answers to during-task questions are read again, every 10 s,
    and shown in the number fields. The other fields copy the stored value when
    they appear, so a newer answer read in between would be overwritten by just
    looking at the field.
  - A number field nobody has touched shows the new answer, and one being edited
    keeps what was typed. Whether leaving it saves anything is decided against
    what it was changed from, not against what is stored now: put back as it was,
    it writes nothing and shows the new answer, and undoing a save is itself saved.
- **"Reset task"** updates `task_results` before deleting the answers, the
  reverse of today, so that nothing older can slip in between.

### Editor

- Question type gains "Number". A number question gets a choice of "During the
  task" or "At the end". Changing to another type sets it to "At the end".
- "Add step fields" asks for how many (1 to 20, default 6) and a name (default
  "Step"), and adds "Step 1" to "Step 6" as number questions during the task.
  Numbering continues from existing fields with the same name.
- Changing the timing of an answered question archives it and creates a new one,
  as rewording does.

### Reports

- **CSV:** `task_question_answers` gains columns, after the existing ones:
  `answer_timing`, `number_value`, `not_understood`, `answer_state`
  (`answered`, `not_understood`, `blank`), `first_answered_at`,
  `last_changed_at`, `arrived_late`, `changed_after_close`, `corrected_at`.
- A question in `during_question_ids` without an answer is exported as `blank`,
  even if it has since been archived. Skipped tasks have no list, so they export
  no blanks, also when the edit page is what marked them as skipped.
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
- `routes/legal/cookies.tsx`, which says it names everything stored in the
  browser, so the new entry must be added
- `use-sessions.ts`: `useUpsertTaskQuestionAnswer`, `useResetTaskResult`
- `task-questions.tsx`, `routes/sessions/$sessionId/edit.tsx` and `index.tsx`
- `export-data.ts`, `export-report-pdf.ts`
- `supabase/functions/session-summary/index.ts`
- `loadtests/scenarios/participant-journey.js`, which should skip during-task
  questions, and `scripts/help-screenshots/fixtures.ts`

## Existing problems to fix on the way

Both come from reading the code and are not yet reproduced. Reproduce each with a
test first, and leave the code alone if it turns out fine.

- `answeredTaskIds` in the participant view is never cleared. After a reset, a
  task whose end questions were already answered would not ask them again, and
  the evaluator would be blocked until the participant reloads. Forget the task
  when its `completion_status` goes back to null.
- `TaskQuestionsDialog` builds its answer state once, from the first task's
  questions, and stays mounted. In a direct session, the second task with
  questions would find no state for them. Give the dialog a key per task result.

## Testing

- Unit: composing and parsing numbers, local storage and sending (order, retry,
  reset, reload), the blocking rule, export rows.
- Component: participant view (during, closing, end-of-task form), the editor's
  "Add step fields".
- SQL: `scripts/verify/during-task-answers.sql`, in the style of the existing
  scripts, covering the triggers on insert, upsert, evaluator correction, late
  arrival, write older than a reset and wrong client clock, plus the CHECK
  constraints.
- Component, also: an earlier task's unanswered form comes before the fields.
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
