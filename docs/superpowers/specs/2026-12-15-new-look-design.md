# New look: design

Date: 2026-12-15
Status: direction chosen 2026-12-15; built on the branch `feat/new-look`, waiting for approval.
Points marked **(call)** were decided while building and are open to change.

## Intent

Make Avalux more pleasant and easier to use, from the sidebar to the contents,
with movement that helps instead of movement that never stops.

## Approaches

Three directions were drawn on the same dashboard and cockpit:

- **A, the lamp.** Calm surfaces, violet as the one action colour, the lamp
  lights the page. Trades density for calm.
- **B, the instrument.** Dense and exact, built around a tape that shows when
  errors and hesitations happened. Strong for analysis, cold elsewhere.
- **C, four shapes.** Each kind of thing has a shape and a hue, which makes the
  sidebar easy to scan. Loud when used on whole pages.

**Chosen:** A, with the tape of B and an improved version of the sidebar of C.
The moving shapes in the background stay.

## What changes

**Ground and colour.** Every card, field, dialog and menu is solid; the shapes
move behind them and never under text. Errors are burnt orange and hesitations
teal everywhere, apart from the green, amber and red of task outcomes. Small
text reaches a contrast of 4.5:1 in light and dark.

**Type.** Atkinson Hyperlegible Next and Mono, served with the site, no outside
request. **(call)**

**Sidebar.** One flat list of seven places, each with its shape. A tinted mark
slides to the open one. It collapses to icons, and on a phone it is a sheet.
"My templates" and "My sessions" are now a switch at the top of the Templates
and Sessions pages. **(call)** Terms, privacy, cookies and cookie settings moved
from the header to the account menu. **(call)**

**Lamp.** Still switches light and dark, by click, pull or keyboard.

**Dashboard.** Starts with the session that is open and a Resume button. The
numbers link to their pages. The average SUS is over all templates, pilots
left out. **(call)**

**Sessions.** One list with search and a filter by state. Each row has the tape:
errors above the line, hesitations on it, placed by when they happened. The
switch between table and cards, and the preview window, are gone, because a row
now shows what they showed and opens the session. **(call)**

**Cockpit.** Same controls in the same places. Nothing pulses; a logged mark
flashes once. The error buttons no longer have a colour each, because orange now
means error everywhere. **(call)** It opens only for the person who runs the
session; a colleague is led to the observer's page. **(call)**

**Participant's screen.** Same layout and key sizes, solid fields and keys.

**Charts.** Same data. New colours. The names of the slices are written out in
full; long task names under the bars are shortened, with the whole name on hover.
Downloaded figures always use the light colours.

**Legal pages.** Terms, privacy and cookies open without an account, because the
sign-in and join pages link to them. Every other page still asks to sign in.
**(call)**

## Movement

| What | How long |
|---|---|
| Pressed button | 100 ms |
| Menu, dialog, sheet | 150 to 250 ms to open, less to close |
| Sidebar mark | 200 ms |
| Page arriving | 280 ms |
| A mark just logged | 400 ms, once |
| Light and dark | 450 ms |
| Background shapes | slow and constant |
| Sparks on a click | only while they last |

With "reduce motion" on, nothing travels; only colour and fading are left.

## Cost

Measured on local production builds, processor slowed four times, page at rest:

| Screen | Before | After |
|---|---|---|
| Templates, main thread | 34 % | 5 % |
| Participant's screen, main thread | 13 % | 5 % |
| Templates, whole browser, not slowed | 112 % of a core | 24 % |

What is left is the moving shapes: without them both are at zero. The browser
used draws in software, so a real machine should do better than this.

## Decided after trying it

- The shapes keep moving behind the participant's screen during a task, as
  before. Keeping them still there was proposed and turned down.
- Going back to the previous task stops the clock of the one left unfinished. It
  keeps its time and is started again by hand on return.
- The logo is an A cut out of three of the shapes: a circle, a hexagon and a
  circle, in the teal, indigo and orange of the sidebar. It was picked among four.
  In the page it is drawn in place, so that it follows the lamp. The browser tab
  has its own drawing with a larger A, as the A got lost at 16 pixels, and follows
  the browser's light or dark.
- A page takes the colour it has in the sidebar: buttons, links, fields, menus,
  the shapes behind it and the spark of a click. Templates keep the indigo, which
  is theirs already, and so do the dashboard, organizations and help, which have
  no hue of their own; behind these the shapes mix all four. The participant's
  screen does not change. States, outcomes, marks, charts and deleting keep their
  colour everywhere, because it means something.
- In the cockpit the orange of the page is also the one of errors, so the count of
  hesitations wears the teal of hesitations.

## Not part of this

- Reorganising the session page, which is still long. To propose separately.
- First steps for someone who has just created an account.

## Checked

In Chromium, on a disposable local database: a whole session with a laptop and a
tablet, on a normal and on a slow line; a session without a tablet; sidebar, lamp,
lists, dialogs and focus by mouse and keyboard; reduced motion; text contrast on
20 pages in light and dark; width on a phone. In Firefox: a session without a
tablet, the sidebar, the lamp and the lists.

## Not checked

A real tablet, a screen reader, Safari, and speed on the public site.
