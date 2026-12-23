import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { TemplateWithRelations } from "@/types";
import { SUS_QUESTIONS } from "@/lib/sus";
import { activeOnly } from "@/lib/active-protocol";
import { pdfText } from "@/lib/pdf-text";
import type { CustomInstrument, CustomItem } from "@/types/database";

/** A blank grid to answer on paper. Returns where the next section starts. */
function renderQuestionnaire(doc: jsPDF, y: number, margin: number, q: CustomInstrument): number {
  const width = doc.internal.pageSize.getWidth() - margin * 2;
  const pageHeight = doc.internal.pageSize.getHeight();
  const points = Array.from({ length: q.scale_max - q.scale_min + 1 }, (_, i) => String(q.scale_min + i));
  const pointWidth = points.length > 7 ? 7 : 10;
  const statementWidth = width - 8 - points.length * pointWidth;

  const ends = (low: string, high: string) =>
    `${q.scale_min} = ${pdfText(low)}, ${q.scale_max} = ${pdfText(high)}.`;
  const statement = (item: CustomItem) =>
    [pdfText(item.text), item.low_anchor && item.high_anchor ? ends(item.low_anchor, item.high_anchor) : ""]
      .filter(Boolean)
      .join("\n");

  // Each text is measured in the type it is printed in.
  const lines = (text: string, size: number, style: string, max: number): string[] => {
    doc.setFontSize(size);
    doc.setFont("helvetica", style);
    return doc.splitTextToSize(text, max);
  };
  const name = lines(pdfText(q.name), 11, "bold", width);
  const instructions = q.instructions ? lines(pdfText(q.instructions), 8, "italic", width) : [];
  const anchors = lines(ends(q.low_anchor, q.high_anchor), 8, "normal", width);

  // As autotable makes them: 7 pt type is 2.84 mm a line, and 2 mm of padding.
  const heights = q.items.map((item) =>
    Math.max(7, lines(statement(item), 7, "normal", statementWidth - 4).length * 2.85 + 4),
  );
  // The heading with the table's head.
  const top = name.length * 4.5 + (instructions.length + anchors.length) * 3.5 + 8;
  const whole = top + heights.reduce((sum, h) => sum + h, 0);
  const bottom = pageHeight - 15;
  // On one page if it fits on one. A longer one starts where it is, as long as
  // its heading keeps the first row.
  const needed = 15 + whole <= bottom ? whole : top + (heights[0] ?? 7);
  if (y + needed > bottom) {
    doc.addPage();
    y = 15;
  }

  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text(name, margin, y);
  y += (name.length - 1) * 4.5 + 5;

  doc.setFontSize(8);
  if (instructions.length > 0) {
    doc.setFont("helvetica", "italic");
    doc.text(instructions, margin, y);
    y += instructions.length * 3.5;
  }
  doc.setFont("helvetica", "normal");
  doc.text(anchors, margin, y);
  y += (anchors.length - 1) * 3.5 + 2;

  autoTable(doc, {
    startY: y,
    head: [["#", "Statement", ...points]],
    body: q.items.map((item) => [String(item.number), statement(item), ...points.map(() => "")]),
    theme: "grid",
    margin: { left: margin, right: margin },
    styles: { fontSize: 7, cellPadding: 2, minCellHeight: 7 },
    headStyles: { fillColor: [60, 60, 60] },
    rowPageBreak: "avoid",
    columnStyles: Object.fromEntries([
      [0, { cellWidth: 8 }],
      [1, { cellWidth: statementWidth }],
      ...points.map((_, i) => [i + 2, { cellWidth: pointWidth, halign: "center", cellPadding: 1 }]),
    ]),
  });
  return (doc as any).lastAutoTable.finalY + 6;
}

export function exportTemplatePdf(template: TemplateWithRelations) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  let y = 15;

  // --- Header ---
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.text(template.name, pageWidth / 2, y, { align: "center" });
  y += 7;

  if (template.description) {
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    const lines = doc.splitTextToSize(template.description, pageWidth - margin * 2);
    doc.text(lines, pageWidth / 2, y, { align: "center" });
    y += lines.length * 4 + 4;
  }

  // --- Participant Info ---
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("Participant Information", margin, y);
  y += 2;

  const infoFields = [
    ["Participant:", ""],
    ["Date:", ""],
    ["Evaluator:", ""],
    ["Age:", ""],
    ["Gender:", ""],
    ["Tech Familiarity:", ""],
  ];

  autoTable(doc, {
    startY: y,
    head: [],
    body: infoFields,
    theme: "grid",
    margin: { left: margin, right: margin },
    styles: { fontSize: 9, cellPadding: 3 },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 35 },
      1: { cellWidth: pageWidth - margin * 2 - 35 },
    },
  });
  y = (doc as any).lastAutoTable.finalY + 6;

  // --- Recording Legend ---
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("Recording Legend", margin, y);
  y += 2;

  autoTable(doc, {
    startY: y,
    head: [["Code", "Meaning"]],
    body: [
      ["S", "Success — task completed correctly"],
      ["P", "Partial — task completed with issues"],
      ["F", "Failure — task not completed"],
    ],
    theme: "grid",
    margin: { left: margin, right: margin },
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [60, 60, 60] },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 20 } },
  });
  y = (doc as any).lastAutoTable.finalY + 2;

  doc.setFontSize(8);
  doc.setFont("helvetica", "italic");
  doc.text(
    "SEQ (Single Ease Question): After each task, ask \"How easy was this task?\" on a scale of 1 (very difficult) to 7 (very easy).",
    margin,
    y + 3,
  );
  y += 8;

  // --- Task Tables ---
  const groupMap = new Map((template.task_groups ?? []).map((g) => [g.id, g.name]));
  const groupedTasks = new Map<string, typeof template.template_tasks>();
  for (const task of template.template_tasks) {
    const groupName = task.group_id ? groupMap.get(task.group_id) ?? "Ungrouped" : "Ungrouped";
    if (!groupedTasks.has(groupName)) groupedTasks.set(groupName, []);
    groupedTasks.get(groupName)!.push(task);
  }

  const taskColumns = ["#", "Task", "Comp.", "Time", "Actions", "Optimal", "Errors", "Hesit.", "SEQ"];

  function renderTaskTable(title: string, tasks: typeof template.template_tasks) {
    if (tasks.length === 0) return;

    // Check if we need a new page
    if (y > doc.internal.pageSize.getHeight() - 40) {
      doc.addPage();
      y = 15;
    }

    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text(title, margin, y);
    y += 2;

    const body = tasks.map((t, i) => [
      `${i + 1}`,
      t.name,
      "", // Completion
      "", // Time
      "", // Actions
      t.optimal_actions != null ? String(t.optimal_actions) : "—",
      "", // Errors
      "", // Hesitations
      "", // SEQ
    ]);

    autoTable(doc, {
      startY: y,
      head: [taskColumns],
      body,
      theme: "grid",
      margin: { left: margin, right: margin },
      styles: { fontSize: 8, cellPadding: 2, minCellHeight: 8 },
      headStyles: { fillColor: [60, 60, 60] },
      columnStyles: {
        0: { cellWidth: 8 },
        1: { cellWidth: 50 },
        2: { cellWidth: 14 },
        3: { cellWidth: 16 },
        4: { cellWidth: 18 },
        5: { cellWidth: 18 },
        6: { cellWidth: 16 },
        7: { cellWidth: 14 },
        8: { cellWidth: 12 },
      },
    });
    y = (doc as any).lastAutoTable.finalY + 6;
  }

  for (const [groupName, tasks] of groupedTasks) {
    renderTaskTable(`${groupName} Tasks`, tasks);
  }

  // --- Error Types Legend ---
  if (template.template_error_types.length > 0) {
    if (y > doc.internal.pageSize.getHeight() - 40) {
      doc.addPage();
      y = 15;
    }

    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("Error Types", margin, y);
    y += 2;

    autoTable(doc, {
      startY: y,
      head: [["Code", "Description"]],
      body: template.template_error_types.map((e) => [e.code, e.label]),
      theme: "grid",
      margin: { left: margin, right: margin },
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [60, 60, 60] },
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 20 } },
    });
    y = (doc as any).lastAutoTable.finalY + 6;
  }

  // --- Error Detail Log ---
  if (y > doc.internal.pageSize.getHeight() - 50) {
    doc.addPage();
    y = 15;
  }

  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("Error Detail Log", margin, y);
  y += 2;

  autoTable(doc, {
    startY: y,
    head: [["Task #", "Error Code", "Time (s)", "Description"]],
    body: Array.from({ length: 10 }, () => ["", "", "", ""]),
    theme: "grid",
    margin: { left: margin, right: margin },
    styles: { fontSize: 8, cellPadding: 2, minCellHeight: 7 },
    headStyles: { fillColor: [60, 60, 60] },
    columnStyles: {
      0: { cellWidth: 18 },
      1: { cellWidth: 24 },
      2: { cellWidth: 20 },
    },
  });
  y = (doc as any).lastAutoTable.finalY + 6;

  // --- Hesitation & Think-Aloud Notes ---
  if (y > doc.internal.pageSize.getHeight() - 50) {
    doc.addPage();
    y = 15;
  }

  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("Hesitation & Think-Aloud Notes", margin, y);
  y += 2;

  autoTable(doc, {
    startY: y,
    head: [["Task #", "Time (s)", "Observation / Participant Quote"]],
    body: Array.from({ length: 10 }, () => ["", "", ""]),
    theme: "grid",
    margin: { left: margin, right: margin },
    styles: { fontSize: 8, cellPadding: 2, minCellHeight: 7 },
    headStyles: { fillColor: [60, 60, 60] },
    columnStyles: {
      0: { cellWidth: 18 },
      1: { cellWidth: 20 },
    },
  });
  y = (doc as any).lastAutoTable.finalY + 6;

  // --- SUS Questionnaire ---
  if (y > doc.internal.pageSize.getHeight() - 50) {
    doc.addPage();
    y = 15;
  }

  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("System Usability Scale (SUS)", margin, y);
  y += 2;

  doc.setFontSize(8);
  doc.setFont("helvetica", "italic");
  doc.text(
    "Rate each statement from 1 (Strongly Disagree) to 5 (Strongly Agree).",
    margin,
    y + 3,
  );
  y += 7;

  autoTable(doc, {
    startY: y,
    head: [["#", "Statement", "1", "2", "3", "4", "5"]],
    body: SUS_QUESTIONS.map((q, i) => [
      String(i + 1),
      q,
      "",
      "",
      "",
      "",
      "",
    ]),
    theme: "grid",
    margin: { left: margin, right: margin },
    styles: { fontSize: 7, cellPadding: 2, minCellHeight: 7 },
    headStyles: { fillColor: [60, 60, 60] },
    columnStyles: {
      0: { cellWidth: 8 },
      1: { cellWidth: 100 },
      2: { cellWidth: 10, halign: "center" },
      3: { cellWidth: 10, halign: "center" },
      4: { cellWidth: 10, halign: "center" },
      5: { cellWidth: 10, halign: "center" },
      6: { cellWidth: 10, halign: "center" },
    },
  });
  y = (doc as any).lastAutoTable.finalY + 6;

  // --- Questionnaires the evaluator wrote ---
  const own = activeOnly(template.custom_instruments).sort((a, b) => a.sort_order - b.sort_order);
  for (const questionnaire of own) {
    y = renderQuestionnaire(doc, y, margin, questionnaire);
  }

  // --- Interview Questions ---
  if (template.template_questions.length > 0) {
    if (y > doc.internal.pageSize.getHeight() - 40) {
      doc.addPage();
      y = 15;
    }

    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("Post-Test Interview Questions", margin, y);
    y += 6;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);

    for (const q of template.template_questions) {
      if (y > doc.internal.pageSize.getHeight() - 30) {
        doc.addPage();
        y = 15;
      }

      doc.setFont("helvetica", "bold");
      doc.text(`Q${q.sort_order + 1}: ${q.question_text}`, margin, y);
      y += 5;

      // Draw blank answer lines
      doc.setDrawColor(200, 200, 200);
      for (let line = 0; line < 3; line++) {
        doc.line(margin, y, pageWidth - margin, y);
        y += 6;
      }
      y += 3;
    }
  }

  // Save
  const safeName = template.name.replace(/[^a-zA-Z0-9]/g, "_").toLowerCase();
  doc.save(`${safeName}_observation_sheet.pdf`);
}
