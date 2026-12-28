# Avalux Feature Plan

Application-improvement plan, ordered by value. Paper-oriented items live
in [ROADMAP.md](ROADMAP.md); items appearing in both are cross-referenced.
Each item carries acceptance criteria so it can be picked up cold.

## Shipped in this iteration (2026-07)

- **Private session media** — `session-media` bucket flipped private
  (migration 032); clients store bucket paths and render via 1-hour
  signed URLs (`src/components/media/signed-media.tsx`); anon upload
  policy re-based on join-code sessions (the invitation `is_active`
  dependency silently broke uploads after personal links deactivated);
  edit-page upload path fixed to satisfy the owner-folder policy;
  session deletion now removes the session's storage files.
- **Live undo** — every action/error/hesitation tap is undoable (stack
  per task; deletes the created log row); `Z`/`U` shortcut + button.
- **Crash-proof timer** — running timer state persists per
  session+task (epoch-based, zero loss on tab crash/reload) and
  rehydrates on load, auto-resuming if it was running.
- **Cockpit keyboard shortcuts** — `A` action, `1–9` typed errors,
  `H` hesitation, `Z` undo; suppressed while typing or in dialogs.

## Next (highest value per effort)

### N1. Test foundation + CI  *(the multiplier — do first)*
Vitest + React Testing Library. Start with pure logic: SUS scoring
(`lib/sus.ts`), efficiency aggregation incl. skipped-task exclusion
(`template-sessions-tab`), the participant gating predicate
(`participantStillAnswering`), `truncateLabel`, timer persistence
rehydration. GitHub Actions: `tsc && vite build && vitest run` on push.
**Accept:** CI red on a reintroduced Infinity%-style bug.

### N2. Event timeline in session results  *(ROADMAP 3.1 — data exists)*
Per-task horizontal timeline strip plotting `error_logs` /
`hesitation_logs` timestamps (color by type), in the session detail
Task Results tab and the PDF report.
**Accept:** a task with 3 errors shows 3 markers at the right offsets;
PDF shows the same strip.

### N3. Raw data export (CSV/JSON)  *(ROADMAP 3.2)*
Per-template export: sessions, task_results, error/hesitation logs,
question answers, SUS items as flat CSVs (zip) or one JSON. Each participant
is a row of `participants` (age, gender, occupation, tech proficiency), and
their answers to the template's own fields are in `participant_fields`, one row
per field, blank when not answered. Email and notes are left out, and
anonymizing a participant blanks their fields in the export too.
**Accept:** re-computing SUS from the export matches the app.

### N4. Task randomization / counterbalancing
Per-session task-order strategy on session creation: fixed / shuffled /
Latin-square position. Order already lives in `task_results.sort_order`.
**Accept:** two sessions created with "shuffled" get different orders;
report notes the strategy.

### N5. Additional standardized questionnaires
Generalize the SUS machinery into instrument definitions (items, scale,
scoring fn): add NASA-TLX and UEQ-S as selectable post-session
instruments per template.
**Accept:** a template with TLX shows TLX to the participant after tasks
and scores it in the report.

### N6. Error monitoring — SHIPPED (needs DSN)
Sentry wired behind `VITE_SENTRY_DSN` (inert without it): global handlers
via Sentry.init, error-boundary capture, session-context tags (opaque
UUIDs + role only; no PII, no replays, request data stripped).
**To activate:** create a Sentry project (React), set `VITE_SENTRY_DSN`
in Vercel project env (Production) and redeploy.
**Deferred:** source-map upload (needs a Sentry auth token in CI).

## Later — Phase 2 plan (ordered)

Everything in the former Next tier shipped (N1–N6), as did L3 (SUS
confidence intervals, incl. in the paper). Remaining items, re-planned
with scope and acceptance criteria, in recommended order:

### P2.1 README rewrite + repository license — SHIPPED
README rewritten (features, stack, setup, testing, deployment, research
context); MIT LICENSE added, replaced by AGPL-3.0 on 2026-12-28; paper Availability cites the public repo
URL + license with no placeholder remaining.

### P2.2 Retroactive session anonymization — SHIPPED
anonymize_session RPC (migration 036, owner-only SECURITY DEFINER):
name becomes Participant-XXXX, email/notes/custom field values removed
across all the participant's sessions, demographics + metrics kept;
Anonymize button with confirm dialog on completed sessions. Documented
in the paper's Security Model.

### P2.3 Practice-task flag — SHIPPED
`is_practice` on template_tasks (migration 037) + editor toggle;
practice tasks always run first (pinned before shuffle/latin-square
rotation of measured tasks); excluded from ALL metrics: session
averages, analytics charts + summary, completion donut, PDF session
charts + overall aggregates; marked "(practice)" in PDF task table and
badged in live mode + session detail; export carries an is_practice
column.

### P2.4 Qualitative coding — SHIPPED
Code book per template (template_codes + answer_codes, migration 039,
owner-only RLS); Coding tab on template detail (code book editor with
color/definition + codes × sessions frequency matrix); multi-code tag
picker on open task answers and interview answers in session detail;
answer_codes export table resolving source/question/answer text;
"Qualitative Coding" subsection in the paper.

### P2.5 Auto-instrumentation snippet — SHIPPED
public/avalux-instrument.js (dependency-free, batched every 2 s,
privacy-safe: element descriptors + key classes only, never typed text)
posts click/keydown/navigation events into auto_events (migration 040,
anon insert only while session in_progress); live cockpit panel toggles
auto vs manual counts (with prefilled demo-page link); session detail
shows counts + per-minute stacked timeline; auto_events export table;
public/instrument-demo.html playground; paper paragraph in Measures.

### P2.6 Participant client i18n (PT/EN) + WCAG pass — SHIPPED
src/lib/i18n.tsx: typed EN/PT dictionaries (compile-time parity),
?lang= param → localStorage → browser-language detection, EN|PT toggle
on join + live views; SUS in validated European Portuguese (Martins et
al. 2015), UEQ-S official PT pairs, TLX PT; document.lang follows the
UI (WCAG 3.1.1). A11y: aria-label/aria-pressed on all rating buttons,
label associations on every join-form field (incl. custom fields and
selects), range inputs labeled. Verified in-browser: ?lang=pt renders
the join flow in Portuguese, default stays EN.

### P2.7 Teams / organizations — SHIPPED
organizations + members (owner/member) + code-based invites (migration
041, accept_org_invite RPC, is_org_member/is_org_owner SECURITY DEFINER
helpers — no RLS recursion). Sharing is ADDITIVE: all user_id policies
untouched, org policies OR on top, so single-user flows cannot regress.
Org templates: member-editable incl. code book + collaborative tagging;
org sessions: member-readable (editing stays with creator until the
spectator role); sessions inherit the template org via BEFORE INSERT
trigger (anon join flow included); set_template_org RPC moves existing
sessions on share/unshare. /organizations page (create, invite codes,
join, members, leave); share dropdown on template detail; Shared badge
on lists. Known v1 limitation: session media stays creator-only
(storage policies untouched).
**Verify (needs two accounts):** share a template from account A's
detail page, join the org from account B via invite code → B sees and
edits the template and reads its sessions; a third account sees
nothing.

### P2.8 Polish grab-bag — SHIPPED
Template duplication (deep copy incl. groups/tasks/questions/error
types/fields/code book, never session data nor archived rows); chart PNG (3x)/SVG export
button on all 17 titled charts (session detail, analytics, template
overview, version comparison) for paper figures; media capture hardening (photos downscaled
to 1600 px JPEG q0.8, size caps 5/20/50 MB, recording auto-stop 3 min
audio / 2 min video, localized notes); Latin-square explainer in the
help page; CI actions bumped to v5.

## Phase 3 (post-roadmap requests)

### P3.1 Student role + per-project scoping — SHIPPED
'student' role on org members/invites (migration 042); template_members
assignment table managed by org owners (Project members dropdown on
template detail); students see ONLY assigned org templates with FULL
edit (tasks/questions/code book/tagging) and read their project's
sessions; everything else invisible. 041 org policies replaced by
can_access_org_template / can_read_org_session SECURITY DEFINER
helpers; per-user policies still untouched. Invite generator gained a
Member/Student role selector. Classroom flow: one org, professor owner
sees all, each pair/trio assigned to its own project template.

### P3.2 Project repository link — SHIPPED
templates.repo_url (migration 042) + optional URL field in the template
form; Repository button (GitHub icon) on template detail opens it.

### P3.3 Spectator observation + observer notes — SHIPPED (was ROADMAP 2.3)
observer_notes table (migration 045, can_note_session definer helper —
recursion-safe per the 043 lesson); read-only /sessions/:id/observe
page (live task progress on a 3 s refresh, current-task banner, notes
composer) for anyone with session read access (creator, org members,
assigned students); Observe button on in_progress session detail;
Observer Notes card on session overview; observer_notes export table;
paper: observation moved from Future Work to Section III.

### P3.4 Organizations help section — SHIPPED
Help page section 9 "Organizations & Classrooms": roles incl. student,
invite codes, project sharing/assignment, repo link, classroom recipe,
media caveat.

### P3.5 Participant live-query split — SHIPPED
Load-test fix: the participant client's 4-level nested select (session +
task definitions + questions + answers), re-fetched on every realtime
tick, caused 57014 statement timeouts near 15 concurrent participants.
Now split: static half (template instruments/questions + task
definitions) never polled (staleTime Infinity), light live
half (status, progress, answers) on ticks; merged in
src/lib/participant-live.ts (pure, tested; null-merge triggers a static
refetch if a session is rebuilt; it is also read again when the session
starts and when a during-task field turns out to be gone, see P3.19). Hook API unchanged. k6 journey
scenario mirrors the split.

### P3.7 First-class organization groups + role management — SHIPPED
org_groups + org_group_members (migration 047): named sub-teams inside
an org, each holding members and one or more project templates
(templates.org_group_id). Group members get full edit of the group's
templates and read their sessions (can_access_org_template /
can_read_org_session extended; all cross-table checks in SECURITY
DEFINER helpers per the 043 lesson). Org detail page: Groups section
(owner create/delete, cards link to group page) + per-member role
dropdown (set_member_role RPC, last-owner guard). New group detail page
(/organizations/$orgId/groups/$groupId): attach/detach templates
(set_template_group RPC, also shares to org + moves sessions), add/
remove members, session counts, repo links. Students see only their
own groups.

### P3.8 Security: anon access made possession-based — SHIPPED
Audit found the entire participant dataset readable by any anonymous client
holding the public anon key: participant names/e-mails/notes, free-text and
instrument answers, session results, private study designs, and live join
codes. Cause was systemic, not a single policy: every anon policy in the join
flow used an existence predicate (`user_id IS NOT NULL`, `join_code IS NOT
NULL`, `EXISTS(active invitation)`) instead of checking the caller holds the
secret, and several 007-era policies had no `TO` clause so they applied to
`PUBLIC` (authenticated included) and OR-ed past every correct org policy.
Migration 048 introduces `current_join_code()` / `current_invite_code()` read
from PostgREST request headers plus SECURITY DEFINER possession helpers, and
rewrites ~20 policies across 12 tables and storage. The client attaches the
code it holds per request (`src/lib/supabase.ts`), set in the join route's
`beforeLoad` and cleared elsewhere. The participant id is now generated
client-side so the join no longer needs an anon SELECT on participants.
`scripts/verify/anon-rls.mjs` proves the holes are closed; it reported 14
failures before the fix. Rollout order and rollback in
`docs/security/048-rollout.md`.
**Verified in production:** migration 048 applied and `scripts/verify/anon-rls.mjs`
reports all 16 checks passing, including that the private templates which
triggered the audit are no longer readable. A live probe also confirmed the
possession mechanism end to end: the invitation lookup returns nothing with no
header and nothing with a wrong code, and returns a private template plus its
tasks with the right one.

### P3.9 Optional SUS + richer participant fields — SHIPPED
SUS was hard-wired on (034: "implicit and always on"); it is now an entry in
`templates.instruments` like NASA-TLX and UEQ-S, with migration 049
backfilling `sus` into every existing template so no running study changes
behaviour. `administersSus()` gates the participant flow, and the session
detail SUS tab stays visible whenever answers exist, so opting out never hides
collected data. Template-scoped participant fields gained Multiple Choice and
Rating (with configurable bounds) alongside the existing types, which are
relabelled in the UI as "Open Text" and "Single Choice" rather than renamed in
the database, so no live row was rewritten. Multi-select answers encode as a
JSON array via `src/lib/participant-fields.ts`, which tolerates legacy plain
strings. One shared `ParticipantFieldInput` renders the join form and the
participant record so the two cannot drift.
**Verified in production:** migration 049 applied; rating bounds are live on
template_participant_fields.
**Deferred:** Audio/Video/Photo participant fields — capture happens on the
join form before a session row exists, so the storage path and its RLS need
their own design.

### P3.10 Template editor split into sections — SHIPPED
The edit form was six stacked cards in one scroll, and Tasks dominated it
(`task-list-editor` renders nested per-task question editors, ~305 lines,
against ~56 for Error Types), so Participant Fields and Questionnaires sat
below an unbounded task list and Save was at the very bottom. `TemplateForm`
now renders one section at a time behind a pill tab row carrying item counts,
with a sticky footer holding Save and an unsaved-changes indicator (a snapshot
comparison against the form as it loaded, re-baselined after each save).
Section state lives above the panels, so switching never loses edits, and
saving with an empty name jumps back to Basics where the field is. Applies to
both the Edit tab and /templates/new, which share the component.

### P3.11 Protocol review — SHIPPED
The pedagogical framing added to the paper (Section III, "Pedagogical
Design") distinguishes features that make method quality observable from
features that give feedback, and notes the platform had none of the second
kind. This is the first. `src/lib/protocol-review.ts` (pure, 19 tests)
checks a template against common novice mistakes: tasks whose wording
walks the participant through the interface (procedural verbs and quoted
labels warn; interface nouns alone only note, since in a hardware study
"panel" and "button" are the device under test, which the Study 1
template demonstrated on the first live run),
tasks without a description (no success criterion) or without an optimal
path, missing error taxonomy, no post-session instrument, no practice
task once there are four or more measured tasks, over-long task text, and
a long flat task list with no groups; plus a session-time advisory to
counterbalance order from four measured tasks, since order strategy is
chosen per session and cannot be checked on the template. Every finding
carries a one-line rationale and links to the relevant /help anchor.
Rendered as a card at the top of the template Overview tab, ahead of the
analytics empty state, because it matters most before any session exists.
Advisory only; nothing blocks. `docs/classroom-study-design.md` is the
evaluation that would test the paper's empirical claim.

### P3.12 Pedagogical positioning against the field — PAPER ONLY
Three papers and a teaching resource from the advisor (kept locally in
docs/papers/, gitignored) reframed the pedagogy section. Lima and
Benitti's mapping of HCI teaching (HCII 2019) found only two tools built
for HCI teaching and almost no rigorous evaluation of any, which is now the
opening of the section and the justification for the classroom study.
Schwind et al.'s HCI User Studies Toolkit (CHI EA 2023) supports study
*planning* (method choice, power, Latin squares, consent generation) and
stops where Avalux starts, at the session; their caveat that planning
tools can be satisfied mechanically now appears in Discussion as a
limitation of the protocol review. Aziz et al. (EduCHI 2026) found students
value GenAI as a procedural scaffold but distrust it when it pre-empts
their own judgment and dislike its sycophancy; the review is cited as a
deterministic scaffold that appears only after a design is saved. Rose's
EngageCSEdu usability-testing plan template gives the field's own module
structure (plan, materials, recruit, run, analyse) and makes an
*instructor gate*, feedback before any session may run, the centre of
assessment. The table is now a constructive-alignment table (Biggs 1996):
objective, what Avalux offers, evidence of outcome, with an ethics row
that honestly says consent is recorded outside the platform.
**Gaps the papers exposed, as candidate features:**
1. **Instructor gate** on a template: a review-requested / approved state
   set by an org owner, with session creation blocked (or warned) until
   approval and the protocol review findings visible to the instructor at
   that moment. Rose makes this the assessment mechanism; it is the
   "structured instructor review" the paper lists as missing.
2. **Consent capture** in the join flow: a per-template consent text
   shown before the form, with acceptance timestamped on the session.
   Schwind's consent generator is the reference; today consent lives
   outside the platform and the paper's ethics row says so.

### P3.13 Instructor gate (opt-in per template) — SHIPPED
Closes the first gap the pedagogy literature exposed. An org owner sets a
template's review mode: **off** (default, and what every existing template
gets), **advisory** (workflow and status visible, nothing blocked), or
**required**.

Deliberately *not* EngageCSEdu's model. Rose blocks all testing until the
instructor approves; that protects participants but makes the instructor the
critical path for a whole cohort, and Schwind et al. warn that heavy
supervision "calls into question the independence of the student's research
work". So the gate closes on **recruiting, not rehearsal**: while a required
review is unapproved, join links are refused, but a session run directly is
auto-marked `is_pilot` and excluded from the template's analytics and PDF
report (the same exclusion shape as practice tasks). The instructor then
reviews with the protocol review's findings *and* the pilot data in hand,
which is better review material than a document, and the student has
something useful to do while waiting.

Any protocol edit (tasks, task questions, groups, error types, interview
questions, participant fields, instruments) after approval or submission
drops the status to draft via triggers, so what was approved is what runs.

Security note: students hold UPDATE on org templates, so the review columns
cannot be plain columns; a BEFORE UPDATE trigger refuses any write to them
unless a transaction-local flag set by the three SECURITY DEFINER functions
(`set_template_review_mode`, `request_template_review`, `review_template`) is
on. Column-level REVOKE would not work, since a table-level UPDATE grant
cannot be narrowed per column. Invitation INSERT is gated in RLS by
`template_recruiting_allowed()`, so the block holds even if the UI is
bypassed; 035's single FOR ALL invitation policy is split per verb, because
its WITH CHECK would otherwise also block deactivating a link.

### P3.14 Consent capture — SHIPPED
The second gap. A template may carry `consent_text`; when set, the join form
shows it before any field and requires a checkbox, and acceptance is
timestamped on the session (`consent_accepted_at`, `consent_method =
join_form`). For sessions the evaluator runs in person, as in both case
studies, a "Record consent obtained" control on the session marks it
`recorded_by_evaluator`, so the paper's ethics row ("consent on file for
every participant") is checkable rather than aspirational. Both columns
export with the sessions table. Consent text is EN/PT-agnostic: it is the
author's own text, shown verbatim, with only the surrounding labels
localized.

### P3.20 Consent text kept per session (SHIPPED)
P3.14 timestamped acceptance but kept no copy of the text, so editing a
study's consent text, or pushing an organization default over it, left no
record of what an earlier participant agreed to. Migration 066 adds
`consent_text` and `consent_text_kept` to `test_sessions`. A trigger copies the
template's text at the moment consent is recorded, takes the time from the
server's clock rather than the participant's device, and makes a recorded
consent write-once; `join_form` can only be written when the session is
created. The join form sends the text it showed and the database refuses a
mismatch (`consent_text_changed`), so a participant whose page was open while
the text was edited reads the new text and confirms again before anything of
theirs is written. "Record consent obtained" now opens a confirmation showing
the text that will be kept.

The consent badge on the session page opens the kept text, with a note when
the study's text has been edited since, and the participant page lists each
session's consent. The export gains `consent_text_kept`, `consent_version`
and a `consent_texts` table with each distinct text once; the PDF report gains
a Consent row per session and the texts at the end. Participant text
(migration 059) now also requires the kept text, where the session kept one, to
carry the automated processing clause, so the rule only gets narrower. Sessions
from before 066 are not backfilled, because nothing proves which text they saw,
and say the text was not kept. Help section 11 explains it, with picture 28.

### P3.21 Comparing two versions of a design: SHIPPED
Backlog item 3. A team that tested v1 and then v2 with the same tasks opens
`/analytics/compare?before=<id>&after=<id>`, from "Compare two versions" on
Analytics or "Compare with another version" on a template's Overview tab. It
shows the SUS difference with its 95% interval, NASA-TLX and UEQ-S where both
versions asked them, and per task the change in completion, time, errors,
actions and ease, as a dumbbell chart and a table. "Download table" writes
every row, as a comma CSV with decimal points or, for Excel with Portuguese
settings, with semicolons and decimal commas (`-excel-pt.csv`). No migration and no server code. The pure functions are in
`src/lib/compare-versions.ts` and `src/lib/stats.ts`.

Decisions:

- **Two templates, not sessions tagged by version (D1).** Duplicate already
  copies a protocol whole, each version keeps its own optimal times and
  actions, and Analytics, the report, the export, the review gate and the class
  overview stay correct untouched.
- **Tasks paired by name, then by hand, never by position (D2).** Names are
  compared ignoring case, repeated spaces and accents. Pairs made by hand live
  in the URL, so a reload or a shared link keeps them.
- **A page of its own under Analytics (D3)**, rather than a mode of the
  Analytics page or a template tab.
- **Statistics (D4):** two-sided 95%, independent groups, no p-values. Welch
  intervals for means, the adjusted Wald interval for completion, and for time
  a geometric mean ("typical time") with the change as a percentage, from a
  Welch interval on the logs. Each change reads Better after, Worse after, No
  clear difference or Too few to tell. Fewer than two values on a side, or,
  for means and times, no spread on either side, never reads better or worse.
- **The same sessions as Analytics (D5):** completed, not pilots, no practice
  tasks. Pilots left out are counted in a notice.
- **Participants recorded in both versions are counted, not modelled (D6).**
  The intervals assume different people, and a notice says how many
  participants were recorded in both versions.
- **Charts (D7):** one measure at a time, as a dumbbell on its side that fits a
  phone, in two new colour tokens. SUS is three tiles.
- **A CSV, no PDF (D8).** The report and the data export still describe one
  study.
- **Who may compare (D9):** whoever may read both templates, under the
  existing policies. A template the reader may not read shows "This template
  is not available to you." and no name.

The four open questions of the plan were answered on 2026-12-21, all as
recommended: two templates, a geometric typical time, no PDF, and no "New
version" action that keeps a copy in its project for now. Help section 6
explains the page, with picture 27.

### P3.15 Organization settings dialog — SHIPPED
The organization had no settings at all: no rename (despite orgs_update
allowing it since 041), and delete lived only on the list page. Owner-only
dialog on the org detail header now holds rename, delete (moved from the
list, which links here instead), and three defaults a project inherits when
it is shared into the org (migration 051):

- **review mode** — taken outright, since it is the org's policy not the
  team's choice;
- **consent text** and **instruments** — copied only when the template has
  none, so a team's own work is never clobbered.

Instruments as an org default is the addition worth naming: a class whose
teams each pick different questionnaires cannot compare results, which is the
comparability the paper's classroom study depends on.

Changing a default does NOT rewrite existing projects; forcing approval onto
a running study would be worse than the setting appearing not to apply. Each
default carries an opt-in "Apply to the N existing projects" checkbox, and
apply_org_defaults() returns how many it touched. Both functions set the 050
transaction-local flag, since review_mode is otherwise unwritable.

### P3.17 Migrations 050 and 051 verified against production — VERIFIED
`scripts/verify/gate-and-consent.sql` run in the SQL editor: 14 of 14 checks
PASS. The one that mattered is the first, since students hold UPDATE on org
templates and the whole design rests on it:

> guard refuses direct review_status write — PASS
> "review columns change only through the review functions"

A student cannot approve their own protocol, and the trigger holds even
against the SQL editor's superuser, which is the strictest case available.
Also proven rather than argued: the three-step workflow, approval returning
to draft on a protocol edit, pilot marking that catches a non-owner's session
but not an owner's, organization defaults inheriting on share without
clobbering a team's own consent text or instruments, the retrofit reporting
its count, and a non-owner being refused both approval and retrofit.

Writing the script caught a bug that would have aborted the run:
test_sessions.user_id has a foreign key to auth.users, so the non-owner
evaluator had to be a second real account rather than an invented uuid.

### P3.18 Regression: "Session Complete" shown between tasks — FIXED
Reported from a live session. Introduced by P3.9: when SUS became opt-in,
the live view gained `susSatisfied = !susEnabled || hasSusAnswers`, which is
true from the first render on a template that does not administer SUS. The
thank-you branch was tested before the in-progress branch, so the moment
there was no pending task, which is the normal state between tasks while the
evaluator closes the next one, the participant was told the session was over.

The same line had a second effect nobody had hit yet: with SUS off and no
instruments, the thank-you branch also pre-empted the interview, so the
closing interview was skipped outright.

The branch order is now a pure function, `participantStep` in
lib/participant-live.ts, so the rule is stated once and tested: nothing that
closes a session may be shown while it is still running, and the closing
steps run interview, then SUS, then remaining instruments, then thanks. Seven
tests, including an exhaustive sweep asserting that no combination of
instruments, interview and SUS settings can end a session the evaluator has
not ended.

### P3.16 Participant answer submission: silent failures and N round trips — SHIPPED
Reported symptom: submitting a task's answers sometimes did nothing, the form
stayed put, and the participant had to press the button repeatedly before the
session advanced. Three compounding causes, all in the same path:

1. **The rejection was unhandled.** `handleSubmit` awaited `mutateAsync` with
   no try/catch, and the caller did not await the returned promise. Any failed
   write produced an unhandled rejection: no toast, no advance, a button that
   appeared dead. This is the reported bug.
2. **One round trip per question.** `useSubmitParticipantAnswers` looped over
   the answers upserting each in turn, so a five-question task was five
   sequential requests on the participant's phone, and each write also woke
   the realtime subscription and refetched the whole session. Now a single
   upsert of the array.
3. **Mutations do not retry by default.** One dropped request on mobile data
   was a hard failure. `retry: 1`.

Also fixed while in there: when `mergeParticipantSession` returned null (a
task result with no static definition, e.g. the evaluator changed tasks
mid-session) the hook returned undefined, which unmounted the participant's
whole view and discarded answers already typed into the open form. The hook
now holds the last cleanly merged session and keeps showing it while the
static half refetches.

Four tests in `src/hooks/__tests__/` cover the batching, the column mapping,
the rejection reaching the caller, and the retry.

### P3.19 Numbers entered during a task — SHIPPED
Some studies have the participant follow numbered steps somewhere else and note
one short number per step (six meters, one value each). That was done on paper.
A number question can now be asked "during the task": the participant's screen
shows all the fields at once beside a keypad (0 to 9, ½, ¼, ¾, delete, "I didn't
catch it", "Next"), every tap is saved without a submit button, and the
evaluator watches the numbers arrive in a panel in live mode. The editor creates
several fields at once ("Add step fields", "Meter 1" to "Meter 8"). The session
page, the PDF report and the CSV export show each answer as a number,
"Didn't catch it" or blank, and which were given during the task. The
`session-summary` function leaves out every number answer, also those asked at
the end; the k6 journey skips the during-task ones and fills in the others. Help section 17
explains it.

Migration 065 adds: `question_type = 'number'` and `answer_timing`
('after' or 'during') on `task_questions`, with a CHECK that only a number can
be asked during the task; `number_value`, `not_understood`, `first_answered_at`,
`last_changed_at`, `received_at`, `corrected_at`, `sender_id` and `sender_order`
on `task_question_answers`; `closed_at`, `reset_at` and `during_question_ids` on
`task_results`; a trigger on the answers that rules on every participant write;
a trigger that sets the task's times from the server's clock; and replacements
for `template_answer_counts` and `template_protocol_snapshot`. It has not been
applied to production. It goes first, before the new client.

Decisions that are not obvious:

- **A blank needs a stored list.** The template can change after a session, so
  working blanks out from the template at export time would report fields nobody
  was asked and lose real ones when a question is archived. Empty answer rows
  would count as answers. So the cockpit writes `during_question_ids` when it
  closes the task, and `template_answer_counts` counts a listed field with no
  answer as a participant record, so the next template edit archives it instead
  of deleting it.
- **The evaluator's correction wins.** A correction sets `corrected_at`, and a
  later write from the tablet for that field is dropped by the trigger. Otherwise
  a tablet that was offline could silently undo it when it reconnected. The
  participant's own times are left alone.
- **The order comes from the device.** The tablet's clock may be wrong, so the
  server shifts the tap times by the tablet's own clock at the moment of sending.
  But a request the tablet gave up on can still arrive after a newer one, and the
  shifted times cannot tell them apart. Each write therefore carries `sender_id`
  and `sender_order` (the device's time of the change, raised by one when
  needed), and an older or repeated one from the same sender is dropped. Two tabs
  on one device agree because the order is a time, not a counter, and because
  each takes in what the other stored before it writes: they share one stored
  copy and one sender.
- **A page that corrects answers must not show an old blank.** An answer can
  arrive after the task, when a tablet reconnects, and a correction refuses the
  participant's number for good. So where a number can still arrive, both pages
  read the session when they open. The session page reads it again when a light
  query finds an arrival. The edit page reads only the during-task answers again:
  its number fields follow what is stored, and one that is changed and put back
  as it was writes nothing (`use-followed.ts`). Its other fields do not follow,
  so nothing newer may be read under them.
- Fields close when the evaluator records the ease rating, or skips the task,
  not when the task is completed, so the participant can finish the last step. Answers that arrive
  after the close are kept and marked late. "Reset Task" stamps the task before
  deleting answers, so nothing older can slip in between.

Two older bugs found and fixed on the way: a task that was reset did not ask its
end-of-task questions again until the participant reloaded, because
`answeredTaskIds` was never cleared; and in a session without a participant
device, the question dialog broke on the second task, because it built its state
once from the first task's questions and stayed mounted. Both have a test.

To do before it is live: apply 065 to production, run
`scripts/verify/during-task-answers.sql`, merge, deploy `session-summary`, and
try it once on a real tablet.

### P3.22 First steps for a new account: SHIPPED
A new evaluator landed on four zero counters and "No sessions yet", with nothing
to say that a template comes first or where the results appear. The dashboard
now shows the way from an empty account to the results of a first session in
four steps. Each is done because something exists, never because of a click
(`src/lib/first-steps.ts`):

- **Write a protocol:** a template the user may run, their own or one of an
  organization they belong to, has at least one task. Another account's public
  template does not count. A template without tasks gets "Add tasks".
- **Set up a session:** a session of the user's own, or a link of theirs that
  is still active and not past its date.
- **Run it live:** a session of their own is in progress or completed.
- **Read the results:** a session of their own is completed. At that moment the
  steps go away for good.

A colleague's session, readable through an organization, and a pilot session
never complete a step, so every account without a finished session of its own
sees the steps, also accounts from before this release. "Hide these steps"
hides them for that account on that browser (`avalux-first-steps-hidden-<id>`
in localStorage, listed in the cookie policy), and help's "Show the first steps
again" brings them back.

"Copy the example" makes a private copy of "Example: a recipe app"
(`src/lib/example-protocol.ts`): an invented study with a practice task and
four measured tasks, error types, questions, SUS and a consent text built from
the recommended clauses. It passes the protocol review with no warning. It is
client code rather than a seeded row, because a public template would show in
every account's list. English only for now.

A student starts from the project their instructor gave them ("Wait for your
project" until there is one). When the project's review is required, getting
the protocol approved is a step of its own, which says that a session run while
it waits is recorded as a pilot.

The empty Templates, Sessions and Participants lists say what to do next with
the same actions, and New session offers "Add a participant" when there is
nobody to pick. Help section 1, "First Steps", explains it, with picture 29; the
other sections moved down one. No migration: the steps are worked out from the
templates, sessions, links and organizations the user already reads.

### P3.23 Session page in the order of a visit: SHIPPED
A glance at the top: tasks succeeded, errors, hesitations, SUS and the session's tape.
The reflection comes under the session at a glance, open until it is submitted, then folded to one line.
Five tabs (Tasks, Errors and hesitations, Answers, Questionnaires, Charts); NASA-TLX and UEQ-S answers are no longer out of reach in a study without SUS.
"How the session was run" sits under the results, one line per part, each opening to its details.
Anonymize and delete moved to a "More actions" menu. No migration; help sections Analytics, Co-rating, Reflection, Anonymizing and During-task, and pictures 06, 07, 20, 21, 22, 24, 28 and 30.

### P3.24 Instructor review of a session: SHIPPED
The instructor gate answers the protocol once, before the study, and nothing
let an instructor respond to what a team then did with a participant. A
completed session in an organization now has a review on its page. The owner of
the organization comments on the whole session or on one task, at a time in it,
and gives a decision: Fine as it is, Run it again or Discuss in class, the last
two with a reason. The team (whoever ran the session, owns its template, is
assigned to it or is in its team) replies, or writes first to ask for a review.
Migration 068 adds `session_review_messages`, the export gains
`session_reviews`, and help section 13 explains it, with picture 31.
Applied to production 2026-12-22.

Decisions:

- **A new table, not observer notes.** An author can delete their own note, and
  any note marks a session as observed in the class overview. Students also see
  notes inside the reflection form, so a review written as a note would be read
  before they reflect. A note has no author role and no decision either.
- **Read after reflecting, as with teammates' reflections.** The instructor
  reads and writes at any time. Everyone else reads the thread only after
  submitting their own reflection on the session, so nobody writes theirs after
  reading what the instructor thought. Until then the card says only whether
  something is there.
- **Append-only, for as long as the session exists.** No post is edited or
  removed on its own. A new decision is a new post, and the latest one counts.
  Deleting the session, which whoever ran it can do, deletes its review. The
  dialog says so apart, with the decision when the reader may know it.
- **Each post keeps the organization it was written in**, and is read and
  counted only while the session is in that one, or in none. Otherwise a
  project's creator could move it to an organization of their own and post as
  its instructor.
- **Waiting means the team spoke last.** The class overview gains a "Reviewed"
  column (sessions with a decision, pilots left out), says how many sessions wait
  for a reply, pilots included, and links to the oldest.

### P3.25 Problems to GitHub issues: SHIPPED
A problem under an inspection's After testing can be opened as an issue in the study's or its team's repository: GitHub's own form, filled in and submitted by a person, and the issue's address is kept beside the problem. Avalux holds no token.
The text is written from an allowlist of facts (title, severity, heuristic, place, counts, task and study names, a link back), never from participants' answers, notes or recordings, and the participants' names, emails, phone numbers and links recognised in it are replaced. The wording can still hold something a participant said, so the dialog asks for it to be read before it is opened, and says so when a model suggested it (`test_problems.assisted`).
Not caught: something a participant said, a name joined to other letters, a name never recorded in Avalux, participants of another version of the study.
Migration 069 holds the two `issue_url` columns and `study_session_count`, which keeps the button off unless every session of the study and its participants are visible. A student who reaches the study only through its group usually cannot open issues; the instructor can.
069 was applied to production 2026-12-22.

### P3.26 Screening and limits on shared links (SHIPPED 2026-12-23)
A shared link can ask some of the template's Single Choice participant fields
before anyone joins, accept only some answers, limit how many people join with
each, and stop after a total. Whoever does not fit is told right after the
questions, or at Join if the place went meanwhile, and only a count is kept. A "Shared links" card on the
template's Sessions tab shows the person who made a link how many joined with
each answer and how many attempts were refused, and changes the limit of an
answer. It shows three links, open ones first and then the newest, and a button for
the rest; an open link with a warning is always shown. Help section 18 explains it, with pictures 34 to 36.
Migration 071 adds `invitation_accepted_answers`, `invitation_claims`, two
columns on `session_invitations`, and `screen_invitation`, which answers
admitted, not_eligible, group_full, link_full or closed.
Migration 071 was applied to production on 2026-12-23, before the client.

Decisions:

- **`consume_invitation` is untouched.** It closes the link with the last place,
  and the inserts of joining need the link open, so it has to run last. A limit
  has to be asked before anything about the person is written, so
  `screen_invitation` takes the place first and never closes the link.
- **Place first for links with a total too.** A shared link with questions or a
  total takes its place before the first write. A personal link, and a shared
  link with neither, join as before.
- **A place taken stays taken.** One attempt id per try makes a retry safe, but
  somebody who gives up or reloads after a failed Join keeps the place. The
  evaluator raises the limit of the answer, or makes another link.
- **The accepted answers are not on the invitation**, which the join page reads
  whole: they would be an answer key.
- **The claims are read by no client.** They name no participant and have no
  time, and the link's owner gets only a number per answer. Anonymizing does not
  change those numbers, so an answer can sometimes still be worked out. The help
  says so.
- **A filter, not a lock.** A refused person can try again with other answers.
- **Going back to an older version of the site.** It ignores the questions and
  the limits of the answers, so anybody with a screened link could join. Close
  the open screened links first, in the SQL editor, because the card shows each
  person only their own. A link that has reached its total is still open too,
  and the older version would let at least one more person in.
- **The join spike works again** (`loadtests/scenarios/join-spike.js`): it had
  stopped joining, and now checks limits per answer under a burst too. It has
  not been run against a server.

The owner decided on 2026-12-23 that the counts stay after anonymizing.

### P3.27 Questionnaires an evaluator writes (SHIPPED 2026-12-23)
A template can carry questionnaires of its own beside SUS, NASA-TLX and UEQ-S:
a name, a language, 2 to 50 items, one scale with a label at each end, reversed
items, subscales, an average or a total, and an optional source. The editor has
a preview that can be answered. The participant answers them last, and the
scores show on the session page, in analytics, in the report and in the export.
The observation sheet prints a blank form for each. Help section 19 explains it,
with pictures 37 and 38. Migration 072 adds `custom_instruments`, two columns on
`instrument_answers`, triggers that check an answer and keep an answered
questionnaire from being reworded or losing its id, the protocol review's
approval trigger on the new table, and replaces `template_protocol_snapshot`
and `template_answer_counts`.
Migration 072 was applied to production on 2026-12-23, before the client.

Decisions:

- **Frozen once answered.** A change makes a new version, and going back to the
  first wording does not bring the first version back. The database refuses to
  reword an answered one.
- **A revision for drafts.** An unanswered one is edited in place. Each answer
  carries the revision it was given under, and an out-of-date one is refused.
- **One language per questionnaire.** The participant reads the words as
  written; only the buttons and messages follow their language.
- **An earlier version counts as answered**, for the participant, the cockpit
  and Edit Data. A session can still hold two versions (one from the phone, one
  typed in by hand), and analytics counts it once in each.
- **SUS counts as answered only with all ten items**, for every study. A live
  session with an incomplete SUS now waits, and Skip waiting leaves.
- **Marked "Written for this study"**, with "Earlier version" or "No longer
  asked" where that applies.
- **Not compared between two versions of a design.** The page names them.
- **Answers are kept on anonymizing**, like every other measurement.
- **Never sent to a model.** A test pins what the edge functions read.
- **A save can replace somebody else's change.** A form opened before another
  person saved can overwrite their wording with no message, as other parts of a
  template do. The help says to change one at a time.
- **Two versions can stay in force** if the connection drops in the middle of a
  save. Removing the older card repairs it; no answer is lost.
- **Going back to an older version of the site** loses nothing. Questionnaires
  written here are then not asked or shown, and the export lists only their raw
  `custom:` rows.

The client needs 072: without it, it cannot read templates, open a session, or
show analytics or the class overview, and a participant's screen does not open.
A participant or cockpit tab left open over the release does not know these
questionnaires: it can be reloaded, or the answers typed in on Edit Data.

### P3.28 Codes suggested by a model on the evaluator's computer (SHIPPED 2026-12-24)
*Suggest codes*, on the *Answers* tab of a session, sends each open answer to
Ollama on the same computer and shows the codes it proposes, to accept or
dismiss one by one. Migration 074 adds `answer_codes.suggested_by`, which the
matrix and the export read. Help section 20 explains coding, with pictures 39
and 40. Design: `docs/superpowers/specs/2026-12-24-local-code-suggestions-design.md`.

Decisions:

- **Only this computer.** The page calls `http://localhost`, where only the port
  can change, and refuses redirects and models that are not shown to be local.
- **The consent rule of the session summary**, asked again at each press.
- **One answer coded by hand first**, so that the model does not set the frame.
- **No "accept all"**, and proposals that nobody accepted are never stored.
- **The mark cannot be changed.** The database refuses it; removing the code and
  applying it again is possible, and is then a code by hand.
- **Measured before release.** `ministral-3:8b` on 60 invented answers it had not
  been tuned on: 49 of 53 proposals right and 49 of 53 expected codes found (25
  of 26 in Portuguese, 24 of 27 in English). `scripts/code-suggestions` has the
  answers and the script; run it again after any change to the instructions.

Migration 074 was applied to production on 2026-12-24, before the client.

### P3.29 Nothing lost without a word
- **Interview answers** that cannot be saved say so and stay on the screen, and
  wait for the connection like the questionnaires.
- **Exports read every row.** The server answers with at most 1000 rows and does
  not say when there are more. `src/lib/read-all.ts` reads in parts, and a part
  that fails makes the table count as unread, which the export already reports.
- **Leaving with changes that are not saved** asks first, when creating or
  editing a template and on Edit Data: by a link, the back button, another tab
  of the template or closing the browser.
- **A template whose creation or copy fails half way is removed**, and the form
  keeps what was written. When it cannot be removed, the message names it.
- **The cookie notice** no longer covers the end of a page.
- **Approval holds after the first moment** (migration 075): a pilot session
  stays a pilot, a template starts as a draft under the review of its
  organization, and an approval counts only in the organization that gave it.
  Sharing again lifts no review, taking a part out of an approved protocol
  withdraws the approval, and what was recorded stays in its session.
  Check: `scripts/verify/approval-gate.sql`.

## Backlog (candidate features, ranked 2026-07-15)

1. **Inter-rater reliability mode — SHIPPED** — a co-rater scores a
   session's tasks independently (rater_scores, migration 046, RLS via
   can_note_session) on /sessions/:id/corate; session detail shows an
   Inter-rater Agreement card: Cohen's kappa (Landis & Koch band) on
   completion status + exact-match/MAD/Pearson on action/error/
   hesitation/SEQ counts vs the primary evaluator; rater_scores export
   table. Stats in src/lib/agreement.ts (pure, tested against the
   textbook kappa=0.4 example).
2. **Findings → GitHub issues: BUILT**, see P3.25. Projects carry repo
   links; a problem opens as a filled-in issue, closing the
   finding → issue → fix → retest loop for student teams.
3. **Cross-iteration comparison: SHIPPED**, see P3.21. Compare two
   templates (design v1 vs v2): SUS delta with CIs, per-task time/error
   deltas. Made for iterative coursework re-tests.
4. **Screening & quotas on shared links: SHIPPED**, see P3.26. Screener
   questions with accepted answers and a limit for each.
5. **Custom instrument builder: SHIPPED**, see P3.27.
6. **AI-assisted coding suggestions: SHIPPED**, see P3.28.

## Explicitly deferred

- PWA/offline evaluator mode (large surface).
- Screening/quota logic on shared links beyond `max_responses`: no longer
  deferred, built in P3.26.
- Realtime evaluator-side subscriptions replacing the 3 s gate polling
  (works; only revisit if scale demands).
- Sentry source-map upload (needs auth token in CI; do with P2.1's repo
  hygiene pass if desired).
