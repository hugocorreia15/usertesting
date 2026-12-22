# Help screenshots

Regenerates every image in `public/help/`, with invented data. Never replace
one with a picture of a real account: this repository is public, and a real
account shows the names and addresses of participants.

```
bash scripts/help-screenshots/capture.sh          # every shot
bash scripts/help-screenshots/capture.sh 18 21    # only these
```

Needs `agent-browser` on the PATH. Output is 1440x900, or 375x812 for the
pictures of a participant's phone (14 to 16, 33 and 35). The script asks the pages
for reduced motion and answers the cookie notice, so that nothing is caught
halfway or covered.

## How it works

The capture runs the **real app**, with its routes, layout, hooks and
components unchanged, from a separate Vite config that swaps a single module:
`src/lib/supabase` becomes `supabase-mock.ts`, an in-memory stub that answers
from `fixtures.ts`, `transit.ts`, `confidence.ts` and `base.ts`.

That design follows from two constraints.

- **No login and no production data.** The pages need a signed-in user, and
  several topics need data that does not exist in any real account: an
  inspection with four evaluators' passes, a template awaiting review, a
  reflection draft. Creating that in production would have meant attaching
  invented findings to real colleagues' accounts.
- **No credentials in the build.** The config reads environment files from this
  folder, which has none, so it carries no Supabase key and no monitoring DSN.
  An error in the demo is never reported as a production error.

The config also makes the link back in an issue's text say `https://avalux.pt`,
so that picture 32 does not show the demo's own address.

## Fixtures

Everything is fictional. `fixtures.ts` holds a class with four projects, and
`transit.ts` a study of Bruno's outside the class, tested with eight people,
for the pictures that need numbers: the dashboard, the analytics, the cockpit
and the phone. `base.ts` has the people who sign in. `?as=<name>` in a URL
picks one of them (`ana` the instructor, `bruno` who owns both studies,
`carla` who co-rated a session, `filipa` a new account that has only copied the
example protocol, `gil` who has a study of their own, in `confidence.ts`, with
questionnaires they wrote, for pictures 37 and 38; its session asking them
is `/join/own00001`).

Where the real app would hide rows from the viewer, the fixtures leave them
out, or name who sees them in `seen_by`, so a screenshot never shows something
row-level security would refuse. A new account (`FRESH` in `base.ts`) sees only
the rows that name it, not the rows the rest of the demo shares.

A select that asks for `rel(count)` gets `[{ count }]` in place of the related
rows, as from the database, so the templates list reads real task counts.

The fixtures are type-checked against the app's types:

```
npx tsc -p scripts/help-screenshots/tsconfig.json
```

## Pictures for the walkthrough video

The dashboard in the dark theme is for the walkthrough in `video/` only. It goes
to `video/public/extra/`, not to `public/help/`, and uses the same invented data.
It is always taken together with 01, from the same page load: the shapes behind
the cards are placed at random on each load, and the video turns one picture into
the other. `01` and `v01` name the same pair:

```
bash scripts/help-screenshots/capture.sh 01
```

The walkthrough video draws rings on 01, 03, 05, 08, 13, 27, 31 and 32. After capturing one
of them again, run `npm run stills` in `video/` and look at its `.ring` stills.

## Adding a shot

Add a block to `capture.sh` that visits a path, waits for text, scrolls if
needed, and calls `shoot NN-name.png`. Then reference it from the help page
with `<HelpScreenshot src="/help/NN-name.png" ... />`. The component hides
itself until the image exists, so the page never shows a broken frame.
