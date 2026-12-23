import type { TemplateWithRelations } from "@/types";
import { SUS_QUESTIONS } from "@/lib/sus";
import { activeOnly } from "@/lib/active-protocol";
import { CONTENT_WIDTH, PAGE, Pdf } from "@/lib/pdf-theme";
import type { CustomInstrument, CustomItem } from "@/types/database";

// The sheet is printed, often in black and white, and written on by hand:
// nothing coloured lies where somebody writes, and no box is smaller than what
// a pen needs.

/** The rows and the head of a grid of statements. */
const STATEMENTS = { size: 7.5, padding: 1.9, minRow: 7 };
/** The head of such a grid, as autotable makes it: 7.5 pt and its padding. */
const GRID_HEAD = 6.85;
const NOTE = 8;

/** The head of a grid with its points, which take the same width on every sheet. */
function pointColumns(points: string[]) {
  const pointWidth = points.length > 7 ? 7 : 10;
  const statement = CONTENT_WIDTH - 8 - points.length * pointWidth;
  return {
    statement,
    head: [["#", "Statement", ...points]],
    widths: Object.fromEntries([[0, 8], [1, statement], ...points.map((_, i) => [i + 2, pointWidth])]) as Record<number, number>,
    centre: points.map((_, i) => i + 2),
  };
}

/** A blank grid to answer on paper. */
function renderQuestionnaire(pdf: Pdf, q: CustomInstrument) {
  const points = Array.from({ length: q.scale_max - q.scale_min + 1 }, (_, i) => String(q.scale_min + i));
  const { statement: statementWidth, ...columns } = pointColumns(points);

  const ends = (low: string, high: string) => `${q.scale_min} = ${low}, ${q.scale_max} = ${high}.`;
  const statement = (item: CustomItem) =>
    [item.text, item.low_anchor && item.high_anchor ? ends(item.low_anchor, item.high_anchor) : ""]
      .filter(Boolean)
      .join("\n");

  const heights = q.items.map((item) =>
    Math.max(STATEMENTS.minRow, pdf.rowHeight([statement(item)], [statementWidth], STATEMENTS)),
  );
  const above = [q.instructions ?? "", ends(q.low_anchor, q.high_anchor)]
    .filter(Boolean)
    .reduce((sum, text) => sum + pdf.textHeight(pdf.wrap(text, CONTENT_WIDTH, { size: NOTE }).length, NOTE), 1 + GRID_HEAD);
  // On one page if it fits on one. A longer one starts where it is, as long as
  // its heading keeps the first row.
  const whole = above + heights.reduce((sum, h) => sum + h, 0);
  const heading = pdf.headingHeight(q.name);
  const keep = heading + whole <= PAGE.bottom - PAGE.top ? whole : above + (heights[0] ?? STATEMENTS.minRow);

  pdf.heading(q.name, "participants", { keep });
  if (q.instructions) pdf.paragraph(q.instructions, { size: NOTE, style: "italic" });
  pdf.paragraph(ends(q.low_anchor, q.high_anchor), { size: NOTE });
  pdf.y += 1;
  pdf.table({
    kind: "participants",
    ...columns,
    body: q.items.map((item) => [String(item.number), statement(item), ...points.map(() => "")]),
    boxes: true,
    ...STATEMENTS,
  });
}

export async function exportTemplatePdf(template: TemplateWithRelations) {
  const pdf = await Pdf.create(template.name, "Observation Sheet");
  pdf.formTitle(template.name, template.description);

  // --- Participant Info ---
  pdf.heading("Participant Information", "participants");
  pdf.table({
    kind: "participants",
    head: [],
    body: ["Participant:", "Date:", "Evaluator:", "Age:", "Gender:", "Tech Familiarity:"].map((label) => [label, ""]),
    widths: { 0: 35 },
    bold: (_row, column) => column === 0,
    boxes: true,
    size: 9,
    padding: 3,
  });

  // --- Recording Legend ---
  pdf.heading("Recording Legend", "sessions", { keep: 30 });
  pdf.table({
    kind: "sessions",
    head: [["Code", "Meaning"]],
    body: [
      ["S", "Success — task completed correctly"],
      ["P", "Partial — task completed with issues"],
      ["F", "Failure — task not completed"],
    ],
    widths: { 0: 20 },
    bold: (_row, column) => column === 0,
  });
  pdf.y += 1.5;
  pdf.paragraph(
    "SEQ (Single Ease Question): After each task, ask \"How easy was this task?\" on a scale of 1 (very difficult) to 7 (very easy).",
    { size: NOTE, style: "italic" },
  );

  // --- Task Tables ---
  const groupMap = new Map((template.task_groups ?? []).map((g) => [g.id, g.name]));
  const groupedTasks = new Map<string, typeof template.template_tasks>();
  for (const task of template.template_tasks) {
    const groupName = task.group_id ? groupMap.get(task.group_id) ?? "Ungrouped" : "Ungrouped";
    if (!groupedTasks.has(groupName)) groupedTasks.set(groupName, []);
    groupedTasks.get(groupName)!.push(task);
  }
  for (const [groupName, tasks] of groupedTasks) {
    pdf.heading(`${groupName} Tasks`, "templates");
    pdf.table({
      kind: "templates",
      head: [["#", "Task", "Comp.", "Time", "Actions", "Optimal", "Errors", "Hesit.", "SEQ"]],
      body: tasks.map((t, i) => [
        `${i + 1}`,
        t.name,
        "", // Completion
        "", // Time
        "", // Actions
        t.optimal_actions != null ? String(t.optimal_actions) : "—",
        "", // Errors
        "", // Hesitations
        "", // SEQ
      ]),
      widths: { 0: 8, 1: 63, 2: 15, 3: 17, 4: 18, 5: 18, 6: 16, 7: 14, 8: 13 },
      centre: [2, 3, 4, 5, 6, 7, 8],
      boxes: true,
      padding: 2,
      minRow: 8,
    });
  }

  // --- Error Types Legend ---
  if (template.template_error_types.length > 0) {
    // Whole on one page, unless it is a page long.
    pdf.heading("Error Types", "sessions", { keep: 7 * (Math.min(template.template_error_types.length, 15) + 1) });
    pdf.table({
      kind: "sessions",
      head: [["Code", "Description"]],
      body: template.template_error_types.map((e) => [e.code, e.label]),
      widths: { 0: 20 },
      bold: (_row, column) => column === 0,
    });
  }

  // --- Error Detail Log ---
  pdf.heading("Error Detail Log", "sessions", { keep: 35 });
  pdf.table({
    kind: "sessions",
    head: [["Task #", "Error Code", "Time (s)", "Description"]],
    body: Array.from({ length: 10 }, () => ["", "", "", ""]),
    widths: { 0: 18, 1: 24, 2: 20 },
    boxes: true,
    minRow: 7.25,
  });

  // --- Hesitation & Think-Aloud Notes ---
  pdf.heading("Hesitation & Think-Aloud Notes", "sessions", { keep: 35 });
  pdf.table({
    kind: "sessions",
    head: [["Task #", "Time (s)", "Observation / Participant Quote"]],
    body: Array.from({ length: 10 }, () => ["", "", ""]),
    widths: { 0: 18, 1: 20 },
    boxes: true,
    minRow: 7.25,
  });

  // --- SUS Questionnaire ---
  pdf.heading("System Usability Scale (SUS)", "participants", {
    keep: pdf.textHeight(1, NOTE) + 1 + GRID_HEAD + STATEMENTS.minRow * SUS_QUESTIONS.length,
  });
  pdf.paragraph("Rate each statement from 1 (Strongly Disagree) to 5 (Strongly Agree).", { size: NOTE, style: "italic" });
  pdf.y += 1;
  const { statement: _width, ...columns } = pointColumns(["1", "2", "3", "4", "5"]);
  pdf.table({
    kind: "participants",
    ...columns,
    body: SUS_QUESTIONS.map((q, i) => [String(i + 1), q, "", "", "", "", ""]),
    boxes: true,
    ...STATEMENTS,
  });

  // --- Questionnaires the evaluator wrote ---
  const own = activeOnly(template.custom_instruments).sort((a, b) => a.sort_order - b.sort_order);
  for (const questionnaire of own) renderQuestionnaire(pdf, questionnaire);

  // --- Interview Questions ---
  if (template.template_questions.length > 0) {
    const asked = { size: 9, style: "bold" } as const;
    pdf.heading("Post-Test Interview Questions", "participants", { keep: 30 });
    for (const q of template.template_questions) {
      const text = `Q${q.sort_order + 1}: ${q.question_text}`;
      pdf.room(pdf.textHeight(pdf.wrap(text, CONTENT_WIDTH, asked).length, asked.size) + 18);
      pdf.paragraph(text, asked);
      pdf.writingLines(3, 6);
      pdf.y += 3;
    }
  }

  const safeName = template.name.replace(/[^a-zA-Z0-9]/g, "_").toLowerCase();
  pdf.save(`${safeName}_observation_sheet.pdf`);
}
