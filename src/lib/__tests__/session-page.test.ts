import { describe, expect, it } from "vitest";
import {
  describeAgreement,
  describeCorrections,
  describeNotes,
  errorText,
  ledgerRows,
  moderationResults,
  parseSessionSearch,
  primaryScores,
  questionnairesShown,
  sessionGlance,
  susShown,
  taskEvents,
} from "../session-page";
import type { RaterAgreement } from "@/lib/agreement";
import type { ModerationSummary } from "@/lib/moderation";
import type { ErrorLog, HesitationLog, TaskResultWithRelations } from "@/types";

/**
 * The rules behind the session page's order. The study is invented: a
 * thermostat app, run by Bruno Costa, with Carla Mendes co-rating and
 * taking notes.
 */

const AT = "2026-03-12T10:00:00.000Z";

function result(
  n: number,
  name: string,
  over: Partial<TaskResultWithRelations> & { practice?: boolean } = {},
): TaskResultWithRelations {
  const { practice = false, ...rest } = over;
  return {
    id: `tr-${n}`,
    session_id: "s1",
    task_id: `task-${n}`,
    completion_status: "success",
    time_seconds: 30,
    action_count: 4,
    error_count: 0,
    hesitation_count: 0,
    seq_rating: 6,
    sort_order: n,
    notes: null,
    created_at: AT,
    template_tasks: {
      id: `task-${n}`,
      template_id: "t-thermo",
      group_id: null,
      sort_order: n,
      name,
      description: null,
      optimal_time_seconds: 30,
      optimal_actions: 4,
      is_practice: practice,
      created_at: AT,
      from_problem_id: null,
      task_questions: [],
    },
    error_logs: [],
    hesitation_logs: [],
    task_question_answers: [],
    ...rest,
  };
}

function errorLog(over: Partial<ErrorLog> = {}): ErrorLog {
  return {
    id: "e1",
    task_result_id: "tr-2",
    error_type_id: null,
    timestamp_seconds: null,
    description: null,
    created_at: AT,
    template_error_types: null,
    ...over,
  };
}

function hesitationLog(over: Partial<HesitationLog> = {}): HesitationLog {
  return {
    id: "h1",
    task_result_id: "tr-2",
    timestamp_seconds: null,
    note: null,
    created_at: AT,
    ...over,
  };
}

const SUS_65 = [4, 2, 4, 2, 3, 3, 4, 2, 3, 3].map((score, i) => ({
  question_number: i + 1,
  score,
}));

describe("parseSessionSearch", () => {
  it("keeps a part of How the session was run it knows", () => {
    expect(parseSessionSearch({ show: "agreement" })).toStrictEqual({ show: "agreement" });
  });

  it("drops anything else", () => {
    expect(parseSessionSearch({ show: "nope" })).toStrictEqual({});
    expect(parseSessionSearch({})).toStrictEqual({});
  });
});

describe("sessionGlance", () => {
  it("adds up the measured tasks, leaving the practice task out", () => {
    const results = [
      result(0, "Open the app", { practice: true, error_count: 2 }),
      result(1, "Set the living room to 21 °C"),
      result(2, "Create a weekday heating schedule", {
        completion_status: "failure",
        error_count: 3,
        hesitation_count: 2,
      }),
      result(3, "Turn on away mode", { completion_status: "partial", error_count: 1 }),
    ];
    expect(sessionGlance(results, SUS_65)).toEqual({
      tasks: 3,
      succeeded: 1,
      partly: 1,
      errors: 4,
      hesitations: 2,
      sus: 65,
      susLabel: "OK",
    });
  });

  it("has nothing to say about a session of practice only", () => {
    expect(sessionGlance([result(0, "Open the app", { practice: true })], SUS_65)).toBeNull();
  });

  it("counts the table's errors, not the logged ones, after a hand edit", () => {
    // Edit Data changed the count to 3; only one error was logged live.
    const edited: TaskResultWithRelations = result(1, "Set the living room to 21 °C", {
      completion_status: "failure",
      error_count: 3,
      error_logs: [errorLog({ timestamp_seconds: 8 })],
    });
    const glance = sessionGlance([edited], []);
    expect(glance?.errors).toBe(3);
    expect(glance?.sus).toBeNull();
    expect(glance?.susLabel).toBeNull();
  });
});

describe("questionnairesShown and susShown", () => {
  it("shows Questionnaires when any questionnaire is given or answered", () => {
    expect(questionnairesShown({ instruments: ["nasa_tlx"], susAnswers: 0, instrumentAnswers: 0 })).toBe(true);
    expect(questionnairesShown({ instruments: [], susAnswers: 0, instrumentAnswers: 0 })).toBe(false);
    expect(questionnairesShown({ instruments: null, susAnswers: 10, instrumentAnswers: 0 })).toBe(true);
    expect(questionnairesShown({ instruments: [], susAnswers: 0, instrumentAnswers: 6 })).toBe(true);
  });

  it("shows Questionnaires for an own questionnaire in force, not for an archived one alone", () => {
    const none = { instruments: [], susAnswers: 0, instrumentAnswers: 0 };
    const active = { archived_at: null };
    const archived = { archived_at: AT };
    expect(questionnairesShown({ ...none, customInstruments: [archived, active] })).toBe(true);
    expect(questionnairesShown({ ...none, customInstruments: [archived] })).toBe(false);
    expect(questionnairesShown({ ...none, customInstruments: [archived], instrumentAnswers: 4 })).toBe(true);
    // Read before migration 072, or a template nobody may read any more.
    expect(questionnairesShown({ ...none, customInstruments: undefined })).toBe(false);
    expect(questionnairesShown({ ...none, customInstruments: null })).toBe(false);
    expect(questionnairesShown({ ...none, customInstruments: undefined, susAnswers: 10 })).toBe(true);
  });

  it("shows SUS only when it is given or answered", () => {
    expect(susShown({ instruments: ["nasa_tlx"], susAnswers: 0 })).toBe(false);
    expect(susShown({ instruments: ["sus"], susAnswers: 0 })).toBe(true);
    expect(susShown({ instruments: [], susAnswers: 10 })).toBe(true);
  });
});

describe("errorText", () => {
  it("names the kind pressed and the note, or says there was none", () => {
    expect(
      errorText(
        errorLog({
          template_error_types: { code: "E1", label: "Wrong control" },
          description: "Tapped the fan icon",
        }),
      ),
    ).toBe("E1: Wrong control. Tapped the fan icon");
    expect(errorText(errorLog())).toBe("No type recorded");
  });
});

describe("taskEvents", () => {
  it("puts a task's errors and hesitations in time order, untimed last", () => {
    const events = taskEvents({
      error_logs: [
        errorLog({ id: "e2" }),
        errorLog({
          id: "e1",
          timestamp_seconds: 40,
          error_type_id: "et-1",
          template_error_types: { code: "E1", label: "Wrong control" },
        }),
      ],
      hesitation_logs: [hesitationLog({ id: "h1", timestamp_seconds: 12, note: "Scrolled the schedule" })],
    });
    expect(events.map((e) => e.text)).toEqual([
      "Scrolled the schedule",
      "E1: Wrong control",
      "No type recorded",
    ]);
    expect(events.map((e) => e.t)).toEqual([12, 40, null]);
    expect(events.map((e) => e.kind)).toEqual(["hesitation", "error", "error"]);
    expect(events.map((e) => e.id)).toEqual(["h1", "e1", "e2"]);
  });

  it("says when a hesitation has no note", () => {
    const [event] = taskEvents({
      error_logs: [],
      hesitation_logs: [hesitationLog({ timestamp_seconds: 5 })],
    });
    expect(event.text).toBe("No note");
  });
});

describe("moderationResults", () => {
  it("gives each task result its task's name and practice flag", () => {
    const rows = moderationResults([
      result(0, "Open the app", { practice: true }),
      result(3, "Turn on away mode", { completion_status: "partial", error_count: 1 }),
    ]);
    expect(rows).toEqual([
      {
        task_id: "task-0",
        task_name: "Open the app",
        is_practice: true,
        completion_status: "success",
        action_count: 4,
        error_count: 0,
        hesitation_count: 0,
      },
      {
        task_id: "task-3",
        task_name: "Turn on away mode",
        is_practice: false,
        completion_status: "partial",
        action_count: 4,
        error_count: 1,
        hesitation_count: 0,
      },
    ]);
  });
});

describe("primaryScores", () => {
  it("gives the primary evaluator's scores of the measured tasks", () => {
    const scores = primaryScores([
      result(0, "Open the app", { practice: true }),
      result(2, "Create a weekday heating schedule", {
        completion_status: "failure",
        action_count: 12,
        error_count: 3,
        hesitation_count: 2,
        seq_rating: 2,
      }),
    ]);
    expect(scores).toEqual([
      {
        task_id: "task-2",
        completion_status: "failure",
        action_count: 12,
        error_count: 3,
        hesitation_count: 2,
        seq_rating: 2,
      },
    ]);
  });
});

function summary(over: Partial<Omit<ModerationSummary, "undos">> & {
  undone?: { error?: number; hesitation?: number; action?: number };
} = {}): ModerationSummary {
  const { undone = {}, ...rest } = over;
  const error = undone.error ?? 0;
  const hesitation = undone.hesitation ?? 0;
  const action = undone.action ?? 0;
  return {
    recorded: true,
    undos: { action, error, hesitation, total: action + error + hesitation },
    stepBacks: 0,
    timerResets: 0,
    resets: [],
    skipped: [],
    silentSuccesses: [],
    ...rest,
  };
}

const reset = (taskName = "Turn on away mode") => ({ taskId: "task-3", taskName, timerSeconds: 30 });

describe("describeCorrections", () => {
  it("never calls a session nobody recorded clean", () => {
    expect(describeCorrections(summary({ recorded: false }))).toEqual({
      text: "Not recorded for this session",
      warn: false,
    });
  });

  it("still warns of a success with nothing counted in a session nobody recorded", () => {
    expect(
      describeCorrections(summary({ recorded: false, silentSuccesses: ["Set the living room to 21 °C"] })),
    ).toEqual({
      text: "Not recorded for this session, 1 success with nothing counted",
      warn: true,
    });
  });

  it("still warns of a reset in a session nobody recorded", () => {
    expect(describeCorrections(summary({ recorded: false, resets: [reset()] }))).toEqual({
      text: "Not recorded for this session, 1 task reset",
      warn: true,
    });
  });

  it("still names skipped tasks in a session nobody recorded, without warning", () => {
    expect(
      describeCorrections(
        summary({ recorded: false, skipped: ["Turn on away mode", "Lower the hallway to 18 °C"] }),
      ),
    ).toEqual({
      text: "Not recorded for this session, 2 tasks skipped",
      warn: false,
    });
  });

  it("lists only what a session nobody recorded still knows, in the usual order", () => {
    // Undos, step backs and timer resets need logging; they are left out.
    expect(
      describeCorrections(
        summary({
          recorded: false,
          resets: [reset()],
          undone: { error: 1 },
          stepBacks: 2,
          timerResets: 1,
          skipped: ["Turn on away mode", "Lower the hallway to 18 °C"],
          silentSuccesses: ["Set the living room to 21 °C"],
        }),
      ),
    ).toEqual({
      text: "Not recorded for this session, 1 task reset, 2 tasks skipped, 1 success with nothing counted",
      warn: true,
    });
  });

  it("says so when a recorded session needed no correction", () => {
    expect(describeCorrections(summary())).toEqual({
      text: "None: nothing undone, reset or revisited",
      warn: false,
    });
  });

  it("warns of a reset", () => {
    expect(describeCorrections(summary({ resets: [reset()], undone: { error: 1 } }))).toEqual({
      text: "1 task reset, 1 logged error undone",
      warn: true,
    });
  });

  it("does not warn of undos and timer resets", () => {
    expect(describeCorrections(summary({ undone: { hesitation: 2 }, timerResets: 1 }))).toEqual({
      text: "2 logged hesitations undone, timer reset once",
      warn: false,
    });
  });

  it("warns of a success with nothing counted", () => {
    expect(describeCorrections(summary({ silentSuccesses: ["Set the living room to 21 °C"] }))).toEqual({
      text: "1 success with nothing counted",
      warn: true,
    });
  });

  it("names a skipped task without warning", () => {
    expect(describeCorrections(summary({ skipped: ["Turn on away mode"] }))).toEqual({
      text: "1 task skipped",
      warn: false,
    });
  });

  it("starts with a capital when the first part is not a number", () => {
    expect(describeCorrections(summary({ stepBacks: 1 })).text).toBe("Went back a task once");
  });

  it("lists every part in a fixed order", () => {
    expect(
      describeCorrections(
        summary({
          resets: [reset(), reset("Create a weekday heating schedule")],
          undone: { error: 2, hesitation: 1, action: 1 },
          stepBacks: 3,
          timerResets: 2,
          skipped: ["Turn on away mode", "Lower the hallway to 18 °C"],
          silentSuccesses: ["Set the living room to 21 °C", "Check the humidity"],
        }),
      ),
    ).toEqual({
      text:
        "2 task resets, 2 logged errors undone, 1 logged hesitation undone, 1 action count undone, " +
        "went back a task 3 times, timer reset 2 times, 2 tasks skipped, 2 successes with nothing counted",
      warn: true,
    });
  });
});

const CARLA = "carla@example.edu";

const note = (author_id: string, author_email: string | null = CARLA) => ({ author_id, author_email });

describe("describeNotes", () => {
  it("names the one person who wrote them", () => {
    expect(describeNotes([note("u-carla"), note("u-carla"), note("u-carla")])).toBe(
      "3 notes by carla@example.edu",
    );
    expect(describeNotes([note("u-carla")])).toBe("1 note by carla@example.edu");
  });

  it("counts the people when there are more than one", () => {
    expect(
      describeNotes([
        note("u-carla"),
        note("u-carla"),
        note("u-dina", "dina@example.edu"),
        note("u-carla"),
      ]),
    ).toBe("4 notes by 2 people");
  });

  it("shortens the author's id when there is no email, as the notes list does", () => {
    expect(describeNotes([note("7f3c9a1e-5b2d-4c8e-9a10-2b3c4d5e6f70", null)])).toBe(
      "1 note by 7f3c9a1e…",
    );
  });

  it("says there are none", () => {
    expect(describeNotes([])).toBe("No notes");
  });
});

function agreement(over: {
  raterId?: string;
  raterEmail?: string | null;
  kappa: number | null;
  label: string;
}): RaterAgreement {
  const numeric = { n: 3, exact: 1, meanAbsDiff: 0, pearson: null };
  return {
    raterId: over.raterId ?? "u-carla",
    raterEmail: over.raterEmail === undefined ? CARLA : over.raterEmail,
    completion: { n: 3, observed: 0.67, kappa: over.kappa, label: over.label },
    actions: numeric,
    errors: numeric,
    hesitations: numeric,
    seq: numeric,
  };
}

describe("describeAgreement", () => {
  it("gives the first co-rater's kappa and its band", () => {
    expect(describeAgreement([agreement({ kappa: 0.62, label: "substantial" })])).toBe(
      "carla@example.edu: kappa 0.62, substantial",
    );
  });

  it("gives the reason when there is no kappa", () => {
    expect(describeAgreement([agreement({ kappa: null, label: "no shared items" })])).toBe(
      "carla@example.edu: no shared items",
    );
  });

  it("counts the other co-raters", () => {
    expect(
      describeAgreement([
        agreement({ kappa: 0.62, label: "substantial" }),
        agreement({ raterId: "u-dina", raterEmail: "dina@example.edu", kappa: 0.3, label: "fair" }),
      ]),
    ).toBe("carla@example.edu: kappa 0.62, substantial and 1 more");
  });

  it("shortens the co-rater's id when there is no email, as the details do", () => {
    expect(
      describeAgreement([
        agreement({ raterId: "7f3c9a1e-5b2d-4c8e-9a10-2b3c4d5e6f70", raterEmail: null, kappa: 0.62, label: "substantial" }),
      ]),
    ).toBe("7f3c9a1e…: kappa 0.62, substantial");
  });

  it("says there is none", () => {
    expect(describeAgreement([])).toBe("No co-ratings");
  });
});

describe("ledgerRows", () => {
  const none = {
    completed: false,
    corrections: null,
    notes: [],
    agreements: [],
    autoEvents: null,
  };

  it("shows only the notes of a session still running", () => {
    const rows = ledgerRows({ ...none, notes: [note("u-carla"), note("u-carla")] });
    expect(rows.map((r) => r.key)).toEqual(["notes"]);
    expect(rows[0]).toEqual({
      key: "notes",
      label: "Observer notes",
      summary: "2 notes by carla@example.edu",
      warn: false,
      open: false,
    });
  });

  it("puts Corrections first and opens it by itself after a reset", () => {
    const rows = ledgerRows({
      completed: true,
      corrections: summary({ resets: [reset()] }),
      notes: [note("u-carla")],
      agreements: [agreement({ kappa: 0.62, label: "substantial" })],
      autoEvents: { total: 143, manual: 41 },
    });
    expect(rows).toEqual([
      { key: "corrections", label: "Corrections", summary: "1 task reset", warn: true, open: true },
      { key: "notes", label: "Observer notes", summary: "1 note by carla@example.edu", warn: false, open: false },
      {
        key: "agreement",
        label: "Agreement",
        summary: "carla@example.edu: kappa 0.62, substantial",
        warn: false,
        open: false,
      },
      {
        key: "auto-events",
        label: "Auto-captured events",
        summary: "143 events captured, 41 actions counted by hand",
        warn: false,
        open: false,
      },
    ]);
  });

  it("opens only the row the address names", () => {
    const rows = ledgerRows({
      completed: true,
      corrections: summary(),
      notes: [note("u-carla")],
      agreements: [agreement({ kappa: 0.62, label: "substantial" })],
      autoEvents: null,
      show: "agreement",
    });
    expect(rows.map((r) => [r.key, r.open])).toEqual([
      ["corrections", false],
      ["notes", false],
      ["agreement", true],
    ]);
  });

  it("keeps a warning open when the address names another row", () => {
    const rows = ledgerRows({
      completed: true,
      corrections: summary({ resets: [reset()] }),
      notes: [],
      agreements: [agreement({ kappa: 0.62, label: "substantial" })],
      autoEvents: null,
      show: "agreement",
    });
    expect(rows.map((r) => [r.key, r.open])).toEqual([
      ["corrections", true],
      ["agreement", true],
    ]);
  });

  it("has no Corrections before the session is completed", () => {
    expect(ledgerRows({ ...none, corrections: summary({ resets: [reset()] }) })).toEqual([]);
  });

  it("has nothing to show when nothing was noted, co-rated or captured", () => {
    expect(ledgerRows(none)).toEqual([]);
    expect(ledgerRows({ ...none, autoEvents: { total: 0, manual: 12 } })).toEqual([]);
  });

  it("writes one event and one action in the singular", () => {
    const [row] = ledgerRows({ ...none, autoEvents: { total: 1, manual: 1 } });
    expect(row.summary).toBe("1 event captured, 1 action counted by hand");
  });
});
