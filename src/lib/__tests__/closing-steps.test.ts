import { describe, expect, it } from "vitest";
import { closingStepsComplete, participantStep } from "../participant-live";
import type { CustomInstrument } from "@/types/database";

/**
 * The evaluator stops waiting when closingStepsComplete says so, and the
 * participant is thanked when participantStep reaches "thank-you". These used
 * to be two separate rules, and on a template without SUS they disagreed: the
 * participant was thanked while the evaluator waited forever.
 */
const base = {
  hasPendingTask: false,
  instruments: [] as string[],
  interviewQuestions: [] as { id: string }[],
  interviewAnswers: [] as { question_id: string; answer_text: string | null }[],
  susAnswerCount: 0,
  instrumentAnswers: [] as { instrument: string; item_number: number; score: number }[],
};

describe("closingStepsComplete", () => {
  it("is done at once on a template with no closing steps at all", () => {
    // The reported case: no SUS, no interview, no instruments. The evaluator
    // used to wait here for ten SUS answers that could never arrive.
    expect(closingStepsComplete(base)).toBe(true);
  });

  it("does not wait for SUS when the template does not administer it", () => {
    expect(closingStepsComplete({ ...base, instruments: ["nasa_tlx"],
      instrumentAnswers: Array.from({ length: 6 }, (_, i) => ({ instrument: "nasa_tlx", item_number: i + 1, score: 50 })),
    })).toBe(true);
  });

  it("waits for SUS when the template does administer it", () => {
    expect(closingStepsComplete({ ...base, instruments: ["sus"] })).toBe(false);
    expect(closingStepsComplete({ ...base, instruments: ["sus"], susAnswerCount: 10 })).toBe(true);
  });

  it("waits for all ten SUS answers, as the evaluator can type some of them", () => {
    for (const susAnswerCount of [1, 9])
      expect(closingStepsComplete({ ...base, instruments: ["sus"], susAnswerCount })).toBe(false);
  });

  it("waits for the interview, which the evaluator used to ignore", () => {
    const withInterview = {
      ...base,
      interviewQuestions: [{ id: "q1" }, { id: "q2" }],
    };
    expect(closingStepsComplete(withInterview)).toBe(false);

    expect(closingStepsComplete({
      ...withInterview,
      interviewAnswers: [{ question_id: "q1", answer_text: "yes" }],
    })).toBe(false);

    expect(closingStepsComplete({
      ...withInterview,
      interviewAnswers: [
        { question_id: "q1", answer_text: "yes" },
        { question_id: "q2", answer_text: "no" },
      ],
    })).toBe(true);
  });

  it("treats an empty interview answer as not yet given", () => {
    // Skeleton rows exist before the participant writes anything.
    expect(closingStepsComplete({
      ...base,
      interviewQuestions: [{ id: "q1" }],
      interviewAnswers: [{ question_id: "q1", answer_text: "" }],
    })).toBe(false);
  });

  it("waits for an instrument that is only partly answered", () => {
    expect(closingStepsComplete({
      ...base,
      instruments: ["ueq_s"],
      instrumentAnswers: [{ instrument: "ueq_s", item_number: 1, score: 3 }],
    })).toBe(false);
  });
});

describe("the evaluator's own questionnaires", () => {
  const own = (id: string, over: Partial<CustomInstrument> = {}): CustomInstrument => ({
    id,
    template_id: "t",
    name: "Ticket app",
    instructions: null,
    source: null,
    language: "en",
    scale_min: 1,
    scale_max: 5,
    low_anchor: "Strongly disagree",
    high_anchor: "Strongly agree",
    scoring: "mean",
    items: [1, 2].map((number) => ({
      number,
      text: "Buying a ticket was quick.",
      reversed: false,
      subscale: null,
      low_anchor: null,
      high_anchor: null,
    })),
    sort_order: 0,
    revision: 1,
    archived_at: null,
    superseded_by: null,
    created_at: "2026-12-01T00:00:00Z",
    ...over,
  });
  const rows = (instrument: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({ instrument, item_number: i + 1, score: 4 }));
  const archived = { archived_at: "2026-12-02T00:00:00Z" };

  it("waits for a questionnaire the evaluator wrote", () => {
    expect(closingStepsComplete({ ...base, customInstruments: [own("a")] })).toBe(false);
  });

  it("releases once every item of it is answered", () => {
    const s = { ...base, customInstruments: [own("a")] };
    expect(closingStepsComplete({ ...s, instrumentAnswers: rows("custom:a", 1) })).toBe(false);
    expect(closingStepsComplete({ ...s, instrumentAnswers: rows("custom:a", 2) })).toBe(true);
  });

  it("does not wait for an archived questionnaire", () => {
    expect(closingStepsComplete({ ...base, customInstruments: [own("a")] })).toBe(false);
    expect(closingStepsComplete({ ...base, customInstruments: [own("a", archived)] })).toBe(true);
  });

  it("does not wait for a new version of one the session answered", () => {
    const s = {
      ...base,
      customInstruments: [own("v1", { ...archived, superseded_by: "v2" }), own("v2")],
    };
    expect(closingStepsComplete(s)).toBe(false);
    expect(closingStepsComplete({ ...s, instrumentAnswers: rows("custom:v1", 2) })).toBe(true);
  });

  it("waits for the own questionnaire while UEQ-S is answered", () => {
    expect(
      closingStepsComplete({
        ...base,
        instruments: ["ueq_s"],
        customInstruments: [own("a")],
        instrumentAnswers: rows("ueq_s", 8),
      }),
    ).toBe(false);
  });
});

describe("the last task's questions", () => {
  it("keeps the evaluator waiting while the participant still owes them", () => {
    // The reported case: no SUS, and the cockpit marks the session completed
    // straight after the last SEQ rating. Without this the evaluator left for
    // the session page while the participant was still being asked the last
    // task's questions.
    expect(closingStepsComplete({ ...base, hasPendingTask: true })).toBe(false);
  });

  it("releases the evaluator once they are answered", () => {
    expect(closingStepsComplete({ ...base, hasPendingTask: false })).toBe(true);
  });
});

describe("the evaluator and the participant agree", () => {
  // Every combination of the closing steps, judged both ways.
  const cases = [];
  for (const pending of [false, true])
    for (const sus of [false, true])
      for (const susDone of [false, true])
        for (const interview of [false, true])
          for (const interviewDone of [false, true])
            cases.push({ pending, sus, susDone, interview, interviewDone });

  it.each(cases)("%o", ({ pending, sus, susDone, interview, interviewDone }) => {
    const evaluatorDone = closingStepsComplete({
      ...base,
      hasPendingTask: pending,
      instruments: sus ? ["sus"] : [],
      susAnswerCount: susDone ? 10 : 0,
      interviewQuestions: interview ? [{ id: "q" }] : [],
      interviewAnswers: interview && interviewDone ? [{ question_id: "q", answer_text: "x" }] : [],
    });

    const participantThanked =
      participantStep({
        hasPendingTask: pending,
        sessionCompleted: true,
        hasInterviewQuestions: interview,
        interviewAnswered: interview && interviewDone,
        susEnabled: sus,
        susAnswered: susDone,
        hasNextInstrument: false,
      }) === "thank-you";

    expect(evaluatorDone).toBe(participantThanked);
  });
});
