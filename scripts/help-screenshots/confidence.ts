/**
 * An invented study with questionnaires of its own, for the pages that show
 * them: Gil Ramos's, outside the class, about paying in the transit ticket app,
 * tested with six invented people.
 *
 * "Confidence with the ticket app" has had two versions. cf-s1 answered the
 * first, cf-s2 to cf-s5 the one in force, where cf-s2 scores exactly 4.50.
 * "Confiança ao pagar", on 0 to 10 with long end labels, has no answers.
 *
 * One more session, reached only by the code own00001, has every task closed
 * and SUS answered, so what is left to ask are the two questionnaires.
 *
 * Only Gil sees any of it, so the pictures of everyone else stay as they are.
 */

import type {
  CustomInstrument,
  CustomItem,
  InstrumentAnswer,
  Participant,
  TaskResultWithRelations,
  TemplateWithRelations,
  TestSessionWithRelations,
} from "@/types";
import { CONSENT_CLAUSES } from "@/lib/consent-clauses";
import { customKey, LANGUAGE_DEFAULTS } from "@/lib/custom-instruments";
import { at, USERS } from "./base";

const TPL = "tpl-confidence";
const OWNER = USERS.gil;
const EVALUATOR = `${OWNER.first_name} ${OWNER.last_name}`;
const CREATED = at(420);

// ── questionnaires ────────────────────────────────────────────

const item = (number: number, text: string, subscale: string | null = null, reversed = false): CustomItem => ({
  number,
  text,
  reversed,
  subscale,
  low_anchor: null,
  high_anchor: null,
});

const confidence = (
  id: string,
  second: string,
  over: Partial<CustomInstrument> = {},
): CustomInstrument => ({
  id,
  template_id: TPL,
  sort_order: 0,
  name: "Confidence with the ticket app",
  source: null,
  language: "en",
  ...LANGUAGE_DEFAULTS.en,
  scale_min: 1,
  scale_max: 5,
  scoring: "mean",
  items: [
    item(1, "I could find the ticket I needed.", "Finding"),
    item(2, second, "Finding", true),
    item(3, "I knew how much I would pay before paying.", "Trust"),
    item(4, "I was unsure whether my ticket was valid.", "Trust", true),
  ],
  revision: 1,
  archived_at: null,
  superseded_by: null,
  created_at: CREATED,
  ...over,
});

const current = confidence("cq-confidence-2", "Getting to the right ticket took too many steps.", {
  created_at: at(434),
});
const earlier = confidence("cq-confidence-1", "Finding the ticket was slow.", {
  archived_at: at(434),
  superseded_by: current.id,
});

const paying: CustomInstrument = {
  id: "cq-paying",
  template_id: TPL,
  sort_order: 1,
  name: "Confiança ao pagar",
  source: null,
  language: "pt",
  instructions: LANGUAGE_DEFAULTS.pt.instructions,
  scale_min: 0,
  scale_max: 10,
  low_anchor: "Nada confiante: não sabia quanto ia pagar, nem o que recebia",
  high_anchor: "Muito confiante: sabia bem o que ia pagar e o que ia receber",
  scoring: "sum",
  items: [
    item(1, "Sabia quanto ia pagar antes de confirmar."),
    item(2, "Tinha a certeza de que o pagamento tinha sido feito."),
    item(3, "Voltaria a pagar um bilhete nesta aplicação."),
  ],
  revision: 1,
  archived_at: null,
  superseded_by: null,
  created_at: CREATED,
};

// ── the study ─────────────────────────────────────────────────

const tasks = [
  {
    id: "cf-t1", name: "Pay for a single ticket", optimal_time_seconds: 50, optimal_actions: 5,
    description: "Done when the ticket is in the list of active tickets.",
  },
  {
    id: "cf-t2", name: "Check that the ticket is valid", optimal_time_seconds: 20, optimal_actions: 2,
    description: "Done when the screen with the validity is open.",
  },
].map((t, i) => ({
  ...t, template_id: TPL, group_id: null, sort_order: i, is_practice: false,
  created_at: CREATED, from_problem_id: null, task_questions: [],
}));

const questions = ["What was hardest about paying?", "What would you change?"].map((question_text, i) => ({
  id: `cf-q${i + 1}`, template_id: TPL, sort_order: i, question_text, created_at: CREATED,
}));

/**
 * The code book, and the codes given so far: cf-s1 and cf-s3 by hand, cf-s4
 * with two that a model proposed. cf-s2 is left for the picture of the button.
 */
const codes: TemplateWithRelations["template_codes"] = (
  [
    ["NAV", "Trouble finding a screen, option or button", "#4f46e5", [["cf-s1", 1, null], ["cf-s4", 1, "ministral-3:8b"]]],
    ["SLOW", "Waiting, or the app being slow", "#b45309", [["cf-s1", 2, null]]],
    ["TERM", "A word, label or symbol was unclear", "#c2410c", [["cf-s3", 1, null], ["cf-s1", 2, null]]],
    ["TRUST", "Unsure whether something worked or is valid", "#0d9488", [["cf-s3", 2, null], ["cf-s4", 2, "ministral-3:8b"]]],
  ] as [string, string, string, [string, number, string | null][]][]
).map(([code, description, color, given], i) => ({
  id: `cf-c${i + 1}`,
  template_id: TPL,
  code,
  description,
  color,
  sort_order: i,
  created_at: CREATED,
  answer_codes: given.map(([session, question, suggested_by], n) => ({
    id: `cf-c${i + 1}-${n}`,
    code_id: `cf-c${i + 1}`,
    task_question_answer_id: null,
    interview_answer_id: `${session}-i${question}`,
    suggested_by,
    created_at: CREATED,
  })),
}));

export const confidenceTemplate: TemplateWithRelations = {
  id: TPL,
  name: "Ticket app, paying",
  description: "Moderated test of paying for a ticket and trusting that it is valid.",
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
  created_at: CREATED,
  updated_at: at(434),
  task_groups: [],
  template_tasks: tasks,
  template_error_types: [
    { id: "cf-e1", template_id: TPL, code: "WB", label: "Wrong button", created_at: CREATED },
    { id: "cf-e2", template_id: TPL, code: "PAY", label: "Payment step repeated", created_at: CREATED },
  ],
  template_questions: questions,
  template_participant_fields: [],
  template_codes: codes,
  custom_instruments: [current, paying, earlier],
};

// ── people ────────────────────────────────────────────────────

type Level = NonNullable<Participant["tech_proficiency"]>;
const people: [name: string, age: number, gender: string, occupation: string, level: Level][] = [
  ["Ines Prado", 33, "female", "Teacher", "medium"],
  ["Duarte Melo", 49, "male", "Bus driver", "low"],
  ["Amara Diallo", 24, "female", "Student", "high"],
  ["Luc Moreau", 61, "male", "Retired clerk", "low"],
  ["Priya Nair", 37, "female", "Pharmacist", "medium"],
  ["Vasco Leal", 28, "male", "Waiter", "medium"],
];

export const confidenceParticipants: Participant[] = people.map(([name, age, gender, occupation, level], i) => ({
  id: `cf-p${i + 1}`,
  name,
  email: `${name.toLowerCase().replace(" ", ".")}@example.test`,
  age,
  gender,
  occupation,
  tech_proficiency: level,
  notes: null,
  user_id: OWNER.id,
  auth_user_id: null,
  is_anonymous: false,
  created_at: at(421 + i * 0.1),
}));

// ── sessions ──────────────────────────────────────────────────

type Outcome = [status: "success" | "partial", time: number, actions: number, seq: number];

const results = (session: string, outcomes: Outcome[], created: string): TaskResultWithRelations[] =>
  tasks.map((task, i) => {
    const [status, time, actions, seq] = outcomes[i];
    return {
      id: `${session}-r${i + 1}`,
      session_id: session,
      task_id: task.id,
      completion_status: status,
      time_seconds: time,
      action_count: actions,
      error_count: 0,
      hesitation_count: 0,
      seq_rating: seq,
      sort_order: i,
      notes: null,
      created_at: created,
      reset_at: null,
      template_tasks: task,
      error_logs: [],
      hesitation_logs: [],
      task_question_answers: [],
    };
  });

const answers = (
  session: string,
  questionnaire: CustomInstrument,
  scores: number[],
  created: string,
): InstrumentAnswer[] =>
  scores.map((score, n) => ({
    id: `${session}-cq${n}`,
    session_id: session,
    instrument: customKey(questionnaire.id),
    custom_instrument_id: questionnaire.id,
    custom_revision: questionnaire.revision,
    item_number: n + 1,
    score,
    created_at: created,
  }));

const session = (
  id: string,
  person: number,
  start: number,
  outcomes: Outcome[],
  sus: number[],
  own: [questionnaire: CustomInstrument, scores: number[]] | null,
  joinCode: string | null = null,
): TestSessionWithRelations => ({
  id,
  template_id: TPL,
  participant_id: confidenceParticipants[person].id,
  evaluator_name: EVALUATOR,
  status: "completed",
  started_at: at(start),
  completed_at: at(start + 0.4),
  notes: null,
  user_id: OWNER.id,
  org_id: null,
  join_code: joinCode,
  current_task_index: tasks.length - 1,
  task_order_strategy: "fixed",
  is_pilot: false,
  consent_accepted_at: at(start - 0.1),
  consent_method: "join_form",
  created_at: at(start - 0.2),
  templates: confidenceTemplate,
  participants: confidenceParticipants[person],
  task_results: results(id, outcomes, at(start)),
  interview_answers: questions.map((q, n) => ({
    id: `${id}-i${n + 1}`,
    session_id: id,
    question_id: q.id,
    answer_text: said[id][n],
    created_at: at(start + 0.3),
    template_questions: q,
  })),
  sus_answers: sus.map((score, n) => ({
    id: `${id}-sus${n}`,
    session_id: id,
    question_number: n + 1,
    score,
    created_at: at(start + 0.3),
  })),
  instrument_answers: own ? answers(id, own[0], own[1], at(start + 0.35)) : [],
});

/** What each person said at the end, in the order of the questions. */
const said: Record<string, [string, string]> = {
  "cf-s1": ["Finding where to pay. The button was under the map.", "Say what zone 2 is, and make the last screen load faster."],
  "cf-s2": ["I looked for the pay button for a while, it was not where I expected.", "Show a message after paying. I did not know if it had gone through."],
  "cf-s3": ["I did not know what 'validate' meant.", "A clear sign that the ticket is valid."],
  "cf-s4": ["Getting back to my ticket.", "Tell me that I have paid."],
  "cf-s5": ["Nothing, really.", "Nothing."],
  "cf-own": ["Choosing the ticket.", "Bigger letters."],
};

/** Items 2 and 4 are reversed, so 5, 1, 4, 2 scores 5, 5, 4, 4. */
export const confidenceSessions: TestSessionWithRelations[] = [
  session("cf-s1", 0, 432, [["success", 58.2, 6, 5], ["success", 24.6, 3, 6]],
    [4, 2, 4, 2, 4, 2, 3, 2, 4, 2], [earlier, [4, 2, 4, 3]]),
  session("cf-s2", 1, 456, [["success", 71.5, 8, 5], ["success", 19.3, 2, 7]],
    [4, 1, 5, 2, 4, 2, 4, 1, 4, 2], [current, [5, 1, 4, 2]]),
  session("cf-s3", 2, 480, [["success", 43.8, 5, 6], ["partial", 37.9, 5, 4]],
    [4, 2, 3, 2, 4, 3, 4, 2, 3, 2], [current, [4, 2, 3, 3]]),
  session("cf-s4", 3, 504, [["partial", 112.4, 13, 3], ["partial", 48.1, 6, 3]],
    [3, 3, 3, 3, 3, 2, 3, 4, 2, 3], [current, [3, 4, 4, 2]]),
  session("cf-s5", 4, 528, [["success", 49.7, 5, 7], ["success", 16.2, 2, 7]],
    [5, 1, 5, 1, 4, 2, 5, 1, 4, 1], [current, [5, 2, 5, 1]]),
];

/** Every task closed, SUS answered, and the two questionnaires still to ask. */
export const confidencePhoneSession = session(
  "cf-own", 5, 552, [["success", 62.0, 7, 5], ["success", 21.4, 3, 6]],
  [4, 2, 4, 2, 4, 2, 4, 2, 4, 2], null, "own00001",
);

/** What template_answer_counts() answers for this template. */
export const confidenceAnswerCounts = [
  { kind: "custom_instrument", ref_id: current.id, n: 4 },
  { kind: "custom_instrument", ref_id: earlier.id, n: 1 },
];
