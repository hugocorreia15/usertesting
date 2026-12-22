/**
 * An invented second version of the transit ticket app, for the page that
 * compares two versions. Diogo copied Bruno's study with Duplicate after the
 * ticket screens were redesigned, kept the five tasks and their names, and
 * tested the new design with seven new invented people, after a pilot with
 * an eighth.
 *
 * Buying, the monthly pass and the refund are faster and have fewer errors;
 * the departures and showing the ticket, whose screens did not change, are
 * about the same.
 *
 * Only Diogo sees this version, and only picture 27, of the comparison, is
 * taken as him, so the pictures of everyone else stay as they are.
 */

import type {
  Participant,
  TaskResultWithRelations,
  TemplateWithRelations,
  TestSessionWithRelations,
} from "@/types";
import { at, USERS } from "./base";
import { transitTemplate } from "./transit";

const TPL = "tpl-transit-v2";
const OWNER = USERS.diogo;
const EVALUATOR = `${OWNER.first_name} ${OWNER.last_name}`;
/** After the first version's sessions, which end at about 222 hours. */
const CREATED = at(240);

/** The ticket screens are shorter now, so their optimal times and actions are lower. */
const OPTIMAL: Record<string, { optimal_time_seconds: number; optimal_actions: number }> = {
  tt1: { optimal_time_seconds: 45, optimal_actions: 5 },
  tt2: { optimal_time_seconds: 60, optimal_actions: 7 },
  tt5: { optimal_time_seconds: 50, optimal_actions: 6 },
};

const tasks = transitTemplate.template_tasks.map((t) => ({
  ...t,
  ...OPTIMAL[t.id],
  id: `v2-${t.id}`,
  template_id: TPL,
  group_id: t.group_id && `v2-${t.group_id}`,
  task_questions: [],
  created_at: CREATED,
}));

const errorTypes = transitTemplate.template_error_types.map((e) => ({
  ...e,
  id: `v2-${e.id}`,
  template_id: TPL,
  created_at: CREATED,
}));

export const transitV2Template: TemplateWithRelations = {
  ...transitTemplate,
  id: TPL,
  name: "Transit ticket app v2",
  description: "The same tasks on the redesigned ticket screens: one screen to pick and pay, and the refund under each ticket.",
  user_id: OWNER.id,
  instruments: ["sus"],
  created_at: CREATED,
  updated_at: CREATED,
  task_groups: transitTemplate.task_groups.map((g) => ({
    ...g,
    id: `v2-${g.id}`,
    template_id: TPL,
    created_at: CREATED,
  })),
  template_tasks: tasks,
  template_error_types: errorTypes,
  template_questions: [],
  template_participant_fields: [],
  template_codes: [],
};

// ── people ────────────────────────────────────────────────────

type Level = NonNullable<Participant["tech_proficiency"]>;
const people: [name: string, age: number, gender: string, occupation: string, level: Level, email?: string][] = [
  ["Clara Mota", 34, "Female", "Pharmacist", "medium", "clara.m@example.test"],
  ["Rui Antunes", 58, "Male", "Postal worker", "low"],
  ["Yara Santos", 21, "Female", "Student", "high", "yara.s@example.test"],
  ["Hamid Rahimi", 45, "Male", "Mechanic", "low"],
  ["Beatriz Lopes", 38, "Female", "Architect", "high", "beatriz.l@example.test"],
  ["Jonas Weber", 27, "Male", "Barista", "medium", "jonas.w@example.test"],
  ["Mei Tanaka", 63, "Female", "Retired nurse", "medium"],
  // The pilot's, whose session is left out of the comparison.
  ["Tiago Neves", 30, "Male", "Shop assistant", "medium", "tiago.n@example.test"],
];

const transitV2Participants: Participant[] = people.map(([name, age, gender, occupation, level, email], i) => ({
  id: `tp2-${i + 1}`,
  name,
  email: email ?? null,
  age,
  gender: gender.toLowerCase(),
  occupation,
  tech_proficiency: level,
  notes: null,
  user_id: OWNER.id,
  auth_user_id: null,
  is_anonymous: false,
  // Before the pilot, which comes first.
  created_at: at(245 + i * 0.1),
}));

// ── sessions ──────────────────────────────────────────────────

type Outcome = [
  status: "success" | "partial" | "failure",
  time: number,
  actions: number,
  /** When each error happened, with its type. */
  errors: [second: number, type: number][],
  hesitations: number[],
  seq: number,
];

const DONE = (time: number, actions: number, seq = 6): Outcome => ["success", time, actions, [], [], seq];

/** Seven sessions, one row each, one cell for each task. */
const finished: Outcome[][] = [
  [DONE(41.6, 6), ["success", 74.8, 8, [], [33], 6], DONE(46.3, 5), DONE(13.1, 2, 7), DONE(57.4, 6)],
  [
    ["success", 49.3, 7, [[22, 1]], [15], 5],
    ["success", 88.2, 10, [[48, 2]], [41], 5],
    ["success", 58.7, 6, [], [21], 5],
    DONE(19.6, 3),
    ["success", 71.8, 8, [[36, 1]], [29], 5],
  ],
  [DONE(36.2, 5, 7), DONE(66.3, 7), DONE(36.1, 4, 7), DONE(10.4, 2, 7), DONE(48.6, 6)],
  [
    ["success", 45.8, 6, [], [19], 6],
    ["partial", 97.5, 12, [[57, 2]], [62], 4],
    ["partial", 69.4, 8, [[38, 2]], [27], 4],
    ["success", 22.7, 4, [[11, 0]], [], 6],
    ["success", 66.2, 7, [], [24], 5],
  ],
  [DONE(39.5, 5, 7), DONE(71.4, 8), DONE(41.0, 5), DONE(11.8, 2, 7), DONE(53.9, 6)],
  [
    ["partial", 58.4, 9, [[31, 0]], [24], 4],
    ["failure", 112.6, 15, [[44, 1], [96, 2]], [70], 3],
    ["success", 62.5, 7, [], [30], 5],
    DONE(16.9, 3),
    ["partial", 88.1, 10, [[41, 0]], [35], 4],
  ],
  [DONE(44.1, 6), ["success", 79.9, 9, [], [37], 5], DONE(39.2, 4), DONE(12.5, 2, 7), DONE(61.7, 7)],
];

/** SUS answers of each session, from 67.5 to 95. */
const SUS = [
  [4, 2, 5, 1, 4, 2, 4, 1, 4, 2],
  [4, 2, 4, 2, 4, 2, 4, 2, 4, 2],
  [5, 1, 5, 1, 5, 2, 5, 1, 4, 1],
  [4, 2, 3, 2, 4, 3, 4, 2, 3, 2],
  [5, 2, 4, 1, 4, 2, 5, 1, 4, 2],
  [4, 2, 4, 2, 3, 2, 4, 3, 4, 2],
  [4, 1, 4, 2, 4, 1, 5, 2, 4, 2],
];

const results = (session: string, outcomes: Outcome[], created: string): TaskResultWithRelations[] =>
  tasks.map((task, i) => {
    const [status, time, actions, errors, hesitations, seq] = outcomes[i];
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

const v2Session = (
  id: string,
  participant: Participant,
  start: number,
  outcomes: Outcome[],
  sus: number[],
  isPilot: boolean,
): TestSessionWithRelations => ({
  id,
  template_id: TPL,
  participant_id: participant.id,
  evaluator_name: EVALUATOR,
  status: "completed",
  started_at: at(start),
  completed_at: at(start + 0.6),
  notes: isPilot ? "Pilot: checked the new screens and the timing before the real sessions." : null,
  user_id: OWNER.id,
  org_id: null,
  join_code: null,
  current_task_index: tasks.length - 1,
  task_order_strategy: "fixed",
  is_pilot: isPilot,
  consent_accepted_at: at(start - 0.1),
  consent_method: "join_form",
  created_at: at(start - 0.2),
  templates: transitV2Template,
  participants: participant,
  task_results: results(id, outcomes, at(start)),
  interview_answers: [],
  sus_answers: sus.map((score, n) => ({
    id: `${id}-sus${n}`,
    session_id: id,
    question_number: n + 1,
    score,
    created_at: at(start + 0.5),
  })),
  instrument_answers: [],
});

/** The pilot first, with the eighth person, then the seven sessions that count. */
const pilot = v2Session("tr2-pilot", transitV2Participants[7], 246, finished[2], SUS[2], true);

export const transitV2Sessions: TestSessionWithRelations[] = [
  pilot,
  ...finished.map((outcomes, i) =>
    v2Session(`tr2-s${i + 1}`, transitV2Participants[i], 260 + i * 20, outcomes, SUS[i], false),
  ),
];
