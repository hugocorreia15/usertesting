import { describe, expect, it } from "vitest";

import { beatFrames, CHAPTER_INTRO_FRAMES } from "../../../video/src/chapters";
import { copy } from "../../../video/src/copy/en";
import { SHOTS } from "../../../video/src/shots";
import { FPS, TUTORIAL_CHAPTERS } from "../../../video/src/timeline";

/** Words a second, while also looking at the picture. */
const READING_RATE = 2.5;

/** Names, abbreviations and the like, which keep their capitals inside a heading. */
const ALLOWED_CAPS = [
  "Avalux", "SUS", "SEQ", "PDF", "CSV", "JSON", "PNG", "SVG", "NASA-TLX", "UEQ-S",
  "English", "Portuguese", "Help", "Resume", "GitHub", "Cohen's", "Latin", "I",
];

type Line = { path: string; text: string };

const strings = (value: unknown, path: string): Line[] => {
  if (typeof value === "string") return [{ path, text: value }];
  return Object.entries(value as object).flatMap(([key, inner]) => strings(inner, `${path}.${key}`));
};

/** Everything the walkthrough says: the copy, the chapter labels and the labels of the rings. */
const narration = (): Line[] => [
  ...strings(copy.tutorial, "tutorial"),
  ...TUTORIAL_CHAPTERS.map(({ key, label }) => ({ path: `label.${key}`, text: label })),
  ...Object.entries(SHOTS).flatMap(([id, shot]) =>
    (shot.annotations ?? []).flatMap((a, j) => (a.label ? [{ path: `${id}.ring${j + 1}`, text: a.label }] : [])),
  ),
];

/** The words of a heading that break sentence case: a capital inside it, or a small letter at its start. */
const misCased = (text: string): string[] => {
  const parts = text
    .split(/\s+/)
    .map((word) => word.replace(/^[("'\[]+|[.,?!)"'\]]+$/g, ""))
    .flatMap((word) => (ALLOWED_CAPS.includes(word) ? [word] : word.split("-")));
  return parts.filter((part, i) =>
    i === 0 ? /^\p{Ll}/u.test(part) : /^\p{Lu}/u.test(part) && !ALLOWED_CAPS.includes(part),
  );
};

const isBody = ({ path }: Line) => /\.(body|lead|sub)$/.test(path);
const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const sentences = (text: string) => text.split(/[.?!](?:\s|$)/).filter(Boolean).length;

const beats = TUTORIAL_CHAPTERS.flatMap(({ key }) =>
  copy.tutorial.chapters[key].beats.map((beat, i) => ({ id: `${key}.${i + 1}`, key, ...beat })),
);

describe("walkthrough copy", () => {
  it("has no em dash, en dash or colon in anything the viewer reads", () => {
    for (const { path, text } of narration()) expect(text, path).not.toMatch(/[\u2014\u2013:]/);
  });

  it("uses no hyphen between spaces as a dash", () => {
    for (const { path, text } of narration()) expect(text, path).not.toMatch(/\s-\s/);
  });

  it("does not call anything simple or easy to do", () => {
    for (const { path, text } of narration()) expect(text, path).not.toMatch(/\b(simply|just|easily)\b/i);
  });

  it("writes headings, titles and labels in sentence case", () => {
    for (const line of narration().filter((l) => !isBody(l))) expect(misCased(line.text), line.path).toEqual([]);
  });

  it("knows a wrong capital when it sees one", () => {
    expect(misCased("Observing, co-Rating and reflection")).toEqual(["Rating"]);
    expect(misCased("Co-Rating")).toEqual(["Rating"]);
    expect(misCased("Agreement (Between raters)")).toEqual(["Between"]);
    expect(misCased("the PDF report")).toEqual(["the"]);
    expect(misCased("NASA-TLX, UEQ-S and Cohen's kappa in English")).toEqual([]);
    expect(misCased("3 raters")).toEqual([]);
  });

  it("keeps a heading to six words and a body to two sentences", () => {
    for (const { id, heading, body } of beats) {
      expect(words(heading), id).toBeLessThanOrEqual(6);
      expect(sentences(body), id).toBeLessThanOrEqual(2);
    }
  });

  it("leaves each beat on screen long enough to read", () => {
    for (const { id, key, heading, body } of beats) {
      expect(words(`${heading} ${body}`), id).toBeLessThanOrEqual((READING_RATE * beatFrames(key)) / FPS);
    }
  });

  it("keeps each chapter's lead readable on its card", () => {
    for (const { key } of TUTORIAL_CHAPTERS) {
      const { lead } = copy.tutorial.chapters[key];
      expect(words(lead), key).toBeLessThanOrEqual((READING_RATE * CHAPTER_INTRO_FRAMES) / FPS);
    }
  });
});
