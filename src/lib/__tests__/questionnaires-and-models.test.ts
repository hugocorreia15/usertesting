import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Answers to questionnaires are never sent to a model, nor written into an
// issue, whatever a study's setting for participants' text. The help says so.
// What leaves Avalux is built in the edge functions and in src/lib/issue-*.ts,
// so none of those files may name the questionnaires or their answers.
const ROOT = resolve(__dirname, "../../..");
const WORDS = /instrument_answers|custom_instruments|custom_revision|sus_answers/;

const isTest = (path: string) => /\.test\.|__tests__|node_modules/.test(path);

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !isTest(relative(dir, path)));
}

const naming = (files: string[]) => files.filter((f) => WORDS.test(readFileSync(f, "utf8")));

const FUNCTIONS = join(ROOT, "supabase/functions");
const files = [
  ...filesUnder(FUNCTIONS),
  ...filesUnder(join(ROOT, "src/lib")).filter((f) => /^issue-.*\.ts$/.test(basename(f))),
];

describe("what leaves Avalux", () => {
  it("is built in files this test reads", () => {
    const read = files.map((f) => relative(ROOT, f));
    expect(read).toEqual(
      expect.arrayContaining([
        "supabase/functions/session-summary/index.ts",
        "supabase/functions/inspection-suggest/index.ts",
        "src/lib/issue-draft.ts",
      ]),
    );
  });

  it("never includes a questionnaire or its answers", () => {
    expect(naming(files).map((f) => relative(ROOT, f))).toEqual([]);
  });

  it("would be caught if a function read them", () => {
    const copy = mkdtempSync(join(tmpdir(), "functions-"));
    try {
      cpSync(FUNCTIONS, copy, { recursive: true });
      const changed = join(copy, "session-summary/index.ts");
      writeFileSync(changed, `${readFileSync(changed, "utf8")}\n// instrument_answers\n`);
      expect(naming(filesUnder(copy))).toEqual([changed]);
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });
});
