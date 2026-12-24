#!/usr/bin/env bash
# Capture help-page screenshots from the demo build.
#
#   bash scripts/help-screenshots/capture.sh            # every shot
#   bash scripts/help-screenshots/capture.sh 21 22      # only these
#
# Starts the demo build (real app, stubbed database, fictional data), drives it
# with agent-browser at 1440x900, or 375x812 for what a participant sees,
# writes public/help/NN-name.png, and stops the server it started. 01 (or v01)
# also takes the dashboard in the dark, for the walkthrough video, into
# video/public/extra/.
#
# `?as=<name>` picks which fictional user is signed in; see fixtures.ts.

set -euo pipefail
cd "$(dirname "$0")/../.."

PORT=5198
BASE="http://localhost:$PORT"
OUT="public/help"
AB="agent-browser --session help-shots"
# Picture 40 talks to a model on this computer, and nobody is here to allow it.
export AGENT_BROWSER_ARGS="--disable-features=LocalNetworkAccessChecks"
LOG="$(mktemp)"

started_server=false
if ! curl -s -o /dev/null --max-time 2 "$BASE/"; then
  # Not through npx, which would leave the server running when it is stopped.
  node_modules/.bin/vite --config scripts/help-screenshots/vite.config.ts >"$LOG" 2>&1 &
  SERVER_PID=$!
  started_server=true
  for _ in $(seq 1 60); do
    curl -s -o /dev/null --max-time 2 "$BASE/" && break
    sleep 1
  done
fi

cleanup() {
  $AB close >/dev/null 2>&1 || true
  if $started_server; then kill "$SERVER_PID" 2>/dev/null || true; fi
  rm -f "$LOG"
}
trap cleanup EXIT
trap 'echo "stopped at line $LINENO: $BASH_COMMAND" >&2' ERR

desktop() { $AB set viewport 1440 900 >/dev/null; }
phone() { $AB set viewport 375 812 >/dev/null; }
desktop

# Asks the pages for less movement, so that nothing is caught halfway, and
# answers the cookie notice, which would cover the bottom of every picture. The
# theme is set too: a run killed during the dark shot leaves the browser dark.
$AB set media light reduced-motion >/dev/null
$AB open "$BASE/legal/terms" >/dev/null
$AB eval "localStorage.setItem('avalux-consent', JSON.stringify({ version: 1, decidedAt: '2026-09-08T09:00:00Z', monitoring: false, embeds: false })); localStorage.setItem('theme', 'light')" >/dev/null

# Whatever moves once has stopped, and the letters are in their typeface.
settle() {
  $AB wait --fn "document.fonts.status === 'loaded' && !document.getAnimations().some(a => a.playState === 'running' && a.effect.getComputedTiming().endTime !== Infinity)" >/dev/null
}

# open PATH, wait for TEXT to be on the page, let what moves finish.
visit() {
  $AB open "$BASE$1" >/dev/null
  $AB wait --text "$2" >/dev/null
  settle
}

# open_tab NAME: the tab that starts with that name, whatever count follows it.
open_tab() {
  $AB eval "[...document.querySelectorAll('[role=tab]')].find(t => t.textContent.trim().startsWith('$1')).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))" >/dev/null
  settle
}

# The charts grow by script, which no animation of the browser tells of.
charts_grow() { $AB wait 1800 >/dev/null; }

# Scroll the app's main column so the element whose own text is TEXT sits
# OFFSET px below the top of that column, which starts under the fixed header.
scroll_to_text() {
  local text="$1" offset="${2:-80}"
  $AB eval "(() => {
    const main = document.querySelector('main');
    const el = [...document.querySelectorAll('h1,h2,h3,div,p,span,button,label')]
      .find(n => [...n.childNodes].some(c => c.nodeType === 3 && c.textContent.trim() === '$text'));
    if (!main || !el) return 'not found: $text';
    main.scrollTop += el.getBoundingClientRect().top - main.getBoundingClientRect().top - $offset;
    return 'ok';
  })()"
  settle
}

shoot() {
  $AB screenshot "$OUT/$1" >/dev/null
  echo "  wrote $OUT/$1"
}

SHOTS=("$@")
want() {
  [ ${#SHOTS[@]} -eq 0 ] && return 0
  local n
  for n in "${SHOTS[@]}"; do [ "$n" = "$1" ] && return 0; done
  return 1
}

# Pictures only the walkthrough video uses, not the help page.
VIDEO_OUT="video/public/extra"

# Both dashboards come from one page load. The shapes behind the cards are placed
# at random on each, and the video spreads the dark picture over the light one.
if want 01 || want v01; then
  mkdir -p "$VIDEO_OUT"
  lamp="document.querySelector('button[aria-label=\"Light mode\"]').click()"
  visit "/?as=bruno" "Resume"
  shoot 01-dashboard.png
  $AB eval "$lamp" >/dev/null
  $AB wait --fn "document.documentElement.classList.contains('dark')" >/dev/null
  settle
  $AB screenshot "$VIDEO_OUT/01-dashboard-dark.png" >/dev/null
  echo "  wrote $VIDEO_OUT/01-dashboard-dark.png"
  $AB eval "$lamp" >/dev/null
  $AB wait --fn "!document.documentElement.classList.contains('dark')" >/dev/null
fi

if want 02; then
  visit "/templates/tpl-transit?as=bruno&tab=edit" "Basic Info"
  shoot 02-template-basics.png
fi

if want 03; then
  visit "/templates/tpl-transit?as=bruno&tab=edit" "Basic Info"
  open_tab "Tasks"
  # From the first task down, with the questions it opens with.
  $AB eval "document.querySelector('main').scrollTop += [...document.querySelectorAll('main button')].find(b => b.textContent.trim().startsWith('Questions (')).getBoundingClientRect().top - 330" >/dev/null
  settle
  shoot 03-task-editor.png
fi

if want 04; then
  visit "/templates/tpl-transit?as=bruno&tab=edit" "Basic Info"
  open_tab "Error Types"
  shoot 04-error-types-fields.png
fi

if want 05; then
  visit "/sessions/new?as=bruno&templateId=tpl-transit" "Shared Link"
  shoot 05-session-new.png
fi

if want 06; then
  visit "/sessions/tr-s1?as=bruno" "Succeeded"
  shoot 06-session-detail.png
fi

if want 07; then
  visit "/sessions/tr-s1?as=bruno" "Succeeded"
  open_tab "Questionnaires"
  scroll_to_text "Tasks" 16
  shoot 07-session-sus.png
fi

if want 08; then
  # A clock that has been running for a while, and four actions counted.
  $AB eval "localStorage.setItem('avalux-live-timer-tr-live-2', JSON.stringify({ accumulated: 23, startedAt: Date.now() })); localStorage.setItem('avalux-live-actions-tr-live-2', '4')" >/dev/null
  visit "/sessions/tr-live/live?as=bruno" "Log Hesitation"
  shoot 08-live-evaluator.png
fi

if want 09; then
  visit "/analytics?as=bruno" "Task Completion"
  charts_grow
  shoot 09-analytics-completion.png
fi

if want 10; then
  visit "/analytics?as=bruno" "Task Completion"
  charts_grow
  scroll_to_text "Time per Task (seconds)" 16
  shoot 10-analytics-time.png
fi

if want 11; then
  visit "/participants?as=bruno" "Marta Nunes"
  shoot 11-participants.png
fi

if want 12; then
  visit "/participants/tp-1?as=bruno" "Extra Info"
  shoot 12-participant-detail.png
fi

if want 13; then
  visit "/templates/tpl-transit?as=bruno&tab=sessions" "Marta Nunes"
  charts_grow
  shoot 13-export.png
fi

if want 14; then
  phone
  visit "/join/demo0001?as=bruno&lang=en" "Buy a single ticket"
  shoot 14-join-mobile.png
  desktop
fi

if want 15; then
  phone
  visit "/join/ask00001?as=bruno&lang=en" "Did you see the price"
  shoot 15-participant-questions-mobile.png
  desktop
fi

if want 16; then
  phone
  visit "/join/end00001?as=bruno&lang=en" "I think that I would like"
  shoot 16-participant-sus-mobile.png
  desktop
fi

if want 17; then
  visit "/inspections/i2?as=bruno" "Your pass"
  shoot 17-inspection-pass.png
fi

if want 18; then
  visit "/inspections/i1?as=bruno" "What the passes showed"
  scroll_to_text "What the passes showed" 16
  shoot 18-inspection-results.png
fi

if want 19; then
  visit "/templates/tpl-thermo?as=ana" "Instructor review"
  scroll_to_text "Heuristic inspection" 16
  shoot 19-instructor-review.png
fi

if want 20; then
  visit "/sessions/s1/corate?as=carla" "Independent scoring"
  shoot 20-corate.png
fi

if want 21; then
  visit "/sessions/s1?as=bruno" "What the session recorded"
  scroll_to_text "Reflection" 16
  shoot 21-reflection.png
fi

if want 22; then
  visit "/sessions/s1?as=bruno" "Edit Data"
  $AB find role button click --name "More actions" --exact >/dev/null
  $AB find role menuitem click --name "Anonymize" --exact >/dev/null
  $AB wait --text "Anonymize this participant?" >/dev/null
  # No button keeps the ring of the keyboard.
  $AB eval "document.activeElement.blur()" >/dev/null
  settle
  shoot 22-anonymize.png
fi

if want 23; then
  visit "/organizations/org-hci?as=ana" "Class overview"
  scroll_to_text "Class overview" 16
  shoot 23-class-overview.png
fi

if want 24; then
  visit "/sessions/s1?as=bruno" "How the session was run"
  scroll_to_text "How the session was run" 16
  shoot 24-session-run.png
fi

if want 25; then
  visit "/inspections/i1?as=bruno" "After testing"
  scroll_to_text "After testing" 16
  shoot 25-after-testing.png
fi

if want 26; then
  visit "/templates/tpl-thermo?as=bruno" "Sessions"
  # The tab carries its count, and the sidebar has a button of the same name.
  $AB find role tab click --name "Sessions (3)" >/dev/null
  $AB wait --text "What these sessions point to" >/dev/null
  charts_grow
  scroll_to_text "What these sessions point to" 16
  shoot 26-session-summary.png
fi

if want 27; then
  visit "/analytics/compare?as=diogo&before=tpl-transit&after=tpl-transit-v2" "SUS after"
  # Time shows both a clear change and none; on Completion every task reads
  # No clear difference. The SUS tiles, the whole chart and the first rows
  # of the table fit in one picture.
  $AB find role button click --name "Time" >/dev/null
  $AB wait --text "Typical time (geometric mean)" >/dev/null
  charts_grow
  scroll_to_text "Questionnaires" 16
  shoot 27-compare-versions.png
fi

if want 28; then
  visit "/sessions/tr-s1?as=bruno" "Succeeded"
  # The badge's name ends in the date, so the name is matched in part.
  $AB find role button click --name "Consent accepted" >/dev/null
  $AB wait --text "Text the participant accepted" >/dev/null
  settle
  shoot 28-consent-record.png
fi

if want 29; then
  visit "/?as=filipa" "First steps"
  shoot 29-first-steps.png
fi

if want 30; then
  visit "/sessions/tr-s1?as=bruno" "Succeeded"
  open_tab "Errors and hesitations"
  scroll_to_text "Tasks" 16
  shoot 30-session-events.png
fi

if want 31; then
  # Waits for the composer, which appears once the thread has been read.
  visit "/sessions/s1?as=ana" "Post comment"
  scroll_to_text "Session review" 16
  shoot 31-session-review.png
fi

if want 32; then
  visit "/inspections/i1?as=bruno" "After testing"
  # The buttons are off until the participants' names have been read.
  button="[...document.querySelectorAll('li')].find(li => li.textContent.includes('ERR_SYNC_402') && li.textContent.includes('Open issue')).querySelectorAll('button')"
  open="[...$button].find(b => b.textContent.trim() === 'Open issue')"
  $AB wait --fn "!!($open) && !($open).hasAttribute('aria-disabled')" >/dev/null
  $AB eval "($open).click()" >/dev/null
  # The team's repository is read on its own, and may arrive after the dialog.
  $AB wait --text "What will be sent" >/dev/null
  $AB wait --text "Goes to" >/dev/null
  settle
  shoot 32-open-issue.png
fi

if want 33; then
  phone
  visit "/join/live0001?as=bruno&lang=en" "I didn't catch it"
  shoot 33-during-task-mobile.png
  desktop
fi

if want 34; then
  visit "/sessions/new?as=bruno&templateId=tpl-transit" "Shared Link"
  open_tab "Shared Link"
  # Scrolled first: a click on what is out of view lands on nothing.
  scroll_to_text "Screening questions" 16
  # The first question is the one about the bus. Two of its answers are
  # accepted, and the limit and total are those of the link in 36.
  $AB eval "[...document.querySelectorAll('fieldset label')].find(l => l.textContent.trim() === 'Ask before joining').querySelector('button').click()" >/dev/null
  $AB click "[aria-label='Accept Every day']" >/dev/null
  $AB click "[aria-label='Accept Hardly ever']" >/dev/null
  $AB fill "[aria-label='Limit for Hardly ever']" 3 >/dev/null
  $AB fill "#stop-after" 12 >/dev/null
  # No box keeps the ring of the keyboard.
  $AB eval "document.activeElement.blur()" >/dev/null
  scroll_to_text "Screening questions" 16
  shoot 34-screening-setup.png
fi

if want 35; then
  phone
  visit "/join/screen01?as=bruno&lang=en" "A few questions first"
  shoot 35-screening-mobile.png
  desktop
fi

if want 36; then
  visit "/templates/tpl-transit?as=bruno&tab=sessions" "Shared links"
  # The counts per answer are read after the links.
  $AB wait --text "Hardly ever" >/dev/null
  $AB wait --fn "!document.querySelector('main').innerText.includes('…')" >/dev/null
  charts_grow
  scroll_to_text "Shared links" 16
  shoot 36-shared-links.png
fi

if want 37; then
  visit "/templates/tpl-confidence?as=gil&tab=edit" "Basic Info"
  open_tab "Questionnaires"
  $AB find role button click --name "Confidence with the ticket app 4 items, scale 1 to 5, average" >/dev/null
  $AB wait --text "What the participant sees" >/dev/null
  # One answer per call: several in one go would each undo the one before. Item
  # 2 is reversed, so its 1 counts as 5, and 5, 1, 4, 2 scores what cf-s2 does.
  item=0
  for answer in 5 1 4 2; do
    $AB eval "document.querySelector('main section').querySelectorAll('button[aria-label^=Rating]')[$((item * 5 + answer - 1))].click()" >/dev/null
    item=$((item + 1))
  done
  $AB wait --text "With these answers" >/dev/null
  $AB eval "document.activeElement.blur()" >/dev/null
  # From the scale down: the preview stays at the top and shows its score above
  # the bar that saves, and item 2 shows its Reversed box.
  scroll_to_text "Scale" 16
  shoot 37-own-questionnaire.png
fi

if want 38; then
  visit "/sessions/cf-s2?as=gil" "Succeeded"
  open_tab "Questionnaires"
  scroll_to_text "Tasks" 16
  shoot 38-own-questionnaire-result.png
fi

if want 39; then
  visit "/templates/tpl-confidence?as=gil&tab=coding" "Code frequency matrix"
  scroll_to_text "Code book" 16
  shoot 39-coding.png
fi

# Needs Ollama on this computer with the model the site recommends: what the
# picture shows is a real answer. Without it the wait below stops the script.
if want 40; then
  visit "/sessions/cf-s2?as=gil" "Succeeded"
  open_tab "Answers"
  # Scrolled first: a click on what is out of view lands on nothing.
  scroll_to_text "Answers" 16
  # Off until the consent and the first code by hand have been checked.
  $AB wait --fn "!document.querySelector('[aria-describedby=suggest-codes-status]').disabled" >/dev/null
  $AB find role button click --name "Suggest codes" >/dev/null
  # The first answer waits for the model to load.
  for _ in 1 2 3; do $AB wait --text "to review" >/dev/null 2>&1 && break; done
  $AB wait --text "to review" >/dev/null
  $AB eval "document.activeElement.blur()" >/dev/null
  scroll_to_text "Answers" 16
  shoot 40-suggested-codes.png
fi
