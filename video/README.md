# Avalux videos

Three videos, built with [Remotion](https://remotion.dev) as React components:

| Composition | Length | For |
|---|---|---|
| `Marketing` | 82 s | Slide decks and the project pitch |
| `LinkedIn` | 63 s | A LinkedIn post, 1080x1350 |
| `Tutorial` | about 10 min | The in-app `/help` page, chaptered walkthrough of the main features |

`Marketing` and `Tutorial` render at 1920x1080. All three are 30 fps, with on-screen text in English. Only `LinkedIn` has music.

## Running it

```
npm install
npm run dev                 # Remotion Studio, live preview and visual editing
npm run render              # Marketing and Tutorial into out/
npm run render:marketing
npm run render:linkedin
npm run render:tutorial
```

The LinkedIn cut shows close-ups of takes of the real app with invented data, which are
not in the repository. Film them before the first render, with the demo of
`scripts/help-screenshots` running on port 5198 (see its README):

```
PLAYWRIGHT_CORE=/path/to/playwright-core node scripts/record/index.mjs       # all of them
PLAYWRIGHT_CORE=/path/to/playwright-core node scripts/record/index.mjs 06 07 # only these
```

What is done in each take is in `scripts/record/takes.mjs`. The order, lengths
and close-ups are in `src/scenes/linkedin/chapters.tsx`, and the words in
`linkedin` in `src/copy/en.ts`.

The music is "Bouncing" by HoliznaCC0, from the
[Free Music Archive](https://freemusicarchive.org/music/holiznacc0/power-pop/bouncing/),
under CC0. It is cut so that the lamp goes on where the full beat comes in.

`npm run dev` and the render scripts first copy the product screenshots and
logos out of the app's `../public` folder (`scripts/sync-assets.mjs`), so the
same files are not tracked in git twice.

The marketing video is meant to be dropped straight into a slide, so it needs
no hosting, and nothing in the app links to it.

Individual scenes are registered as their own compositions under the
`Marketing-Scenes` and `Tutorial-Chapters` folders in the Studio sidebar, so a
single scene can be previewed or re-rendered on its own.

## Checking the walkthrough

```
npm run stills
```

This writes a still of the `Tutorial` for each thing worth looking at to
`out/stills`: the intro, every chapter card and beat, every ring over a
screenshot and the outro. The list is in `src/checks.ts`. Look at them before a
full render.

## Publishing

`UPLOAD.md` covers uploading the tutorial to YouTube and switching the link on
the Help page, in `../src/lib/tutorial-video.ts`.

## Re-cutting

1. Change the lengths in `src/timeline.ts`, the words in `src/copy/en.ts` or the
   pictures and rings in `src/shots.ts`.
2. From the root of the repository, run `npx vitest run walkthrough`. The tests
   name what else must change: the jump links, the timestamps and the length in
   `UPLOAD.md`, and the length in the Help paragraph and in this file.
3. Run `npm run stills` and look at the stills.
4. Render, then follow `UPLOAD.md`. YouTube cannot replace the file of a video,
   so a new cut is a new upload and a new link.

## Where to change things

| Want to change | Edit |
|---|---|
| Any on-screen wording | `src/copy/en.ts` |
| Pacing, scene or chapter length | `src/timeline.ts` |
| Which screenshot plays where, its crop and rings | `src/shots.ts` |
| Colors, type scale, shadows | `src/theme.ts` |
| One marketing beat | `src/scenes/marketing/` |
| One tutorial chapter | `src/scenes/tutorial/` |

`src/theme.ts` mirrors the app's tokens from `../src/index.css`. If the app's
palette changes, change it there and every scene follows.

## How it is built

Two visual registers:

- **Built UI** (`src/components/ui/`) for anything that has to move: the cockpit
  timer and counters, the SUS gauge and its confidence band, event timelines,
  charts, the org diagram.
- **Real screenshots** (`src/components/Screenshot.tsx`) from `public/help` and
  `public/extra`, in a browser or phone shell with a slow crop move. Callouts are given in *image*
  coordinates and converted against the live crop, so an annotation stays glued
  to its UI element while the shot moves.

Animation is `spring()` and `interpolate()` only. CSS transitions, CSS
keyframes, GSAP and framer-motion do not render deterministically frame by
frame and must not be used here.

`public/help` is a copy of the app's screenshots and is not tracked.
`public/extra` is tracked: it holds the pictures only the video uses, such as
the dashboard in the dark theme. Take it again from the root of the repository
with `bash scripts/help-screenshots/capture.sh 01`, which also retakes picture
01 from the same page load.

## A Portuguese cut

Every string lives in `src/copy/en.ts`. Add `src/copy/pt.ts` with the same
shape, swap the import, and register a second pair of compositions.
