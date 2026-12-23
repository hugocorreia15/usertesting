import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type {
  TemplateWithRelations,
  TestSessionWithRelations,
  TaskResultWithRelations,
} from "@/types";
import { SUS_QUESTIONS, calculateSusScore, getSusLabel } from "@/lib/sus";
import { scoreTlx, scoreUeqS } from "@/lib/instruments";
import { customKey, formatScore } from "@/lib/custom-instruments";
import { customDefinitionsOf, scorersFor } from "@/lib/questionnaires";
import { pdfText } from "@/lib/pdf-text";
import { hasMeasuredTime } from "@/lib/metrics";
import { susConfidenceInterval95 } from "@/lib/stats";
import { numberAnswerText, reportedQuestions } from "@/lib/answer-state";
import { participantName } from "@/lib/participant-name";
import { consentLine, consentVersions, type ConsentVersion } from "@/lib/consent-record";

// ── Chart colors ──────────────────────────────────────
const C = {
  primary: [99, 102, 241] as RGB,     // indigo
  secondary: [20, 184, 166] as RGB,   // teal
  tertiary: [139, 92, 246] as RGB,    // purple
  warning: [245, 158, 11] as RGB,     // amber
  danger: [239, 68, 68] as RGB,       // red
  muted: [148, 163, 184] as RGB,      // slate
  success: [34, 197, 94] as RGB,      // green
};

type RGB = [number, number, number];

const PIE_PALETTE: RGB[] = [C.primary, C.secondary, C.danger, C.muted, C.tertiary];

// ── Chart drawing helpers ──────────────────────────────────────

function ensureSpace(doc: jsPDF, y: number, needed: number): number {
  if (y + needed > doc.internal.pageSize.getHeight() - 15) {
    doc.addPage();
    return 15;
  }
  return y;
}

/** How tall autoTable makes a row of 7 pt cells with 2 mm of padding. */
function rowHeight(doc: jsPDF, cells: string[], widths: number[]): number {
  doc.setFontSize(7);
  doc.setFont("helvetica", "normal");
  const lines = cells.map((cell, i) => doc.splitTextToSize(cell, widths[i] - 4).length);
  return Math.max(...lines) * 2.85 + 4;
}

function drawBarChart(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  data: { label: string; values: { value: number; color: RGB; name: string }[] }[],
  title: string,
  yAxisLabel?: string,
) {
  const margin = { left: 25, bottom: 35, top: 18, right: 10 };
  const chartW = w - margin.left - margin.right;
  const chartH = h - margin.top - margin.bottom;
  const chartX = x + margin.left;
  const chartY = y + margin.top;

  // Title
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text(title, x + w / 2, y + 5, { align: "center" });

  // Y-axis label
  if (yAxisLabel) {
    doc.setFontSize(6);
    doc.setFont("helvetica", "normal");
    doc.text(yAxisLabel, x + 2, chartY + chartH / 2, { angle: 90 });
  }

  // Find max value
  const maxVal = Math.max(1, ...data.flatMap((d) => d.values.map((v) => v.value)));

  // Grid lines
  doc.setDrawColor(220, 220, 220);
  doc.setLineWidth(0.1);
  const gridSteps = 4;
  doc.setFontSize(6);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(120, 120, 120);
  for (let i = 0; i <= gridSteps; i++) {
    const gy = chartY + chartH - (i / gridSteps) * chartH;
    doc.line(chartX, gy, chartX + chartW, gy);
    const val = Math.round((maxVal / gridSteps) * i);
    doc.text(String(val), chartX - 2, gy + 1, { align: "right" });
  }
  doc.setTextColor(0, 0, 0);

  // Bars
  const groupCount = data.length;
  const barsPerGroup = data[0]?.values.length ?? 1;
  const groupWidth = chartW / groupCount;
  const barGap = 1;
  const barWidth = Math.min(12, (groupWidth - barGap * (barsPerGroup + 1)) / barsPerGroup);
  const groupBarWidth = barWidth * barsPerGroup + barGap * (barsPerGroup - 1);

  for (let gi = 0; gi < groupCount; gi++) {
    const group = data[gi];
    const groupX = chartX + gi * groupWidth + (groupWidth - groupBarWidth) / 2;

    for (let bi = 0; bi < group.values.length; bi++) {
      const val = group.values[bi];
      const barH = (val.value / maxVal) * chartH;
      const bx = groupX + bi * (barWidth + barGap);
      const by = chartY + chartH - barH;

      doc.setFillColor(...val.color);
      doc.roundedRect(bx, by, barWidth, barH, 1, 1, "F");

      // Value label on top
      if (val.value > 0) {
        doc.setFontSize(5);
        doc.setFont("helvetica", "normal");
        doc.text(String(Math.round(val.value * 10) / 10), bx + barWidth / 2, by - 1, { align: "center" });
      }
    }

    // X-axis label
    doc.setFontSize(5);
    doc.setFont("helvetica", "normal");
    const labelText = group.label.length > 12 ? group.label.substring(0, 11) + "..." : group.label;
    doc.text(labelText, chartX + gi * groupWidth + groupWidth / 2, chartY + chartH + 4, {
      align: "center",
      angle: -25,
    });
  }

  // Legend (centered)
  const legendY = chartY + chartH + 18;
  const legendNames = data[0]?.values.map((v) => v.name) ?? [];
  const legendColors = data[0]?.values.map((v) => v.color) ?? [];
  doc.setFontSize(6);
  // Calculate total legend width first
  const itemWidths = legendNames.map((name) => 4 + 3 + doc.getTextWidth(name)); // swatch + gap + text
  const legendGap = 8;
  const totalLegendW = itemWidths.reduce((sum, iw) => sum + iw, 0) + legendGap * (legendNames.length - 1);
  let legendX = x + w / 2 - totalLegendW / 2;
  for (let i = 0; i < legendNames.length; i++) {
    doc.setFillColor(...legendColors[i]);
    doc.roundedRect(legendX, legendY - 2, 4, 3, 0.5, 0.5, "F");
    doc.text(legendNames[i], legendX + 6, legendY, { align: "left" });
    legendX += itemWidths[i] + legendGap;
  }
}

function drawPieChart(
  doc: jsPDF,
  cx: number,
  cy: number,
  radius: number,
  data: { label: string; value: number; color: RGB }[],
  title: string,
) {
  // Title
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text(title, cx, cy - radius - 8, { align: "center" });

  const total = data.reduce((s, d) => s + d.value, 0);
  if (total === 0) return;

  let startAngle = -Math.PI / 2;
  const segments = 60;

  for (const slice of data) {
    const sliceAngle = (slice.value / total) * 2 * Math.PI;
    const endAngle = startAngle + sliceAngle;

    // Draw filled arc using small triangles
    doc.setFillColor(...slice.color);
    for (let i = 0; i < segments; i++) {
      const a1 = startAngle + (sliceAngle * i) / segments;
      const a2 = startAngle + (sliceAngle * (i + 1)) / segments;
      const x1 = cx + radius * Math.cos(a1);
      const y1 = cy + radius * Math.sin(a1);
      const x2 = cx + radius * Math.cos(a2);
      const y2 = cy + radius * Math.sin(a2);
      doc.triangle(cx, cy, x1, y1, x2, y2, "F");
    }

    // Label
    const midAngle = startAngle + sliceAngle / 2;
    const labelR = radius + 8;
    const lx = cx + labelR * Math.cos(midAngle);
    const ly = cy + labelR * Math.sin(midAngle);
    const pct = Math.round((slice.value / total) * 100);
    doc.setFontSize(6);
    doc.setFont("helvetica", "normal");
    doc.text(`${slice.label} (${pct}%)`, lx, ly, {
      align: midAngle > Math.PI / 2 && midAngle < (3 * Math.PI) / 2 ? "right" : "left",
    });

    startAngle = endAngle;
  }
}

function drawHorizontalBarChart(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  data: { label: string; value: number; color: RGB }[],
  title: string,
) {
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text(title, x + w / 2, y + 5, { align: "center" });

  const maxVal = Math.max(1, ...data.map((d) => d.value));
  const barAreaY = y + 12;
  const barAreaH = h - 16;
  const labelWidth = 50;
  const barAreaW = w - labelWidth - 10;
  const barH = Math.min(8, (barAreaH - 4) / data.length);
  const gap = 2;

  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    const by = barAreaY + i * (barH + gap);
    const bw = (item.value / maxVal) * barAreaW;

    // Label
    doc.setFontSize(6);
    doc.setFont("helvetica", "normal");
    const label = item.label.length > 20 ? item.label.substring(0, 19) + "..." : item.label;
    doc.text(label, x + labelWidth - 2, by + barH / 2 + 1, { align: "right" });

    // Bar
    doc.setFillColor(...item.color);
    doc.roundedRect(x + labelWidth, by, Math.max(1, bw), barH, 1, 1, "F");

    // Value
    doc.setFontSize(5);
    doc.text(String(Math.round(item.value * 10) / 10), x + labelWidth + bw + 2, by + barH / 2 + 1);
  }
}

// ── Main export function ──────────────────────────────────────

export function exportReportPdf(
  template: TemplateWithRelations,
  allSessions: TestSessionWithRelations[],
) {
  // Pilots rehearse an unapproved protocol; they are excluded here exactly as
  // they are from the template's analytics, so the report and the dashboard
  // never disagree.
  const sessions = allSessions.filter((s) => !s.is_pilot);
  // Consent texts are numbered over every session, pilots included, exactly as
  // the data export numbers them, so "text version 2" here is version 2 in
  // consent_texts.csv.
  const { versions: consentTexts, versionOf } = consentVersions(allSessions);
  // The evaluator's own questionnaires, earlier versions that were answered
  // included. NASA-TLX and UEQ-S have their own rows below.
  const definitions = customDefinitionsOf(template, sessions);
  const ownScorers = scorersFor(
    [],
    definitions,
    sessions.flatMap((s) => s.instrument_answers ?? []),
  ).filter((q) => q.own);
  const sources = new Map<string, string | null>(definitions.map((c) => [customKey(c.id), c.source]));
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  let y = 15;

  // --- Title Page / Header ---
  doc.setFontSize(18);
  doc.setFont("helvetica", "bold");
  doc.text(template.name, pageWidth / 2, y, { align: "center" });
  y += 8;

  doc.setFontSize(13);
  doc.setFont("helvetica", "normal");
  doc.text("Usability Test Report", pageWidth / 2, y, { align: "center" });
  y += 6;

  doc.setFontSize(9);
  doc.setFont("helvetica", "italic");
  doc.text(`Generated: ${new Date().toLocaleDateString()}`, pageWidth / 2, y, { align: "center" });
  y += 8;

  if (template.description) {
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    const lines = doc.splitTextToSize(template.description, pageWidth - margin * 2);
    doc.text(lines, pageWidth / 2, y, { align: "center" });
    y += lines.length * 4 + 4;
  }

  // --- Summary ---
  doc.setFontSize(12);
  doc.setFont("helvetica", "bold");
  doc.text("Summary", margin, y);
  y += 2;

  const completed = sessions.filter((s) => s.status === "completed").length;
  const inProgress = sessions.filter((s) => s.status === "in_progress").length;
  const planned = sessions.filter((s) => s.status === "planned").length;

  autoTable(doc, {
    startY: y,
    head: [],
    body: [
      ["Total Sessions", String(sessions.length)],
      ["Completed", String(completed)],
      ["In Progress", String(inProgress)],
      ["Planned", String(planned)],
    ],
    theme: "grid",
    margin: { left: margin, right: margin },
    styles: { fontSize: 9, cellPadding: 3 },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 40 }, 1: { cellWidth: 30 } },
  });
  y = (doc as any).lastAutoTable.finalY + 8;

  // --- Per-session sections ---
  sessions.forEach((session, idx) => {
    if (idx > 0) { doc.addPage(); y = 15; }
    else { y = ensureSpace(doc, y, 60); }

    // Session header
    doc.setFontSize(13);
    doc.setFont("helvetica", "bold");
    doc.text(`Session ${idx + 1}: ${participantName(session)}`, margin, y);
    y += 6;

    const startedAt = session.started_at ? new Date(session.started_at).toLocaleString() : "—";
    const completedAt = session.completed_at ? new Date(session.completed_at).toLocaleString() : "—";
    const consentVersion = versionOf.get(session.id);
    const consent =
      consentLine(session, (iso) => new Date(iso).toLocaleString()) +
      (consentVersion ? `, text version ${consentVersion}` : "");

    autoTable(doc, {
      startY: y,
      head: [],
      body: [
        ["Participant", participantName(session)],
        ["Age", session.participants?.age != null ? String(session.participants.age) : "—"],
        ["Gender", session.participants?.gender || "—"],
        ["Tech Proficiency", session.participants?.tech_proficiency || "—"],
        ["Evaluator", session.evaluator_name],
        ["Status", session.status],
        ["Task order", session.task_order_strategy ?? "fixed"],
        ["Started", startedAt],
        ["Completed", completedAt],
        ["Consent", consent],
      ],
      theme: "grid",
      margin: { left: margin, right: margin },
      styles: { fontSize: 8, cellPadding: 2 },
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 35 } },
    });
    y = (doc as any).lastAutoTable.finalY + 6;

    // Task results table
    const sortedResults = [...session.task_results].sort(
      (a, b) => a.template_tasks.sort_order - b.template_tasks.sort_order,
    );

    if (sortedResults.length > 0) {
      y = ensureSpace(doc, y, 40);
      doc.setFontSize(11);
      doc.setFont("helvetica", "bold");
      doc.text("Task Results", margin, y);
      y += 2;

      autoTable(doc, {
        startY: y,
        head: [["Task", "Comp.", "Time (s)", "Actions", "Optimal", "Errors", "Hesit.", "SEQ"]],
        body: sortedResults.map((r) => [
          r.template_tasks.is_practice
            ? `${r.template_tasks.name} (practice)`
            : r.template_tasks.name,
          r.completion_status || "—",
          hasMeasuredTime(r) ? Number(r.time_seconds).toFixed(1) : "—",
          r.action_count != null ? String(r.action_count) : "—",
          r.template_tasks.optimal_actions != null ? String(r.template_tasks.optimal_actions) : "—",
          String(r.error_count),
          String(r.hesitation_count),
          r.seq_rating != null ? String(r.seq_rating) : "—",
        ]),
        theme: "grid",
        margin: { left: margin, right: margin },
        tableWidth: pageWidth - margin * 2,
        styles: { fontSize: 7, cellPadding: 2, overflow: "linebreak" },
        headStyles: { fillColor: [60, 60, 60] },
        columnStyles: {
          0: { cellWidth: 42 },
          1: { cellWidth: 18 },
          2: { cellWidth: 18 },
          3: { cellWidth: 18 },
          4: { cellWidth: 18 },
          5: { cellWidth: 16 },
          6: { cellWidth: 16 },
          7: { cellWidth: 16 },
        },
      });
      y = (doc as any).lastAutoTable.finalY + 6;

      // ── Task Questions & Answers (two-column layout) ──
      // A task left entirely blank still reports its fields, so what is shown
      // comes from reportedQuestions and not from the answer rows alone.
      const reported = sortedResults
        .map((r) => ({ tr: r, rows: reportedQuestions(r) }))
        .filter(({ rows }) => rows.length > 0);
      if (reported.length > 0) {
        y = ensureSpace(doc, y, 30);
        doc.setFontSize(11);
        doc.setFont("helvetica", "bold");
        doc.text("Task Questions & Answers", margin, y);
        y += 6;

        const colGap = 6;
        const colW = (pageWidth - margin * 2 - colGap) / 2;
        const colX = [margin, margin + colW + colGap];
        let colY = [y, y]; // track y per column
        let col = 0; // current column (0 = left, 1 = right)
        const pageH = doc.internal.pageSize.getHeight() - 12;

        // A task is placed whole: in this column, else the other, else a new
        // page. Only a task with during-task fields too tall for any column
        // flows line by line, naming itself again where it continues.
        let flowing: string | null = null;
        const taskHeading = (name: string, wrap: boolean) => {
          doc.setFontSize(8);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(99, 102, 241); // indigo accent
          doc.text(name, colX[col], colY[col], { maxWidth: colW });
          // A long name wraps, so advance by the lines it takes.
          const lines = wrap ? doc.splitTextToSize(name, colW).length : 1;
          colY[col] += 4 + (lines - 1) * 3.5;
          doc.setTextColor(0, 0, 0);
        };
        const place = (h: number) => {
          if (flowing === null || colY[col] + h <= pageH) return;
          const other = 1 - col;
          if (colY[other] + h <= pageH) {
            col = other;
          } else {
            doc.addPage();
            colY = [15, 15];
            col = 0;
          }
          taskHeading(`${flowing} (continued)`, true);
        };
        const subheading = (text: string) => {
          place(8);
          doc.setFontSize(6);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(120, 120, 120);
          doc.text(text.toUpperCase(), colX[col] + 1, colY[col]);
          doc.setTextColor(0, 0, 0);
          colY[col] += 3;
        };

        for (const { tr, rows } of reported) {
          const during = rows.filter((r) => r.question.answer_timing === "during");
          const atEnd = rows.filter((r) => r.question.answer_timing !== "during" && r.answer);
          if (during.length === 0 && atEnd.length === 0) continue;

          // Estimated height of the whole task. Without during-task fields it
          // is the rough figure reports have always used.
          let estimatedH = 5 + atEnd.length * 10;
          if (during.length > 0) {
            doc.setFontSize(7);
            doc.setFont("helvetica", "normal");
            estimatedH =
              4 + (doc.splitTextToSize(tr.template_tasks.name, colW).length - 1) * 3.5 +
              3 +
              during.reduce(
                (h, { question: q, answer }) =>
                  h + doc.splitTextToSize(`${q.question_text}: ${numberAnswerText(answer)}`, colW - 2).length * 3 + 0.5,
                0,
              ) +
              1.5 +
              (atEnd.length > 0 ? 3 + atEnd.length * 10 : 0);
          }

          const tooTall = estimatedH > pageH - 15;
          if (tooTall) {
            // Starts where it is and flows; room for a name and two lines.
            if (colY[col] + 14 > pageH) {
              if (colY[1 - col] + 14 <= pageH) col = 1 - col;
              else {
                doc.addPage();
                colY = [15, 15];
                col = 0;
              }
            }
          } else if (colY[col] + estimatedH > pageH) {
            // If current column doesn't fit, try the other column
            const otherCol = 1 - col;
            if (colY[otherCol] + estimatedH <= pageH) {
              col = otherCol;
            } else {
              // Both full: new page, reset both columns
              doc.addPage();
              colY = [15, 15];
              col = 0;
            }
          }

          taskHeading(tr.template_tasks.name, during.length > 0);
          if (tooTall) flowing = tr.template_tasks.name;

          if (during.length > 0) {
            subheading("During the task");
            for (const { question: q, answer } of during) {
              // One compact line each: "Meter 1: 1½".
              doc.setFontSize(7);
              doc.setFont("helvetica", "normal");
              const lines = doc.splitTextToSize(`${q.question_text}: ${numberAnswerText(answer)}`, colW - 2);
              place(lines.length * 3 + 1);
              // place may have drawn a heading in another font.
              doc.setFontSize(7);
              doc.setFont("helvetica", "normal");
              doc.text(lines, colX[col] + 1, colY[col]);
              colY[col] += lines.length * 3 + 0.5;
            }
            colY[col] += 1.5;
          }

          if (during.length > 0 && atEnd.length > 0) subheading("At the end");

          for (const { question: q, answer } of atEnd) {
            if (!answer) continue;

            doc.setFontSize(7);
            doc.setFont("helvetica", "bold");
            const qLines = doc.splitTextToSize(q.question_text, colW - 2);
            let answerText = "—";
            if (q.question_type === "number") {
              answerText = numberAnswerText(answer);
            } else if (q.question_type === "rating" && answer.rating_value != null) {
              answerText = `${answer.rating_value} / ${q.rating_max ?? 5}`;
            } else if ((q.question_type === "single_choice" || q.question_type === "multiple_choice") && answer.selected_options) {
              answerText = answer.selected_options.join(", ");
            } else if (answer.answer_text) {
              answerText = answer.answer_text;
            } else if (q.question_type === "audio" || q.question_type === "video" || q.question_type === "photo") {
              answerText = answer.media_url ? "[Media attached]" : "—";
            }
            doc.setFont("helvetica", "normal");
            const aLines = doc.splitTextToSize(answerText, colW - 2);

            place(qLines.length * 3 + aLines.length * 3 + 3.5);
            doc.setFontSize(7);
            doc.setFont("helvetica", "bold");
            doc.text(qLines, colX[col] + 1, colY[col]);
            colY[col] += qLines.length * 3 + 0.5;
            doc.setFont("helvetica", "normal");
            doc.text(aLines, colX[col] + 1, colY[col]);
            colY[col] += aLines.length * 3 + 3;
          }

          flowing = null;
          colY[col] += 2; // gap between tasks
          // Alternate columns for next task
          col = 1 - col;
          // But if the other column is way ahead, stay on the shorter one
          if (colY[col] > colY[1 - col] + 15) {
            col = 1 - col;
          }
        }

        y = Math.max(colY[0], colY[1]) + 4;
      }

      // ── Individual session charts (practice tasks excluded) ──
      const measuredResults = sortedResults.filter(
        (r) => !r.template_tasks.is_practice,
      );
      if (measuredResults.length > 0) {
        y = renderSessionCharts(doc, measuredResults, margin, pageWidth, y);
      }

      y = drawEventTimelines(doc, sortedResults, margin, pageWidth, y);
    }

    // Error logs
    const allErrors = sortedResults.flatMap((r) =>
      r.error_logs.map((e) => ({
        task: r.template_tasks.name,
        time: e.timestamp_seconds != null ? String(e.timestamp_seconds) : "—",
        description: e.description || "—",
      })),
    );

    if (allErrors.length > 0) {
      y = ensureSpace(doc, y, 30);
      doc.setFontSize(11);
      doc.setFont("helvetica", "bold");
      doc.text("Error Log", margin, y);
      y += 2;

      autoTable(doc, {
        startY: y,
        head: [["Task", "Time (s)", "Description"]],
        body: allErrors.map((e) => [e.task, e.time, e.description]),
        theme: "grid",
        margin: { left: margin, right: margin },
        styles: { fontSize: 7, cellPadding: 2 },
        headStyles: { fillColor: [60, 60, 60] },
        columnStyles: { 0: { cellWidth: 40 }, 1: { cellWidth: 18 } },
      });
      y = (doc as any).lastAutoTable.finalY + 6;
    }

    // Hesitation logs
    const allHesitations = sortedResults.flatMap((r) =>
      r.hesitation_logs.map((h) => ({
        task: r.template_tasks.name,
        time: h.timestamp_seconds != null ? String(h.timestamp_seconds) : "—",
        note: h.note || "—",
      })),
    );

    if (allHesitations.length > 0) {
      y = ensureSpace(doc, y, 30);
      doc.setFontSize(11);
      doc.setFont("helvetica", "bold");
      doc.text("Hesitation Notes", margin, y);
      y += 2;

      autoTable(doc, {
        startY: y,
        head: [["Task", "Time (s)", "Note"]],
        body: allHesitations.map((h) => [h.task, h.time, h.note]),
        theme: "grid",
        margin: { left: margin, right: margin },
        styles: { fontSize: 7, cellPadding: 2 },
        headStyles: { fillColor: [60, 60, 60] },
        columnStyles: { 0: { cellWidth: 40 }, 1: { cellWidth: 18 } },
      });
      y = (doc as any).lastAutoTable.finalY + 6;
    }

    // Interview answers
    const answeredQuestions = session.interview_answers.filter((a) => a.answer_text);
    if (answeredQuestions.length > 0) {
      y = ensureSpace(doc, y, 30);
      doc.setFontSize(11);
      doc.setFont("helvetica", "bold");
      doc.text("Interview Answers", margin, y);
      y += 6;

      const questionMap = new Map(template.template_questions.map((q) => [q.id, q.question_text]));
      doc.setFontSize(9);
      for (const answer of answeredQuestions) {
        y = ensureSpace(doc, y, 25);
        const qText = questionMap.get(answer.question_id) || "Unknown question";
        doc.setFont("helvetica", "bold");
        doc.text(`Q: ${qText}`, margin, y, { maxWidth: pageWidth - margin * 2 });
        const qLines = doc.splitTextToSize(`Q: ${qText}`, pageWidth - margin * 2);
        y += qLines.length * 4 + 1;
        doc.setFont("helvetica", "normal");
        const aLines = doc.splitTextToSize(answer.answer_text!, pageWidth - margin * 2);
        doc.text(aLines, margin, y);
        y += aLines.length * 4 + 5;
      }
    }

    // SUS Questionnaire
    if (session.sus_answers && session.sus_answers.length > 0) {
      y = ensureSpace(doc, y, 40);
      const susScore = calculateSusScore(session.sus_answers);
      const susLabel = susScore != null ? getSusLabel(susScore) : null;

      doc.setFontSize(11);
      doc.setFont("helvetica", "bold");
      doc.text(
        `SUS Questionnaire${susScore != null ? ` — Score: ${susScore.toFixed(1)} (${susLabel})` : ""}`,
        margin,
        y,
      );
      y += 2;

      const sortedSus = [...session.sus_answers].sort((a, b) => a.question_number - b.question_number);
      autoTable(doc, {
        startY: y,
        head: [["#", "Question", "Score"]],
        body: sortedSus.map((a) => [
          String(a.question_number),
          SUS_QUESTIONS[a.question_number - 1],
          `${a.score}/5`,
        ]),
        theme: "grid",
        margin: { left: margin, right: margin },
        styles: { fontSize: 7, cellPadding: 2 },
        headStyles: { fillColor: [60, 60, 60] },
        columnStyles: { 0: { cellWidth: 8 }, 2: { cellWidth: 15 } },
      });
      y = (doc as any).lastAutoTable.finalY + 6;
    }

    // Additional standardized questionnaires (NASA-TLX, UEQ-S)
    {
      const iRows = session.instrument_answers ?? [];
      const tlx = scoreTlx(iRows);
      const ueq = scoreUeqS(iRows);
      const own = ownScorers.flatMap((q) => {
        const result = q.score(iRows);
        return result ? [{ q, result }] : [];
      });
      if (tlx || ueq || own.length > 0) {
        const body: string[][] = [];
        if (tlx) {
          body.push([
            "NASA-TLX (Raw)",
            `${tlx.overall.toFixed(1)} / 100 workload`,
            tlx.subscales.map((s) => `${s.label}: ${s.score}`).join("; "),
          ]);
        }
        if (ueq) {
          body.push([
            "UEQ-S",
            `${ueq.overall.toFixed(2)} (-3 to +3)`,
            `Pragmatic: ${ueq.pragmatic.toFixed(2)}; Hedonic: ${ueq.hedonic.toFixed(2)}`,
          ]);
        }
        for (const { q, result } of own) {
          const version = q.earlierVersion ? ", earlier version" : q.noLongerAsked ? ", no longer asked" : "";
          const subscales = result.subscales
            .map((sub) => `${pdfText(sub.name)}: ${formatScore(sub.score, q.scoring)}`)
            .join("; ");
          const source = sources.get(q.key);
          body.push([
            `${pdfText(q.name)}${version}`,
            `${formatScore(result.overall, q.scoring)} (${q.scoreLabel})`,
            [subscales, source && `Source: ${pdfText(source)}`].filter(Boolean).join("\n"),
          ]);
        }
        // The heading moves with the table's head and first row.
        const widths = [30, 32, pageWidth - margin * 2 - 62];
        y = ensureSpace(doc, y, Math.max(26, 9 + rowHeight(doc, body[0], widths)));
        doc.setFontSize(11);
        doc.setFont("helvetica", "bold");
        doc.text("Additional Questionnaires", margin, y);
        y += 2;
        autoTable(doc, {
          startY: y,
          head: [["Instrument", "Score", "Detail"]],
          body,
          theme: "grid",
          margin: { left: margin, right: margin },
          styles: { fontSize: 7, cellPadding: 2 },
          headStyles: { fillColor: [60, 60, 60] },
          rowPageBreak: "avoid",
          columnStyles: { 0: { cellWidth: widths[0] }, 1: { cellWidth: widths[1] } },
        });
        y = (doc as any).lastAutoTable.finalY + 6;
      }
    }

    // Session notes
    if (session.notes) {
      y = ensureSpace(doc, y, 20);
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text("Session Notes", margin, y);
      y += 5;
      doc.setFontSize(9);
      doc.setFont("helvetica", "normal");
      const noteLines = doc.splitTextToSize(session.notes, pageWidth - margin * 2);
      doc.text(noteLines, margin, y);
      y += noteLines.length * 4 + 4;
    }
  });

  // ── Overall Summary Charts (across all sessions) ──
  const completedSessions = sessions.filter((s) => s.status === "completed");
  if (completedSessions.length > 0) {
    renderOverallCharts(doc, template, completedSessions, margin, pageWidth);
  }

  renderConsentTexts(doc, sessions, consentTexts, margin, pageWidth);

  const safeName = template.name.replace(/[^a-zA-Z0-9]/g, "_").toLowerCase();
  doc.save(`${safeName}_report.pdf`);
}

// ── Consent texts ──────────────────────────────────────

// Each text the report's sessions accepted, once, under the number the data
// export gives it. A text only pilots accepted is left out, so the numbers
// listed may start above 1 or skip one; they are never renumbered.
function renderConsentTexts(
  doc: jsPDF,
  sessions: TestSessionWithRelations[],
  versions: ConsentVersion[],
  margin: number,
  pageWidth: number,
) {
  const reportNumber = new Map(sessions.map((s, i) => [s.id, i + 1]));
  const listed = versions
    .map((v) => ({
      version: v.version,
      text: v.text,
      numbers: v.sessionIds
        .map((id) => reportNumber.get(id))
        .filter((n): n is number => n != null)
        .sort((a, b) => a - b),
    }))
    .filter((v) => v.numbers.length > 0);
  if (listed.length === 0) return;

  const width = pageWidth - margin * 2;
  const lineH = 4;

  doc.addPage();
  let y = 15;
  doc.setFontSize(13);
  doc.setFont("helvetica", "bold");
  doc.text("Consent texts", margin, y);
  y += 8;

  for (const v of listed) {
    // A heading is not left alone at the foot of a page.
    y = ensureSpace(doc, y, 6 + lineH * 2);
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    const label = `Version ${v.version}: ${v.numbers.length === 1 ? "session" : "sessions"} ${v.numbers.join(", ")}`;
    for (const line of doc.splitTextToSize(label, width) as string[]) {
      y = ensureSpace(doc, y, 5);
      doc.text(line, margin, y);
      y += 5;
    }
    y += 1;

    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    for (const line of doc.splitTextToSize(v.text, width) as string[]) {
      y = ensureSpace(doc, y, lineH);
      doc.text(line, margin, y);
      y += lineH;
    }
    y += 4;
  }

  doc.setFontSize(8);
  doc.setFont("helvetica", "italic");
  const note =
    "Session numbers are those in this report. Version numbers match consent_texts.csv in the data export, which also counts pilot sessions.";
  for (const line of doc.splitTextToSize(note, width) as string[]) {
    y = ensureSpace(doc, y, 3.5);
    doc.text(line, margin, y);
    y += 3.5;
  }
}

// ── Per-session charts ──────────────────────────────────────

// Per-task event timeline: a horizontal track with error (diamond) and
// hesitation (dot) markers at their within-task timestamps.
function drawEventTimelines(
  doc: jsPDF,
  taskResults: TaskResultWithRelations[],
  margin: number,
  pageWidth: number,
  startY: number,
): number {
  const withEvents = taskResults.filter(
    (r) => r.error_logs.length > 0 || r.hesitation_logs.length > 0,
  );
  if (withEvents.length === 0) return startY;

  let y = ensureSpace(doc, startY, 20 + withEvents.length * 9);
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("Event Timeline", margin, y);
  doc.setFontSize(6);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(120);
  doc.text("error = diamond, hesitation = dot", margin + 32, y);
  doc.setTextColor(0);
  y += 5;

  const labelW = 55;
  const trackX = margin + labelW;
  const trackW = pageWidth - margin - trackX - 12;

  for (const r of withEvents) {
    y = ensureSpace(doc, y, 9);
    const events = [
      ...r.error_logs.map((e) => ({ t: e.timestamp_seconds, kind: "e" as const })),
      ...r.hesitation_logs.map((h) => ({ t: h.timestamp_seconds, kind: "h" as const })),
    ];
    const maxEvent = events.reduce(
      (m, ev) => (ev.t != null && Number(ev.t) > m ? Number(ev.t) : m),
      0,
    );
    const duration = Math.max(
      r.time_seconds != null ? Number(r.time_seconds) : 0,
      maxEvent,
      1,
    );

    doc.setFontSize(6.5);
    const name =
      r.template_tasks.name.length > 32
        ? r.template_tasks.name.substring(0, 31) + "…"
        : r.template_tasks.name;
    doc.text(name, margin, y + 1);

    doc.setDrawColor(180);
    doc.setLineWidth(0.4);
    doc.line(trackX, y, trackX + trackW, y);
    doc.setFontSize(5);
    doc.setTextColor(140);
    doc.text("0s", trackX, y + 3.5);
    doc.text(`${duration.toFixed(0)}s`, trackX + trackW, y + 3.5, { align: "right" });
    doc.setTextColor(0);

    for (const ev of events) {
      if (ev.t == null) continue;
      const frac = Math.min(1, Math.max(0, Number(ev.t) / duration));
      const x = trackX + frac * trackW;
      if (ev.kind === "e") {
        doc.setFillColor(239, 68, 68);
        // diamond
        doc.triangle(x, y - 1.6, x + 1.6, y, x, y + 1.6, "F");
        doc.triangle(x, y - 1.6, x - 1.6, y, x, y + 1.6, "F");
      } else {
        doc.setFillColor(245, 158, 11);
        doc.circle(x, y, 1.2, "F");
      }
    }
    y += 8;
  }
  return y + 3;
}

function renderSessionCharts(
  doc: jsPDF,
  taskResults: TaskResultWithRelations[],
  margin: number,
  pageWidth: number,
  startY?: number,
): number {
  // Need ~160mm for all charts; start new page only if not enough space
  const needed = 170;
  let y: number;
  if (startY != null && startY + needed <= doc.internal.pageSize.getHeight() - 10) {
    y = startY;
  } else {
    doc.addPage();
    y = 15;
  }

  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("Session Performance Charts", margin, y);
  y += 4;

  const halfW = (pageWidth - margin * 2 - 6) / 2;
  const chartH = 70;

  // Chart 1: Time vs Optimal
  const timeData = taskResults.map((tr) => ({
    label: tr.template_tasks.name,
    values: [
      { value: hasMeasuredTime(tr) ? Number(tr.time_seconds) : 0, color: C.primary, name: "Actual" },
      { value: tr.template_tasks.optimal_time_seconds ?? 0, color: C.secondary, name: "Optimal" },
    ],
  }));
  drawBarChart(doc, margin, y, halfW, chartH, timeData, "Time vs Optimal (seconds)");

  // Chart 2: Actions vs Optimal
  const actionData = taskResults.map((tr) => ({
    label: tr.template_tasks.name,
    values: [
      { value: tr.action_count ?? 0, color: C.tertiary, name: "Actual" },
      { value: tr.template_tasks.optimal_actions ?? 0, color: C.secondary, name: "Optimal" },
    ],
  }));
  drawBarChart(doc, margin + halfW + 6, y, halfW, chartH, actionData, "Actions vs Optimal");

  y += chartH + 10;

  // Chart 3: Errors & Hesitations
  const issuesData = taskResults.map((tr) => ({
    label: tr.template_tasks.name,
    values: [
      { value: tr.error_count, color: C.danger, name: "Errors" },
      { value: tr.hesitation_count, color: C.warning, name: "Hesitations" },
    ],
  }));
  drawBarChart(doc, margin, y, halfW, chartH, issuesData, "Errors & Hesitations per Task");

  // Chart 4: SEQ Ratings
  const seqData = taskResults
    .filter((tr) => tr.seq_rating != null)
    .map((tr) => ({
      label: tr.template_tasks.name,
      values: [
        { value: tr.seq_rating!, color: C.warning, name: "SEQ (1-7)" },
      ],
    }));
  if (seqData.length > 0) {
    drawBarChart(doc, margin + halfW + 6, y, halfW, chartH, seqData, "SEQ Ratings per Task");
  }

  y += chartH + 10;

  // Chart 5: Completion status pie
  const statusCounts: Record<string, number> = {};
  for (const tr of taskResults) {
    const s = tr.completion_status || "pending";
    statusCounts[s] = (statusCounts[s] || 0) + 1;
  }
  const statusMap: Record<string, RGB> = {
    success: C.success, partial: C.secondary, failure: C.danger, skipped: C.muted, pending: [100, 116, 139],
  };
  const pieData = Object.entries(statusCounts).map(([label, value]) => ({
    label: label.charAt(0).toUpperCase() + label.slice(1),
    value,
    color: statusMap[label] ?? C.muted,
  }));

  y = ensureSpace(doc, y, 80);
  drawPieChart(doc, margin + halfW / 2, y + 45, 25, pieData, "Task Completion Status");
  return y + 80;
}

// ── Overall summary charts ──────────────────────────────────────

function renderOverallCharts(
  doc: jsPDF,
  template: TemplateWithRelations,
  sessions: TestSessionWithRelations[],
  margin: number,
  pageWidth: number,
) {
  doc.addPage();
  let y = 15;

  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text("Overall Analysis", pageWidth / 2, y, { align: "center" });
  y += 4;

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text(
    `Aggregated data from ${sessions.length} completed session${sessions.length > 1 ? "s" : ""}`,
    pageWidth / 2,
    y,
    { align: "center" },
  );
  y += 8;

  const halfW = (pageWidth - margin * 2 - 6) / 2;
  const chartH = 70;

  // Aggregate task data
  const taskMap = new Map<string, { name: string; times: number[]; actions: number[]; errors: number[]; hesitations: number[]; seqs: number[]; statuses: string[] }>();
  for (const session of sessions) {
    for (const tr of session.task_results) {
      if (tr.template_tasks.is_practice) continue;
      const key = tr.task_id;
      if (!taskMap.has(key)) {
        taskMap.set(key, { name: tr.template_tasks.name, times: [], actions: [], errors: [], hesitations: [], seqs: [], statuses: [] });
      }
      const entry = taskMap.get(key)!;
      if (hasMeasuredTime(tr)) entry.times.push(Number(tr.time_seconds));
      if (tr.action_count != null) entry.actions.push(tr.action_count);
      entry.errors.push(tr.error_count);
      entry.hesitations.push(tr.hesitation_count);
      if (tr.seq_rating != null) entry.seqs.push(tr.seq_rating);
      if (tr.completion_status) entry.statuses.push(tr.completion_status);
    }
  }

  const avg = (arr: number[]) => arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  const taskEntries = [...taskMap.values()];

  // Chart 1: Average Time per Task
  const avgTimeData = taskEntries.map((t) => ({
    label: t.name,
    values: [
      { value: avg(t.times), color: C.primary, name: "Avg Time (s)" },
    ],
  }));
  drawBarChart(doc, margin, y, halfW, chartH, avgTimeData, "Average Time per Task (s)");

  // Chart 2: Average Errors per Task
  const avgErrorData = taskEntries.map((t) => ({
    label: t.name,
    values: [
      { value: avg(t.errors), color: C.danger, name: "Avg Errors" },
      { value: avg(t.hesitations), color: C.warning, name: "Avg Hesitations" },
    ],
  }));
  drawBarChart(doc, margin + halfW + 6, y, halfW, chartH, avgErrorData, "Avg Errors & Hesitations per Task");

  y += chartH + 10;

  // Chart 3: Average SEQ per Task
  const avgSeqData = taskEntries
    .filter((t) => t.seqs.length > 0)
    .map((t) => ({
      label: t.name,
      values: [{ value: avg(t.seqs), color: C.warning, name: "Avg SEQ" }],
    }));
  if (avgSeqData.length > 0) {
    drawBarChart(doc, margin, y, halfW, chartH, avgSeqData, "Average SEQ Rating per Task");
  }

  // Chart 4: Overall completion status
  const allStatuses: Record<string, number> = {};
  for (const t of taskEntries) {
    for (const s of t.statuses) {
      allStatuses[s] = (allStatuses[s] || 0) + 1;
    }
  }
  const statusColorMap: Record<string, RGB> = {
    success: C.success, partial: C.secondary, failure: C.danger, skipped: C.muted,
  };
  const overallPie = Object.entries(allStatuses).map(([label, value]) => ({
    label: label.charAt(0).toUpperCase() + label.slice(1),
    value,
    color: statusColorMap[label] ?? C.muted,
  }));
  drawPieChart(doc, margin + halfW + 6 + halfW / 2, y + 40, 22, overallPie, "Overall Task Completion");

  y += chartH + 10;

  // SUS Summary table
  const susScores = sessions
    .filter((s) => s.sus_answers && s.sus_answers.length > 0)
    .map((s) => ({
      name: participantName(s),
      score: calculateSusScore(s.sus_answers),
    }))
    .filter((s) => s.score != null) as { name: string; score: number }[];

  if (susScores.length > 0) {
    y = ensureSpace(doc, y, 50);
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("SUS Score Summary", margin, y);
    y += 2;

    const avgSus = avg(susScores.map((s) => s.score));
    const susCi = susConfidenceInterval95(susScores.map((s) => s.score));

    autoTable(doc, {
      startY: y,
      head: [["Participant", "SUS Score", "Rating"]],
      body: [
        ...susScores.map((s) => [s.name, s.score.toFixed(1), getSusLabel(s.score)]),
        ["Average", avgSus.toFixed(1), getSusLabel(avgSus)],
        ...(susCi
          ? [[
              "95% CI (t-dist.)",
              `[${susCi.low.toFixed(1)}, ${susCi.high.toFixed(1)}]`,
              `n=${susCi.n}, sd=${susCi.sd.toFixed(1)}`,
            ]]
          : []),
      ],
      theme: "grid",
      margin: { left: margin, right: margin },
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [60, 60, 60] },
      columnStyles: { 0: { cellWidth: 50 } },
      didParseCell: (data: any) => {
        if (data.row.index >= susScores.length && data.section === "body") {
          data.cell.styles.fontStyle = "bold";
        }
      },
    });
    y = (doc as any).lastAutoTable.finalY + 8;

    // SUS horizontal bar chart
    y = ensureSpace(doc, y, 50);
    const susBarData = susScores.map((s) => ({
      label: s.name,
      value: s.score,
      color: s.score >= 68 ? C.success : s.score >= 50 ? C.warning : C.danger,
    }));
    susBarData.push({ label: "Average", value: avgSus, color: C.primary });
    drawHorizontalBarChart(doc, margin, y, pageWidth - margin * 2, 8 + susBarData.length * 10, susBarData, "SUS Scores Comparison");
  }
}
