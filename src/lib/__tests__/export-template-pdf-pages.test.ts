// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportTemplatePdf } from "../export-template-pdf";
import { templateStub } from "./helpers/pdf-harness";

/**
 * On which pages the grids fall, with the real jsPDF and autotable: only they
 * know how high a row is.
 */
type Grid = { from: number; to: number; rowsPerPage: number[]; startY: number };
const grids = vi.hoisted(() => [] as Grid[]);

vi.mock("jspdf", async (original) => {
  const real = await original<typeof import("jspdf")>();
  class Unsaved extends real.jsPDF {
    constructor(options: object) {
      super(options);
      // jsPDF puts its methods on the object, so one on the class would lose.
      this.save = (() => this) as never;
    }
  }
  return { ...real, jsPDF: Unsaved };
});
vi.mock("jspdf-autotable", async (original) => {
  const real = await original<typeof import("jspdf-autotable")>();
  return {
    default: (doc: import("jspdf").jsPDF, opts: import("jspdf-autotable").UserOptions) => {
      const rows = new Map<number, Set<number>>();
      real.default(doc, {
        ...opts,
        didDrawCell: ({ section, row }) => {
          if (section !== "body") return;
          const page = doc.getCurrentPageInfo().pageNumber;
          rows.set(page, (rows.get(page) ?? new Set()).add(row.index));
        },
      });
      const pages = [...rows.keys()];
      grids.push({
        from: pages[0],
        to: pages[pages.length - 1],
        rowsPerPage: [...rows.values()].map((r) => r.size),
        startY: opts.startY as number,
      });
    },
  };
});

beforeEach(() => {
  grids.length = 0;
  // autotable writes there that the SUS grid is narrower than the page.
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const questionnaire = (id: string, count: number, text = "I could find the ticket.") => ({
  id, template_id: "t", sort_order: 0, name: `Confidence ${id}`,
  instructions: "Answer for the last ticket you bought.", source: null, language: "en",
  scale_min: 1, scale_max: 5, low_anchor: "Strongly disagree", high_anchor: "Strongly agree",
  scoring: "mean", revision: 1, archived_at: null, superseded_by: null, created_at: "2026-01-01T00:00:00Z",
  items: Array.from({ length: count }, (_, i) => ({
    number: i + 1, text, reversed: false, subscale: null, low_anchor: null, high_anchor: null,
  })),
});
/** The grids of the questionnaires given, without the tables before them. */
const own = (...list: object[]) => {
  grids.length = 0;
  exportTemplatePdf({
    ...(templateStub as object), task_groups: [], template_tasks: [], custom_instruments: list,
  } as never);
  return grids.slice(-list.length);
};

describe("where an own questionnaire falls on the printed sheet", () => {
  it.each([
    // The longest that fits on a page of its own: 35 rows of one line, 16 of four.
    ["one line", 35, "I could find the ticket."],
    ["several lines", 16, "I could find the ticket that I needed without asking anybody for help. ".repeat(6).trim()],
  ])("is whole on one page whenever it fits on one, with items of %s", (_what, longest, text) => {
    const splits: string[] = [];
    for (let first = 2; first <= longest; first++) {
      for (const [at, grid] of own(questionnaire("a", first, text), questionnaire("b", 8, text)).entries()) {
        if (grid.from !== grid.to) splits.push(`${first}: ${"ab"[at]} ${grid.rowsPerPage}`);
      }
    }
    expect(splits).toEqual([]);
    const [tooLong] = own(questionnaire("a", longest + 1, text));
    expect(tooLong.to).toBeGreaterThan(tooLong.from);
  });

  it("stays on the page where there is room", () => {
    const [a, b] = own(questionnaire("a", 3), questionnaire("b", 3));
    expect(b.from).toBe(a.from);
  });

  it("goes on over the pages when it is taller than one, from where it stands", () => {
    const [a, b] = own(questionnaire("a", 3), questionnaire("b", 50));
    expect(b.from).toBe(a.from);
    expect(b.to).toBeGreaterThan(b.from);
    expect(b.rowsPerPage.reduce((x, y) => x + y)).toBe(50);
  });
});
