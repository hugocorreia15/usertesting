import type { TemplateWithRelations, TestSessionWithRelations } from "@/types";
import { transitSessions, transitTemplate } from "../../../../scripts/help-screenshots/transit";
import { confidenceSessions, confidenceTemplate } from "../../../../scripts/help-screenshots/confidence";

/**
 * An invented study with something in every part of the two PDFs: the transit
 * ticket app of the help pictures, with the notes, answers, interview and
 * questionnaires that those pictures do not need.
 */
const interview = [
  "What would you change first in the app?",
  "Quando é que usaria esta aplicação em vez do cartão?",
  "Is there anything we did not ask you about?",
].map((question_text, i) => ({
  id: `iq${i}`, template_id: transitTemplate.id, question_text, sort_order: i, created_at: "2026-09-08T09:00:00Z",
})) as never as TemplateWithRelations["template_questions"];

export const fullTemplate: TemplateWithRelations = {
  ...transitTemplate,
  template_questions: interview,
  custom_instruments: confidenceTemplate.custom_instruments,
};

const REPLIES = [
  "The button to pay. It stood below the map and I took it for part of the map.",
  "Quando estou com pressa e não tenho o cartão à mão. Não confiaria nela numa viagem mais longa, porque a bateria acaba.",
  "No, but the word \u201cvalidate\u201d means two things: once it is paying and once it is showing the ticket.",
];
const OPEN = ["The month one", "Passe do mês", "A subscription, I suppose, because it renews by itself", "Monthly ticket", "Pass"];
const ERRORS = ["Pressed the map instead of the button", "Went back to the start and lost the ticket", "Leu \u201cválido\u201d como \u201cvalidado\u201d"];
const PAUSES = ["Looked for the price", "\u201cIs this the airport line?\u201d", "Hesitou entre dois botões"];
const at = "2026-09-13T10:00:00Z";

/** The session of the fixtures with everything a session can hold. */
function filled(session: TestSessionWithRelations, s: number): TestSessionWithRelations {
  const live = session.status !== "completed";
  const own = confidenceSessions[s % confidenceSessions.length];
  const scores = (instrument: string, values: number[]) =>
    values.map((score, n) => ({ id: `${session.id}-${instrument}${n}`, session_id: session.id, instrument, item_number: n + 1, score, created_at: at }));
  return {
    ...session,
    notes: s % 2 === 0 ? "Came straight from work. Used the phone with one hand for most of the session.\nAsked twice whether the ticket was already paid." : null,
    task_results: session.task_results.map((r) => ({
      ...r,
      error_logs: r.error_logs.map((e, n) => ({ ...e, description: ERRORS[(s + n) % ERRORS.length] })),
      hesitation_logs: r.hesitation_logs.map((h, n) => ({ ...h, note: n === 0 ? PAUSES[(s + r.sort_order) % PAUSES.length] : null })),
      task_question_answers: live
        ? r.task_question_answers
        : (r.template_tasks.task_questions ?? []).map((q, n) => ({
            id: `${r.id}-${q.id}`, task_result_id: r.id, question_id: q.id, media_url: null, created_at: at,
            answer_text: q.question_type === "open" ? OPEN[s % OPEN.length] : q.question_type === "number" ? String(3 + n * 4 + s) : null,
            selected_options: q.options ? [q.options[s % q.options.length]] : null,
            rating_value: q.question_type === "rating" ? 1 + ((s + 3) % 5) : null,
            number_value: q.question_type === "number" ? 3 + n * 4 + s : null,
            not_understood: false,
          })),
    })) as TestSessionWithRelations["task_results"],
    interview_answers: live
      ? []
      : (interview.slice(0, 1 + (s % 3)).map((q, n) => ({
          id: `${session.id}-i${n}`, session_id: session.id, question_id: q.id, answer_text: REPLIES[n], created_at: at,
        })) as never),
    instrument_answers: live
      ? []
      : ([
          ...scores("nasa_tlx", [45, 10, 55, 30, 50, 25].map((v) => v + s * 5)),
          ...scores("ueq_s", [5, 4, 6, 5, 4, 5, 3, 4]),
          ...(own.instrument_answers ?? []),
        ] as never),
    templates: { ...session.templates, custom_instruments: confidenceTemplate.custom_instruments } as never,
  };
}

/** Five finished sessions, one under way and a pilot, which the report leaves out. */
export const fullSessions: TestSessionWithRelations[] = [
  ...transitSessions.map(filled),
  { ...filled(transitSessions[1], 1), id: "tr-pilot", is_pilot: true },
];
