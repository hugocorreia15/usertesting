# Load tests

[k6](https://k6.io) scenarios that stress Avalux's Supabase backend with
many simultaneous users. Every scenario replays the **exact request
sequences the real client sends** (same tables, same PostgREST
selects, same RPCs, anon key for participants, JWT for evaluators), so
the numbers reflect what real concurrent usage would do.

## Install k6

```bash
# Linux (Debian/Ubuntu)
sudo gpg -k && sudo gpg --no-default-keyring \
  --keyring /usr/share/keyrings/k6-archive-keyring.gpg \
  --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69
echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" \
  | sudo tee /etc/apt/sources.list.d/k6.list
sudo apt-get update && sudo apt-get install k6

# or grab a standalone binary — no root needed:
curl -sL "$(curl -s https://api.github.com/repos/grafana/k6/releases/latest \
  | grep -o 'https://[^\"]*linux-amd64.tar.gz' | head -1)" \
  | tar xz --strip-components=1 -C ~/.local/bin --wildcards '*/k6'
```

## Setup

1. **Seed synthetic data**: paste `loadtests/seed.sql` into the Supabase
   SQL editor and run it. It creates a `[LOADTEST]` template (3 tasks,
   one of them a practice task), and three shared invitation codes:
   `loadtest1` (uncapped), `loadspike1` (capped at 25 responses) and
   `loadscreen1` (one screening question, with a limit on one answer).
   `seed.sql`, `reset.sql` and the join spike (both its scenarios) need
   migration 071.
2. **Credentials**: the scripts auto-read `VITE_SUPABASE_URL` /
   `VITE_SUPABASE_ANON_KEY` from the repo's `.env.local`; override with
   `-e SUPABASE_URL=… -e SUPABASE_ANON_KEY=…` to point elsewhere.

Between runs use `reset.sql` (clears synthetic sessions, re-arms all
three codes); when finished, `cleanup.sql` removes everything. All three
scripts touch one account only: its `[LOADTEST] Synthetic checkout`
template with its sessions, and its participants named as the k6 scripts
name them that are left with no session. See also the safety notes
below.

## Scenarios

### 1. `participant-journey.js` — concurrent full sessions

The headline "multiple users at the same time" test. Each virtual user
is one participant: resolve the shared link → join (participant +
session + task_results/interview skeletons + atomic consume) → fetch
the live session → complete every task's questions with human think
times → interview answers → the 10-item SUS.

```bash
npm run loadtest:journey            # 15 VUs, 2m plateau
k6 run -e VUS=30 -e PLATEAU=5m loadtests/scenarios/participant-journey.js
```

Thresholds: <2% failed requests, p95 request <1.2 s, p95 whole join
flow <6 s, >99% checks passing.

### 2. `join-spike.js`: limits under a simultaneous burst

Every VU joins the **same limited invitation at the same instant**. Two
scenarios run side by side, both on links that take their place first
(`screen_invitation`, migration 071), with the request order of
`useJoinSession`. Run `reset.sql` between runs: the places stay taken.

**`spike`** (40 VUs, `loadspike1`, 25 places). The thresholds
`join_accepted` and `join_sessions_created` must each be at most 25, and
at least 25 (or `SPIKE_VUS`, if that is smaller).

**`screened`** (40 VUs, `loadscreen1`). Half of the VUs answer Never
(limited to 4), a quarter Every day (no limit) and a quarter Every week
(not accepted). Four thresholds:

| Counter | Must be |
|---|---|
| `screen_admitted_never` | exactly 4 |
| `screen_admitted_daily` | exactly 10 |
| `screen_admitted_weekly` | 0 |
| `screen_sessions_created` | exactly 14 |

The lower bounds matter as much as the limits: without them a run in
which every request is refused passes. `SCREEN_VUS` must be a multiple
of 4, and the thresholds above are for the default of 40. Three more
counters, `screen_tried_never`, `screen_tried_daily` and
`screen_tried_weekly` (20, 10 and 10), show that the answers were split
as intended. Both scenarios also require every check to pass, so a join
that is only partly written fails the run.

```bash
npm run loadtest:spike
k6 run -e SPIKE_VUS=60 loadtests/scenarios/join-spike.js
```

> **Before this change** the spike sent neither `x-invite-code` nor
> `x-join-code`. Since migration 048 it could not read the invitation, so
> it passed with zero joins.

> **Still to repair:** `participant-journey.js` sends no codes either and
> needs the same change.

### 3. `dashboard-reads.js` — concurrent evaluators

Authenticated evaluators browsing the heaviest reads in the app:
templates with all relations, session lists with nested
task_results/logs/answers, and the analytics aggregation query.
Needs evaluator credentials (a dedicated test account is fine):

```bash
k6 run -e DASHBOARD_EMAIL=you@example.com -e DASHBOARD_PASSWORD=… \
  loadtests/scenarios/dashboard-reads.js
```

### 4. `realtime-subscribe.js` — concurrent live-session WebSockets

Every live session holds one Realtime WebSocket with two
postgres_changes subscriptions. This opens N at once (default 50),
holds them with Phoenix heartbeats, and measures time-to-subscribed
and connection stability. Realtime connections are a hard quota on
Supabase plans — this finds your ceiling for simultaneous live
sessions.

```bash
npm run loadtest:realtime
k6 run -e RT_VUS=100 -e RT_HOLD=60 loadtests/scenarios/realtime-subscribe.js
```

## Reading results

k6 prints a summary at the end: per-endpoint latency (each request is
tagged with a readable `name`), threshold pass/fail (✓/✗), and the
custom metrics (`join_flow_duration`, `join_accepted`,
`screen_admitted_never`, `realtime_time_to_subscribed`). A run **exits non-zero when any
threshold fails**, so these can gate CI if ever needed. For dashboards,
stream results to InfluxDB/Grafana with `k6 run --out …`.

## Safety notes

- **This hits the production Supabase project** (whatever `.env.local`
  points at). The free tier shares CPU/connection quotas — a big run
  can degrade the live app while it executes and may trip rate limits.
  Prefer off-hours, start small (the defaults are modest), or point the
  scripts at a local `supabase start` stack.
- The journey/spike scenarios **write real rows** (that's the point).
  `cleanup.sql` removes every one of them, as long as at least one of the
  three links is still there;
  never report load-test sessions as study data.
- `cleanup.sql` finds the account by its load-test links. If all three are
  already gone it removes nothing, and says "No load-test codes found:
  nothing removed." Run `seed.sql` for the same account, which makes the
  links again, and then `cleanup.sql`.
- `seed.sql` finds the account by the email written in it. If that account's
  email has changed, it stops with "Owner account not found": write the new
  email in the file. To move the load-test data to another account, run
  `cleanup.sql` first. The three codes can exist only once, so with the old
  links still there `seed.sql` stops and changes nothing.
- Realtime scenario: 100+ concurrent sockets can exhaust the plan's
  Realtime connection quota for the duration of the run — real
  participants would be unable to connect while it holds.
