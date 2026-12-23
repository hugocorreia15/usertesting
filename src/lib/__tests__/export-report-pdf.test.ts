import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportReportPdf } from "../export-report-pdf";
import { buildExportTables } from "../export-data";
import { PAGE } from "../pdf-theme";
import { placed, resetPdf, sessionWith, taskNames, templateStub } from "./helpers/pdf-harness";

// The body of every table the report draws, in order, so rows can be read.
const tables = vi.hoisted(() => [] as unknown[][][]);
// And what else each was drawn with.
const drawn = vi.hoisted(() => [] as { startY?: number; rowPageBreak?: string; body?: unknown[][] }[]);

vi.mock("jspdf", async () => ({ jsPDF: (await import("./helpers/pdf-harness")).FakeDoc }));
vi.mock("jspdf-autotable", () => ({
  default: (doc: { lastAutoTable: { finalY: number } }, opts: { startY?: number; body?: unknown[][] }) => {
    tables.push(opts.body ?? []);
    drawn.push(opts);
    doc.lastAutoTable = { finalY: (opts.startY ?? 0) + 20 };
  },
}));

beforeEach(() => {
  resetPdf();
  tables.length = 0;
  drawn.length = 0;
});

const tasks = (n: number, end: number) => Array.from({ length: n }, (_, i) => ({ name: `Task ${i + 1}`, end }));
const names = (n: number) => Array.from({ length: n }, (_, i) => `Task ${i + 1}`);

describe("a report without during-task questions", () => {
  // A task is moved whole to the other column or the next page, never split.
  it("places 3 tasks of 5 questions side by side", async () => {
    await exportReportPdf(templateStub, [sessionWith(tasks(3, 5))]);
    expect(taskNames(names(3))).toEqual([
      "Task 1@p1,x14,y200.8",
      "Task 2@p1,x109,y200.8",
      "Task 3@p2,x14,y20.7",
    ]);
  });

  it("places 4 tasks of 4 questions side by side", async () => {
    await exportReportPdf(templateStub, [sessionWith(tasks(4, 4))]);
    expect(taskNames(names(4))).toEqual([
      "Task 1@p1,x14,y200.8",
      "Task 2@p1,x109,y200.8",
      "Task 3@p2,x14,y20.7",
      "Task 4@p2,x109,y20.7",
    ]);
  });

  it("places 6 tasks of 7 questions, moving a whole task to the next page", async () => {
    await exportReportPdf(templateStub, [sessionWith(tasks(6, 7))]);
    expect(taskNames(names(6))).toEqual([
      "Task 1@p1,x14,y200.8",
      "Task 2@p1,x109,y200.8",
      "Task 3@p2,x14,y20.7",
      "Task 4@p2,x109,y20.7",
      "Task 5@p2,x14,y92.7",
      "Task 6@p2,x109,y92.7",
    ]);
  });
});

describe("a report with during-task fields", () => {
  it("keeps every line of three tasks of 40 fields on a page", async () => {
    await exportReportPdf(templateStub, [
      sessionWith([
        { name: "Task 1", during: 40, end: 2 },
        { name: "Task 2", during: 40 },
        { name: "Task 3", during: 40 },
      ]),
    ]);
    const meters = placed.filter((p) => /^Meter \d+:/.test(p.text));
    expect(meters).toHaveLength(120);
    // Never below the bottom margin, on any page.
    expect(Math.max(...meters.map((p) => p.y))).toBeLessThanOrEqual(PAGE.bottom);
    expect(new Set(meters.map((p) => p.page)).size).toBeGreaterThan(1);
  });

  it("moves a task of 20 fields whole to the next column or page, without splitting it", async () => {
    await exportReportPdf(templateStub, [sessionWith([{ name: "Task 1", during: 20 }, { name: "Task 2", during: 20 }, { name: "Task 3", during: 20 }])]);
    expect(placed.some((p) => /\(continued\)$/.test(p.text))).toBe(false);
    for (const n of ["Task 1", "Task 2", "Task 3"]) {
      const first = placed.find((p) => p.text === n)!;
      const last = placed.filter((p) => /^Meter 20:/.test(p.text) && p.page === first.page && p.x > first.x - 1 && p.x < first.x + 5);
      expect(last).toHaveLength(1);
    }
  });

  it("flows a task too tall for any column, naming it again where it continues", async () => {
    await exportReportPdf(templateStub, [sessionWith([{ name: "Task 1", during: 90 }])]);
    expect(placed.some((p) => p.text === "Task 1 (continued)")).toBe(true);
    const meters = placed.filter((p) => /^Meter \d+:/.test(p.text));
    expect(meters).toHaveLength(90);
    expect(Math.max(...meters.map((p) => p.y))).toBeLessThanOrEqual(PAGE.bottom);
  });

  it("places a task whole when it fits a column, as for any other task", async () => {
    await exportReportPdf(templateStub, [sessionWith([{ name: "Task 1", during: 8, end: 2 }, { name: "Task 2", during: 3 }])]);
    expect(placed.some((p) => /\(continued\)$/.test(p.text))).toBe(false);
  });

  it("starts below a task name that wraps to two lines", async () => {
    const long = "A task whose name is long enough to need two lines in a column of this width, really";
    await exportReportPdf(templateStub, [sessionWith([{ name: long, during: 3 }])]);
    const [first, second] = placed.filter((p) => p.text && long.includes(p.text));
    const sub = placed.find((p) => p.text === "DURING THE TASK")!;
    expect(`${first.text} ${second.text}`).toBe(long);
    expect(second.y).toBeGreaterThan(first.y + 3);
    expect(sub.y).toBeGreaterThan(second.y + 3);
  });

  it("writes ½ in the report text", async () => {
    await exportReportPdf(templateStub, [sessionWith([{ name: "Task 1", during: 2 }])]);
    expect(placed.some((p) => p.text === "Meter 1: 1½")).toBe(true);
  });
});

describe("consent in the report", () => {
  const VOLUNTARY =
    "You are helping us test the ticket app. Taking part is voluntary and you may stop at any time.";
  const RECORDED =
    "You are helping us test the ticket app. Your screen and voice are recorded and kept for one year.";

  /** A session with no tasks whose consent the database kept, unless `extra` says otherwise. */
  function consented(
    id: string,
    at: string | null,
    text: string | null,
    extra: Record<string, unknown> = {},
  ): never {
    return {
      ...(sessionWith([]) as object),
      id,
      consent_accepted_at: at,
      consent_method: at ? "join_form" : null,
      consent_text: text,
      consent_text_kept: at != null,
      ...extra,
    } as never;
  }

  const atLocal = (iso: string) => new Date(iso).toLocaleString();
  /** What stands under "Consent" in the facts of each session, in report order. */
  const consentRows = () =>
    placed.flatMap((p, i) => (p.text === "Consent" ? [placed[i + 1].text] : []));
  /** Everything placed from the "Consent texts" heading on. */
  const section = () => {
    const i = placed.findIndex((p) => p.text === "Consent texts");
    return i < 0 ? [] : placed.slice(i);
  };

  it("lists each consent text once at the end, with the report's session numbers", async () => {
    await exportReportPdf(templateStub, [
      consented("s1", "2026-05-02T09:00:00.000Z", VOLUNTARY),
      consented("s2", "2026-05-01T09:00:00.000Z", VOLUNTARY),
    ]);
    const texts = placed.map((p) => p.text);
    expect(texts).toContain("Consent texts");
    expect(texts).toContain("Version 1: sessions 1, 2");
    expect(texts.filter((t) => t.includes("Taking part is voluntary"))).toHaveLength(1);
    // The closing note may wrap, so it is read as one text.
    expect(section().map((p) => p.text).join(" ")).toContain("Session numbers are those in this report.");
    // At the end: after the overall analysis, on a page of its own.
    const heading = placed.find((p) => p.text === "Consent texts")!;
    expect(texts).toContain("Overall Analysis");
    expect(texts.indexOf("Consent texts")).toBeGreaterThan(texts.indexOf("Overall Analysis"));
    expect(heading.y).toBeLessThan(25);
    expect(placed.filter((p) => p.page === heading.page)[0]).toBe(heading);
  });

  it("wraps a long consent text across pages", async () => {
    const long = Array.from({ length: 3000 }, (_, i) => `ticket${i}`).join(" ");
    await exportReportPdf(templateStub, [consented("s1", "2026-05-01T09:00:00.000Z", long)]);
    const lines = section().filter((p) => p.text.startsWith("ticket"));
    expect(lines.map((p) => p.text).join(" ")).toBe(long);
    expect(lines[lines.length - 1].page).toBeGreaterThan(lines[0].page);
    // Above the footer.
    expect(Math.max(...section().map((p) => p.y))).toBeLessThanOrEqual(PAGE.bottom);
  });

  it("adds no consent section when no session kept a text", async () => {
    await exportReportPdf(templateStub, [
      consented("new", "2026-05-02T09:00:00.000Z", null, { consent_method: "recorded_by_evaluator" }),
      consented("old", "2026-04-01T09:00:00.000Z", null, { consent_text_kept: false }),
      consented("none", null, null),
    ]);
    expect(placed.some((p) => p.text === "Consent texts")).toBe(false);
    expect(placed.some((p) => p.text.startsWith("Version "))).toBe(false);
  });

  it("adds a Consent row to each session, saying when a text was not kept", async () => {
    await exportReportPdf(templateStub, [
      consented("kept", "2026-05-02T09:00:00.000Z", VOLUNTARY),
      consented("old", "2026-04-01T09:00:00.000Z", null, { consent_text_kept: false }),
      consented("none", null, null),
    ]);
    expect(consentRows()).toEqual([
      `Consent accepted ${atLocal("2026-05-02T09:00:00.000Z")}, text version 1`,
      `Consent accepted ${atLocal("2026-04-01T09:00:00.000Z")} (text not kept)`,
      "No consent on file",
    ]);
  });

  it("numbers texts as the data export does, counting pilots, but lists only the report's sessions", async () => {
    // Newest first, as the sessions are fetched. The pilot accepted the first text.
    const all = [
      consented("b", "2026-05-02T09:00:00.000Z", RECORDED),
      consented("a", "2026-05-01T09:00:00.000Z", VOLUNTARY, { is_pilot: true }),
    ];
    const exported = buildExportTables(templateStub, all).sessions;
    const versionOfB =
      exported.rows.find((r) => r[0] === "b")![exported.headers.indexOf("consent_version")];
    expect(versionOfB).toBe(2);

    await exportReportPdf(templateStub, all);
    expect(consentRows()).toEqual([
      `Consent accepted ${atLocal("2026-05-02T09:00:00.000Z")}, text version ${versionOfB}`,
    ]);
    const texts = section().map((p) => p.text);
    expect(texts).toContain(`Version ${versionOfB}: session 1`);
    expect(texts.some((t) => t.startsWith("Version 1"))).toBe(false);
    expect(texts.join(" ")).toContain(
      "Version numbers match consent_texts.csv in the data export, which also counts pilot sessions.",
    );
    expect(placed.some((p) => p.text.includes("Taking part is voluntary"))).toBe(false);
  });

  it("adds no consent section when only a pilot kept a text", async () => {
    await exportReportPdf(templateStub, [
      consented("b", null, null),
      consented("a", "2026-05-01T09:00:00.000Z", VOLUNTARY, { is_pilot: true }),
    ]);
    expect(placed.some((p) => p.text === "Consent texts")).toBe(false);
    expect(consentRows()).toEqual(["No consent on file"]);
  });
});

describe("questionnaires in the report", () => {
  const item = (number: number, subscale: string | null = null, reversed = false) => ({
    number, text: `Statement ${number}`, reversed, subscale, low_anchor: null, high_anchor: null,
  });
  const version = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    template_id: "t",
    sort_order: 0,
    name: "Confidence with the ticket app",
    instructions: null,
    source: null,
    language: "en",
    scale_min: 1,
    scale_max: 5,
    low_anchor: "Strongly disagree",
    high_anchor: "Strongly agree",
    scoring: "mean",
    items: [item(1, "Finding"), item(2, "Trust", true)],
    revision: 1,
    archived_at: null,
    superseded_by: null,
    created_at: "2026-01-01T00:00:00Z",
    ...over,
  });
  const rows = (instrument: string, ...scores: number[]) =>
    scores.map((score, i) => ({ instrument, item_number: i + 1, score }));
  const session = (instrument_answers: unknown[], custom_instruments?: unknown[]) =>
    ({
      ...(sessionWith([]) as object),
      instrument_answers,
      templates: { custom_instruments },
    }) as never;
  const additional = () => tables.filter((body) => body.some((r) => /NASA|UEQ|ticket/.test(String(r[0]))));

  it("adds a row per questionnaire, under the standard ones", async () => {
    const tlx = rows("nasa_tlx", 50, 50, 50, 50, 50, 50);
    await exportReportPdf(templateStub, [session([...tlx, ...rows("custom:q", 4, 1)], [version("q")])]);
    expect(placed.filter((p) => p.text === "Additional Questionnaires")).toHaveLength(1);
    expect(additional()).toEqual([[
      ["NASA-TLX (Raw)", "50.0 / 100 workload", expect.stringContaining("Mental demand: 50")],
      ["Confidence with the ticket app", "4.50 (average, scale 1 to 5)", "Finding: 4.00; Trust: 5.00"],
    ]]);
  });

  it("marks an earlier version and a removed one, and names the source", async () => {
    const current = version("q2", { source: "Course handout" });
    const earlier = version("q1", { archived_at: "2026-02-01T00:00:00Z", superseded_by: "q2" });
    const removed = version("q3", {
      sort_order: 1, name: "Payment ticket", scoring: "sum", items: [item(1), item(2)],
      archived_at: "2026-02-01T00:00:00Z",
    });
    await exportReportPdf(templateStub, [
      session(
        [...rows("custom:q2", 4, 1), ...rows("custom:q1", 2, 2), ...rows("custom:q3", 4, 5)],
        [current, earlier, removed],
      ),
    ]);
    expect(additional()[0].map((r) => [r[0], r[1], r[2]])).toEqual([
      ["Confidence with the ticket app", "4.50 (average, scale 1 to 5)", "Finding: 4.00; Trust: 5.00\nSource: Course handout"],
      ["Confidence with the ticket app, earlier version", "3.00 (average, scale 1 to 5)", "Finding: 2.00; Trust: 4.00"],
      ["Payment ticket, no longer asked", "9 (total, 2 to 10)", ""],
    ]);
  });

  it("gives no row to a questionnaire half answered or without a definition", async () => {
    await exportReportPdf(templateStub, [session([...rows("custom:q", 4), ...rows("custom:gone", 1, 2)], [version("q")])]);
    expect(placed.some((p) => p.text === "Additional Questionnaires")).toBe(false);
  });

  it("an empty or unanswered list adds nothing", async () => {
    const tasksOnly = [sessionWith(tasks(3, 5))];
    await exportReportPdf(templateStub, tasksOnly);
    const before = { placed: [...placed], tables: [...tables] };
    resetPdf();
    tables.length = 0;
    const withNone = { ...(sessionWith(tasks(3, 5)) as object), templates: { custom_instruments: [] } } as never;
    await exportReportPdf({ ...(templateStub as object), custom_instruments: [version("q")] } as never, [withNone]);
    // An active questionnaire nobody answered adds nothing.
    expect({ placed: [...placed], tables: [...tables] }).toEqual(before);
  });

  it("writes the UEQ-S range in characters the font has", async () => {
    const ueq = rows("ueq_s", 4, 4, 4, 4, 4, 4, 4, 4);
    await exportReportPdf(templateStub, [session(ueq)]);
    expect(additional()[0][0][1]).toBe("0.00 (-3 to +3)");
  });

  it("writes the evaluator's words in characters the font has", async () => {
    const own = version("q", {
      name: "Wait \u2264 1 min \u2192 ticket",
      source: "Silva \u2265 2020 \u{1F3AB}",
      items: [item(1, "\u03b1 \u2212 group"), item(2, "Trust")],
    });
    await exportReportPdf(templateStub, [session(rows("custom:q", 4, 2), [own])]);
    expect(additional()[0][0]).toEqual([
      "Wait <= 1 min -> ticket",
      "3.00 (average, scale 1 to 5)",
      "? - group: 4.00; Trust: 2.00\nSource: Silva >= 2020 ?",
    ]);
  });

  it("never splits a row of the questionnaires across pages", async () => {
    await exportReportPdf(templateStub, [session(rows("custom:q", 4, 1), [version("q")])]);
    expect(drawn.find((t) => String(t.body?.[0]?.[0]).startsWith("Confidence"))!.rowPageBreak).toBe("avoid");
  });

  it("never leaves the heading alone above a tall first row", async () => {
    // 20 subscales of 60 characters: about 15 lines of the Detail column, 47 mm with the padding.
    const own = version("q", {
      items: Array.from({ length: 20 }, (_, i) => item(i + 1, `${"subscale ".repeat(6)}${String(i).padStart(6, "0")}`)),
    });
    const answers = rows("custom:q", ...Array(20).fill(3));
    // Each pair of words is one more line above, so the heading is tried at every height.
    for (let lines = 1; lines <= 80; lines++) {
      resetPdf();
      const above = {
        ...(session(answers, [own]) as object),
        interview_answers: [{ id: "a", question_id: "iq", answer_text: Array(lines).fill("x".repeat(139)).join(" ") }],
      } as never;
      await exportReportPdf(templateStub, [above]);
      const heading = placed.find((p) => p.text === "Additional Questionnaires")!;
      // The heading, the table's head and the row end above the margin autoTable keeps.
      expect(heading.y + 2 + 7 + 47, `${lines} lines above`).toBeLessThanOrEqual(297 - 14);
    }
  });
});
