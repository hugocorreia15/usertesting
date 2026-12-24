# Verification scripts

Checks that are run by hand against a deployed instance, kept here so they
can be repeated after any change to policies, triggers, or the participant
flow.

| Script | What it proves | How to run |
|---|---|---|
| `anon-rls.mjs` | An anonymous client holding only the public anon key cannot read participant or session data. Migration 048. A table that is not there fails, so before 071 is applied its two tables do, and before 072 `custom_instruments` does. | `node scripts/verify/anon-rls.mjs` |
| `gate-and-consent.sql` | Migrations 050 and 051: the review-column guard, the review workflow, approval invalidation on protocol edits, pilot marking, organization defaults. | SQL editor |
| `inspection-isolation.sql` | Migration 052: evaluators cannot read each other's findings before both submit, submission freezes a pass, instructors see progress but not content. | SQL editor |
| `reflection-visibility.sql` | Migration 053: reflections are private drafts, frozen on submission, readable by a teammate only after submitting their own. | SQL editor |
| `review-history.sql` | Migration 054: every review decision is kept in order with the protocol as submitted, and nobody can write or alter it. | SQL editor |
| `moderation-events.sql` | Migration 055: corrections are recorded only as yourself, cannot be edited or deleted, and go with their session. | SQL editor |
| `ai-suggestions.sql` | Migration 058: suggestions are impossible until an organization opts in and every pass is in, a stored proposal cannot be rewritten, and accepted groupings are marked assisted. | SQL editor |
| `test-synthesis.sql` | Migration 056: evidence must come from the same study as the problem, there is no false-alarm outcome, outsiders see nothing. | SQL editor |
| `session-summary.sql` | Migration 059: participant text is off by default, cannot be turned on without the consent clause, and a session that consented before the wording changed stays excluded forever. A summary needs a problem the team wrote first. | SQL editor |
| `leave-organization.sql` | Migration 060: an owner may take a template out of their own organization, nobody may put someone else's in, and leaving clears the group link, the student assignments and the sessions' organization. | SQL editor |
| `legal-acceptance.sql` | Migration 061: acceptance is recorded per user, document and version; one document is not enough; a later version asks again; an acceptance cannot be rewritten, deleted, or made on someone else's behalf; optional cookie consent is not stored here. | SQL editor |
| `answer-counts.sql` | Migration 062: the editor can find out how many answers, interview responses and logged errors a question or error type holds, and someone outside the template learns nothing, not even a count. | SQL editor |
| `archive-protocol.sql` | Migration 063: an answered question can be reworded and removed without losing anything. The original keeps its wording and its answers, points at its successor, and still reports what it holds; only an actual delete destroys, which is why nothing deletes one. | SQL editor |
| `participant-join-fields.sql` | Migration 064: an anonymous participant holding an invitation code can record the study's custom field answers, still cannot read the participants table, and is refused without a code or with a wrong one. Fails on check 1 against a database without 064, which is the reported bug. | SQL editor |
| `during-task-answers.sql` | Migration 065: a number given during a task is stored on the server's clock whatever the tablet's clock says, a participant write cannot overwrite the evaluator's correction, nothing tapped before a reset comes back, the server alone stamps when a task closed, an older answer from the same device never replaces a newer one, and a participant needs the right join code. Against a database without 065 it aborts in its fixture, on the missing column, before check 1. | SQL editor |
| `consent-per-session.sql` | Migration 066: a session keeps the exact consent text the database read when consent was given, on the server's clock; a text changed since it was shown is refused; a recorded consent cannot be rewritten or relabelled; anonymizing keeps it; participant text needs the clause in the kept text. | SQL editor |
| `session-template-access.sql` | Migration 067: the owner, organization members, students by assignment or by group, and anybody running a public template can still create sessions and links; a closed template is refused, at the start or by a later change; an invitation code opens only its own template; a moderator who lost access still finishes a session; the organization of a session follows its template, so whoever ran it cannot make themselves its instructor; a template changes organization or group only through its own functions and keeps its creator, and a new one cannot name an organization its creator is not in; consent recorded by the evaluator is only ever an update. Against a database without 067 the refusals fail, which are the holes. | SQL editor |
| `session-review.sql` | Migration 068: only the organization's owner gives a decision, a team member reads the review and writes only after submitting their own reflection, outsiders learn nothing, not even that the session exists, no post can be changed or removed, and a post is read only while the session is in the organization it was written in, or in none. Against a database without 068 it stops before its fixture. | SQL editor |
| `problem-issue-links.sql` | Migration 069: a problem can carry the address of the issue opened for it, only an https address is accepted, and nobody outside the study can set or read it. | SQL editor |
| `reflection-organization.sql` | Migration 070: taking a template to another organization does not open the reflections written before, not even a draft submitted after the move; back in the first one its owner reads them again; one written before the project was shared, or in a class since deleted, is read by the instructor of the class it is in now; authors and teammates who have submitted read as before; a client cannot choose or change the organization; the backfill changes nothing else, and an organization with submitted reflections can still be deleted. | SQL editor |
| `screening-quotas.sql` | Migration 071: a screened link refuses the wrong answer, a full group and a full link without storing the answer; a retry does not take a second place; participants cannot read the accepted answers; the places taken are read by nobody one by one, and the owner gets a count per answer; an accepted answer cannot be added with a count of its own, and of one that exists only the limit can be changed, and only by the owner; the last place still passes RLS; `consume_invitation` is unchanged. Against a database without 071 it aborts in its fixture, on the missing column, before check 1. | SQL editor |
| `screening-race.sh` | Migration 071: forty simultaneous claims on a group of three admit exactly three. Refuses any host but this computer. | `DATABASE_URL=... bash scripts/verify/screening-race.sh` |
| `custom-questionnaires.sql` | Migration 072: an answered questionnaire cannot be reworded or deleted, only archived and replaced; it keeps its id and its template, and an answer keeps its questionnaire; an answer to wording that has changed since, also under the id of a deleted questionnaire, to another template's questionnaire, to an item that is not there or off the scale is refused; a participant reads and answers only with the right join code and changes nothing; other accounts read only on a public template; adding one takes an approval away; NASA-TLX and UEQ-S are stored as before. Against a database without 072 it aborts in its fixture, on the missing table, before check 1. | SQL editor |
| `custom-questionnaires-race.sh` | Migration 072: when an answer and a change of wording arrive in the same instant, whichever comes second waits and is then refused. Refuses any host but this computer. | `DATABASE_URL=... bash scripts/verify/custom-questionnaires-race.sh` |
| `group-participants.sql` | Migration 073: a student who reaches a project through its group reads its participants and their field values, as the students assigned to it and the members of the organization do; students of other groups and outsiders read nothing, and nobody gains a way to change them. Against a database without 073 checks 3 and 4 fail, which is the reported problem. | SQL editor |
| `suggested-codes.sql` | Migration 074: a code applied by hand has no model, an accepted proposal keeps the name of its model, a name is 1 to 100 characters, and the mark can be neither taken off nor added later; outsiders still read no codes, and a code can still be removed. Against a database without 074 it stops at the first insert. | SQL editor |
| `approval-gate.sql` | Migration 075: a pilot session stays a pilot for everybody who signs in and for the participant, a template is never created approved or outside the review of its organization, an approval stays in the organization that gave it and is withdrawn when a part of the protocol is taken away, sharing again lifts no review, and what was recorded in a pilot cannot be moved to a session that counts. Approving, sharing again with the same organization and marking a session as a pilot go on working. Needs two accounts. Against a database without 075, checks 1 to 3, 5 to 8 and 19 to 24 fail. | SQL editor |
| `ai-provider.mts` | That a model provider works before anything is deployed: the key is accepted, whether the model is free or billed, that the request the edge function sends comes back usable, and what it cost. | `npx tsx scripts/verify/ai-provider.mts` |

`anon-rls.mjs` reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from
`.env.local` and only issues GETs. It exits non-zero on any leak, so it can
go in CI against a staging project.

The SQL scripts need no editing. Each creates its own scratch organization,
templates and sessions, prints a PASS/FAIL table, and deletes everything it
made; nothing belonging to a real study is read or written. They borrow the
oldest two or three accounts to play roles inside the scratch organization, and
print SKIP where the project has too few.

Scripts that test row-level security switch to `SET LOCAL ROLE authenticated`
with a forged `request.jwt.claims`, because RLS does not apply to the SQL
editor's superuser at all. Triggers do fire for the superuser, which is why the
guard checks in `gate-and-consent.sql` work without switching.

## sql-lint.mjs

```
node scripts/verify/sql-lint.mjs
```

Catches three mistakes in these files that no local check used to find, each of
which otherwise costs a round trip to the SQL editor:

- a bare apostrophe inside a single-quoted literal, which Postgres reports as a
  syntax error far from the real line;
- a column named with a reserved word, such as `leading`;
- an INSERT naming a column its table does not have, which is worse than a
  syntax error because a verification script fails partway through, after
  changing things.

The column list is built from the migrations themselves, from CREATE TABLE and
every later ADD COLUMN, so it cannot drift from the schema. Tables the
migrations never create, such as the temporary tables these scripts make for
themselves, are skipped rather than guessed at.

Run it before pasting any migration or verification script.

## ai-provider.mts

```
npx tsx scripts/verify/ai-provider.mts
```

Run this before `supabase secrets set`, not after. It reads `AI_API_KEY`,
`AI_API_URL`, `AI_MODEL` and `AI_JSON_MODE` from the environment or
`.env.local`, and answers the four questions in the order they bite:

1. Does the provider accept the key.
2. Is the model free or billed. On OpenRouter this is read from the model's
   own pricing rather than guessed from the `:free` suffix.
3. Does the request come back usable. It sends the exact body the deployed
   function sends, by importing `supabase/functions/inspection-suggest/prompt.ts`,
   and it judges the answer with `validateMergeSuggestion`, the same function
   the browser runs before anything is stored. A check that rebuilt either in
   its own words would prove only that the check works.
4. What it cost. On OpenRouter the key's lifetime spend is read before and
   after, so "that request was free" is measured rather than assumed.

```
AI_API_KEY=... AI_API_URL=https://openrouter.ai/api/v1/chat/completions \
  npx tsx scripts/verify/ai-provider.mts --models
```

lists the free text models on OpenRouter, largest context first, and nothing
else. A key is not tied to a model: the model is chosen per request, and a
request that names none falls back to an account default set in a web page,
which is the last place a class should discover it. Always set `AI_MODEL`.

The listing keeps only models that cost zero per token *and* answer with text
alone. Zero per-token pricing on its own is not proof of anything, because a
music or image model is billed per second or per picture and reads as zero
here.

It sends invented findings about an invented library website. No study,
participant or student text is read, so it is safe to point at a provider you
are still deciding about.

It exits non-zero when the feature would not work, and says which of the four
steps failed. A 402 means no credits, a 404 usually means the model id is wrong
for that endpoint, and a 429 on an unfunded OpenRouter account means you have
used the fifty free requests for the day.

One last thing it reports: whether the model put the two findings that describe
the same problem in different words into one group. A model that cannot do that
saves nobody any work, however cheap it is.
