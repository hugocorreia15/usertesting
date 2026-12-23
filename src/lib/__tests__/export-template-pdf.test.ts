import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportTemplatePdf } from "../export-template-pdf";
import { SUS_QUESTIONS } from "../sus";
import { placed, resetPdf, templateStub } from "./helpers/pdf-harness";

type Table = {
  head: string[][];
  body: string[][];
  columnStyles: Record<number, { cellWidth?: number }>;
  rowPageBreak?: string;
};
// Every table the sheet draws, in order.
const tables = vi.hoisted(() => [] as unknown[]);

vi.mock("jspdf", async () => ({ jsPDF: (await import("./helpers/pdf-harness")).FakeDoc }));
vi.mock("jspdf-autotable", () => ({
  default: (doc: { lastAutoTable: { finalY: number } }, opts: { startY?: number }) => {
    tables.push(opts);
    doc.lastAutoTable = { finalY: (opts.startY ?? 0) + 20 };
  },
}));

beforeEach(() => {
  resetPdf();
  tables.length = 0;
});

const item = (number: number, text: string, over: Record<string, unknown> = {}) => ({
  number, text, reversed: false, subscale: null, low_anchor: null, high_anchor: null, ...over,
});
const questionnaire = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  template_id: "t",
  sort_order: 0,
  name: `Confidence ${id}`,
  instructions: "Answer for the last ticket you bought.",
  source: null,
  language: "en",
  scale_min: 1,
  scale_max: 5,
  low_anchor: "Strongly disagree",
  high_anchor: "Strongly agree",
  scoring: "mean",
  items: [item(1, "I could find the ticket."), item(2, "Finding it was slow.", { reversed: true })],
  revision: 1,
  archived_at: null,
  superseded_by: null,
  created_at: "2026-01-01T00:00:00Z",
  ...over,
});
const sheet = (custom_instruments?: unknown[]) =>
  exportTemplatePdf({
    ...(templateStub as object),
    task_groups: [],
    template_tasks: [],
    ...(custom_instruments && { custom_instruments }),
  } as never);

const statementTables = () => (tables as Table[]).filter((t) => t.head?.[0]?.[1] === "Statement");
const texts = () => placed.map((p) => p.text);

describe("own questionnaires on the printed sheet", () => {
  it("prints SUS first, then the own one with five empty columns", async () => {
    await sheet([questionnaire("q")]);
    const [sus, own] = statementTables();
    expect(sus.body).toHaveLength(SUS_QUESTIONS.length);
    expect(own.head).toEqual([["#", "Statement", "1", "2", "3", "4", "5"]]);
    expect(own.body).toEqual([
      ["1", "I could find the ticket.", "", "", "", "", ""],
      ["2", "Finding it was slow.", "", "", "", "", ""],
    ]);
    expect(own.rowPageBreak).toBe("avoid");
    expect(texts().indexOf("Confidence q")).toBeGreaterThan(texts().indexOf("System Usability Scale (SUS)"));
    expect(texts()).toContain("Answer for the last ticket you bought.");
    expect(texts()).toContain("1 = Strongly disagree, 5 = Strongly agree.");
  });

  it("gives 0 to 10 its 11 columns, narrower so that they fit the page", async () => {
    await sheet([questionnaire("q", { scale_min: 0, scale_max: 10 }), questionnaire("r", { scale_max: 7, sort_order: 1 })]);
    const [, eleven, seven] = statementTables();
    expect(eleven.head[0].slice(2)).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    expect(eleven.body[0]).toHaveLength(13);
    const widths = (t: Table) => Object.values(t.columnStyles).map((c) => c.cellWidth!);
    for (const [table, column] of [[eleven, 7], [seven, 10]] as const) {
      expect(widths(table).slice(2)).toEqual(Array(table.head[0].length - 2).fill(column));
      // The statement takes what the others leave of the 182 mm between the margins.
      expect(widths(table).reduce((a, b) => a + b, 0)).toBe(182);
    }
    expect(texts()).toContain("0 = Strongly disagree, 10 = Strongly agree.");
  });

  it("puts an item's own end labels in its statement cell", async () => {
    const own = { low_anchor: "Never", high_anchor: "Always" };
    await sheet([questionnaire("q", { items: [item(1, "I had to start again.", own), item(2, "", own)] })]);
    expect(statementTables()[1].body.map((r) => r[1])).toEqual([
      "I had to start again.\n1 = Never, 5 = Always.",
      "1 = Never, 5 = Always.",
    ]);
  });

  it("leaves an archived one out, and keeps the order of the editor", async () => {
    await sheet([
      questionnaire("second", { sort_order: 1 }),
      questionnaire("old", { archived_at: "2026-02-01T00:00:00Z", superseded_by: "first" }),
      questionnaire("first"),
    ]);
    expect(texts().filter((t) => t.startsWith("Confidence "))).toEqual(["Confidence first", "Confidence second"]);
    expect(statementTables()).toHaveLength(3);
  });

  it("an empty or unanswered list adds nothing", async () => {
    await sheet();
    const without = { placed: [...placed], count: tables.length };
    expect(statementTables()).toHaveLength(1);
    resetPdf();
    tables.length = 0;
    await sheet([]);
    expect({ placed: [...placed], count: tables.length }).toEqual(without);
  });

  it("writes the evaluator's words in characters the font has", async () => {
    await sheet([
      questionnaire("q", {
        name: "Wait \u2264 1 min",
        instructions: "Pay \u2192 check.",
        low_anchor: "\u2212 none",
        high_anchor: "\u2265 ten",
        items: [item(1, "Ticket \u{1F3AB} shown"), item(2, "", { low_anchor: "\u2264 1", high_anchor: "Curly \u2019 \u20ac" })],
      }),
    ]);
    expect(texts()).toEqual(expect.arrayContaining(["Wait <= 1 min", "Pay -> check.", "1 = - none, 5 = >= ten."]));
    expect(statementTables()[1].body.map((r) => r[1])).toEqual(["Ticket ? shown", "1 = <= 1, 5 = Curly \u2019 \u20ac."]);
  });
});
