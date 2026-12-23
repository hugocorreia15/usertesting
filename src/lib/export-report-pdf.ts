import type {
  TemplateWithRelations,
  TestSessionWithRelations,
  TaskResultWithRelations,
} from "@/types";
import { SUS_QUESTIONS, calculateSusScore, getSusLabel } from "@/lib/sus";
import { scoreTlx, scoreUeqS } from "@/lib/instruments";
import { customKey, formatScore } from "@/lib/custom-instruments";
import { customDefinitionsOf, scorersFor, type QuestionnaireScorer } from "@/lib/questionnaires";
import { colour, CONTENT_WIDTH, MUTED, PAGE, Pdf, type RGB, type Type } from "@/lib/pdf-theme";
import { chartRow, FIRST_CHARTS, timeline, type BarChart, type PieChart, type Series } from "@/lib/pdf-charts";
import { hasMeasuredTime } from "@/lib/metrics";
import { susConfidenceInterval95 } from "@/lib/stats";
import { numberAnswerText, reportedQuestions } from "@/lib/answer-state";
import { participantName } from "@/lib/participant-name";
import { consentLine, consentVersions, type ConsentVersion } from "@/lib/consent-record";

// ── What each series and outcome looks like, as in chart-constants.ts ──

const ACTUAL_TIME: Series = { name: "Actual", colour: colour("series-1") };
const ACTUAL_ACTIONS: Series = { name: "Actual", colour: colour("series-4") };
const OPTIMAL: Series = { name: "Optimal", colour: colour("series-2"), outline: true };
const ERRORS: Series = { name: "Errors", colour: colour("mark-error") };
const HESITATIONS: Series = { name: "Hesitations", colour: colour("mark-hesitation"), outline: true };
const SEQ: Series = { name: "SEQ (1-7)", colour: colour("series-1") };
const SEQ_TICKS = [0, 1, 2, 3, 4, 5, 6, 7];

const OUTCOME: Record<string, RGB> = {
  success: colour("outcome-success"),
  partial: colour("outcome-partial"),
  failure: colour("outcome-failure"),
  skipped: colour("outcome-skipped"),
  pending: colour("outcome-pending"),
};

function outcomePie(title: string, statuses: string[]): PieChart {
  const counts: Record<string, number> = {};
  for (const s of statuses) counts[s] = (counts[s] || 0) + 1;
  return {
    title,
    slices: Object.entries(counts).map(([label, value]) => ({
      label: label.charAt(0).toUpperCase() + label.slice(1),
      value,
      colour: OUTCOME[label] ?? OUTCOME.skipped,
    })),
  };
}

// ── Main export function ──────────────────────────────────────

export async function exportReportPdf(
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

  const pdf = await Pdf.create(template.name, "Usability Test Report");
  pdf.cover(
    template.name,
    "Usability Test Report",
    `Generated: ${new Date().toLocaleDateString()}`,
    template.description,
  );

  // --- Summary ---
  const count = (status: string) => String(sessions.filter((s) => s.status === status).length);
  pdf.heading("Summary", "templates");
  pdf.y += 1;
  pdf.tiles([
    { label: "Total Sessions", value: String(sessions.length), kind: "sessions" },
    { label: "Completed", value: count("completed"), kind: "participants" },
    { label: "In Progress", value: count("in_progress"), kind: "analytics" },
    { label: "Planned", value: count("planned"), kind: "templates" },
  ]);

  // --- Per-session sections ---
  sessions.forEach((session, idx) => {
    if (idx > 0) pdf.newPage();
    pdf.heading(`Session ${idx + 1}: ${participantName(session)}`, "sessions", { level: 1, keep: 42 });
    pdf.y += 1;

    const consentVersion = versionOf.get(session.id);
    const consent =
      consentLine(session, (iso) => new Date(iso).toLocaleString()) +
      (consentVersion ? `, text version ${consentVersion}` : "");
    pdf.facts(
      [
        ["Participant", participantName(session)],
        ["Age", session.participants?.age != null ? String(session.participants.age) : "—"],
        ["Gender", session.participants?.gender || "—"],
        ["Tech Proficiency", session.participants?.tech_proficiency || "—"],
        ["Evaluator", session.evaluator_name],
        ["Status", session.status],
        ["Task order", session.task_order_strategy ?? "fixed"],
        ["Started", session.started_at ? new Date(session.started_at).toLocaleString() : "—"],
        ["Completed", session.completed_at ? new Date(session.completed_at).toLocaleString() : "—"],
      ],
      3,
      ["Consent", consent],
    );

    const results = [...session.task_results].sort(
      (a, b) => a.template_tasks.sort_order - b.template_tasks.sort_order,
    );
    if (results.length > 0) {
      renderTaskResults(pdf, results);
      renderTaskAnswers(pdf, results);
      // Practice tasks have their row in the table and no place in the charts.
      const measured = results.filter((r) => !r.template_tasks.is_practice);
      if (measured.length > 0) renderSessionCharts(pdf, measured);
      renderEventTimelines(pdf, results);
    }

    renderLog(pdf, "Error Log", "Description", results.flatMap((r) =>
      r.error_logs.map((e) => [r.template_tasks.name, String(e.timestamp_seconds ?? "—"), e.description || "—"]),
    ));
    renderLog(pdf, "Hesitation Notes", "Note", results.flatMap((r) =>
      r.hesitation_logs.map((h) => [r.template_tasks.name, String(h.timestamp_seconds ?? "—"), h.note || "—"]),
    ));
    renderInterview(pdf, template, session);
    renderSus(pdf, session);
    renderQuestionnaires(pdf, session, ownScorers, sources);

    if (session.notes) {
      pdf.heading("Session Notes", "sessions", { keep: 10 });
      pdf.paragraph(session.notes);
    }
  });

  // ── Overall Summary Charts (across all sessions) ──
  const completedSessions = sessions.filter((s) => s.status === "completed");
  if (completedSessions.length > 0) renderOverall(pdf, completedSessions);

  renderConsentTexts(pdf, sessions, consentTexts);

  const safeName = template.name.replace(/[^a-zA-Z0-9]/g, "_").toLowerCase();
  pdf.save(`${safeName}_report.pdf`);
}

// ── One session ──────────────────────────────────────

function renderTaskResults(pdf: Pdf, results: TaskResultWithRelations[]) {
  pdf.titledTable("Task Results", {
    kind: "templates",
    head: [["Task", "Comp.", "Time (s)", "Actions", "Optimal", "Errors", "Hesit.", "SEQ"]],
    body: results.map((r) => [
      r.template_tasks.is_practice ? `${r.template_tasks.name} (practice)` : r.template_tasks.name,
      r.completion_status || "—",
      hasMeasuredTime(r) ? Number(r.time_seconds).toFixed(1) : "—",
      r.action_count != null ? String(r.action_count) : "—",
      r.template_tasks.optimal_actions != null ? String(r.template_tasks.optimal_actions) : "—",
      String(r.error_count),
      String(r.hesitation_count),
      r.seq_rating != null ? String(r.seq_rating) : "—",
    ]),
    widths: { 1: 20, 2: 18, 3: 18, 4: 18, 5: 16, 6: 16, 7: 13 },
    right: [2, 3, 4, 5, 6, 7],
  });
}

/** Something to print in a column of answers: its lines, in one type. */
interface Block {
  lines: string[];
  type: Type;
  after: number;
  /** Stays with the first line of the next block. */
  leads?: boolean;
}

const NAME_TYPE = { size: 9, style: "bold", colour: colour("templates") } as const;
const PART_TYPE = { size: 6.5, style: "bold", colour: MUTED } as const;
const ASKED_TYPE = { size: 8, style: "bold" } as const;
const ANSWER_TYPE = { size: 8 } as const;

function answerText({ question: q, answer }: ReturnType<typeof reportedQuestions>[number]): string {
  if (q.question_type === "number") return numberAnswerText(answer);
  if (q.question_type === "rating" && answer?.rating_value != null) return `${answer.rating_value} / ${q.rating_max ?? 5}`;
  if ((q.question_type === "single_choice" || q.question_type === "multiple_choice") && answer?.selected_options) {
    return answer.selected_options.join(", ");
  }
  if (answer?.answer_text) return answer.answer_text;
  const media = q.question_type === "audio" || q.question_type === "video" || q.question_type === "photo";
  return media && answer?.media_url ? "[Media attached]" : "—";
}

/** The questions of each task and their answers, in two columns. */
function renderTaskAnswers(pdf: Pdf, results: TaskResultWithRelations[]) {
  const gap = 8;
  const width = (CONTENT_WIDTH - gap) / 2;
  const x = [PAGE.margin, PAGE.margin + width + gap];
  const block = (text: string, type: Type & { size: number }, after: number, leads = false): Block => ({
    lines: pdf.wrap(text, width, type), type, after, leads,
  });
  const heightOf = (b: Block) => pdf.textHeight(b.lines.length, b.type.size!) + b.after;

  // A task left entirely blank still reports its fields, so what is shown
  // comes from reportedQuestions and not from the answer rows alone.
  const tasks = results.flatMap((r) => {
    const rows = reportedQuestions(r);
    const during = rows.filter((row) => row.question.answer_timing === "during");
    const atEnd = rows.filter((row) => row.question.answer_timing !== "during" && row.answer);
    if (during.length === 0 && atEnd.length === 0) return [];
    const { name } = r.template_tasks;
    const blocks = [block(name, NAME_TYPE, 0.6, true)];
    if (during.length > 0) {
      blocks.push(block("DURING THE TASK", PART_TYPE, 0.2, true));
      // One compact line each: "Meter 1: 1½".
      during.forEach((row, i) =>
        blocks.push(block(`${row.question.question_text}: ${numberAnswerText(row.answer)}`, ANSWER_TYPE, i === during.length - 1 ? 1.8 : 0)),
      );
      if (atEnd.length > 0) blocks.push(block("AT THE END", PART_TYPE, 0.2, true));
    }
    for (const row of atEnd) {
      blocks.push(block(row.question.question_text, ASKED_TYPE, 0, true), block(answerText(row), ANSWER_TYPE, 1.8));
    }
    return [{ name, blocks, height: blocks.reduce((sum, b) => sum + heightOf(b), 0) }];
  });
  if (tasks.length === 0) return;

  const whole = PAGE.bottom - PAGE.top;
  const title = "Task Questions & Answers";
  // The first task shares its page with the heading, whole if a page can hold both.
  const underTitle = whole - pdf.headingHeight(title) - 0.8;
  const firstFlows = tasks[0].height > underTitle;
  pdf.heading(title, "templates", { keep: 0.8 + (firstFlows ? 60 : tasks[0].height) });
  pdf.y += 0.8;
  let col = 0;
  let colY = [pdf.y, pdf.y];
  /** Finds `height` in this column, else in the other, else on a new page. */
  const moved = (height: number): boolean => {
    if (colY[col] + height <= PAGE.bottom) return false;
    if (colY[1 - col] + height <= PAGE.bottom) col = 1 - col;
    else {
      pdf.newPage();
      colY = [pdf.y, pdf.y];
      col = 0;
    }
    return true;
  };
  const print = (lines: string[], type: Type) => {
    colY[col] = pdf.lines(lines, x[col], colY[col], type);
  };

  for (const [t, { name, blocks, height }] of tasks.entries()) {
    // A task is placed whole. Only one too tall for any column flows line by
    // line from where it is, naming itself again where it continues.
    const flows = height > whole || (t === 0 && firstFlows);
    moved(flows ? 40 : height);
    blocks.forEach((b, i) => {
      const line = pdf.textHeight(1, b.type.size!);
      const next = blocks[i + 1];
      const lead = b.leads && next ? heightOf(b) + pdf.textHeight(1, next.type.size!) : line;
      b.lines.forEach((text, l) => {
        if (flows && moved(l === 0 ? Math.min(lead, 40) : line)) print(pdf.wrap(`${name} (continued)`, width, NAME_TYPE), NAME_TYPE);
        print([text], b.type);
      });
      colY[col] += b.after;
    });
    colY[col] += 2.5;
    // Alternate columns, unless the other one is far ahead.
    if (colY[1 - col] <= colY[col] + 15) col = 1 - col;
  }
  pdf.y = Math.max(...colY) - 2.5;
}

function renderSessionCharts(pdf: Pdf, results: TaskResultWithRelations[]) {
  const label = (r: TaskResultWithRelations) => r.template_tasks.name;
  const time: BarChart = {
    title: "Time vs Optimal (seconds)",
    series: [ACTUAL_TIME, OPTIMAL],
    rows: results.map((r) => ({
      label: label(r),
      values: [hasMeasuredTime(r) ? Number(r.time_seconds) : 0, r.template_tasks.optimal_time_seconds ?? 0],
    })),
  };
  const actions: BarChart = {
    title: "Actions vs Optimal",
    series: [ACTUAL_ACTIONS, OPTIMAL],
    rows: results.map((r) => ({ label: label(r), values: [r.action_count ?? 0, r.template_tasks.optimal_actions ?? 0] })),
  };
  const issues: BarChart = {
    title: "Errors & Hesitations per Task",
    series: [ERRORS, HESITATIONS],
    rows: results.map((r) => ({ label: label(r), values: [r.error_count, r.hesitation_count] })),
  };
  const seq: BarChart = {
    title: "SEQ Ratings per Task",
    series: [SEQ],
    ticks: SEQ_TICKS,
    rows: results.map((r) => ({ label: label(r), values: r.seq_rating != null ? [r.seq_rating] : [] })),
  };
  const outcomes = outcomePie("Task Completion Status", results.map((r) => r.completion_status || "pending"));

  pdf.heading("Session Performance Charts", "analytics", { keep: FIRST_CHARTS });
  pdf.y -= 4;
  chartRow(pdf, [time, actions]);
  if (seq.rows.some((r) => r.values.length > 0)) {
    chartRow(pdf, [issues, seq]);
    chartRow(pdf, [outcomes], { full: true });
  } else {
    chartRow(pdf, [issues, outcomes]);
  }
}

// Per-task event timeline: a horizontal track with error (diamond) and
// hesitation (dot) markers at their within-task timestamps.
function renderEventTimelines(pdf: Pdf, results: TaskResultWithRelations[]) {
  const tasks = results
    .filter((r) => r.error_logs.length > 0 || r.hesitation_logs.length > 0)
    .map((r) => {
      const events = [
        ...r.error_logs.map((e) => ({ at: e.timestamp_seconds, error: true })),
        ...r.hesitation_logs.map((h) => ({ at: h.timestamp_seconds, error: false })),
      ].flatMap((e) => (e.at == null ? [] : [{ at: Number(e.at), error: e.error }]));
      const duration = Math.max(r.time_seconds != null ? Number(r.time_seconds) : 0, 1, ...events.map((e) => e.at));
      return { name: r.template_tasks.name, duration, events };
    });
  if (tasks.length === 0) return;
  pdf.heading("Event Timeline", "analytics", { keep: 4 + Math.min(tasks.length, 6) * 9 });
  pdf.paragraph("error = diamond, hesitation = dot", { size: 7.5, colour: MUTED });
  pdf.y += 1;
  timeline(pdf, tasks);
}

function renderLog(pdf: Pdf, title: string, column: string, rows: string[][]) {
  if (rows.length === 0) return;
  pdf.titledTable(title, {
    kind: "sessions", head: [["Task", "Time (s)", column]], body: rows, widths: { 0: 62, 1: 18 }, right: [1],
  });
}

function renderInterview(pdf: Pdf, template: TemplateWithRelations, session: TestSessionWithRelations) {
  const answers = session.interview_answers.filter((a) => a.answer_text);
  if (answers.length === 0) return;
  const questions = new Map(template.template_questions.map((q) => [q.id, q.question_text]));
  const asked = { size: 9, style: "bold" } as const;
  pdf.heading("Interview Answers", "participants", { keep: 25 });
  answers.forEach((answer, i) => {
    const question = `Q: ${questions.get(answer.question_id) || "Unknown question"}`;
    if (i > 0) pdf.gap(3);
    // The question keeps two lines of its answer.
    pdf.room(pdf.textHeight(pdf.wrap(question, CONTENT_WIDTH, asked).length + 2, 9));
    pdf.paragraph(question, asked);
    pdf.paragraph(answer.answer_text!);
  });
}

function renderSus(pdf: Pdf, session: TestSessionWithRelations) {
  if (!session.sus_answers || session.sus_answers.length === 0) return;
  const score = calculateSusScore(session.sus_answers);
  pdf.titledTable(
    `SUS Questionnaire${score != null ? ` — Score: ${score.toFixed(1)} (${getSusLabel(score)})` : ""}`,
    {
      kind: "participants",
      head: [["#", "Question", "Score"]],
      body: [...session.sus_answers]
        .sort((a, b) => a.question_number - b.question_number)
        .map((a) => [String(a.question_number), SUS_QUESTIONS[a.question_number - 1], `${a.score}/5`]),
      widths: { 0: 9, 2: 18 },
      right: [2],
    },
    // On one page: ten statements of one line under their head.
    { keep: 7 * (session.sus_answers.length + 1) },
  );
}

/** Additional standardized questionnaires (NASA-TLX, UEQ-S) and the evaluator's own. */
function renderQuestionnaires(
  pdf: Pdf,
  session: TestSessionWithRelations,
  ownScorers: QuestionnaireScorer[],
  sources: Map<string, string | null>,
) {
  const answers = session.instrument_answers ?? [];
  const tlx = scoreTlx(answers);
  const ueq = scoreUeqS(answers);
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
  for (const q of ownScorers) {
    const result = q.score(answers);
    if (!result) continue;
    const version = q.earlierVersion ? ", earlier version" : q.noLongerAsked ? ", no longer asked" : "";
    const subscales = result.subscales.map((sub) => `${sub.name}: ${formatScore(sub.score, q.scoring)}`).join("; ");
    const source = sources.get(q.key);
    body.push([
      `${q.name}${version}`,
      `${formatScore(result.overall, q.scoring)} (${q.scoreLabel})`,
      [subscales, source && `Source: ${source}`].filter(Boolean).join("\n"),
    ]);
  }
  if (body.length === 0) return;
  pdf.titledTable("Additional Questionnaires", {
    kind: "participants",
    head: [["Instrument", "Score", "Detail"]],
    body,
    widths: { 0: 44, 1: 42 },
  });
}

// ── Consent texts ──────────────────────────────────────

// Each text the report's sessions accepted, once, under the number the data
// export gives it. A text only pilots accepted is left out, so the numbers
// listed may start above 1 or skip one; they are never renumbered.
function renderConsentTexts(pdf: Pdf, sessions: TestSessionWithRelations[], versions: ConsentVersion[]) {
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

  const type = { size: 10.5, style: "bold" } as const;
  const labelOf = (v: (typeof listed)[number]) =>
    `Version ${v.version}: ${v.numbers.length === 1 ? "session" : "sessions"} ${v.numbers.join(", ")}`;
  const note = "Session numbers are those in this report. Version numbers match consent_texts.csv in the data export, which also counts pilot sessions.";
  const noteType = { size: 8, style: "italic", colour: MUTED } as const;
  /** The height of what closes the text of `v`: the note, under the last one. */
  const closing = (v: (typeof listed)[number]) =>
    v === listed[listed.length - 1] ? 4 + pdf.textHeight(pdf.wrap(note, CONTENT_WIDTH, noteType).length, noteType.size) : 0;
  /** A version's title and the first three lines of its text, which stay together. */
  const opening = (v: (typeof listed)[number]) => {
    const lines = pdf.wrap(v.text, CONTENT_WIDTH, {}).length;
    return (
      pdf.textHeight(Math.min(pdf.wrap(labelOf(v), CONTENT_WIDTH, type).length, 10), type.size) +
      0.5 +
      pdf.textHeight(Math.min(lines, 3), 9) +
      (lines <= 3 ? closing(v) : 0)
    );
  };

  pdf.heading("Consent texts", "participants", { level: 1, keep: 3 + opening(listed[0]) });
  for (const v of listed) {
    const label = labelOf(v);
    pdf.gap(3);
    pdf.room(opening(v));
    pdf.paragraph(label, type);
    pdf.y += 0.5;
    pdf.paragraph(v.text, {}, closing(v));
  }
  pdf.gap(4);
  pdf.paragraph(note, noteType);
}

// ── All sessions together ──────────────────────────────────────

function renderOverall(pdf: Pdf, sessions: TestSessionWithRelations[]) {
  pdf.newPage();
  pdf.heading("Overall Analysis", "analytics", { level: 1 });
  pdf.paragraph(
    `Aggregated data from ${sessions.length} completed session${sessions.length > 1 ? "s" : ""}`,
    { colour: MUTED },
  );

  const taskMap = new Map<string, { name: string; times: number[]; errors: number[]; hesitations: number[]; seqs: number[]; statuses: string[] }>();
  for (const session of sessions) {
    for (const tr of session.task_results) {
      if (tr.template_tasks.is_practice) continue;
      const key = tr.task_id;
      if (!taskMap.has(key)) {
        taskMap.set(key, { name: tr.template_tasks.name, times: [], errors: [], hesitations: [], seqs: [], statuses: [] });
      }
      const entry = taskMap.get(key)!;
      if (hasMeasuredTime(tr)) entry.times.push(Number(tr.time_seconds));
      entry.errors.push(tr.error_count);
      entry.hesitations.push(tr.hesitation_count);
      if (tr.seq_rating != null) entry.seqs.push(tr.seq_rating);
      if (tr.completion_status) entry.statuses.push(tr.completion_status);
    }
  }
  const avg = (arr: number[]) => (arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  const tasks = [...taskMap.values()];

  if (tasks.length > 0) {
    chartRow(pdf, [
      {
        title: "Average Time per Task (s)",
        series: [{ ...ACTUAL_TIME, name: "Avg Time (s)" }],
        rows: tasks.map((t) => ({ label: t.name, values: [avg(t.times)] })),
      },
      {
        title: "Avg Errors & Hesitations per Task",
        series: [{ ...ERRORS, name: "Avg Errors" }, { ...HESITATIONS, name: "Avg Hesitations" }],
        rows: tasks.map((t) => ({ label: t.name, values: [avg(t.errors), avg(t.hesitations)] })),
      },
    ]);
    const seq: BarChart = {
      title: "Average SEQ Rating per Task",
      series: [{ ...SEQ, name: "Avg SEQ" }],
      ticks: SEQ_TICKS,
      rows: tasks.map((t) => ({ label: t.name, values: t.seqs.length > 0 ? [avg(t.seqs)] : [] })),
    };
    const outcomes = outcomePie("Overall Task Completion", tasks.flatMap((t) => t.statuses));
    if (seq.rows.some((r) => r.values.length > 0)) chartRow(pdf, [seq, outcomes]);
    else chartRow(pdf, [outcomes], { full: true });
  }

  // SUS Summary table
  const scores = sessions
    .filter((s) => s.sus_answers && s.sus_answers.length > 0)
    .map((s) => ({ name: participantName(s), score: calculateSusScore(s.sus_answers) }))
    .filter((s): s is { name: string; score: number } => s.score != null);
  if (scores.length === 0) return;

  const mean = avg(scores.map((s) => s.score));
  const ci = susConfidenceInterval95(scores.map((s) => s.score));
  pdf.titledTable("SUS Score Summary", {
    kind: "participants",
    head: [["Participant", "SUS Score", "Rating"]],
    body: [
      ...scores.map((s) => [s.name, s.score.toFixed(1), getSusLabel(s.score)]),
      ["Average", mean.toFixed(1), getSusLabel(mean)],
      ...(ci
        ? [["95% CI (t-dist.)", `[${ci.low.toFixed(1)}, ${ci.high.toFixed(1)}]`, `n=${ci.n}, sd=${ci.sd.toFixed(1)}`]]
        : []),
    ],
    widths: { 0: 80, 1: 34 },
    right: [1],
    bold: (row) => row >= scores.length,
    size: 8.5,
  }, { keep: 8 * Math.min(scores.length + 3, 12) });

  chartRow(
    pdf,
    [
      {
        title: "SUS Scores Comparison",
        series: [{ name: "", colour: colour("series-1") }],
        ticks: [0, 20, 40, 60, 80, 100],
        rows: [
          ...scores.map((s) => ({
            label: s.name,
            values: [s.score],
            note: getSusLabel(s.score),
            colour: s.score >= 68 ? OUTCOME.success : s.score >= 50 ? OUTCOME.partial : OUTCOME.failure,
          })),
          { label: "Average", values: [mean], note: getSusLabel(mean) },
        ],
      },
    ],
    { full: true },
  );
}
