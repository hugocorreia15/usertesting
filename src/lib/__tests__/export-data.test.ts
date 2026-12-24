import { describe, it, expect } from "vitest";
import { csvEscape, toCsv, toPortugueseExcelCsv, buildExportTables } from "../export-data";
import { calculateSusScore } from "../sus";
import type {
  TemplateWithRelations,
  SessionReviewMessage,
  TestSessionWithRelations,
} from "@/types";

describe("csvEscape", () => {
  it("passes plain values through", () => {
    expect(csvEscape("hello")).toBe("hello");
    expect(csvEscape(42)).toBe("42");
  });
  it("renders null/undefined as empty", () => {
    expect(csvEscape(null)).toBe("");
  });
  it("quotes commas, quotes and newlines", () => {
    expect(csvEscape("a,b")).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape("line1\nline2")).toBe('"line1\nline2"');
  });
});

describe("toCsv", () => {
  it("emits header + rows with trailing newline", () => {
    const csv = toCsv({
      headers: ["a", "b"],
      rows: [
        ["x", 1],
        ["y,z", null],
      ],
    });
    expect(csv).toBe('a,b\nx,1\n"y,z",\n');
  });
});

describe("toPortugueseExcelCsv", () => {
  it("separates with semicolons and writes numbers with a decimal comma", () => {
    expect(
      toPortugueseExcelCsv({ headers: ["a", "b", "c", "d"], rows: [[45.2, -0.25, 12, null]] }),
    ).toBe("a;b;c;d\n45,2;-0,25;12;\n");
  });

  it("leaves the digits inside text as they are", () => {
    expect(toPortugueseExcelCsv({ headers: ["task", "code"], rows: [["v1.5", "1.5"]] })).toBe(
      "task;code\nv1.5;1.5\n",
    );
  });

  it.each(["=1+1", "+351", "-3 pages", "@SUM(A1)", "\t=1", "\n=1", "\r\n@x"])(
    "writes %j so that Excel reads it as text, not as a formula",
    (text) => {
      const [, line] = toPortugueseExcelCsv({ headers: ["a"], rows: [[text]] }).split(/\n(.*)/s);
      expect(line.replace(/^"/, "").startsWith(`'${text}`)).toBe(true);
    },
  );

  it("guards the text before it quotes it", () => {
    expect(toPortugueseExcelCsv({ headers: ["a"], rows: [['=HYPERLINK("x";"y")']] })).toBe(
      'a\n"\'=HYPERLINK(""x"";""y"")"\n',
    );
  });

  it("leaves negative numbers, and signs further into a text, as they are", () => {
    expect(
      toPortugueseExcelCsv({ headers: ["a", "b", "c"], rows: [[-3, -0.5, "Pay - then go = done"]] }),
    ).toBe("a;b;c\n-3;-0,5;Pay - then go = done\n");
  });

  it("words the UEQ-S range so that it needs no apostrophe", () => {
    expect(toPortugueseExcelCsv({ headers: ["unit"], rows: [["-3 to +3"]] })).toBe(
      "unit\nfrom -3 to +3\n",
    );
    expect(toCsv({ headers: ["unit"], rows: [["-3 to +3"]] })).toBe("unit\n-3 to +3\n");
  });

  it("changes nothing in the comma file", () => {
    expect(toCsv({ headers: ["a"], rows: [["=1+1"], ["@x"]] })).toBe("a\n=1+1\n@x\n");
  });

  it("quotes for the semicolon, quotes and line breaks, not for commas", () => {
    expect(
      toPortugueseExcelCsv({
        headers: ["a;b", "c", "d", "e"],
        rows: [["x; y", 'say "hi"', "one\ntwo", "yes, no"]],
      }),
    ).toBe('"a;b";c;d;e\n"x; y";"say ""hi""";"one\ntwo";yes, no\n');
  });
});

// ── acceptance: SUS recomputed from the export matches the app ──

const SUS_VECTOR = [5, 2, 4, 1, 4, 2, 4, 1, 4, 2]; // scores 82.5

function fakeTemplate(): TemplateWithRelations {
  return {
    id: "t1",
    name: "Demo Template",
    require_inspection: false,
    description: null,
    user_id: "u1",
    org_id: null,
    org_group_id: null,
    repo_url: null,
    is_public: false,
    review_mode: "off" as const,
    review_status: "draft" as const,
    review_note: null,
    review_submitted_at: null,
    reviewed_at: null,
    reviewed_by: null,
    approval_invalidated_at: null,
    consent_text: null,
    created_at: "",
    updated_at: "",
    task_groups: [],
    template_tasks: [],
    template_error_types: [
      { id: "et1", template_id: "t1", code: "E1", label: "Nav", created_at: "" },
    ],
    template_questions: [
      {
        id: "iq1",
        template_id: "t1",
        sort_order: 0,
        question_text: "Overall thoughts?",
        created_at: "",
      },
    ],
    template_participant_fields: [],
    instruments: [],
    template_codes: [
      {
        id: "c1",
        template_id: "t1",
        code: "confusion",
        description: null,
        color: "#f97316",
        sort_order: 0,
        created_at: "",
        answer_codes: [
          {
            id: "ac1",
            code_id: "c1",
            task_question_answer_id: "a1",
            interview_answer_id: null,
            suggested_by: null,
            created_at: "",
          },
          {
            id: "ac2",
            code_id: "c1",
            task_question_answer_id: null,
            interview_answer_id: "ia1",
            suggested_by: "some-model:8b",
            created_at: "",
          },
        ],
      },
    ],
  };
}

function fakeSession(): TestSessionWithRelations {
  return {
    id: "s1",
    template_id: "t1",
    participant_id: "p1",
    evaluator_name: "Eva",
    status: "completed",
    started_at: null,
    completed_at: null,
    notes: null,
    user_id: "u1",
    org_id: null,
    join_code: null,
    current_task_index: 0,
    task_order_strategy: "fixed",
    is_pilot: false,
    consent_accepted_at: null,
    consent_method: null,
    created_at: "",
    templates: fakeTemplate(),
    participants: {
      id: "p1",
      name: "Ana, the \"tester\"",
      email: null,
      age: null,
      gender: null,
      occupation: null,
      tech_proficiency: null,
      notes: null,
      user_id: "u1",
      auth_user_id: null,
      is_anonymous: false,
      created_at: "",
    },
    task_results: [
      {
        id: "tr1",
        session_id: "s1",
        task_id: "task1",
        completion_status: "success",
        time_seconds: 30.5,
        action_count: 4,
        error_count: 1,
        hesitation_count: 1,
        seq_rating: 6,
        sort_order: 0,
        notes: null,
        created_at: "",
        template_tasks: {
          id: "task1",
          template_id: "t1",
          from_problem_id: null,
          group_id: null,
          sort_order: 0,
          name: "Find the thing",
          description: null,
          optimal_time_seconds: 20,
          optimal_actions: 3,
          is_practice: false,
          created_at: "",
          task_questions: [
            {
              id: "q1",
              task_id: "task1",
              sort_order: 0,
              question_text: "How was it?",
              question_type: "open",
              options: null,
              rating_min: null,
              rating_max: null,
              created_at: "",
            },
          ],
        },
        error_logs: [
          {
            id: "e1",
            task_result_id: "tr1",
            error_type_id: "et1",
            timestamp_seconds: 12.3,
            description: null,
            created_at: "",
          },
        ],
        hesitation_logs: [
          {
            id: "h1",
            task_result_id: "tr1",
            timestamp_seconds: 5,
            note: "paused, looked around",
            created_at: "",
          },
        ],
        task_question_answers: [
          {
            id: "a1",
            task_result_id: "tr1",
            question_id: "q1",
            answer_text: "fine",
            selected_options: null,
            rating_value: null,
            media_url: null,
            created_at: "",
          },
        ],
      },
    ],
    interview_answers: [
      {
        id: "ia1",
        session_id: "s1",
        question_id: "iq1",
        answer_text: "Loved it",
        created_at: "",
      },
    ],
    instrument_answers: [],
    sus_answers: SUS_VECTOR.map((score, i) => ({
      id: `sus${i}`,
      session_id: "s1",
      question_number: i + 1,
      score,
      created_at: "",
    })),
  };
}

describe("buildExportTables", () => {
  const tables = buildExportTables(fakeTemplate(), [fakeSession()]);

  it("recomputing SUS from the exported rows matches the app", () => {
    const idx = {
      session: tables.sus_answers.headers.indexOf("session_id"),
      q: tables.sus_answers.headers.indexOf("question_number"),
      score: tables.sus_answers.headers.indexOf("score"),
    };
    const answers = tables.sus_answers.rows
      .filter((r) => r[idx.session] === "s1")
      .map((r) => ({
        question_number: Number(r[idx.q]),
        score: Number(r[idx.score]),
      }));
    const recomputed = calculateSusScore(answers);
    expect(recomputed).toBe(82.5);
    // and equals the convenience column on the sessions table
    const susCol = tables.sessions.headers.indexOf("sus_score");
    expect(tables.sessions.rows[0][susCol]).toBe(recomputed);
  });

  it("flattens every event and answer with resolved names", () => {
    expect(tables.task_results.rows).toHaveLength(1);
    expect(tables.error_logs.rows[0]).toContain("E1");
    expect(tables.error_logs.rows[0]).toContain("Find the thing");
    expect(tables.hesitation_logs.rows[0]).toContain("paused, looked around");
    expect(tables.task_question_answers.rows[0]).toContain("How was it?");
    expect(tables.interview_answers.rows[0]).toContain("Overall thoughts?");
  });

  it("exports the practice flag on task result rows", () => {
    const idx = tables.task_results.headers.indexOf("is_practice");
    expect(idx).toBeGreaterThan(-1);
    expect(tables.task_results.rows[0][idx]).toBe("false");
  });

  it("exports qualitative code tags with resolved answers", () => {
    const t = tables.answer_codes;
    expect(t).toBeDefined();
    expect(t.rows).toHaveLength(2);
    const col = (name: string) => t.headers.indexOf(name);

    const taskRow = t.rows.find((r) => r[col("source")] === "task")!;
    expect(taskRow[col("session_id")]).toBe("s1");
    expect(taskRow[col("code")]).toBe("confusion");
    expect(taskRow[col("task_name")]).toBe("Find the thing");
    expect(taskRow[col("question_text")]).toBe("How was it?");
    expect(taskRow[col("answer_text")]).toBe("fine");
    expect(t.headers[t.headers.length - 1]).toBe("suggested_by");
    expect(taskRow[col("suggested_by")]).toBeNull();

    const interviewRow = t.rows.find((r) => r[col("source")] === "interview")!;
    expect(interviewRow[col("session_id")]).toBe("s1");
    expect(interviewRow[col("task_name")]).toBeNull();
    expect(interviewRow[col("question_text")]).toBe("Overall thoughts?");
    expect(interviewRow[col("answer_text")]).toBe("Loved it");
    expect(interviewRow[col("suggested_by")]).toBe("some-model:8b");
  });

  it("survives a CSV round of the participant name with quotes and commas", () => {
    const csv = toCsv(tables.sessions);
    expect(csv).toContain('"Ana, the ""tester"""');
  });

  it("exports auto events only for the exported sessions", () => {
    const autoEvent = (
      id: string,
      sessionId: string,
      eventType: "click" | "keydown" | "navigation",
      occurredAt: string,
    ) => ({
      id,
      session_id: sessionId,
      event_type: eventType,
      occurred_at: occurredAt,
      path: null,
      detail: null,
      created_at: "",
    });
    const withEvents = buildExportTables(fakeTemplate(), [fakeSession()], { autoEvents: [
      autoEvent("ae1", "s1", "click", "2026-07-14T10:00:05Z"),
      autoEvent("ae2", "s1", "navigation", "2026-07-14T10:01:00Z"),
      autoEvent("ae3", "s-other", "keydown", "2026-07-14T10:02:00Z"),
    ] });
    const t = withEvents.auto_events;
    expect(t.headers).toEqual([
      "session_id",
      "event_type",
      "occurred_at",
      "path",
      "detail",
    ]);
    expect(t.rows).toHaveLength(2);
    const col = (name: string) => t.headers.indexOf(name);
    expect(t.rows[0][col("event_type")]).toBe("click");
    expect(t.rows[0][col("occurred_at")]).toBe("2026-07-14T10:00:05Z");
    expect(t.rows[1][col("event_type")]).toBe("navigation");
    expect(t.rows[1][col("occurred_at")]).toBe("2026-07-14T10:01:00Z");

    // omitting the third argument still yields the (empty) table
    expect(tables.auto_events).toBeDefined();
    expect(tables.auto_events.rows).toHaveLength(0);
  });

  it("exports submitted reflections only, never a draft", () => {
    const reflection = (
      id: string,
      sessionId: string,
      submittedAt: string | null,
    ) => ({
      id,
      session_id: sessionId,
      user_id: `u-${id}`,
      surprised: `surprised ${id}`,
      protocol_change: `change ${id}`,
      may_have_led: `led ${id}`,
      submitted_at: submittedAt,
      created_at: "",
      updated_at: "",
    });
    const t = buildExportTables(fakeTemplate(), [fakeSession()], { reflections: [
      reflection("r1", "s1", "2026-09-14T10:00:00Z"),
      reflection("r2", "s1", null),
      reflection("r3", "s-other", "2026-09-14T11:00:00Z"),
    ] }).reflections;

    expect(t.headers).toEqual([
      "session_id",
      "user_id",
      "surprised",
      "protocol_change",
      "may_have_led",
      "submitted_at",
    ]);
    // r2 is a draft; r3 belongs to a session outside this export.
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0][t.headers.indexOf("may_have_led")]).toBe("led r1");
  });

  it("exports review history in order, snapshots as JSON, other templates left out", () => {
    const event = (seq: number, event: string, over: Record<string, unknown> = {}) => ({
      id: `ev${seq}`,
      seq,
      template_id: "t1",
      event,
      review_mode: "required",
      actor_id: "u1",
      note: null,
      protocol_snapshot: null,
      backfilled: false,
      created_at: `2026-09-14T10:0${seq}:00Z`,
      ...over,
    });
    const t = buildExportTables(fakeTemplate(), [fakeSession()], {
      reviewEvents: [
        event(3, "approved", { note: "Good to recruit" }),
        event(1, "submitted", { protocol_snapshot: { tasks: [{ name: "Original" }] } }),
        event(2, "changes_requested", { note: "Rewrite task 1" }),
        event(9, "approved", { template_id: "other" }),
      ] as never,
    }).review_events;

    expect(t.rows.map((r) => r[t.headers.indexOf("event")])).toEqual([
      "submitted",
      "changes_requested",
      "approved",
    ]);
    expect(t.rows[1][t.headers.indexOf("note")]).toBe("Rewrite task 1");
    expect(JSON.parse(t.rows[0][t.headers.indexOf("protocol_snapshot")] as string)).toEqual({
      tasks: [{ name: "Original" }],
    });
    expect(t.rows[2][t.headers.indexOf("protocol_snapshot")]).toBeNull();
  });

  it("exports inspections with their evaluators, findings and problems", () => {
    const tables = buildExportTables(fakeTemplate(), [fakeSession()], {
      inspections: [
        { id: "i1", template_id: "t1", heuristic_set_id: null, subject_kind: "own", subject_name: "Prototype", subject_url: null, status: "closed", created_by: null, created_at: "c", collection_closed_at: "x", closed_at: "y" },
        { id: "i9", template_id: "other", heuristic_set_id: null, subject_kind: "own", subject_name: "Elsewhere", subject_url: null, status: "closed", created_by: null, created_at: "c", collection_closed_at: null, closed_at: null },
      ],
      inspectionEvaluators: [
        { id: "e1", inspection_id: "i1", user_id: "u1", submitted_at: "s", created_at: "c" },
        { id: "e9", inspection_id: "i9", user_id: "u9", submitted_at: "s", created_at: "c" },
      ],
      inspectionFindings: [
        { id: "f1", inspection_id: "i1", evaluator_id: "e1", heuristic_id: "h1", location: "Home", description: "No feedback", severity: 3, evidence_path: null, problem_id: "p1", created_at: "c" },
      ],
      inspectionProblems: [
        { id: "p1", inspection_id: "i1", title: "No feedback on save", notes: null, heuristic_id: "h1", agreed_severity: 3, sort_order: 0, test_outcome: "confirmed", outcome_note: null, assisted: false, created_at: "c" },
      ],
    });
    expect(tables.inspections.rows).toHaveLength(1);
    expect(tables.inspection_evaluators.rows).toHaveLength(1);
    expect(tables.inspection_findings.rows[0]).toContain("No feedback");
    expect(tables.inspection_problems.rows[0]).toContain("No feedback on save");
  });

  it("exports the issue link of each problem", () => {
    const url = "https://github.com/acme/ticket-app/issues/12";
    const predicted = { inspection_id: "i1", title: "No feedback on save", notes: null, heuristic_id: null, agreed_severity: 3, sort_order: 0, test_outcome: "confirmed" as const, outcome_note: null, assisted: false, created_at: "c" };
    const testOnly = { template_id: "t1", title: "Unpredicted", severity: 2, heuristic_id: null, note: null, created_by: null, assisted: false, created_at: "c" };
    const t = buildExportTables(fakeTemplate(), [fakeSession()], {
      inspections: [
        { id: "i1", template_id: "t1", heuristic_set_id: null, subject_kind: "own", subject_name: "Prototype", subject_url: null, status: "closed", created_by: null, created_at: "c", collection_closed_at: "x", closed_at: "y" },
      ],
      inspectionProblems: [{ ...predicted, id: "p1", issue_url: url }, { ...predicted, id: "p2" }],
      testProblems: [{ ...testOnly, id: "tp1", issue_url: url }, { ...testOnly, id: "tp2" }],
    });
    for (const table of [t.inspection_problems, t.test_problems]) {
      expect(table.headers[table.headers.length - 1]).toBe("issue_url");
      expect(table.rows.map((r) => r[table.headers.length - 1])).toEqual([url, null]);
      expect(table.rows.every((r) => r.length === table.headers.length)).toBe(true);
    }
  });

  it("labels each piece of evidence with the kind of problem it supports", () => {
    const t = buildExportTables(fakeTemplate(), [fakeSession()], {
      testProblems: [
        { id: "tp1", template_id: "t1", title: "Unpredicted", severity: 2, heuristic_id: null, note: null, created_by: null, assisted: false, created_at: "c" },
        { id: "tp9", template_id: "other", title: "Elsewhere", severity: 1, heuristic_id: null, note: null, created_by: null, assisted: false, created_at: "c" },
      ],
      problemEvidence: [
        { id: "ev1", template_id: "t1", inspection_problem_id: "p1", test_problem_id: null, session_id: "s1", created_by: null, created_at: "c" },
        { id: "ev2", template_id: "t1", inspection_problem_id: null, test_problem_id: "tp1", session_id: "s1", created_by: null, created_at: "c" },
      ],
    });
    expect(t.test_problems.rows).toHaveLength(1);
    const e = t.problem_evidence;
    expect(e.rows.map((r) => [r[e.headers.indexOf("problem_kind")], r[e.headers.indexOf("problem_id")]])).toEqual([
      ["predicted", "p1"],
      ["test_only", "tp1"],
    ]);
  });

  it("exports corrections in order, keeping the logging marker", () => {
    const e = (seq: number, kind: string, session_id = "s1") => ({
      seq, session_id, task_id: kind === "logging_started" ? null : "task1",
      task_index: 0, kind, timer_seconds: 12.5, occurred_at: "t",
    });
    const t = buildExportTables(fakeTemplate(), [fakeSession()], {
      moderationEvents: [e(3, "task_reset"), e(1, "logging_started"), e(2, "undo_error"), e(9, "undo_action", "s-other")] as never,
    }).moderation_events;
    expect(t.rows.map((r) => r[t.headers.indexOf("kind")])).toEqual([
      "logging_started",
      "undo_error",
      "task_reset",
    ]);
  });
});

// ── answers given during a task ──

describe("task_question_answers with during-task fields", () => {
  const NEW_HEADERS = [
    "answer_timing",
    "number_value",
    "not_understood",
    "answer_state",
    "first_answered_at",
    "last_changed_at",
    "arrived_late",
    "changed_after_close",
    "corrected_at",
  ];

  const number = (id: string, sort_order: number, extra: Record<string, unknown> = {}) => ({
    id,
    task_id: "task1",
    sort_order,
    question_text: `Meter ${sort_order}`,
    question_type: "number" as const,
    options: null,
    rating_min: null,
    rating_max: null,
    created_at: "",
    answer_timing: "during" as const,
    ...extra,
  });
  const given = (id: string, question_id: string, extra: Record<string, unknown> = {}) => ({
    id,
    task_result_id: "tr1",
    question_id,
    answer_text: null,
    selected_options: null,
    rating_value: null,
    media_url: null,
    created_at: "",
    ...extra,
  });

  /** One session whose only task has these questions, answers and settings. */
  function build(
    questions: unknown[],
    answers: unknown[],
    result: Record<string, unknown> = {},
  ) {
    const session = fakeSession();
    const tr = session.task_results![0] as unknown as Record<string, unknown>;
    (tr.template_tasks as { task_questions: unknown[] }).task_questions = questions;
    tr.task_question_answers = answers;
    Object.assign(tr, result);
    return buildExportTables(fakeTemplate(), [session]).task_question_answers;
  }
  const col = (t: { headers: string[] }, name: string) => t.headers.indexOf(name);
  const byQuestion = (t: { headers: string[]; rows: unknown[][] }, text: string) =>
    t.rows.find((r) => r[col(t, "question_text")] === text)!;

  it("ends the headers with the new columns, in order, and keeps the earlier ones where they were", () => {
    const t = build([], []);
    expect(t.headers.slice(0, 9)).toEqual([
      "session_id",
      "task_result_id",
      "task_name",
      "question_text",
      "question_type",
      "answer_text",
      "selected_options",
      "rating_value",
      "media_path",
    ]);
    expect(t.headers.slice(-9)).toEqual(NEW_HEADERS);
    expect(t.headers).toHaveLength(18);
  });

  it("exports 0 as answered with the value 0", () => {
    const t = build([number("q1", 1)], [given("a1", "q1", { answer_text: "0", number_value: 0 })], {
      during_question_ids: ["q1"],
    });
    const r = byQuestion(t, "Meter 1");
    expect(r[col(t, "answer_state")]).toBe("answered");
    expect(r[col(t, "number_value")]).toBe(0);
    expect(r[col(t, "not_understood")]).toBe("false");
    expect(r[col(t, "answer_timing")]).toBe("during");
  });

  it("tells 'didn't catch it' from a blank", () => {
    const t = build(
      [number("q1", 1), number("q2", 2)],
      [given("a1", "q1", { not_understood: true })],
      { during_question_ids: ["q1", "q2"] },
    );
    const caught = byQuestion(t, "Meter 1");
    const blank = byQuestion(t, "Meter 2");
    expect(caught[col(t, "answer_state")]).toBe("not_understood");
    expect(caught[col(t, "not_understood")]).toBe("true");
    expect(blank[col(t, "answer_state")]).toBe("blank");
    expect(blank[col(t, "not_understood")]).toBe("false");
    expect(blank[col(t, "number_value")]).toBeNull();
    expect(blank[col(t, "answer_text")]).toBeNull();
  });

  it("exports a blank for an archived question in the list, and none for a field added later", () => {
    const t = build(
      [number("q1", 1, { archived_at: "2026-12-14T10:00:00Z" }), number("q2", 2)],
      [],
      { during_question_ids: ["q1"] },
    );
    expect(t.rows.map((r) => r[col(t, "question_text")])).toEqual(["Meter 1"]);
    expect(t.rows[0][col(t, "answer_state")]).toBe("blank");
  });

  it("still exports an answer to a during-task question missing from the list", () => {
    const t = build([number("q1", 1)], [given("a1", "q1", { answer_text: "3", number_value: 3 })], {
      during_question_ids: [],
    });
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0][col(t, "number_value")]).toBe(3);
  });

  it("still exports an answer whose question is not loaded, after the others", () => {
    const t = build(
      [number("q1", 1)],
      [given("lost", "gone", { answer_text: "7", number_value: 7 })],
      { during_question_ids: ["q1"] },
    );
    expect(t.rows.map((r) => r[col(t, "question_text")])).toEqual(["Meter 1", null]);
    expect(t.rows[1][col(t, "answer_text")]).toBe("7");
    expect(t.rows[1][col(t, "answer_state")]).toBe("answered");
  });

  it("exports no blanks for a skipped task, and keeps what was given", () => {
    const t = build(
      [number("q1", 1), number("q2", 2)],
      [given("a1", "q2", { answer_text: "2", number_value: 2 })],
      { completion_status: "skipped", during_question_ids: ["q1", "q2"] },
    );
    expect(t.rows.map((r) => r[col(t, "question_text")])).toEqual(["Meter 2"]);
  });

  it("exports one row per question in question order, whether or not it was answered", () => {
    const t = build(
      [number("q2", 2), number("q1", 1)],
      [given("a2", "q2", { answer_text: "5", number_value: 5 })],
      { during_question_ids: ["q1", "q2"] },
    );
    expect(t.rows.map((r) => r[col(t, "question_text")])).toEqual(["Meter 1", "Meter 2"]);
  });

  it("does not throw for a session without any of the new fields", () => {
    const t = build([number("q1", 1, { answer_timing: undefined })], [given("a1", "q1")], {
      during_question_ids: undefined,
    });
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0][col(t, "answer_timing")]).toBe("after");
    expect(t.rows[0][col(t, "answer_state")]).toBe("blank");
  });

  it("fills answer_state for every question type", () => {
    const open = { ...number("q1", 1), question_type: "open" as const, answer_timing: "after" as const };
    const t = build(
      [open],
      [given("a1", "q1", { answer_text: "fine" })],
    );
    expect(t.rows[0][col(t, "answer_state")]).toBe("answered");
    expect(t.rows[0][col(t, "answer_timing")]).toBe("after");
  });

  it("marks an answer received after the task closed as late, not as changed after close", () => {
    const t = build(
      [number("q1", 1)],
      [
        given("a1", "q1", {
          answer_text: "4",
          number_value: 4,
          last_changed_at: "2026-12-14T10:00:05Z",
          received_at: "2026-12-14T10:01:00Z",
        }),
      ],
      { closed_at: "2026-12-14T10:00:30Z", during_question_ids: ["q1"] },
    );
    expect(t.rows[0][col(t, "arrived_late")]).toBe("true");
    expect(t.rows[0][col(t, "changed_after_close")]).toBe("false");
  });

  it("marks a change made after the task closed", () => {
    const t = build(
      [number("q1", 1)],
      [
        given("a1", "q1", {
          answer_text: "4",
          number_value: 4,
          last_changed_at: "2026-12-14T10:00:45Z",
          received_at: "2026-12-14T10:00:46Z",
        }),
      ],
      { closed_at: "2026-12-14T10:00:30Z" },
    );
    expect(t.rows[0][col(t, "changed_after_close")]).toBe("true");
  });

  it("leaves both late columns empty when a time is missing", () => {
    const t = build(
      [number("q1", 1)],
      [given("a1", "q1", { answer_text: "4", number_value: 4, last_changed_at: "2026-12-14T10:00:45Z" })],
      { closed_at: "2026-12-14T10:00:30Z" },
    );
    expect(t.rows[0][col(t, "arrived_late")]).toBeNull();
    expect(t.rows[0][col(t, "changed_after_close")]).toBe("true");
    const noClose = build(
      [number("q1", 1)],
      [given("a1", "q1", { received_at: "2026-12-14T10:00:45Z", last_changed_at: "2026-12-14T10:00:45Z" })],
    );
    expect(noClose.rows[0][col(noClose, "arrived_late")]).toBeNull();
    expect(noClose.rows[0][col(noClose, "changed_after_close")]).toBeNull();
  });

  it("keeps resolving qualitative code tags", () => {
    const t = buildExportTables(fakeTemplate(), [fakeSession()]).answer_codes;
    const row = t.rows.find((r) => r[t.headers.indexOf("source")] === "task")!;
    expect(row[t.headers.indexOf("answer_text")]).toBe("fine");
  });
});


describe("consent in the export", () => {
  const VOLUNTARY = "Taking part is voluntary.";
  const RECORDED = "Taking part is voluntary. Your screen is recorded.";

  /** A session whose consent the database kept, unless `extra` says otherwise. */
  function consented(
    id: string,
    at: string,
    text: string | null,
    extra: Partial<TestSessionWithRelations> = {},
  ): TestSessionWithRelations {
    return {
      ...fakeSession(),
      id,
      consent_accepted_at: at,
      consent_method: "join_form",
      consent_text: text,
      consent_text_kept: true,
      ...extra,
    };
  }
  const build = (sessions: TestSessionWithRelations[]) => buildExportTables(fakeTemplate(), sessions);
  const column = (t: { headers: string[]; rows: unknown[][] }, name: string) => {
    const i = t.headers.indexOf(name);
    expect(i).toBeGreaterThan(-1);
    return t.rows.map((r) => r[i]);
  };

  it("ends the sessions headers with the consent columns, in order, and keeps the earlier ones where they were", () => {
    const tables = build([]);
    expect(tables.sessions.headers.slice(0, 12)).toEqual([
      "session_id",
      "participant_id",
      "participant_name",
      "evaluator_name",
      "status",
      "started_at",
      "completed_at",
      "sus_score",
      "notes",
      "is_pilot",
      "consent_accepted_at",
      "consent_method",
    ]);
    expect(tables.sessions.headers.slice(12)).toEqual(["consent_text_kept", "consent_version"]);
    expect(Object.keys(tables).slice(0, 2)).toEqual(["sessions", "consent_texts"]);
    expect(tables.consent_texts.headers).toEqual([
      "consent_version",
      "sessions",
      "first_accepted_at",
      "last_accepted_at",
      "consent_text",
    ]);
  });

  it("numbers each distinct consent text once, by first acceptance", () => {
    const tables = build([
      consented("s1", "2026-05-03T09:00:00.000Z", VOLUNTARY),
      consented("s2", "2026-05-01T09:00:00.000Z", VOLUNTARY),
      consented("s3", "2026-05-02T09:00:00.000Z", RECORDED),
    ]);
    expect(tables.consent_texts.rows).toEqual([
      [1, 2, "2026-05-01T09:00:00.000Z", "2026-05-03T09:00:00.000Z", VOLUNTARY],
      [2, 1, "2026-05-02T09:00:00.000Z", "2026-05-02T09:00:00.000Z", RECORDED],
    ]);
    expect(column(tables.sessions, "consent_version")).toEqual([1, 1, 2]);
    expect(column(tables.sessions, "consent_text_kept")).toEqual(["true", "true", "true"]);
  });

  it("exports a session from before texts were kept as false with no version", () => {
    const tables = build([
      consented("old", "2026-04-01T09:00:00.000Z", null, { consent_text_kept: false }),
    ]);
    expect(column(tables.sessions, "consent_text_kept")).toEqual(["false"]);
    expect(column(tables.sessions, "consent_version")).toEqual([null]);
    expect(tables.consent_texts.rows).toEqual([]);
  });

  it("exports an evaluator record on a study without text as true with no version", () => {
    const tables = build([
      consented("s1", "2026-05-03T09:00:00.000Z", null, {
        consent_method: "recorded_by_evaluator",
      }),
    ]);
    expect(column(tables.sessions, "consent_text_kept")).toEqual(["true"]);
    expect(column(tables.sessions, "consent_version")).toEqual([null]);
    expect(tables.consent_texts.rows).toEqual([]);
  });

  it("keeps a text with commas, quotes and newlines intact through CSV", () => {
    const text = 'Taking part is voluntary, and you may stop.\n\nSay "stop" at any time. ';
    const tables = build([consented("s1", "2026-05-03T09:00:00.000Z", text)]);
    expect(column(tables.consent_texts, "consent_text")).toEqual([text]);
    expect(toCsv(tables.consent_texts)).toContain(
      ',"Taking part is voluntary, and you may stop.\n\nSay ""stop"" at any time. "\n',
    );
  });

  it("does not throw for a session without the new fields", () => {
    const session = fakeSession();
    expect(session).not.toHaveProperty("consent_text");
    expect(session).not.toHaveProperty("consent_text_kept");
    const tables = build([session]);
    expect(column(tables.sessions, "consent_text_kept")).toEqual(["false"]);
    expect(column(tables.sessions, "consent_version")).toEqual([null]);
    expect(tables.consent_texts.rows).toEqual([]);
  });
});

// ── the instructor review of a session ──

describe("session reviews in the export", () => {
  const post = (
    seq: number,
    sessionId: string,
    over: Partial<SessionReviewMessage> = {},
  ): SessionReviewMessage => ({
    id: `m${seq}`,
    seq,
    session_id: sessionId,
    author_id: "u-inst",
    author_role: "instructor",
    body: `post ${seq}`,
    decision: null,
    task_id: null,
    timer_seconds: null,
    created_at: `2026-10-01T10:0${seq}:00Z`,
    ...over,
  });

  /** A template that still holds the one task the fake sessions ran. */
  const template = (): TemplateWithRelations => ({
    ...fakeTemplate(),
    template_tasks: [fakeSession().task_results![0].template_tasks!],
  });

  const build = (sessionReviews?: SessionReviewMessage[]) =>
    buildExportTables(template(), [fakeSession(), { ...fakeSession(), id: "s2" }], {
      sessionReviews,
    });

  const HEADERS = [
    "session_id",
    "seq",
    "created_at",
    "author_role",
    "author_id",
    "decision",
    "task_id",
    "task_name",
    "timer_seconds",
    "body",
  ];

  it("has headers and no rows when there is no review to export", () => {
    const t = build().session_reviews;
    expect(t.headers).toEqual(HEADERS);
    expect(t.rows).toEqual([]);
  });

  it("sits after review_events and takes no earlier table away", () => {
    const names = Object.keys(build());
    expect(names[names.indexOf("review_events") + 1]).toBe("session_reviews");
    expect(names).toEqual(
      expect.arrayContaining([
        "sessions",
        "consent_texts",
        "task_results",
        "error_logs",
        "hesitation_logs",
        "task_question_answers",
        "interview_answers",
        "sus_answers",
        "instrument_answers",
        "answer_codes",
        "auto_events",
        "observer_notes",
        "rater_scores",
        "reflections",
        "review_events",
        "inspections",
        "inspection_evaluators",
        "inspection_findings",
        "inspection_problems",
        "test_problems",
        "problem_evidence",
        "moderation_events",
      ]),
    );
  });

  it("orders posts by seq across sessions and drops those of other sessions", () => {
    const rows = build([
      post(3, "s1"),
      post(4, "s-other"),
      post(1, "s2", { author_role: "team", author_id: null }),
      post(2, "s1", { decision: "redo", task_id: "task1", timer_seconds: 12.5, body: "Run it again" }),
    ]).session_reviews.rows;
    expect(rows.map((r) => r[1])).toEqual([1, 2, 3]);
    expect(rows[0].slice(0, 5)).toEqual(["s2", 1, "2026-10-01T10:01:00Z", "team", null]);
    expect(rows[1]).toEqual([
      "s1", 2, "2026-10-01T10:02:00Z", "instructor", "u-inst",
      "redo", "task1", "Find the thing", 12.5, "Run it again",
    ]);
  });

  it("leaves task_name empty for a task no longer in the template", () => {
    const [row] = build([post(1, "s1", { task_id: "removed" })]).session_reviews.rows;
    expect(row[HEADERS.indexOf("task_id")]).toBe("removed");
    expect(row[HEADERS.indexOf("task_name")]).toBeNull();
  });

  it("exports Fine as it is, posted alone, with an empty body", () => {
    const [row] = build([post(1, "s1", { decision: "fine", body: "" })]).session_reviews.rows;
    expect(row[HEADERS.indexOf("decision")]).toBe("fine");
    expect(row[HEADERS.indexOf("body")]).toBe("");
  });

  it("quotes a body with commas, quotes and line breaks in CSV", () => {
    const t = build([post(1, "s1", { body: 'Slow, but\n"fine".' })]).session_reviews;
    expect(toCsv(t)).toContain(',"Slow, but\n""fine""."\n');
  });
});

// ── questionnaires the evaluator wrote ──

describe("questionnaires in the export", () => {
  const item = (number: number, text: string, over: Record<string, unknown> = {}) => ({
    number, text, reversed: false, subscale: null, low_anchor: null, high_anchor: null, ...over,
  });
  const version = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    template_id: "t1",
    sort_order: 0,
    name: "Confidence with the ticket app",
    instructions: null,
    source: "Course handout",
    language: "en",
    scale_min: 1,
    scale_max: 5,
    low_anchor: "Strongly disagree",
    high_anchor: "Strongly agree",
    scoring: "mean",
    items: [
      item(1, "I could find the ticket.", { subscale: "Finding" }),
      item(2, "Finding it was slow.", { reversed: true, low_anchor: "Never", high_anchor: "Always" }),
    ],
    revision: 1,
    archived_at: null,
    superseded_by: null,
    created_at: "2026-02-01T00:00:00Z",
    ...over,
  });
  const current = version("q2");
  const earlier = version("q1", {
    created_at: "2026-01-01T00:00:00Z", archived_at: "2026-02-01T00:00:00Z", superseded_by: "q2",
  });
  const removed = version("q3", { sort_order: 1, name: "=Payment", archived_at: "2026-02-01T00:00:00Z" });
  const withOwn = (custom_instruments: unknown[]) =>
    ({ ...(fakeTemplate() as object), custom_instruments }) as unknown as TemplateWithRelations;
  const answered = (rows: [string, number, number][]) => ({
    ...(fakeSession() as object),
    instrument_answers: rows.map(([instrument, item_number, score]) => ({ instrument, item_number, score })),
  }) as unknown as TestSessionWithRelations;
  const records = (t: { headers: string[]; rows: unknown[][] }) =>
    t.rows.map((r) => Object.fromEntries(t.headers.map((h, i) => [h, r[i]])));

  it("adds two tables after the earlier ones, which keep their headers and order", () => {
    const tables = buildExportTables(fakeTemplate(), [fakeSession()]);
    expect(Object.keys(tables).slice(-5)).toEqual([
      "moderation_events", "custom_questionnaire_items", "questionnaire_scores", "participants", "participant_fields",
    ]);
    expect(Object.keys(tables)).toHaveLength(27);
    expect(tables.instrument_answers.headers).toEqual(["session_id", "instrument", "item_number", "score"]);
    expect(tables.custom_questionnaire_items.headers).toEqual([
      "instrument", "questionnaire_id", "name", "version", "superseded_by", "language", "source",
      "scale_min", "scale_max", "scoring", "item_number", "item_text", "reversed", "subscale",
      "low_anchor", "high_anchor",
    ]);
    expect(tables.questionnaire_scores.headers).toEqual([
      "session_id", "instrument", "name", "level", "scale", "score", "scoring",
    ]);
  });

  it("lists the items of every version, archived ones included", () => {
    // None of them answered, and one only the session still carries.
    const session = {
      ...(fakeSession() as object),
      templates: { custom_instruments: [current, earlier] },
    } as unknown as TestSessionWithRelations;
    const rows = records(buildExportTables(withOwn([removed, current]), [session]).custom_questionnaire_items);
    expect(rows.map((r) => [r.instrument, r.version, r.superseded_by, r.item_number])).toEqual([
      ["custom:q1", "earlier", "q2", 1],
      ["custom:q1", "earlier", "q2", 2],
      ["custom:q2", "current", null, 1],
      ["custom:q2", "current", null, 2],
      ["custom:q3", "removed", null, 1],
      ["custom:q3", "removed", null, 2],
    ]);
    expect(rows[2]).toEqual({
      instrument: "custom:q2", questionnaire_id: "q2", name: "Confidence with the ticket app",
      version: "current", superseded_by: null, language: "en", source: "Course handout",
      scale_min: 1, scale_max: 5, scoring: "mean", item_number: 1, item_text: "I could find the ticket.",
      reversed: "false", subscale: "Finding", low_anchor: "Strongly disagree", high_anchor: "Strongly agree",
    });
    // An item's own end labels stand in for the questionnaire's.
    expect([rows[3].reversed, rows[3].low_anchor, rows[3].high_anchor]).toEqual(["true", "Never", "Always"]);
    // Written as typed, as every other text of the comma file is.
    expect(rows[4].name).toBe("=Payment");
  });

  it("scores a reversed item before averaging", () => {
    const rows = records(
      buildExportTables(withOwn([current]), [answered([["custom:q2", 1, 4], ["custom:q2", 2, 1]])])
        .questionnaire_scores,
    );
    const base = { session_id: "s1", instrument: "custom:q2", name: "Confidence with the ticket app", scoring: "mean" };
    expect(rows).toEqual([
      { ...base, level: "overall", scale: null, score: 4.5 },
      { ...base, level: "subscale", scale: "Finding", score: 4 },
    ]);
  });

  it("gives each version a session answered its own rows", () => {
    const rows = records(
      buildExportTables(withOwn([current, earlier]), [
        answered([["custom:q1", 1, 1], ["custom:q1", 2, 5], ["custom:q2", 1, 4], ["custom:q2", 2, 1]]),
      ]).questionnaire_scores,
    );
    expect(rows.filter((r) => r.level === "overall").map((r) => [r.instrument, r.score])).toEqual([
      ["custom:q2", 4.5],
      ["custom:q1", 1],
    ]);
  });

  it("tells a subscale called overall from the total", () => {
    const own = version("q2", {
      items: [item(1, "I could find the ticket.", { subscale: "overall" }), item(2, "It was quick.")],
    });
    const rows = records(
      buildExportTables(withOwn([own]), [answered([["custom:q2", 1, 4], ["custom:q2", 2, 2]])])
        .questionnaire_scores,
    );
    expect(rows.map((r) => [r.level, r.scale, r.score])).toEqual([
      ["overall", null, 3],
      ["subscale", "overall", 4],
    ]);
  });

  it("scores NASA-TLX and UEQ-S, and leaves SUS in the sessions table", () => {
    const rows = records(
      buildExportTables(fakeTemplate(), [
        answered([
          ...[1, 2, 3, 4, 5, 6].map((n): [string, number, number] => ["nasa_tlx", n, 50]),
          ...[1, 2, 3, 4, 5, 6, 7, 8].map((n): [string, number, number] => ["ueq_s", n, n <= 4 ? 7 : 4]),
        ]),
      ]).questionnaire_scores,
    );
    expect(rows.filter((r) => r.level === "overall").map((r) => [r.instrument, r.name, r.score])).toEqual([
      ["nasa_tlx", "NASA-TLX", 50],
      ["ueq_s", "UEQ-S", 1.5],
    ]);
    expect(rows.map((r) => r.scale)).toContain("Pragmatic quality");
    expect(rows.every((r) => r.scoring === "mean")).toBe(true);
    expect(rows.some((r) => String(r.instrument) === "sus")).toBe(false);
  });

  it("invents no score for answers whose definition can't be read", () => {
    const tables = buildExportTables(fakeTemplate(), [answered([["custom:gone", 1, 4], ["custom:gone", 2, 2]])]);
    expect(tables.questionnaire_scores.rows).toEqual([]);
    expect(tables.instrument_answers.rows).toHaveLength(2);
  });

  it("a session without answers gives no score rows", () => {
    expect(buildExportTables(withOwn([current]), [answered([])]).questionnaire_scores.rows).toEqual([]);
    expect(buildExportTables(withOwn([current]), [answered([["custom:q2", 1, 4]])]).questionnaire_scores.rows).toEqual([]);
  });

  it("a study without the field exports two empty tables", () => {
    const tables = buildExportTables(fakeTemplate(), [fakeSession()]);
    expect(tables.custom_questionnaire_items.rows).toEqual([]);
    expect(tables.questionnaire_scores.rows).toEqual([]);
  });
});

describe("participants in the export", () => {
  const field = (id: string, label: string, field_type: string, sort_order: number) => ({
    id, template_id: "t1", label, field_type, sort_order, options: null, rating_min: null, rating_max: null, created_at: "",
  });
  const template = {
    ...fakeTemplate(),
    template_participant_fields: [
      field("f2", "Tickets used", "multiple_choice", 1),
      field("f1", "Trips a week", "number", 0),
    ],
  } as TemplateWithRelations;
  const person = (id: string, participant: string, over = {}) => {
    const s = fakeSession();
    return {
      ...s,
      id,
      participant_id: participant,
      participants: { ...s.participants!, id: participant, name: participant, email: "a@example.test", notes: "private", ...over },
    } as TestSessionWithRelations;
  };
  const value = (participant_id: string, field_id: string, v: string | null) => ({
    id: `${participant_id}${field_id}`, participant_id, field_id, value: v, created_at: "",
  });

  it("lists each participant once, without email or notes", () => {
    const { participants } = buildExportTables(template, [
      person("s1", "p1", { age: 31, occupation: "Nurse", tech_proficiency: "low" }),
      person("s2", "p1", { age: 31, occupation: "Nurse", tech_proficiency: "low" }),
      person("s3", "p2"),
    ]);
    expect(participants.headers).toEqual([
      "participant_id", "participant_name", "age", "gender", "occupation", "tech_proficiency",
    ]);
    expect(participants.rows).toEqual([
      ["p1", "p1", 31, null, "Nurse", "low"],
      ["p2", "p2", null, null, null, null],
    ]);
  });

  it("gives a row per field in the template's order, blank ones too, and no other study's", () => {
    const { participant_fields } = buildExportTables(template, [person("s1", "p1"), person("s2", "p2")], {
      participantFieldValues: [
        value("p1", "f2", '["Single, paper","Monthly"]'),
        value("p1", "f1", "0"),
        value("p2", "f1", ""),
        value("p1", "elsewhere", "secret"),
      ],
    });
    expect(participant_fields.headers).toEqual(["participant_id", "field_id", "field", "field_type", "value"]);
    expect(participant_fields.rows).toEqual([
      ["p1", "f1", "Trips a week", "number", "0"],
      ["p1", "f2", "Tickets used", "multiple_choice", "Single, paper|Monthly"],
      ["p2", "f1", "Trips a week", "number", null],
      ["p2", "f2", "Tickets used", "multiple_choice", null],
    ]);
  });

  it("claims no blanks when the values were not read, or the participant is not readable", () => {
    expect(buildExportTables(template, [person("s1", "p1")]).participant_fields.rows).toEqual([]);
    const hidden = { ...person("s1", "p1"), participants: null } as unknown as TestSessionWithRelations;
    const tables = buildExportTables(template, [hidden], { participantFieldValues: [] });
    expect(tables.participants.rows).toEqual([]);
    expect(tables.participant_fields.rows).toEqual([]);
  });
});
