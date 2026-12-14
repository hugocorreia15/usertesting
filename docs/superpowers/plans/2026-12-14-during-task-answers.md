# During-Task Answers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a participant enter one number per step while a task is running, saved as they tap, visible live to the evaluator and distinguishable in the export.

**Architecture:** Existing task questions gain a `number` type and an `answer_timing`. The participant's taps go to `localStorage` first, then by direct upsert to `task_question_answers`, where triggers put times on the server's clock and drop writes older than a reset. Pure rules live in `src/lib`, sending in one hook, and screens only render.

**Tech Stack:** React 19, TypeScript, TanStack Query and Router, Supabase (Postgres 17, RLS), Tailwind, Vitest with Testing Library (jsdom).

**Spec:** `docs/superpowers/specs/2026-12-14-during-task-answers-design.md`

## Global Constraints

- Branch `feat/during-task-answers`. Do not push, merge, deploy or touch the production database: each needs the owner's explicit yes.
- This repository is public. Examples and fixtures use the meters example only.
- No `Co-Authored-By` trailer in commits.
- Column names and values, exactly: `question_type = 'number'`; `answer_timing` in `'after'` (default), `'during'`.
- Number keypad only during a task: 0 to 9, ½, ¼, ¾, delete, "I didn't catch it", "Next". The selection never moves by itself.
- Keys at least 64 px, fields at least 56 px high, text at least 20 px. Eight fields and the keypad fit in 1024x650 and 768x900.
- Participant text goes through `src/lib/i18n.tsx` in English and Portuguese. Evaluator text is English.
- No new dependencies. No RLS policy changes.
- The 505 existing tests keep passing with their assertions unchanged.
- Run one test file with `npx vitest run <path>`, everything with `npm test`, and types and build with `npm run build`.

## Review Focus

1. **The answer is 0.** It is a number, not a blank. (Tasks 2, 7, 8)
2. **The same session is open on two devices.** The second shows the server's values and never overwrites them with blanks. (Task 5)
3. **A field's label is a long sentence.** It wraps, and the value and keypad stay visible. (Task 6)
4. **The template is edited during a session.** An answer to a question that has since been archived is still sent and still exported. (Tasks 5, 8)
5. **A session from before migration 065.** The new fields are null or missing, and every page still opens. (Task 8)

## File map

| File | Responsibility |
|---|---|
| `supabase/migrations/065_during_task_answers.sql` | Columns, CHECKs, triggers, snapshot function |
| `scripts/verify/during-task-answers.sql` | Proves the triggers and CHECKs |
| `src/lib/number-answer.ts` | Composing and reading numbers |
| `src/lib/answer-timing.ts` | Splitting questions into during and after |
| `src/lib/answer-state.ts` | Answered, not understood or blank, and the display text |
| `src/lib/during-answers-store.ts` | Local copy of unsent answers |
| `src/hooks/use-during-answers.ts` | Sending, retrying, reset handling |
| `src/components/participant/number-keypad.tsx` | Keys only, no state |
| `src/components/participant/during-task-fields.tsx` | Fields, selection, status line |
| `src/components/live/during-answers-panel.tsx` | Evaluator's live panel |

---

### Task 1: Migration 065 and its verification script

**Files:**
- Create: `supabase/migrations/065_during_task_answers.sql`, `scripts/verify/during-task-answers.sql`
- Modify: `scripts/verify/README.md` (one table row)

**Interfaces:**
- Produces: every column in the spec's "Data" section. Triggers `trg_stamp_participant_answer` (`BEFORE INSERT OR UPDATE ON task_question_answers`) and `trg_stamp_task_result` (`BEFORE UPDATE ON task_results`).

- [ ] **Step 1: Start a disposable database.** Use a throwaway `supabase/postgres` 17 container on a free port (5433 and 5434 are taken), with its own name. Never use the linked project or the two containers already running. Apply migrations 001 to 064 in order. 012, 014 and 022 are known to fail there, because of missing sample data and a repeated policy. Any other failure is a problem to solve first.
- [ ] **Step 2: Write `during-task-answers.sql`** in the style of `archive-protocol.sql` (scratch rows, `_result` table, cleanup). Checks, one row each:

| # | Setup | Expected |
|---|---|---|
| 1 | `answer_timing = 'during'` on an `open` question | CHECK error |
| 2 | `not_understood = true` with `number_value = 3` | CHECK error |
| 3 | Existing question inserted without the new column | `answer_timing = 'after'` |
| 4 | Insert with the client clock 1 h behind, tapped 10 s before sending | `last_changed_at` within 1 s of server time minus 10 s |
| 5 | Upsert over the row from 4 with value 5 | `number_value = 5`, `first_answered_at` unchanged, `last_changed_at` later |
| 6 | Upsert without `received_at`, with `corrected_at` and value 7 | value 7, all three times unchanged |
| 7 | Participant upsert after 6 | value still 7 |
| 8 | `completion_status` set from null, then changed to another value | `closed_at` set the first time, unchanged the second |
| 9 | Participant upsert after close, tapped before it | stored, `received_at > closed_at`, `last_changed_at < closed_at` |
| 10 | `reset_at` sent as a 2001 date | stored as server time |
| 11 | Participant insert tapped before the reset | no row |
| 12 | Participant insert tapped after the reset | one row |
| 13 | `completion_status` back to null | `closed_at` null |
| 14 | Participant insert as `anon`, with the session's join code header | stored |
| 15 | The same with a wrong join code | refused |
| 16 | `template_protocol_snapshot` | question contains `answer_timing` |

- [ ] **Step 3: Run it against the database without 065.** Expected: it fails on the missing column.
- [ ] **Step 4: Write the migration.** One trigger function per table, both `SECURITY DEFINER SET search_path = public`. The order of the rules in `stamp_participant_answer()` is the spec's "Participant writes", 1 to 5. Copy `template_protocol_snapshot` from 054 and add `answer_timing` to the question object only. Open with a comment saying why, as the other migrations do.
- [ ] **Step 5: Apply it and run the script.** Expected: 16 rows, all PASS.
- [ ] **Step 6: Run the older scripts** `archive-protocol.sql`, `answer-counts.sql`, `review-history.sql` and `gate-and-consent.sql` there, then `node scripts/verify/sql-lint.mjs`. Expected: the same results as before 065, and no lint errors.
- [ ] **Step 7: Commit** `feat: store answers given during a task (migration 065)`

### Task 2: Types and number rules

**Files:**
- Create: `src/lib/number-answer.ts`, `src/lib/answer-timing.ts`, `src/lib/answer-state.ts`, with a test for each in `src/lib/__tests__/`
- Modify: `src/types/database.ts`

**Interfaces:**
- Produces:

```ts
// database.ts
export type QuestionType = "open" | "single_choice" | "multiple_choice" | "rating" | "audio" | "video" | "photo" | "number";
export type AnswerTiming = "after" | "during";
// TaskQuestion:        answer_timing?: AnswerTiming
// TaskQuestionAnswer:  number_value?, not_understood?, first_answered_at?, last_changed_at?, received_at?, corrected_at?
// TaskResult:          closed_at?, reset_at?, during_question_ids?
// All optional, so fixtures and older rows stay valid.

// number-answer.ts
export type KeypadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "½" | "¼" | "¾" | "delete";
export function pressKey(text: string, key: KeypadKey, fresh: boolean): string;
export function numberValue(text: string): number | null;
export function parseTypedNumber(input: string): { text: string; value: number } | null;

// answer-timing.ts (both drop archived questions and sort by sort_order)
export function duringQuestions<T extends TimedQuestion>(questions: readonly T[] | null | undefined): T[];
export function afterQuestions<T extends TimedQuestion>(questions: readonly T[] | null | undefined): T[];

// answer-state.ts
export type AnswerState = "answered" | "not_understood" | "blank";
export function answerState(answer: TaskQuestionAnswer | null | undefined): AnswerState;
export function numberAnswerText(answer: TaskQuestionAnswer | null | undefined): string;
```

- [ ] **Step 1: Write the failing tests.**

```ts
// pressKey(text, key, fresh): fresh means the field was just selected
expect(pressKey("", "3", true)).toBe("3");
expect(pressKey("1", "5", false)).toBe("15");
expect(pressKey("1", "5", true)).toBe("5");
expect(pressKey("1", "½", true)).toBe("1½");
expect(pressKey("", "¼", false)).toBe("¼");
expect(pressKey("1½", "5", false)).toBe("1½");
expect(pressKey("1½", "¼", false)).toBe("1½");
expect(pressKey("1234", "5", false)).toBe("1234");
expect(pressKey("0", "5", false)).toBe("5");
expect(pressKey("1½", "delete", true)).toBe("1");
expect(pressKey("", "delete", false)).toBe("");

expect(numberValue("1½")).toBe(1.5);
expect(numberValue("¾")).toBe(0.75);
expect(numberValue("0")).toBe(0);
expect(numberValue("")).toBeNull();

for (const typed of ["1½", "1.5", "1,5"]) expect(parseTypedNumber(typed)?.value).toBe(1.5);
expect(parseTypedNumber("three")).toBeNull();

expect(answerState({ ...answer, answer_text: "0", number_value: 0 })).toBe("answered");
expect(answerState({ ...answer, not_understood: true })).toBe("not_understood");
expect(answerState({ ...answer })).toBe("blank"); // every value null
expect(answerState(undefined)).toBe("blank");
expect(numberAnswerText({ ...answer, not_understood: true })).toBe("Didn't catch it");
expect(numberAnswerText(undefined)).toBe("Blank");
```

  For `answer-timing`: a question without `answer_timing` is "after"; an archived one is in neither list; order follows `sort_order`. `answerState` also returns "answered" for a rating, a non-empty choice and a media url.
- [ ] **Step 2: Run them.** Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** the three modules and the types.
- [ ] **Step 4: Run** the three files, then `npm run build`. Expected: PASS and a clean build.
- [ ] **Step 5: Commit** `feat: rules for number answers and answer timing`

### Task 3: Blocking rule and end-of-task form

**Files:**
- Modify: `src/lib/session-gating.ts`, `src/components/participant/participant-live-view.tsx`
- Test: `src/lib/__tests__/session-gating.test.ts`, `src/components/participant/__tests__/participant-live-view.test.tsx`

**Interfaces:**
- Consumes: `afterQuestions` (Task 2).
- Produces: `hasUnansweredQuestions` with its signature unchanged, now blind to during-task questions.

- [ ] **Step 1: Write the failing tests.** Gating: a closed task with only blank during-task questions does not block; with one during (blank) and one after (unanswered) it blocks, and stops when the after one is answered; a during answer never stands in for a missing after answer. View: the end-of-task form does not show a during-task question, and the payload given to `useSubmitParticipantAnswers` contains no during-task id; after a task is answered and then reset (`completion_status` null, no answers) and closed again, its questions are asked again without a remount.
- [ ] **Step 2: Run them.** Expected: FAIL. If the reset test passes, the suspected bug does not exist: keep the test and change nothing for it.
- [ ] **Step 3: Implement.** `answeredByParticipant` uses `hasUnansweredQuestions`. Forget ids in `answeredTaskIds` whose task has no `completion_status`.
- [ ] **Step 4: Run** both files and `closing-steps.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: during-task questions never block a session`

### Task 4: Template editor

**Files:**
- Modify: `src/components/templates/task-question-editor.tsx`, `task-list-editor.tsx`, `template-form.tsx`, `template-edit-tab.tsx`, `src/routes/templates/new.tsx`, `src/hooks/use-templates.ts`
- Test: `src/components/templates/__tests__/task-question-editor.test.tsx` (new), `template-form.test.tsx`

**Interfaces:**
- Consumes: `QuestionType`, `AnswerTiming` (Task 2). Remove the second `QuestionType` from the editor.
- Produces: `TaskQuestionItem.answer_timing: AnswerTiming`; in `use-templates.ts`, `export function taskQuestionChanged(before, after): boolean`, moved out of `syncTaskQuestions`.

- [ ] **Step 1: Write the failing tests.** A "When" control ("During the task", "At the end") appears only for a Number question. Changing a during-task question to Open text sets `answer_timing` to `"after"`. "Add step fields" with the defaults 6 and "Step" adds "Step 1" to "Step 6", each `number` and `during`; pressing it again with 2 adds "Step 7" and "Step 8". A count of 0 or 21 cannot be added. Saving `TemplateForm` passes `answer_timing` through, also for a template loaded with a during-task question. `taskQuestionChanged` is true when only the timing differs, and false when only the order does.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Add `answer_timing` to the `syncTaskQuestions` select and to the duplication mapping. Missing values read as `"after"`.
- [ ] **Step 4: Run** the two files, `archive-plan.test.ts` and `npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: create during-task number fields in the editor`

### Task 5: Local copy and sending

**Files:**
- Create: `src/lib/during-answers-store.ts`, `src/hooks/use-during-answers.ts`, tests `src/lib/__tests__/during-answers-store.test.ts`, `src/hooks/__tests__/use-during-answers.test.tsx`
- Modify: `src/hooks/use-participant-sessions.ts` (`fetchParticipantLive` selects `reset_at`), `src/lib/participant-live.ts` (`reset_at: string | null` on the task result), `src/routes/legal/cookies.tsx`

**Interfaces:**
- Consumes: `numberValue` (Task 2).
- Produces:

```ts
// during-answers-store.ts, key `avalux-steps-<taskResultId>`, memory when storage is unavailable
export interface LocalAnswer { text: string; notUnderstood: boolean; firstAt: number; lastAt: number; sent: boolean }
export interface LocalTask { resetAt: string | null; answers: Record<string, LocalAnswer> }
export function loadLocalTask(taskResultId: string): LocalTask | null;
export function saveLocalTask(taskResultId: string, task: LocalTask): void;
export function clearLocalTask(taskResultId: string): void;
export function unsentRows(taskResultId: string, task: LocalTask, now: number): DuringAnswerRow[];

// use-during-answers.ts
export interface StepValue { text: string; notUnderstood: boolean }
export function useDuringAnswers(input: {
  taskResults: ParticipantLiveTaskResult[];
  activeTaskResultId: string | null;
}): {
  values: Record<string, StepValue>;
  setAnswer: (questionId: string, value: StepValue) => void;
  flush: () => void;
  status: "saved" | "saving" | "offline";
  hasUnsent: boolean; // any task of this session
};
```

  `DuringAnswerRow` has exactly: `task_result_id`, `question_id`, `answer_text`, `number_value`, `not_understood`, `first_answered_at`, `last_changed_at`, `received_at`. The three times are ISO strings from the tablet's clock, and `received_at` is the moment of sending.

- [ ] **Step 1: Write the failing store tests.** Round trip; corrupt JSON loads as null; a throwing `localStorage` still round-trips through memory; `unsentRows` skips sent answers, sends "0" as `answer_text: "0", number_value: 0`, and sends a cleared field as nulls with `not_understood: false`.
- [ ] **Step 2: Write the failing hook tests** (fake timers, mocked `supabase.from().upsert`):
  - a tap is in storage before any request; three quick taps give one upsert after 400 ms, with `onConflict: "task_result_id,question_id"`
  - `flush()` and `visibilitychange` to hidden send at once
  - a value changed while a request is running is sent by a second request, after the first ends, and never two at a time
  - a failed request gives `"offline"`, is retried after 5 s and on `online`, and then gives `"saved"`
  - remounting with unsent storage (a reload) sends it and shows its values
  - polled server values never replace a field with a local entry, and do fill one without
  - two devices: with an empty store and server answers, nothing is sent, and the server's values are shown
  - an unsent answer to a question that is no longer in the task is still sent
  - a changed `reset_at` sends unsent rows first, then clears the store and shows the server's values
  - a closed task is cleared only once everything is sent; `hasUnsent` stays true until then, also when another task is active
- [ ] **Step 3: Run them.** Expected: FAIL, modules not found.
- [ ] **Step 4: Implement.** Mark an answer as sent only if its `lastAt` still equals the one that was sent. The hook imports `supabase` directly and needs no `QueryClient`. It makes no request when nothing is unsent.
- [ ] **Step 5: Add the cookie policy entry:** name `avalux-steps-*`; purpose "Answers entered during a task that have not been sent yet, so a reload or a lost connection does not lose them."; kind "Strictly necessary"; life "Until the task is closed and the answers are sent".
- [ ] **Step 6: Run** both files, `use-participant-sessions.test.tsx` and `participant-live.test.ts`. Expected: PASS.
- [ ] **Step 7: Commit** `feat: keep during-task answers on the device until they are sent`

### Task 6: Participant screen

**Files:**
- Create: `src/components/participant/number-keypad.tsx`, `src/components/participant/during-task-fields.tsx`, test `src/components/participant/__tests__/during-task-fields.test.tsx`
- Modify: `participant-live-view.tsx`, `src/hooks/use-participant-sessions.ts` (`useSubmitParticipantAnswers`), `src/routes/join/$code.tsx`, `src/components/legal/cookie-settings.tsx`, `src/lib/i18n.tsx`

**Interfaces:**
- Consumes: `pressKey`, `KeypadKey`, `duringQuestions`, `useDuringAnswers`, `StepValue`.
- Produces:

```ts
export function NumberKeypad(props: { onKey: (key: KeypadKey) => void; onNotUnderstood?: () => void; onNext?: () => void }): JSX.Element;
export function DuringTaskFields(props: {
  questions: TaskQuestion[];
  values: Record<string, StepValue>;
  onChange: (questionId: string, value: StepValue) => void;
  onLeaveField: () => void;
  status: "saved" | "saving" | "offline";
}): JSX.Element;
// ParticipantLiveView gains: onDuringFieldsShown?: (shown: boolean) => void
```

- [ ] **Step 1: Add the text** to `live` in both dictionaries:

| Key | English | Portuguese |
|---|---|---|
| `notUnderstood` | I didn't catch it | Não percebi |
| `nextField` | Next | Seguinte |
| `deleteKey` | Delete | Apagar |
| `stepBlank` | blank | em branco |
| `stepsSaved` | Saved | Guardado |
| `stepsSaving` | Saving... | A guardar... |
| `stepsOffline` | No connection. Your answers are kept on this device. | Sem ligação. As suas respostas ficam guardadas neste dispositivo. |
| `stepsUnsent` | Some answers have not been sent yet. Keep this page open. | Ainda há respostas por enviar. Mantenha esta página aberta. |
| `stepsSendingLast` | Sending your last answers... | A enviar as suas últimas respostas... |

- [ ] **Step 2: Write the failing component tests.** The first empty field starts selected (`aria-pressed="true"`). "1" then "5" gives "15" in the same field. "Next" selects the following field, calls `onLeaveField`, and clears the selection on the last one. Selecting a filled "1" and pressing "½" gives "1½", and pressing "5" gives "5". "I didn't catch it" sends `{ text: "", notUnderstood: true }` and does not move on; a digit afterwards sends `notUnderstood: false`. Each field's accessible name includes its label and its value or "blank". With a 200-character label, the label, value and every key are still rendered, and the label has no truncation class.
- [ ] **Step 3: Write the failing view tests.** Mock `@/hooks/use-during-answers`.
  - in progress, with an active task that has during-task questions: fields are shown
  - an earlier closed task with unanswered end questions: its form is shown, not the fields
  - the task is closed: no fields
  - no during-task questions: today's waiting text
  - `hasUnsent` with another screen showing: `stepsUnsent` is visible; on the last step, `stepsSendingLast` is shown instead of the thank-you
  - a number question at the end: field and keypad without "I didn't catch it", submitted with `number_value`
- [ ] **Step 4: Run them.** Expected: FAIL.
- [ ] **Step 5: Implement.** Call the hook before the early returns. Leave `participantStep` alone, because a test pins it to the evaluator's `closingStepsComplete`: hold the thank-you in the view. In `useSubmitParticipantAnswers`, add `number_value` to a row only when the answer has one, since an existing test pins the exact columns. While fields are shown, the join page uses a wider container with little top padding and hides the session title visually, and `document.documentElement.dataset.keypad = "on"` moves the cookie banner to the top. Both are undone on unmount.
- [ ] **Step 6: Run** the participant tests, `i18n.test.ts` and `npm run build`. Expected: PASS.
- [ ] **Step 7: Check the sizes in a browser** at 1024x650, 768x900 and 390x700, with eight fields, a two-line description and the cookie banner unanswered. Expected: no page scroll at the first two, and at 390x700 the keypad stays at the bottom while the list scrolls. Measure keys (64 px or more), fields (56 px or more) and text (20 px or more) from the DOM. Take a screenshot of each.
- [ ] **Step 8: Commit** `feat: number fields and keypad on the participant's screen`

### Task 7: Evaluator cockpit

**Files:**
- Create: `src/components/live/during-answers-panel.tsx`, tests `src/components/live/__tests__/during-answers-panel.test.tsx`, `src/components/live/__tests__/task-questions.test.tsx`, `src/hooks/__tests__/use-sessions-reset.test.tsx`
- Modify: `src/routes/sessions/$sessionId/live.tsx`, `src/components/live/task-questions.tsx`, `src/hooks/use-sessions.ts`

**Interfaces:**
- Consumes: `duringQuestions`, `afterQuestions`, `numberAnswerText`, `parseTypedNumber`.
- Produces: `useDuringTaskAnswers(taskResultId: string | undefined, enabled: boolean)`, query key `["during-answers", taskResultId]`, `refetchInterval: 2000`, selecting only from `task_question_answers` for that task result. `DuringAnswersPanel({ questions, answers, notOnScreen })`. `useUpsertTaskQuestionAnswer` accepts optional `number_value`, `not_understood` and `corrected_at`, sent only when given.

- [ ] **Step 1: Write the failing tests.** Panel: shows "1½", "0", "Didn't catch it", and "—" for a blank; `notOnScreen` shows "Not on the participant's screen yet". Reset: `task_results` is updated before any delete, with `reset_at` set and `during_question_ids: null`. Dialog: a second task's questions render and submit after a first task's (the suspected bug); during-task fields sit under the heading "During the task", and a blank one is not submitted.
- [ ] **Step 2: Run them.** Expected: FAIL. If the second-task test passes, keep it and leave that code alone.
- [ ] **Step 3: Implement.** Render the panel only when the session has a join code and the current task has during-task questions, with `notOnScreen={blockedForParticipant}`. `handleSeqSelect` adds `during_question_ids` when the task has such questions, in join-code sessions only. `handleSkip` does not.
- [ ] **Step 4: Run** the new files and `npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: evaluators see during-task answers arrive`

### Task 8: Session page, corrections and reports

**Files:**
- Modify: `src/routes/sessions/$sessionId/index.tsx`, `src/routes/sessions/$sessionId/edit.tsx`, `src/lib/export-data.ts`, `src/lib/export-report-pdf.ts`, `src/lib/answer-state.ts`
- Test: `src/lib/__tests__/export-data.test.ts`, `src/lib/__tests__/answer-state.test.ts`

**Interfaces:**
- Produces, in `answer-state.ts`: `reportedQuestions(tr): { question: TaskQuestion; answer: TaskQuestionAnswer | null }[]`, sorted by `sort_order`: every question with an answer, plus every question in `during_question_ids` without one. The session page, PDF and export all use it.

- [ ] **Step 1: Write the failing tests.** Export headers end with, in order: `answer_timing`, `number_value`, `not_understood`, `answer_state`, `first_answered_at`, `last_changed_at`, `arrived_late`, `changed_after_close`, `corrected_at`, and the earlier headers keep their positions. Rows:
  - "0" exports as `answered` with 0
  - "didn't catch it" and a blank export differently
  - a blank is exported for an archived question in `during_question_ids`, and not for a field added later
  - an answer to a during-task question missing from the list is still exported
  - a skipped task, and a session without any of the new fields, export no blanks and do not throw
  - tapped before closing and received after: `arrived_late` true, `changed_after_close` false; with no `received_at`, both are empty
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The edit page shows a text input read with `parseTypedNumber` and a "Didn't catch it" checkbox, saves on blur, refuses unreadable text with a visible message, and sends `corrected_at`. The session page and PDF label these answers "During the task".
- [ ] **Step 4: Run** both files, `npm test` and `npm run build`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat: report during-task answers, blanks included`

### Task 9: Everything that reads answers from outside

**Files:**
- Modify: `supabase/functions/session-summary/index.ts`, `loadtests/scenarios/participant-journey.js`, `src/routes/help/index.tsx`, `FEATURES.md`
- Check only: `scripts/help-screenshots/fixtures.ts`, `src/lib/template-summary.ts`

- [ ] **Step 1:** In `session-summary`, select `task_questions(question_type)` with each answer and skip `number`. Do not deploy it.
- [ ] **Step 2:** In the k6 journey, skip questions with `answer_timing === "during"`.
- [ ] **Step 3:** Add a help section on during-task fields, using the meters example: creating them, what the evaluator sees, and that the tablet stays open until its answers are sent. Add a `FEATURES.md` entry in the existing style.
- [ ] **Step 4: Run** `npm test` (`help-anchors.test.ts` covers the page) and `npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `docs: explain during-task fields`

### Task 10: Full session, then hand over

- [ ] **Step 1:** With the app pointed at a disposable Supabase stack, run the session from the spec's "Done means" in two browser windows: six fields, one fraction, one "I didn't catch it", one blank, a spell offline, a reload while offline, a reset task and an exported file. Expected: the export holds the values entered, with the right states and times.
- [ ] **Step 2:** Run `npm test`, `npm run build` and `node scripts/verify/sql-lint.mjs`. Expected: all pass.
- [ ] **Step 3:** Stop and report. The rollout in the spec follows, one explicit yes per step: migration 065, then the merge to `master`, then the `session-summary` function. The check on a real tablet happens after that, before any study uses it.
