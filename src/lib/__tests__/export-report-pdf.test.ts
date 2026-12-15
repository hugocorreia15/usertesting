import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportReportPdf } from "../export-report-pdf";
import { placed, resetPdf, sessionWith, taskNames, templateStub } from "./helpers/pdf-harness";

vi.mock("jspdf", async () => ({ jsPDF: (await import("./helpers/pdf-harness")).FakeDoc }));
vi.mock("jspdf-autotable", () => ({
  default: (doc: { lastAutoTable: { finalY: number } }, opts: { startY?: number }) => {
    doc.lastAutoTable = { finalY: (opts.startY ?? 0) + 20 };
  },
}));

beforeEach(resetPdf);

const tasks = (n: number, end: number) => Array.from({ length: n }, (_, i) => ({ name: `Task ${i + 1}`, end }));
const names = (n: number) => Array.from({ length: n }, (_, i) => `Task ${i + 1}`);

describe("a report without during-task questions", () => {
  // Positions the report had before during-task answers existed: a task is
  // moved whole to the other column or the next page, never split.
  it("places 3 tasks of 5 questions as before", () => {
    exportReportPdf(templateStub, [sessionWith(tasks(3, 5))]);
    expect(taskNames(names(3))).toEqual([
      "Task 1@p1,x14,y133.0",
      "Task 2@p1,x108,y133.0",
      "Task 3@p1,x14,y186.5",
    ]);
  });

  it("places 4 tasks of 4 questions as before", () => {
    exportReportPdf(templateStub, [sessionWith(tasks(4, 4))]);
    expect(taskNames(names(4))).toEqual([
      "Task 1@p1,x14,y133.0",
      "Task 2@p1,x108,y133.0",
      "Task 3@p1,x14,y177.0",
      "Task 4@p1,x108,y177.0",
    ]);
  });

  it("places 6 tasks of 7 questions as before, moving a whole task to the next page", () => {
    exportReportPdf(templateStub, [sessionWith(tasks(6, 7))]);
    expect(taskNames(names(6))).toEqual([
      "Task 1@p1,x14,y133.0",
      "Task 2@p1,x108,y133.0",
      "Task 3@p1,x14,y205.5",
      "Task 4@p1,x108,y205.5",
      "Task 5@p2,x14,y15.0",
      "Task 6@p2,x108,y15.0",
    ]);
  });
});

describe("a report with during-task fields", () => {
  it("keeps every line of three tasks of 20 fields on a page", () => {
    exportReportPdf(templateStub, [
      sessionWith([
        { name: "Task 1", during: 20, end: 2 },
        { name: "Task 2", during: 20 },
        { name: "Task 3", during: 20 },
      ]),
    ]);
    const meters = placed.filter((p) => /^Meter \d+:/.test(p.text));
    expect(meters).toHaveLength(60);
    // Never below the bottom margin, on any page.
    expect(Math.max(...meters.map((p) => p.y))).toBeLessThanOrEqual(297 - 12);
    expect(new Set(meters.map((p) => p.page)).size).toBeGreaterThan(1);
  });

  it("moves a task of 20 fields whole to the next column or page, without splitting it", () => {
    exportReportPdf(templateStub, [sessionWith([{ name: "Task 1", during: 20 }, { name: "Task 2", during: 20 }, { name: "Task 3", during: 20 }])]);
    expect(placed.some((p) => /\(continued\)$/.test(p.text))).toBe(false);
    for (const n of ["Task 1", "Task 2", "Task 3"]) {
      const first = placed.find((p) => p.text === n)!;
      const last = placed.filter((p) => /^Meter 20:/.test(p.text) && p.page === first.page && p.x > first.x - 1 && p.x < first.x + 5);
      expect(last).toHaveLength(1);
    }
  });

  it("flows a task too tall for any column, naming it again where it continues", () => {
    exportReportPdf(templateStub, [sessionWith([{ name: "Task 1", during: 90 }])]);
    expect(placed.some((p) => p.text === "Task 1 (continued)")).toBe(true);
    const meters = placed.filter((p) => /^Meter \d+:/.test(p.text));
    expect(meters).toHaveLength(90);
    expect(Math.max(...meters.map((p) => p.y))).toBeLessThanOrEqual(297 - 12);
  });

  it("places a task whole when it fits a column, as for any other task", () => {
    exportReportPdf(templateStub, [sessionWith([{ name: "Task 1", during: 8, end: 2 }, { name: "Task 2", during: 3 }])]);
    expect(placed.some((p) => /\(continued\)$/.test(p.text))).toBe(false);
  });

  it("starts below a task name that wraps to two lines", () => {
    const long = "A task whose name is long enough to need two lines in a column of this width, really";
    exportReportPdf(templateStub, [sessionWith([{ name: long, during: 3 }])]);
    const heading = placed.find((p) => p.text === long)!;
    const sub = placed.find((p) => p.text === "DURING THE TASK")!;
    // One line is 4 mm, a second adds 3.5.
    expect(sub.y - heading.y).toBeGreaterThanOrEqual(7.5);
  });

  it("writes ½ in the report text", () => {
    exportReportPdf(templateStub, [sessionWith([{ name: "Task 1", during: 2 }])]);
    expect(placed.some((p) => p.text === "Meter 1: 1½")).toBe(true);
  });
});
