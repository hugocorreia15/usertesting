# Code suggestions from a model on your own computer: design

Date: 2026-12-24
Status: waiting for approval

## Intent

Open answers are coded by hand: the evaluator reads each one on the session
page and picks codes from the study's code book. It is slow, and new users do
not know what a code is for. A model running on the evaluator's own computer
can propose codes. The evaluator decides.

**Done means:** with Ollama running on a laptop, an evaluator presses one
button on a session, sees proposed codes on its open answers, accepts or
dismisses each, and the accepted ones count in the matrix and are marked as
suggested in the export. Without Ollama, nothing else on the page changes.

## Goals

1. Participant text goes from the page to a model on the same computer, and to
   nobody else.
2. Nothing counts before a person accepts it.
3. An accepted suggestion can always be told from a code applied by hand.
4. The rule about consent is the one the session summary already follows.
5. Help explains what codes are, with an example.

## Non-goals

- Inventing codes or changing the code book.
- Audio, video, photos, ratings, numbers and choices.
- A shared server for a class. The edge functions can already be pointed at
  another endpoint; that is a later piece of work.
- Coding many sessions in one go, and keeping dismissed suggestions.

## What was checked before writing this

- **Quality.** `ministral-3:8b` on an RTX 4060 laptop (8 GB), 40 invented
  answers, half in Portuguese, 7 codes, labelled first. Of 41 codes proposed 32
  were right; of 40 expected 32 were found; 27 answers were exactly right.
  Portuguese alone: 15 of 20 and 15 of 20. About 0.35 s an answer once loaded.
  Clear misses: negations, plain praise, "nothing". Good enough to propose, not
  to decide.
- **Reaching it.** From https://avalux.pt in Chromium 160, `fetch` to
  `http://localhost:11434` works when the person grants the browser's local
  network permission and Ollama was started with
  `OLLAMA_ORIGINS=https://avalux.pt`. With either missing it fails. No
  `targetAddressSpace` option is needed. Firefox and Safari were not tried.

## Approaches

| | For | Against |
|---|---|---|
| **A. The page calls Ollama on the same computer (chosen)** | Text stays there, no cost, no new server | Each person installs Ollama; Chrome asks permission |
| B. An edge function, as the summary uses | Nothing to install, works on any device | Text leaves for a provider or a machine somebody must run |
| C. A model inside the browser | Nothing to install but the download | The models that fit are much smaller; not tested |

## What the evaluator sees

On the session page, *Answers* tab, above the questions:

    [ Suggest codes ]   Uses a model on this computer.

Pressing it runs through the answers, one at a time, with a count and *Stop*.
Proposals show beside the codes already applied, with a dashed border:

    Q  What was hardest in this task?
       "I couldn't find where to change the date."
       (NAV)            <- applied
       [TERM?  ✓  ✕]    <- proposed: accept or dismiss

- Accepting applies the code. Dismissing removes the proposal from the screen.
- A code already on the answer is never proposed.
- Proposals live in the page only. Leaving or reloading loses the ones not
  accepted, and the page says so beside the count.
- There is no "accept all": reading each one is the point.
- An accepted code carries a small "suggested" mark, on the badge and in its
  accessible name.

The button is there when the person can tag answers and the session has open
answers. It is disabled, with the reason written beside it, when:

1. the study has no codes;
2. nobody has coded an answer of the study by hand yet. The summary has the
   same rule: people think first, so the model does not set the frame;
3. the session's participant has not agreed to it (next section).

## Consent

The same check as the session summary, `session_participant_text_allowed`
(059, 066): the option is on for the study, the consent text the participant
accepted has the sentence about an automated language model, consent came after
the option was turned on, and it is not a pilot.

A model on the evaluator's computer is still an automated language model reading
the answers, so what participants were told has to cover it. Two consequences:

- Sessions from before the option was on are never eligible.
- Only an organization's owner can turn it on, so a study outside an
  organization cannot use this. That limit exists today for the summary.

The privacy page, section 5, gains one item: code suggestions run on the
researcher's own computer, under the same conditions, and send nothing to a
provider. The card that turns the option on says the same.

## What is sent, and where

To the model, one request per answer: the question, the answer, and each code
with its description. No name, id, date, task result or other answer.

- **Only this computer.** The address is `http://localhost:<port>`; only the
  port can be changed. A free address would let text leave without anybody
  noticing.
- **Only local models.** Ollama can also list models that run on its cloud.
  Those are left out of the choice, and a model that cannot be shown to be local
  is treated as not local. How the installed version reports them is checked
  while building, with a test on its real answer.
- Nothing is sent, and no permission is asked, before the button is pressed.

The model and port are kept in the browser, per device.

## The answer from the model

Ollama's `format` takes a JSON schema whose codes are limited to the study's.
The reply is still untrusted: `src/lib/code-suggestions.ts` keeps only known
codes, drops repeats and those already applied, and treats anything unreadable as "no
suggestion", counted and said. Temperature 0. An answer over 4,000 characters is
skipped and said. The instructions tell the model that the answer is data.

## When it does not work

| What happens | What the page says |
|---|---|
| The browser permission is refused | How to allow it for this site |
| No reply (Ollama closed, or this site not allowed in it; the browser does not tell them apart) | Both steps, with the command to copy for Windows, macOS and Linux |
| No local model installed | The command that installs the recommended one |
| The first answer is slow | "Loading the model. The first answer can take a minute or two." |
| It stops halfway | Keeps the proposals it has and offers to continue |

## Data

Migration 074: `answer_codes.suggested_by text`, null for a code applied by
hand, otherwise the model's name (1 to 100 characters). A trigger refuses to
change it afterwards. Rows from before stay null. Row-level security is as it is.

The export's `answer_codes` table gains `suggested_by` as its last column. The
matrix counts accepted suggestions like any code, and says below the table how
many of the total were suggested.

The migration goes to production before the site: the new page writes the column.

## Help

Section 20, "Coding open answers": what a code is, the three steps (write
codes, tag answers, read the matrix), a worked example with three answers, and
how to set up suggestions. Two pictures. The *Coding* tab links to it.

## Checks

- The validator, prompt and connection states are unit tested against replies
  recorded from a real Ollama. The migration has a script in `scripts/verify`.
- The model is measured again with the final instructions on 60 new invented
  answers, labelled before it runs. At least 3 in 4 proposals right and 3 in 4
  expected codes found, in each language. If it misses that, the feature is not
  published and the numbers are reported.
- By hand, once: the owner's own Chrome on Windows, with Ollama there.

## Left to the builder

File layout, wording within the rules above, retry timings, icon choices.
