import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

// The help says that answers to questionnaires are never sent to a model. This
// reads source text, so what it proves is narrower:
// - no file of the edge functions or of src/lib/issue-*.ts names the
//   questionnaire tables or columns;
// - the edge functions read the tables, embeds and database functions listed
//   here and no others, so a new source has to be added on purpose. What a
//   listed database function returns is not checked;
// - the app calls the edge functions with the bodies listed here.
const ROOT = resolve(__dirname, "../../..");
const FUNCTIONS = join(ROOT, "supabase/functions");
const WORDS = /instrument_answers|custom_instruments|custom_revision|sus_answers/;

const SOURCES = {
  "inspection-suggest": [
    'from "heuristics"',
    'from "inspection_findings"',
    'from "inspections"',
    'rpc "inspection_ai_enabled"',
  ],
  "session-summary": [
    "embed task_questions",
    'from "heuristics"',
    'from "moderation_events"',
    'from "observer_notes"',
    'from "task_question_answers"',
    'from "task_results"',
    'from "templates"',
    'from "test_problems"',
    'from "test_sessions"',
    'rpc "sessions_with_participant_text_ai"',
    'rpc "template_ai_enabled"',
    'rpc "template_synthesis_started"',
  ],
};

const CALLS = [
  '"inspection-suggest", { body: { inspection_id: input.inspectionId }, }',
  '"session-summary", { body: { template_id: input.templateId }, }',
];

const isTest = (path: string) => /\.test\.|__tests__|node_modules/.test(path);
const source = (path: string) => readFileSync(path, "utf8");

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !isTest(relative(dir, path)));
}

const naming = (files: string[]) => files.filter((f) => WORDS.test(source(f)));

/** What each edge function reads. A name that is not a plain string shows as it is written. */
function sourcesOf(functions: string): Record<string, string[]> {
  const found: Record<string, Set<string>> = {};
  for (const path of filesUnder(functions).filter((f) => /\.[jt]sx?$/.test(f))) {
    const set = (found[relative(functions, path).split("/")[0]] ??= new Set());
    const text = source(path);
    for (const [, how, what] of text.matchAll(/(?<!\bArray)\.(from|rpc)\(\s*([^,)]+)/g)) {
      set.add(`${how} ${what.trim()}`);
    }
    for (const [, columns] of text.matchAll(/\.select\(([^;]*?)\)\s*(?=[.;])/g)) {
      for (const [, table] of columns.matchAll(/([\w:!]+)\s*\(/g)) set.add(`embed ${table}`);
    }
  }
  return Object.fromEntries(Object.entries(found).map(([name, set]) => [name, [...set].sort()]));
}

/** The arguments of every call to an edge function, or the line when it is made another way. */
function callsIn(text: string): string[] {
  return [...text.matchAll(/functions\s*\.\s*invoke\b(?:\(([^;]*?)\);)?|.*functions\/v1.*/g)].map((m) =>
    (m[1] ?? m[0]).replace(/\s+/g, " ").trim(),
  );
}

describe("what leaves Avalux", () => {
  const issueFiles = filesUnder(join(ROOT, "src/lib")).filter((f) => /^issue-.*\.ts$/.test(basename(f)));
  const copies: string[] = [];
  afterEach(() => copies.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  /** A copy of the edge functions with a line added to the summary. */
  const withLine = (line: string) => {
    const copy = mkdtempSync(join(tmpdir(), "functions-"));
    copies.push(copy);
    cpSync(FUNCTIONS, copy, { recursive: true });
    const changed = join(copy, "session-summary/index.ts");
    writeFileSync(changed, `${source(changed)}\n${line}\n`);
    return { copy, changed };
  };

  it("is built in files that never name a questionnaire's answers", () => {
    expect(issueFiles.map((f) => basename(f))).toContain("issue-draft.ts");
    expect(naming([...filesUnder(FUNCTIONS), ...issueFiles])).toEqual([]);

    const { copy, changed } = withLine("// instrument_answers");
    expect(naming(filesUnder(copy))).toEqual([changed]);
  });

  it("comes only from the sources listed here", () => {
    expect(sourcesOf(FUNCTIONS)).toEqual(SOURCES);
  });

  it.each([
    ['await supabase.from("answers_view").select("id");', 'from "answers_view"'],
    ['await supabase.rpc("all_answers", { tid });', 'rpc "all_answers"'],
    ["await supabase.from(table).select();", "from table"],
    ['await supabase.from("test_sessions").select("id, extra:scores!fk(*)").eq("a", 1);', "embed extra:scores!fk"],
  ])("would show a new source: %s", (line, shown) => {
    expect(sourcesOf(withLine(line).copy)["session-summary"]).toContain(shown);
  });

  it("is asked for by id, with no answers in the call", () => {
    const calls = filesUnder(join(ROOT, "src"))
      .filter((f) => /\.tsx?$/.test(f))
      .flatMap((f) => callsIn(source(f)));
    expect(calls.sort()).toEqual(CALLS);
    expect(callsIn('x.functions.invoke("a", { body: { answers } });')).toEqual(['"a", { body: { answers } }']);
    expect(callsIn("fetch(`${url}/functions/v1/a`)")).toHaveLength(1);
  });
});
