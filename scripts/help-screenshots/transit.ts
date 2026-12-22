/**
 * A second invented study: Bruno's own, outside the class, tested with eight
 * invented people. It feeds the pictures that need numbers to look at, such as
 * the dashboard, the analytics and the cockpit.
 *
 * Three more sessions stand still at one moment each: LIVE in the middle of a
 * task, ASKING while the participant answers about the task just closed, and
 * CLOSING at the questionnaire after the last one.
 */

import type {
  Participant,
  ParticipantFieldValue,
  SessionInvitation,
  TaskQuestion,
  TaskResultWithRelations,
  TemplateWithRelations,
  TestSessionWithRelations,
} from "@/types";
import type { InvitationAcceptedAnswer, InvitationAnswerCount } from "@/types/database";
import { CONSENT_CLAUSES } from "@/lib/consent-clauses";
import { at, T0, USERS } from "./base";

const TPL = "tpl-transit";
const OWNER = USERS.bruno;
const EVALUATOR = `${OWNER.first_name} ${OWNER.last_name}`;

const question = (
  task: string,
  n: number,
  question_text: string,
  over: Partial<TaskQuestion>,
): TaskQuestion => ({
  id: `${task}-q${n}`,
  task_id: task,
  sort_order: n,
  question_text,
  question_type: "open",
  options: null,
  rating_min: null,
  rating_max: null,
  created_at: T0,
  ...over,
});

const tasks = [
  {
    id: "tt1", group_id: "tg1", name: "Buy a single ticket to the airport", optimal_time_seconds: 60, optimal_actions: 6,
    description: "Done when the ticket is in the list of active tickets.",
    task_questions: [
      question("tt1", 0, "Did you see the price before you paid?", {
        question_type: "single_choice", options: ["Yes, at once", "Yes, after looking for it", "No"],
      }),
      question("tt1", 1, "How sure are you that you bought the right ticket?", {
        question_type: "rating", rating_min: 1, rating_max: 5,
      }),
    ],
  },
  {
    id: "tt2", group_id: "tg1", name: "Add a monthly pass", optimal_time_seconds: 75, optimal_actions: 8,
    description: "Done when the pass shows the month it is valid for.",
    task_questions: [question("tt2", 0, "What would you call this pass?", {})],
  },
  {
    id: "tt3", group_id: "tg2", name: "Read the next departures", optimal_time_seconds: 40, optimal_actions: 4,
    description: "Say how many minutes each line takes to leave from City Hall.",
    task_questions: ["Line 4", "Line 12", "Line 28"].map((line, n) =>
      question("tt3", n, line, { question_type: "number", answer_timing: "during" }),
    ),
  },
  {
    id: "tt4", group_id: "tg2", name: "Show the ticket to an inspector", optimal_time_seconds: 15, optimal_actions: 2,
    description: "Done when the code is on screen.",
    task_questions: [],
  },
  {
    id: "tt5", group_id: "tg1", name: "Ask for a refund", optimal_time_seconds: 60, optimal_actions: 7,
    description: "Done when the refund shows as requested.",
    task_questions: [],
  },
].map((t, i) => ({
  ...t, template_id: TPL, sort_order: i, is_practice: false, created_at: T0, from_problem_id: null,
}));

const errorTypes = [
  ["WB", "Wrong button"],
  ["NAV", "Lost in navigation"],
  ["MIS", "Misread a label"],
  ["PAY", "Payment step repeated"],
].map(([code, label], i) => ({ id: `te${i}`, template_id: TPL, code, label, created_at: T0 }));

const fields = [
  { id: "tf1", label: "How often do you take the bus?", field_type: "select" as const, options: ["Every day", "Every week", "Hardly ever"] },
  { id: "tf2", label: "Phone", field_type: "select" as const, options: ["Android", "iPhone"] },
  { id: "tf3", label: "Has a transit card", field_type: "text" as const, options: null },
].map((f, i) => ({ ...f, template_id: TPL, rating_min: null, rating_max: null, sort_order: i, created_at: T0 }));

export const transitTemplate: TemplateWithRelations = {
  id: TPL,
  name: "Transit ticket app",
  description: "Moderated test of buying, finding and showing tickets in a city transit app.",
  user_id: OWNER.id,
  org_id: null,
  org_group_id: null,
  repo_url: null,
  is_public: false,
  instruments: ["sus"],
  review_mode: "off",
  review_status: "draft",
  review_note: null,
  review_submitted_at: null,
  reviewed_at: null,
  reviewed_by: null,
  approval_invalidated_at: null,
  ai_participant_text_enabled: false,
  ai_participant_text_from: null,
  consent_text: CONSENT_CLAUSES.filter((c) => ["voluntary", "withdraw", "anonymous_reporting"].includes(c.id))
    .map((c) => c.sentence)
    .join(" "),
  require_inspection: false,
  created_at: T0,
  updated_at: at(60),
  task_groups: [
    { id: "tg1", template_id: TPL, name: "Tickets", sort_order: 0, created_at: T0 },
    { id: "tg2", template_id: TPL, name: "On the way", sort_order: 1, created_at: T0 },
  ],
  template_tasks: tasks,
  template_error_types: errorTypes,
  template_questions: [],
  template_participant_fields: fields,
  template_codes: [],
};

// ── people ────────────────────────────────────────────────────

type Level = NonNullable<Participant["tech_proficiency"]>;
const people: [name: string, age: number, gender: string, occupation: string, level: Level, email?: string][] = [
  ["Marta Nunes", 29, "Female", "Nurse", "medium", "marta.n@example.com"],
  ["Tomás Reis", 41, "Male", "Electrician", "low"],
  ["Sofia Lind", 23, "Female", "Student", "high", "sofia.l@example.com"],
  ["Pedro Vaz", 67, "Male", "Retired teacher", "low"],
  ["Noor Haddad", 35, "Female", "Accountant", "medium", "noor.h@example.com"],
  ["Emil Berg", 31, "Male", "Chef", "medium", "emil.b@example.com"],
  ["Leonor Cruz", 52, "Female", "Librarian", "medium", "leonor.c@example.com"],
  ["Kofi Mensah", 26, "Male", "Designer", "high", "kofi.m@example.com"],
];

export const transitParticipants: Participant[] = people.map(([name, age, gender, occupation, level, email], i) => ({
  id: `tp-${i + 1}`,
  name,
  email: email ?? null,
  age,
  gender: gender.toLowerCase(),
  occupation,
  tech_proficiency: level,
  notes: i === 0 ? "Takes line 12 to work and buys tickets at the machine." : null,
  user_id: OWNER.id,
  auth_user_id: null,
  is_anonymous: false,
  created_at: at(60 + i),
}));

export const transitFieldValues: ParticipantFieldValue[] = [
  ["tf1", "Every day"],
  ["tf2", "Android"],
  ["tf3", "Yes, a paper one"],
].map(([field_id, value], i) => ({ id: `tv${i}`, participant_id: "tp-1", field_id, value, created_at: at(60) }));

// ── sessions ──────────────────────────────────────────────────

type Outcome = [
  status: "success" | "partial" | "failure" | "skipped" | null,
  time: number | null,
  actions: number | null,
  /** When each error happened, with its type. */
  errors: [second: number, type: number][],
  hesitations: number[],
  seq: number | null,
];

const DONE = (time: number, actions: number, seq = 6): Outcome => ["success", time, actions, [], [], seq];

const OPEN: Outcome = [null, null, null, [], [], null];

/** Five finished sessions, one row each, one cell for each task. */
const finished: Outcome[][] = [
  [
    ["success", 74.2, 8, [[31, 1]], [22], 5],
    ["partial", 131.6, 15, [[40, 2], [88, 0]], [52, 101], 3],
    DONE(44.9, 5),
    DONE(12.4, 2, 7),
    ["success", 92.3, 10, [[47, 1]], [30], 4],
  ],
  [
    ["partial", 118.5, 13, [[36, 0], [71, 3]], [18, 64], 3],
    ["failure", 178.2, 21, [[44, 1], [90, 2], [139, 0]], [61, 120], 2],
    ["success", 63.1, 7, [], [25], 5],
    ["success", 21.8, 4, [[9, 0]], [], 6],
    ["failure", 143.7, 16, [[52, 1], [97, 1]], [70], 2],
  ],
  [
    DONE(51.3, 6, 7),
    ["success", 82.4, 9, [], [48], 6],
    DONE(33.8, 4, 7),
    DONE(9.6, 2, 7),
    ["success", 66.5, 8, [[29, 2]], [], 6],
  ],
  [
    ["success", 96.7, 10, [[58, 1]], [33, 79], 4],
    ["failure", 164.9, 18, [[37, 2], [112, 2]], [66], 3],
    ["partial", 71.2, 8, [[40, 2]], [17], 4],
    DONE(18.3, 3),
    ["partial", 109.4, 12, [[61, 1]], [44, 88], 3],
  ],
  [
    DONE(62.8, 7),
    ["partial", 120.3, 13, [[55, 0]], [71], 4],
    DONE(38.6, 4, 7),
    DONE(11.2, 2, 7),
    ["success", 84.1, 9, [], [39], 5],
  ],
];

const SUS = [
  [4, 2, 4, 1, 4, 2, 4, 2, 4, 2],
  [3, 3, 3, 3, 3, 3, 3, 4, 2, 3],
  [5, 1, 5, 1, 4, 2, 5, 1, 5, 1],
  [3, 2, 3, 3, 4, 2, 3, 3, 3, 3],
  [4, 2, 4, 2, 4, 2, 5, 2, 4, 1],
];

const results = (session: string, outcomes: Outcome[], created: string): TaskResultWithRelations[] =>
  tasks.map((task, i) => {
    const [status, time, actions, errors, hesitations, seq] = outcomes[i] ?? OPEN;
    const id = `${session}-r${i + 1}`;
    return {
      id,
      session_id: session,
      task_id: task.id,
      completion_status: status,
      time_seconds: time,
      action_count: actions,
      error_count: errors.length,
      hesitation_count: hesitations.length,
      seq_rating: seq,
      sort_order: i,
      notes: null,
      created_at: created,
      reset_at: null,
      template_tasks: task,
      error_logs: errors.map(([second, type], e) => ({
        id: `${id}-e${e}`,
        task_result_id: id,
        error_type_id: errorTypes[type].id,
        timestamp_seconds: second,
        description: null,
        created_at: created,
        template_error_types: { code: errorTypes[type].code, label: errorTypes[type].label },
      })),
      hesitation_logs: hesitations.map((second, h) => ({
        id: `${id}-h${h}`,
        task_result_id: id,
        timestamp_seconds: second,
        note: null,
        created_at: created,
      })),
      task_question_answers: [],
    };
  });

const transitSession = (
  id: string,
  person: number,
  start: number,
  outcomes: Outcome[],
  over: Partial<TestSessionWithRelations> = {},
): TestSessionWithRelations => ({
  id,
  template_id: TPL,
  participant_id: transitParticipants[person].id,
  evaluator_name: EVALUATOR,
  status: "completed",
  started_at: at(start),
  completed_at: at(start + 0.6),
  notes: null,
  user_id: OWNER.id,
  org_id: null,
  join_code: null,
  current_task_index: tasks.length - 1,
  task_order_strategy: "fixed",
  is_pilot: false,
  consent_accepted_at: at(start - 0.1),
  consent_method: "join_form",
  created_at: at(start - 0.2),
  templates: transitTemplate,
  participants: transitParticipants[person],
  task_results: results(id, outcomes, at(start)),
  interview_answers: [],
  sus_answers: [],
  instrument_answers: [],
  ...over,
});

const complete = finished.map((outcomes, i) => {
  const id = `tr-s${i + 1}`;
  return transitSession(id, i, 100 + i * 24, outcomes, {
    sus_answers: SUS[i].map((score, n) => ({
      id: `${id}-sus${n}`, session_id: id, question_number: n + 1, score, created_at: at(101 + i * 24),
    })),
    // The first session kept the study's text when its participant accepted
    // it, which the help picture of a session's consent opens.
    ...(i === 0 ? { consent_text: transitTemplate.consent_text, consent_text_kept: true } : {}),
  });
});

/** The participant has said two of the three numbers of the task under way. */
const underWay: Outcome = [null, null, null, [[11, 0]], [17], null];
const live = transitSession("tr-live", 5, 220, [...finished[2].slice(0, 2), underWay], {
  status: "in_progress", completed_at: null, join_code: "live0001", current_task_index: 2,
});
live.task_results[2].task_question_answers = [7, 14].map((value, n) => ({
  id: `live-a${n}`, task_result_id: live.task_results[2].id, question_id: `tt3-q${n}`,
  answer_text: String(value), selected_options: null, rating_value: null, media_url: null, number_value: value,
  not_understood: false, first_answered_at: at(220.2), last_changed_at: at(220.2), received_at: at(220.2),
  corrected_at: null, created_at: at(220.2),
}));
for (const result of live.task_results.slice(0, 2)) {
  result.task_question_answers = (result.template_tasks.task_questions ?? []).map((q) => ({
    id: `${result.id}-${q.id}`, task_result_id: result.id, question_id: q.id, media_url: null, created_at: at(220.1),
    answer_text: q.question_type === "open" ? "The month one" : null,
    selected_options: q.options ? [q.options[0]] : null,
    rating_value: q.question_type === "rating" ? 5 : null,
  }));
}

/** Closed on the cockpit a moment ago, and not answered yet. */
const asking = transitSession("tr-asking", 6, 221, finished[4].slice(0, 1), {
  status: "in_progress", completed_at: null, join_code: "ask00001", current_task_index: 1,
});

/** Every task closed and nothing left to ask but the questionnaire. */
const closing = transitSession("tr-closing", 7, 222, finished[2], { join_code: "end00001" });
for (const result of closing.task_results) {
  result.template_tasks = { ...result.template_tasks, task_questions: [] };
}

/** What the lists and the analytics show. */
export const transitSessions: TestSessionWithRelations[] = [...complete, live];
/** Reached only by their join code, so that no list counts them. */
export const transitPhoneSessions: TestSessionWithRelations[] = [asking, closing];

type Invitation = SessionInvitation & {
  templates: TemplateWithRelations;
  invitation_accepted_answers: InvitationAcceptedAnswer[];
};

export const transitInvitation: Invitation = {
  id: "ti1",
  code: "demo0001",
  template_id: TPL,
  user_id: OWNER.id,
  evaluator_name: EVALUATOR,
  selected_task_ids: tasks.map((t) => t.id),
  collected_fields: ["name", "email", "age", "gender", "occupation", "tech_proficiency"],
  task_order_strategy: "fixed",
  is_active: true,
  max_responses: 20,
  // The first two of the six sessions; the other four came through ti2.
  response_count: 2,
  created_at: T0,
  expires_at: null,
  templates: transitTemplate,
  invitation_accepted_answers: [],
};

/** Every day with no limit; Hardly ever full at three. Every week is not accepted. */
const transitAcceptedAnswers: InvitationAcceptedAnswer[] = [
  { id: "ta1", answer: "Every day", cap: null, full_count: 0 },
  { id: "ta2", answer: "Hardly ever", cap: 3, full_count: 2 },
].map((a) => ({ ...a, invitation_id: "ti2", field_id: "tf1", created_at: at(140) }));

/** A shared link that asks a question before joining, made after the second session. */
export const transitScreenedInvitation: Invitation = {
  ...transitInvitation,
  id: "ti2",
  code: "screen01",
  max_responses: 12,
  response_count: 4,
  created_at: at(140),
  screening_field_ids: ["tf1"],
  screened_out_count: 5,
  invitation_accepted_answers: transitAcceptedAnswers,
};

/** What invitation_answer_counts() answers for each link: four places taken. */
export const transitAnswerCounts: Record<string, InvitationAnswerCount[]> = {
  ti2: [
    { answer_id: "ta1", joined: 1 },
    { answer_id: "ta2", joined: 3 },
  ],
};
