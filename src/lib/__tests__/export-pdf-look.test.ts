// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TemplateWithRelations, TestSessionWithRelations } from "@/types";
import before from "./fixtures/export-texts.json";
import { fullSessions, fullTemplate } from "./helpers/full-study";
import { fills, fixDates, resetRecorder, saved, serveFonts, written, type Written } from "./helpers/pdf-recorder";
import { axisTicks } from "../pdf-charts";
import { colour, PAGE, TOKENS, type Kind } from "../pdf-theme";

/** Whole PDFs, with the real jsPDF, autotable and font files. */
vi.mock("jspdf", async (original) => (await import("./helpers/pdf-recorder")).recording(await original()));

let exportReportPdf: typeof import("../export-report-pdf").exportReportPdf;
let exportTemplatePdf: typeof import("../export-template-pdf").exportTemplatePdf;

beforeEach(async () => {
  resetRecorder();
  fixDates();
  // The theme keeps the fonts it loaded: each test starts without them.
  vi.resetModules();
  ({ exportReportPdf } = await import("../export-report-pdf"));
  ({ exportTemplatePdf } = await import("../export-template-pdf"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Header, footer and the name of the site, which the PDFs of before did not have. */
const furniture = (w: Written) => w.y > PAGE.bottom || (w.page > 1 && w.y < PAGE.top) || w.text === "Avalux";
const content = () => written.filter((w) => !furniture(w));

// Not those of the two logs of the sheet, whose rows are blank to be written in.
const HEAD_CELLS = new Set([
  "Task", "Comp.", "Time (s)", "Time", "Actions", "Optimal", "Errors", "Hesit.", "SEQ", "Description", "Note", "#", "Question", "Score",
  "Instrument", "Detail", "Statement", "Code", "Meaning", "Participant", "SUS Score", "Rating",
]);
/** The headings and heads of tables that end a page, with nothing of theirs under them. */
function lonely(): string[] {
  const found: string[] = [];
  for (let page = 1; page <= saved[0].pages; page++) {
    const here = content().filter((w) => w.page === page && w.text.trim());
    const end = Math.max(...here.map((w) => w.y));
    const last = here.filter((w) => end - w.y < 0.5);
    // Headings are set in 11.5 and 16 pt.
    if (last.some((w) => w.size === 11.5 || w.size === 16) || last.every((w) => HEAD_CELLS.has(w.text))) {
      found.push(`p${page} ${last.map((w) => w.text).join(" | ")}`);
    }
  }
  return found;
}

describe("the words and numbers of a full study", () => {
  const BAR_CHARTS = /^(Time vs Optimal \(seconds\)|Actions vs Optimal|Errors & Hesitations per Task|SEQ Ratings per Task|Average Time per Task \(s\)|Avg Errors & Hesitations per Task|Average SEQ Rating per Task)$/;
  // Heads are repeated where a table goes on, and the pages now end elsewhere.
  const HEADS = ["#QuestionScore", "TaskTime(s)Description", "TaskTime(s)Note", "InstrumentScoreDetail", "#Statement12345", "CodeDescription"];
  const running = (texts: string[]) =>
    HEADS.reduce((all, head) => all.split(head).join(""), texts.join("").replace(/\s+/g, ""));

  /** What the exports printed before they had a look, without what is not content. */
  function printedBefore(texts: string[]): string {
    const names = fullTemplate.template_tasks.map((t) => t.name);
    return running(
      texts
        // The five numbers of an axis.
        .filter((_, i) => ![1, 2, 3, 4, 5].some((n) => BAR_CHARTS.test(texts[i - n] ?? "")))
        // Task names were cut at 11 letters in the charts, and at 31 in the timeline.
        .map((t) => (/(\.\.\.|…)$/.test(t) ? names.find((n) => n.startsWith(t.replace(/(\.\.\.|…)$/, "").trim()))! : t)),
    );
  }
  function printedNow(): string {
    const comparison = written.findIndex((w) => w.text === "SUS Scores Comparison");
    // The tasks without a rating, whose empty rows the SEQ charts did not have.
    const unrated = new Set<Written>();
    written.forEach((title, from) => {
      if (title.text !== "SEQ Ratings per Task") return;
      const to = written.findIndex((w, i) => i > from && w.text === "SEQ (1-7)");
      const rows = written.slice(from + 1, to).filter((w) => w.align !== "center");
      const rated = rows.filter((w) => /^\d$/.test(w.text));
      for (const w of rows) if (!rated.some((r) => Math.abs(r.y - w.y) < 3)) unrated.add(w);
    });
    return running(
      content()
        .filter((w) => !unrated.has(w))
        // Only the numbers of an axis are centred on a line of their own.
        .filter((w) => w.align !== "center")
        // The rating beside each bar, so that its colour is not alone in saying it.
        .filter((w) => !(comparison >= 0 && written.indexOf(w) > comparison && /^(Excellent|Good|OK|Poor|Awful)$/.test(w.text)))
        .map((w) => w.text),
    );
  }

  it("are in the report as before, in the same order", async () => {
    serveFonts();
    await exportReportPdf(fullTemplate, fullSessions);
    expect(printedNow()).toBe(printedBefore(before.report));
  });

  it("are on the observation sheet as before, in the same order", async () => {
    serveFonts();
    await exportTemplatePdf(fullTemplate);
    expect(printedNow()).toBe(printedBefore(before.sheet));
  });
});

// ── studies that are hard to lay out ──

const LONG = "Avaliação da aplicação de bilhética dos transportes públicos: compra, validação e reembolso de títulos ".repeat(2).slice(0, 200);

function manyTasks(count: number): [TemplateWithRelations, TestSessionWithRelations[]] {
  const template = structuredClone(fullTemplate);
  const five = template.template_tasks;
  template.template_tasks = Array.from({ length: count }, (_, i) => ({
    ...structuredClone(five[i % 5]), id: `m${i}`, sort_order: i, name: `${i % 3 ? "" : "Comprar um bilhete simples e confirmar que ficou guardado, "}${five[i % 5].name} ${i + 1}`,
  }));
  const session = structuredClone(fullSessions[0]);
  session.task_results = template.template_tasks.map((t, i) => ({
    ...structuredClone(session.task_results[i % 5]), id: `r${i}`, task_id: t.id, sort_order: i, template_tasks: t,
  })) as never;
  return [template, [session]];
}
function longWords(): [TemplateWithRelations, TestSessionWithRelations[]] {
  const template = { ...structuredClone(fullTemplate), name: LONG, description: LONG.repeat(3) };
  template.template_tasks[0].name = LONG;
  template.template_questions[0].question_text = LONG;
  template.template_error_types[0].label = LONG.repeat(3);
  const sessions = structuredClone(fullSessions.slice(0, 2));
  sessions[0].participants!.name = LONG.slice(0, 120);
  sessions[0].evaluator_name = LONG.slice(0, 80);
  sessions[0].notes = `${LONG.repeat(60)}\nhttps://example.test/${"a".repeat(300)}`;
  sessions[0].interview_answers[0].answer_text = LONG.repeat(40);
  sessions[0].task_results[0].template_tasks = template.template_tasks[0] as never;
  sessions[0].task_results[0].error_logs[0].description = LONG.repeat(12);
  (sessions[0].task_results[1].task_question_answers as { answer_text: string }[])[0].answer_text = LONG.repeat(50);
  return [template, sessions];
}
const withoutSus = (): [TemplateWithRelations, TestSessionWithRelations[]] => [
  fullTemplate,
  fullSessions.map((s) => ({ ...s, sus_answers: [], instrument_answers: [] })),
];
const nothing = (): [TemplateWithRelations, TestSessionWithRelations[]] => [
  { ...fullTemplate, description: null, task_groups: [], template_tasks: [], template_error_types: [], template_questions: [], custom_instruments: [] },
  [],
];

describe.each([
  ["a full study", () => [fullTemplate, fullSessions] as const],
  ["64 tasks", () => manyTasks(64)],
  ["words that go on and on", longWords],
  ["a study without questionnaires", withoutSus],
  ["a study with nothing in it yet", nothing],
])("the pages of %s", (_name, study) => {
  describe.each(["the site's font", "Helvetica"])("in %s", (font) => {
    it.each(["report", "sheet"])("%s: nothing leaves the margins or lies on something else, and no page is empty", async (kind) => {
      if (font !== "Helvetica") serveFonts();
      else vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
      const [template, sessions] = study();
      if (kind === "report") await exportReportPdf(template, sessions as TestSessionWithRelations[]);
      else await exportTemplatePdf(template);

      const outside = written.filter((w) => w.left < PAGE.margin - 0.1 || w.right > PAGE.width - PAGE.margin + 0.1);
      expect(outside.map((w) => `p${w.page} ${w.text}`)).toEqual([]);
      const below = content().filter((w) => w.y > PAGE.bottom);
      expect(below).toEqual([]);

      const [{ pages }] = saved;
      const used = new Set(content().map((w) => w.page));
      expect([...used].sort((a, b) => a - b)).toEqual(Array.from({ length: pages }, (_, i) => i + 1));

      const height = (w: Written) => w.size * 0.3528 * 0.62;
      const meeting: string[] = [];
      for (let page = 1; page <= pages; page++) {
        const here = written.filter((w) => w.page === page && w.text.trim());
        here.forEach((a, i) => {
          for (const b of here.slice(i + 1)) {
            const apart = a.right <= b.left + 0.05 || b.right <= a.left + 0.05 || a.y <= b.y - height(b) || b.y <= a.y - height(a);
            if (!apart) meeting.push(`p${page} "${a.text}" on "${b.text}"`);
          }
        });
      }
      expect(meeting).toEqual([]);

      expect(lonely()).toEqual([]);
    });
  });
});

describe("what stands together", () => {
  const NAME = "Comprar um bilhete simples para o aeroporto e confirmar que ficou guardado na aplicação antes de sair ";
  /** A study whose first rows are tall, begun `lines` lines further down. */
  function tall(lines: number, times: number): [TemplateWithRelations, TestSessionWithRelations[]] {
    const template = structuredClone(fullTemplate);
    template.description = "Line\n".repeat(lines).trim() || null;
    template.template_tasks[0].name = NAME.repeat(times);
    for (const task of template.template_tasks) task.group_id = null;
    template.template_error_types = [{ ...template.template_error_types[0], label: NAME.repeat(times * 2) }];
    const session = structuredClone(fullSessions[0]);
    session.task_results = session.task_results.slice(0, 2);
    session.task_results[0].template_tasks = { ...session.task_results[0].template_tasks, name: template.template_tasks[0].name };
    session.notes = null;
    return [template, [session]];
  }

  it.each([3, 6])("no heading and no head of a table ends a page, wherever it falls (first rows of %i names)", async (times) => {
    serveFonts();
    for (let lines = 0; lines < 60; lines += 1) {
      const [template, sessions] = tall(lines, times);
      for (const print of [() => exportReportPdf(template, sessions), () => exportTemplatePdf(template)]) {
        resetRecorder();
        await print();
        expect(lonely(), `${lines} lines above`).toEqual([]);
      }
    }
  }, 60_000);

  it("a first row about as tall as a page begins under its head", async () => {
    serveFonts();
    for (let lines = 70; lines <= 90; lines++) {
      resetRecorder();
      const session = structuredClone(fullSessions[0]);
      session.task_results[0].error_logs = [{ ...session.task_results[0].error_logs[0], description: Array.from({ length: lines }, (_, i) => `Row ${i + 1}`).join("\n") }];
      await exportReportPdf(fullTemplate, [session]);
      const page = (text: string) => written.find((w) => w.text === text)!.page;
      expect(page("Row 1"), `${lines} lines`).toBe(page("Error Log"));
      expect(written.filter((w) => /^Row \d+$/.test(w.text))).toHaveLength(lines);
      expect(content().filter((w) => w.y > PAGE.bottom)).toEqual([]);
      expect(lonely()).toEqual([]);
    }
  }, 60_000);

  it("the first task of the answers is under their heading, however long it is", async () => {
    serveFonts();
    for (let lines = 5; lines <= 90; lines += 1) {
      resetRecorder();
      const session = structuredClone(fullSessions[0]);
      const first = session.task_results.find((r) => r.template_tasks.task_questions!.some((q) => q.question_type === "open"))!;
      session.task_results = [first];
      const open = first.template_tasks.task_questions!.find((q) => q.question_type === "open")!;
      first.task_question_answers!.find((a) => a.question_id === open.id)!.answer_text = Array.from({ length: lines }, (_, i) => `Said ${i + 1}`).join("\n");
      await exportReportPdf(fullTemplate, [session]);
      const heading = written.find((w) => w.text === "Task Questions & Answers")!;
      const name = written.find((w) => w.text === first.template_tasks.name && w.size === 9 && written.indexOf(w) > written.indexOf(heading))!;
      expect(name.page, `${lines} lines`).toBe(heading.page);
      expect(written.filter((w) => /^Said \d+$/.test(w.text))).toHaveLength(lines);
      expect(content().filter((w) => w.y > PAGE.bottom)).toEqual([]);
      expect(lonely()).toEqual([]);
    }
  }, 60_000);
});

describe("a long description", () => {
  const words = (length: number) => Array.from({ length: Math.ceil(length / 7) }, (_, i) => `w${String(i).padStart(5, "0")}`).join(" ");
  it.each([
    ["of 5000 characters", words(5000)],
    ["of 9000 characters", words(9000)],
    ["of 60 short lines", Array.from({ length: 60 }, (_, i) => `Line ${i + 1}`).join("\n")],
    ["that is one long word", "https://example.test/" + "abcdefghij".repeat(200)],
  ])("%s goes on under the band, and nothing of it is lost", async (_which, description) => {
    serveFonts();
    await exportReportPdf({ ...fullTemplate, description }, []);
    const end = written.findIndex((w) => w.text === "Summary");
    const start = written.findIndex((w) => w.text.startsWith("Generated:")) + 1;
    const lines = written.slice(start, end);
    expect(lines.map((w) => w.text).join("").replace(/\s/g, "")).toBe(description.replace(/\s/g, ""));
    expect(lines.filter((w) => w.y > PAGE.bottom)).toEqual([]);
    // Six lines in the band, and then a wider column.
    expect(lines[6].y - lines[5].y).toBeGreaterThan(lines[5].y - lines[4].y + 1);
    expect(lines[6].page).toBe(1);
    expect(lonely()).toEqual([]);
  });

  it("of short lines keeps them apart", async () => {
    serveFonts();
    const description = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}`).join("\n");
    await exportReportPdf({ ...fullTemplate, description }, []);
    expect(written.filter((w) => /^Line \d+$/.test(w.text))).toHaveLength(60);
  });
});

describe("the charts", () => {
  it("say a SUS score of 0, and draw it", async () => {
    serveFonts();
    const session = structuredClone(fullSessions[0]);
    session.sus_answers = session.sus_answers.map((a) => ({ ...a, score: a.question_number % 2 ? 1 : 5 }));
    await exportReportPdf(fullTemplate, [session]);
    const chart = written.slice(written.findIndex((w) => w.text === "SUS Scores Comparison"));
    for (const name of [session.participants!.name!, "Average"]) {
      const i = chart.findIndex((w) => w.text === name);
      expect(chart.slice(i + 1, i + 3).map((w) => w.text)).toEqual(["0", "Awful"]);
      expect(chart[i + 1].y).toBeCloseTo(chart[i].y, 0);
    }
  });

  it("keep the row of a task without a SEQ rating, beside the same task", async () => {
    serveFonts();
    const session = structuredClone(fullSessions[0]);
    session.task_results[1].seq_rating = null;
    await exportReportPdf(fullTemplate, [session]);
    const after = (title: string) => {
      const from = written.findIndex((w) => w.text === title);
      return session.task_results.slice(0, 5).map((r) => {
        const word = r.template_tasks.name.split(" ").slice(0, 2).join(" ");
        return written.slice(from).find((w) => w.text.startsWith(word))!.y;
      });
    };
    expect(after("SEQ Ratings per Task")).toEqual(after("Errors & Hesitations per Task"));
  });
});

describe("the consent texts", () => {
  /** One session with `notes` lines above and a consent text of `lines`; nothing is completed. */
  const study = (notes: number, lines: number) =>
    [{
      ...structuredClone(fullSessions[0]), status: "in_progress", task_results: [], interview_answers: [], sus_answers: [], instrument_answers: [],
      notes: Array.from({ length: notes }, (_, i) => `Note ${i + 1}`).join("\n"),
      consent_text: Array.from({ length: lines }, (_, i) => `Clause ${i + 1}`).join("\n"), consent_text_kept: true,
    }] as never as TestSessionWithRelations[];
  const found = (text: string) => written.find((w) => w.text === text)!;

  it.each([10, 2])("follow what stands before them only with their title and three lines of %i", async (lines) => {
    serveFonts();
    const own: number[] = [];
    const follows: number[] = [];
    for (let notes = 1; notes <= 45; notes++) {
      resetRecorder();
      await exportReportPdf(fullTemplate, study(notes, lines));
      const heading = found("Consent texts");
      const last = found(`Clause ${Math.min(3, lines)}`);
      expect(last.page, `${notes} notes`).toBe(heading.page);
      expect(found("Version 1: session 1").page).toBe(heading.page);
      (found(`Note ${notes}`).page === heading.page ? follows : own).push(notes);
    }
    expect(follows).toContain(1);
    // A page of their own only when they would not have fitted.
    expect(own.length).toBeGreaterThan(0);
    expect(own.length).toBeLessThan(12);
  });

  it.each([1, 3, 4, 6, 20])("never leave their note alone on a page (%i lines)", async (lines) => {
    serveFonts();
    for (let notes = 1; notes <= 45; notes++) {
      resetRecorder();
      await exportReportPdf(fullTemplate, study(notes, lines));
      const note = written.find((w) => w.text.startsWith("Session numbers are those"))!;
      expect(note.page, `${notes} notes`).toBe(found(`Clause ${lines}`).page);
    }
  });

  it("follow the last chart of a full study", async () => {
    serveFonts();
    await exportReportPdf(fullTemplate, fullSessions);
    expect(found("Consent texts").page).toBe(found("SUS Scores Comparison").page);
  });
});

describe("the shape in the corner", () => {
  /** The kind whose pale colour a page has. */
  const kindOf = (page: number) =>
    (["templates", "participants", "sessions", "analytics"] as Kind[]).filter((kind) => {
      const pale = colour(kind).map((c) => Math.round(255 + (c - 255) * 0.13)).join();
      return fills.some((f) => f.page === page && f.rgb === pale);
    });

  it("is of what the page begins with, not of what begins further down", async () => {
    serveFonts();
    await exportReportPdf(fullTemplate, fullSessions);
    const page = (text: string) => written.find((w) => w.text === text)!.page;
    expect(kindOf(page("Session 2: Tomás Reis"))).toEqual(["sessions"]);
    expect(kindOf(page("Overall Analysis"))).toEqual(["analytics"]);
    expect(kindOf(page("Consent texts"))).toEqual(["analytics"]);
  });

  it("is of the consent texts where they go on over a page", async () => {
    serveFonts();
    const [session] = fullSessions;
    await exportReportPdf(fullTemplate, [{ ...session, consent_text: "Clause\n".repeat(200) } as never]);
    expect(kindOf(saved[0].pages)).toEqual(["participants"]);
  });
});

describe("the document", () => {
  it("is in the font of the site, which is asked for once", async () => {
    const fetched = serveFonts();
    await exportTemplatePdf(fullTemplate);
    await exportReportPdf(fullTemplate, fullSessions);
    expect(fetched).toHaveBeenCalledTimes(3);
    expect(new Set(written.map((w) => w.font))).toEqual(new Set(["Atkinson Hyperlegible Next"]));
  });

  it.each([
    ["offline", () => Promise.reject(new Error("offline"))],
    ["given the page of the app in place of the file", async () => new Response("<!doctype html><html></html>")],
  ])("is in Helvetica when %s, and asks again the next time", async (_when, answer) => {
    vi.stubGlobal("fetch", vi.fn(answer));
    await exportTemplatePdf(fullTemplate);
    expect(new Set(written.map((w) => w.font))).toEqual(new Set(["helvetica"]));
    expect(saved).toHaveLength(1);
    resetRecorder();
    serveFonts();
    await exportTemplatePdf(fullTemplate);
    expect(written[0].font).toBe("Atkinson Hyperlegible Next");
  });

  it("says its title and its language", async () => {
    serveFonts();
    await exportReportPdf({ ...fullTemplate, name: "Bilhete" }, []);
    const file = new TextDecoder("latin1").decode(saved[0].bytes);
    expect(file).toContain("/Title (Bilhete: Usability Test Report)");
    expect(file).toContain("/Lang (en)");
    expect(file).toContain("/DisplayDocTitle true");
    expect(saved[0].name).toBe("bilhete_report.pdf");
  });

  it("numbers its pages and names the site and the day on each", async () => {
    serveFonts();
    await exportReportPdf(fullTemplate, fullSessions);
    const [{ pages }] = saved;
    for (let page = 1; page <= pages; page++) {
      const foot = written.filter((w) => w.page === page && w.y > PAGE.bottom).map((w) => w.text);
      expect(foot).toEqual(["avalux.pt", "2026-10-01", `Page ${page} of ${pages}`]);
    }
  });
});

describe("the colours", () => {
  const css = readFileSync("src/index.css", "utf8");
  it.each(Object.entries(TOKENS))("%s is the one of the site", (name, value) => {
    // The first is the light one.
    expect(css.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))?.[1]).toBe(value);
  });

  it("of text can be read on every ground it stands on", () => {
    const light = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string) => {
      const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
      return (high + 0.05) / (low + 0.05);
    };
    const { card, foreground, templates } = TOKENS;
    const muted = TOKENS["muted-foreground"];
    for (const [text, ground] of [
      [foreground, card], [muted, card], [templates, card],
      [foreground, TOKENS["templates-soft"]], [muted, TOKENS["templates-soft"]], [templates, TOKENS["templates-soft"]],
      [foreground, TOKENS["participants-soft"]], [foreground, TOKENS["sessions-soft"]], [foreground, TOKENS["analytics-soft"]],
    ]) {
      expect(contrast(text, ground), `${text} on ${ground}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("the numbers under a chart", () => {
  it("are round and reach the longest bar", () => {
    expect(axisTicks(131.6)).toEqual([0, 50, 100, 150]);
    expect(axisTicks(1.6)).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(axisTicks(20)).toEqual([0, 5, 10, 15, 20]);
  });

  it("are whole where only whole things are counted", () => {
    expect(axisTicks(1, true)).toEqual([0, 1]);
    expect(axisTicks(3, true)).toEqual([0, 1, 2, 3]);
  });
});
