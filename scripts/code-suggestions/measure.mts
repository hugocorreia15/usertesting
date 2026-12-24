// How often a local model proposes the right codes, on invented answers whose
// codes were decided before any model saw them.
//
//   npx tsx scripts/code-suggestions/measure.mts held-out ministral-3:8b
//
// The instructions were written while looking at "tuning" only. A number for
// "held-out" counts only while nobody changes the instructions to improve it.
import { readFileSync } from "node:fs";
// tsx reads the app's files as CommonJS from here, so the names come through the default.
import * as loaded from "../../src/lib/code-suggestions";

const lib = ((loaded as { default?: unknown }).default ?? loaded) as typeof loaded;
const { readSuggestion, suggestionRequest } = lib;

const [set = "held-out", model = "ministral-3:8b"] = process.argv.slice(2);
const data = JSON.parse(readFileSync(new URL(`./${set}.json`, import.meta.url), "utf8")) as {
  codes: [string, string][];
  answers: [string, string, string, string[]][];
};
const codes = data.codes.map(([code, description]) => ({ id: code, code, description }));
const rows: { lang: string; answer: string; expected: string[]; got: string[] | null; ms: number }[] = [];
for (const [lang, question, answer, expected] of data.answers) {
  const start = Date.now();
  const reply = await fetch("http://127.0.0.1:11434/api/chat", {
    method: "POST",
    body: JSON.stringify(suggestionRequest(model, codes, { question, answer })),
  }).then((r) => r.json());
  rows.push({ lang, answer, expected, got: readSuggestion(reply.message?.content, codes, new Set()), ms: Date.now() - start });
}
const same = (r: (typeof rows)[number]) => [...r.expected].sort().join() === [...(r.got ?? ["unreadable"])].sort().join();
for (const lang of ["all", "pt", "en"]) {
  const some = rows.filter((r) => lang === "all" || r.lang === lang);
  const right = some.reduce((n, r) => n + r.expected.filter((c) => r.got?.includes(c)).length, 0);
  const proposed = some.reduce((n, r) => n + (r.got?.length ?? 0), 0);
  const expected = some.reduce((n, r) => n + r.expected.length, 0);
  console.log(`${lang}: proposals right ${right}/${proposed}, expected codes found ${right}/${expected}, answers exactly right ${some.filter(same).length}/${some.length}`);
}
console.log(`median ${rows.map((r) => r.ms).sort((a, b) => a - b)[rows.length >> 1]} ms, unreadable ${rows.filter((r) => !r.got).length}`);
for (const r of rows.filter((r) => !same(r))) console.log(`${r.lang} | ${r.answer} | expected ${r.expected} | got ${r.got}`);
