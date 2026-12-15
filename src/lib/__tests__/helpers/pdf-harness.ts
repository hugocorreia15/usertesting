// A stand-in for jsPDF that records where text goes, so a report's layout can
// be compared without drawing it. Anything the report calls that this does not
// know is a no-op.

export interface Placed {
  page: number;
  x: number;
  y: number;
  text: string;
}

export const placed: Placed[] = [];
let page = 1;

export function resetPdf() {
  placed.length = 0;
  page = 1;
}

export class FakeDoc {
  internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
  lastAutoTable = { finalY: 0 };
  constructor() {
    return new Proxy(this, {
      get(target, prop: string) {
        if (prop in target) return (target as never)[prop];
        return () => 0;
      },
    });
  }
  addPage() {
    page += 1;
  }
  // About 1.3 mm a character at the report's small sizes.
  splitTextToSize(text: string, width = 1000) {
    const max = Math.max(1, Math.floor(width / 1.3));
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(" ")) {
      if (line && (line + " " + word).length > max) {
        lines.push(line);
        line = word;
      } else line = line ? line + " " + word : word;
    }
    lines.push(line);
    return lines;
  }
  text(text: string | string[], x: number, y: number) {
    for (const t of Array.isArray(text) ? text : [text]) placed.push({ page, x, y, text: t });
  }
  save() {}
}

/** One session whose tasks have the given questions, each answered or, for a number, listed. */
export function sessionWith(
  tasks: { name: string; end?: number; during?: number }[],
): never {
  const results = tasks.map((t, ti) => {
    const questions: Record<string, unknown>[] = [];
    const answers: Record<string, unknown>[] = [];
    const listed: string[] = [];
    for (let i = 0; i < (t.during ?? 0); i++) {
      const id = `d${ti}-${i}`;
      questions.push({ id, sort_order: i, question_text: `Meter ${i + 1}`, question_type: "number", answer_timing: "during", options: null });
      listed.push(id);
      if (i % 2 === 0) answers.push({ id: `a${id}`, question_id: id, answer_text: "1½", number_value: 1.5, not_understood: false });
    }
    for (let i = 0; i < (t.end ?? 0); i++) {
      const id = `e${ti}-${i}`;
      questions.push({ id, sort_order: 100 + i, question_text: `Question ${i + 1}`, question_type: "open", answer_timing: "after", options: null });
      answers.push({ id: `a${id}`, question_id: id, answer_text: `Answer ${i + 1}`, selected_options: null, rating_value: null, media_url: null });
    }
    return {
      id: `tr${ti}`,
      sort_order: ti,
      completion_status: "success",
      time_seconds: 10,
      action_count: 1,
      error_count: 0,
      hesitation_count: 0,
      seq_rating: 5,
      during_question_ids: listed.length ? listed : null,
      template_tasks: {
        name: t.name,
        sort_order: ti,
        is_practice: true,
        optimal_actions: null,
        optimal_time_seconds: null,
        task_questions: questions,
      },
      task_question_answers: answers,
      error_logs: [],
      hesitation_logs: [],
    };
  });
  return {
    id: "s1",
    status: "completed",
    is_pilot: false,
    evaluator_name: "Eva",
    started_at: null,
    completed_at: null,
    task_order_strategy: "fixed",
    participants: { name: "Ana", age: null, gender: null, tech_proficiency: null },
    task_results: results,
    sus_answers: [],
    interview_answers: [],
    instrument_answers: [],
  } as never;
}

export const templateStub = { name: "Meters example", description: null, template_error_types: [], template_questions: [] } as never;

/** Where each task's name went: page, x and y. */
export function taskNames(names: string[]) {
  return placed
    .filter((p) => names.some((n) => p.text === n || p.text === `${n} (continued)`))
    .map((p) => `${p.text}@p${p.page},x${Math.round(p.x)},y${p.y.toFixed(1)}`);
}
