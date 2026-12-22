// Concurrency-correctness spikes: every VU tries to join the SAME limited
// invitation at the same instant. The invariant under test: a limit is
// never exceeded, no matter how many arrive at once, and the people who
// fit do get in. Both halves are hard thresholds, so a run that lets in
// too many fails, and so does a run that lets in too few.
//
// Two scenarios, side by side, each mirroring the request order of
// useJoinSession (src/hooks/use-invitations.ts) on a link that takes its
// place first (screen_invitation, migration 071):
//
//   spike     loadspike1, at most 25 people in all, no questions
//   screened  loadscreen1, one screening question, with a limit per answer
//
// Requires loadtests/seed.sql. The places stay taken after a run, so run
// loadtests/reset.sql between runs.
//
//   k6 run loadtests/scenarios/join-spike.js
//   k6 run -e SPIKE_VUS=60 -e SPIKE_MAX=25 loadtests/scenarios/join-spike.js

import { group } from "k6";
import exec from "k6/execution";
import { Counter } from "k6/metrics";
import * as api from "../lib/api.js";
import {
  SCREEN_CODE,
  SPIKE_CODE,
  randomSuffix,
  uuidv4,
} from "../lib/config.js";

const SPIKE_VUS = Number(__ENV.SPIKE_VUS || 40);
// Must match max_responses on the seeded invitation
const SPIKE_MAX = Number(__ENV.SPIKE_MAX || 25);
// A quarter of them per step of SCREEN_ANSWERS. The screened thresholds
// are exact counts for 40: any other number misses them.
const SCREEN_VUS = Number(__ENV.SCREEN_VUS || 40);
if (SCREEN_VUS % 4 !== 0) {
  throw new Error("SCREEN_VUS must be a multiple of 4");
}

// Half answer Never, a quarter Every week, a quarter Every day
const SCREEN_ANSWERS = ["Never", "Every week", "Every day", "Never"];

const accepted = new Counter("join_accepted");
const rejected = new Counter("join_rejected");
const sessionsCreated = new Counter("join_sessions_created");

const admittedByAnswer = {
  Never: new Counter("screen_admitted_never"),
  "Every week": new Counter("screen_admitted_weekly"),
  "Every day": new Counter("screen_admitted_daily"),
};
const screenSessionsCreated = new Counter("screen_sessions_created");
const triedByAnswer = {
  Never: new Counter("screen_tried_never"),
  "Every week": new Counter("screen_tried_weekly"),
  "Every day": new Counter("screen_tried_daily"),
};

const spikeBounds = [
  `count<=${SPIKE_MAX}`,
  `count>=${Math.min(SPIKE_VUS, SPIKE_MAX)}`,
];

export const options = {
  scenarios: {
    spike: {
      executor: "per-vu-iterations",
      vus: SPIKE_VUS,
      iterations: 1,
      maxDuration: "2m",
    },
    screened: {
      executor: "per-vu-iterations",
      exec: "screenedJoin",
      vus: SCREEN_VUS,
      iterations: 1,
      maxDuration: "2m",
    },
  },
  thresholds: {
    // A run that joins nobody fails, and so does one oversubscribed join
    join_accepted: spikeBounds,
    join_sessions_created: spikeBounds,
    // Never is limited to 4, Every day is not limited, Every week is not
    // accepted
    screen_admitted_never: ["count<=4", "count>=4"],
    screen_admitted_daily: ["count<=10", "count>=10"],
    screen_admitted_weekly: ["count<=0"],
    screen_sessions_created: ["count<=14", "count>=14"],
    // Who asked: with a wrong split the counts above could still be met
    screen_tried_never: ["count<=20", "count>=20"],
    screen_tried_daily: ["count<=10", "count>=10"],
    screen_tried_weekly: ["count<=10", "count>=10"],
    // Every request of a join is checked, so a join that is only partly
    // written fails the run. A refusal is a 200 and passes its check.
    checks: ["rate==1"],
    http_req_failed: ["rate<0.05"],
  },
};

// The join page: the invitation as useInvitationByCode reads it, one object.
// The page sends the code from the URL as both headers until there is a
// session with a code of its own. A link that cannot be read fails the check.
function openLink(code) {
  const invite = { "x-invite-code": code, "x-join-code": code };
  const invitation = api.select(
    `session_invitations?code=eq.${code}&is_active=eq.true` +
      `&select=*,templates(*,template_tasks(*),template_participant_fields(*))`,
    "GET invitation by code",
    undefined,
    Object.assign({ Accept: "application/vnd.pgrst.object+json" }, invite),
  );
  return { invitation, invite };
}

function screenInvitation(invite, answers, attempt, takePlace) {
  return api.rpc(
    "screen_invitation",
    {
      invitation_code: invite["x-invite-code"],
      answers,
      attempt,
      take_place: takePlace,
    },
    takePlace ? "RPC screen_invitation (take)" : "RPC screen_invitation (ask)",
    undefined,
    invite,
  );
}

// Everything useJoinSession does once the place is taken. There is no
// consume_invitation: screen_invitation has counted the place already.
function writeJoin(invitation, invite, name, answers, sessions) {
  api.select(
    `templates?id=eq.${invitation.template_id}&select=consent_text`,
    "GET consent text",
    undefined,
    invite,
  );

  const participantId = uuidv4();
  api.insertMany(
    "participants",
    [
      {
        id: participantId,
        name,
        user_id: invitation.user_id,
        is_anonymous: false,
      },
    ],
    "POST participant",
    undefined,
    invite,
  );

  const fieldValues = Object.keys(answers).map((fieldId) => ({
    participant_id: participantId,
    field_id: fieldId,
    value: answers[fieldId],
  }));
  if (fieldValues.length > 0) {
    api.insertMany(
      "participant_field_values",
      fieldValues,
      "POST participant_field_values",
      undefined,
      invite,
    );
  }

  // From here on the session's own code goes with every request
  const joinCode = randomSuffix();
  const codes = Object.assign({}, invite, { "x-join-code": joinCode });
  const session = api.insertOne(
    "test_sessions",
    {
      template_id: invitation.template_id,
      participant_id: participantId,
      evaluator_name: invitation.evaluator_name,
      user_id: invitation.user_id,
      status: "planned",
      join_code: joinCode,
      task_order_strategy: invitation.task_order_strategy ?? "fixed",
    },
    "POST test_session",
    undefined,
    codes,
  );
  sessions.add(1);

  // Both links are seeded with the fixed order, so the ids go in as listed
  api.select(
    `template_tasks?id=in.(${invitation.selected_task_ids.join(",")})&select=id,is_practice`,
    "GET task flags",
    undefined,
    codes,
  );
  api.insertMany(
    "task_results",
    invitation.selected_task_ids.map((taskId, index) => ({
      session_id: session.id,
      task_id: taskId,
      sort_order: index,
    })),
    "POST task_results skeleton",
    undefined,
    codes,
  );

  const questions = api.select(
    `template_questions?template_id=eq.${invitation.template_id}&select=id&order=sort_order.asc`,
    "GET interview questions",
    undefined,
    codes,
  );
  if (questions.length > 0) {
    api.insertMany(
      "interview_answers",
      questions.map((q) => ({ session_id: session.id, question_id: q.id })),
      "POST interview_answers skeleton",
      undefined,
      codes,
    );
  }
}

export default function () {
  // So that the counters exist, and their lower bounds are checked, even
  // when nobody gets in
  accepted.add(0);
  sessionsCreated.add(0);

  // All VUs read the invitation; a place-first link stays active when full
  const { invitation, invite } = openLink(SPIKE_CODE);

  // ...then all of them join at once
  group("concurrent join", () => {
    if (screenInvitation(invite, {}, uuidv4(), true) !== "admitted") {
      rejected.add(1);
      return;
    }
    accepted.add(1);
    writeJoin(
      invitation,
      invite,
      `LT-spike-${__VU}-${randomSuffix()}`,
      {},
      sessionsCreated,
    );
  });
}

export function screenedJoin() {
  // A counter that must stay at zero has to exist too
  Object.values(admittedByAnswer).forEach((counter) => counter.add(0));
  Object.values(triedByAnswer).forEach((counter) => counter.add(0));
  screenSessionsCreated.add(0);

  const { invitation, invite } = openLink(SCREEN_CODE);

  // Counted within this scenario: __VU ids are shared out between both
  const answer = SCREEN_ANSWERS[exec.scenario.iterationInTest % 4];
  const answers = { [invitation.screening_field_ids[0]]: answer };
  const attempt = uuidv4();

  group("screened join", () => {
    triedByAnswer[answer].add(1);
    // After the question (takes no place), then on Join (takes it)
    if (screenInvitation(invite, answers, attempt, false) !== "admitted") return;
    if (screenInvitation(invite, answers, attempt, true) !== "admitted") return;
    admittedByAnswer[answer].add(1);
    writeJoin(
      invitation,
      invite,
      `LT-screen-${__VU}-${randomSuffix()}`,
      answers,
      screenSessionsCreated,
    );
  });
}

export function teardown() {
  console.log(
    "Spikes done. The thresholds in the summary hold the limits. " +
      "Run loadtests/reset.sql before the next run.",
  );
}
