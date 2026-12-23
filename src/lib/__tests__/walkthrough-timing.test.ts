import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  assertVisualCount,
  beatCount,
  beatFrames,
  beatStart,
  CHAPTER_PART,
  chapterStartSeconds,
  tutorialLength,
  youtubeTimestamps,
} from "../../../video/src/chapters";
import { checkFrames } from "../../../video/src/checks";
import { copy } from "../../../video/src/copy/en";
import {
  FPS,
  TUTORIAL,
  TUTORIAL_CHAPTERS,
  TUTORIAL_DURATION,
  tutorialStarts,
} from "../../../video/src/timeline";
import { LOGO_ASSEMBLED, logoShapeScale } from "../../../video/src/logo";
import { TUTORIAL_VIDEO_CHAPTERS } from "../tutorial-video";

describe("walkthrough timing", () => {
  it("gives the help page one jump link per chapter, at the second it starts", () => {
    expect(TUTORIAL_VIDEO_CHAPTERS.map((c) => c.at)).toEqual(chapterStartSeconds().map((c) => c.at));
  });

  it("keeps the jump links in order and inside the video", () => {
    const offsets = TUTORIAL_VIDEO_CHAPTERS.map((c) => c.at);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    expect(Math.min(...offsets)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...offsets)).toBeLessThan(TUTORIAL_DURATION / FPS);
  });

  // The help page words its links itself: shorter than the chapter titles, fuller than the rail.
  it("names each jump link for the chapter it starts", () => {
    const labels = chapterStartSeconds().map(({ key }, i) => [key, TUTORIAL_VIDEO_CHAPTERS[i]?.label]);
    expect(Object.fromEntries(labels)).toEqual({
      around: "Finding your way around",
      templates: "Templates",
      sessions: "Sessions",
      live: "Live session",
      participant: "Participant",
      results: "Results",
      exports: "Exports",
      coding: "Coding",
      orgs: "Organizations",
      inspection: "Heuristic inspection",
      review: "Review and consent",
      observing: "Observing and reflection",
      classAndModel: "Class overview and model help",
    });
  });

  it("lists the chapters in the order they are timed and played", () => {
    expect(Object.keys(TUTORIAL)).toEqual(["intro", ...TUTORIAL_CHAPTERS.map((c) => c.key), "outro"]);
  });

  // Tutorial.tsx and Root.tsx both play SCENES[key]. Read as text: the scenes load fonts.
  it("shows in each slot the scene of that chapter", () => {
    const read = (file: string) =>
      readFileSync(resolve(__dirname, "../../../video/src/scenes/tutorial", file), "utf8");
    const slots = [...read("index.ts").matchAll(/^ {2}(\w+): (\w+),$/gm)];
    const shown = slots.map(([, slot, scene]) => {
      if (slot === "intro" || slot === "outro") return [slot, scene];
      return [slot, read(`${scene}.tsx`).match(/chapter="(\w+)"/)?.[1]];
    });
    expect(shown).toEqual([
      ["intro", "Intro"],
      ...TUTORIAL_CHAPTERS.map(({ key }) => [key, key]),
      ["outro", "Outro"],
    ]);
  });

  it("gives every chapter a part of the app", () => {
    expect(Object.keys(CHAPTER_PART).sort()).toEqual(TUTORIAL_CHAPTERS.map((c) => c.key).sort());
  });

  // A spring only approaches 1: left alone, the logo would never be quite the still one.
  it("holds the assembled logo still from a fixed frame on", () => {
    const overshooting = () => 1.03;
    for (const since of [LOGO_ASSEMBLED, LOGO_ASSEMBLED + 500]) {
      expect([0, 1, 2].map((order) => logoShapeScale(since, order, overshooting))).toEqual([1, 1, 1]);
    }
    expect(logoShapeScale(LOGO_ASSEMBLED - 1, 2, overshooting)).toBe(1.03);
  });

  it("refuses a chapter whose visuals do not match its beats", () => {
    expect(() => assertVisualCount("sessions", 3)).not.toThrow();
    expect(() => assertVisualCount("sessions", 2)).toThrow("Chapter sessions has 2 visuals for 3 beats");
    expect(() => assertVisualCount("sessions", 4)).toThrow("Chapter sessions has 4 visuals for 3 beats");
  });

  it("keeps every beat inside its chapter", () => {
    for (const { key } of TUTORIAL_CHAPTERS) {
      const end = beatStart(key, beatCount(key) - 1) + beatFrames(key);
      expect(end, key).toBeLessThanOrEqual(tutorialStarts()[key] + TUTORIAL[key]);
    }
  });

  it("checks frames that exist, once each", () => {
    const frames = checkFrames();
    expect(new Set(frames.map((f) => f.id)).size).toBe(frames.length);
    for (const f of frames) {
      expect(f.frame).toBeGreaterThanOrEqual(0);
      expect(f.frame).toBeLessThan(TUTORIAL_DURATION);
    }
    expect(frames.map((f) => f.frame)).toEqual([...frames.map((f) => f.frame)].sort((a, b) => a - b));
  });
});

describe("walkthrough publishing text", () => {
  const read = (file: string) => readFileSync(resolve(__dirname, "../../..", file), "utf8");

  it("gives YouTube chapters of at least ten seconds, from 0:00", () => {
    const lines = youtubeTimestamps().split("\n");
    expect(lines[0]).toBe("0:00 Introduction");
    expect(lines).toHaveLength(TUTORIAL_CHAPTERS.length + 1);
    const at = lines.map((line) => {
      const [, m, s] = line.match(/^(\d+):([0-5]\d) \S/) ?? [];
      return Number(m) * 60 + Number(s);
    });
    const ends = [...at.slice(1), TUTORIAL_DURATION / FPS];
    ends.forEach((end, i) => expect(end - at[i], lines[i]).toBeGreaterThanOrEqual(10));
  });

  it("prints in UPLOAD.md exactly the chapters the timeline has", () => {
    expect(read("video/UPLOAD.md")).toContain(`\n\n${youtubeTimestamps()}\n\n`);
  });

  it("prints in UPLOAD.md the length the player should show", () => {
    expect(read("video/UPLOAD.md")).toContain(`a length of ${tutorialLength()},`);
  });

  /** What is pasted into YouTube: the fenced block that `holds` a text. */
  const pasted = (holds: string) =>
    read("video/UPLOAD.md").split(/^```.*$/m).find((block, i) => i % 2 === 1 && block.includes(holds)) ?? "";

  /** The title it has on YouTube, which says more than the card inside it. */
  const youtubeTitle = pasted("Avalux walkthrough |").trim();

  it("has a title, and says what the intro card says", () => {
    const { sub } = copy.tutorial.intro;
    expect(youtubeTitle).toBe("Avalux walkthrough | Usability tests, start to finish");
    const rest = sub.replace(/^The/, "the");
    expect(pasted("0:00 Introduction")).toContain(`This walkthrough shows ${rest}`);
  });

  it("keeps colons and dashes out of the title and the description's sentences", () => {
    const sentences = pasted("0:00 Introduction")
      .split("\n")
      .filter((line) => line && !/^\d+:\d\d /.test(line) && !line.includes("https://"));
    expect(sentences).not.toHaveLength(0);
    for (const line of [youtubeTitle, ...sentences]) {
      expect(line).not.toBe("");
      expect(line).not.toMatch(/[\u2014\u2013:]|\s-\s/);
    }
  });

  it("says how long the video is on the help page and in the README", () => {
    const WORDS: Record<number, string> = { 8: "An eight", 9: "A nine", 10: "A ten" };
    const minutes = Math.round(TUTORIAL_DURATION / FPS / 60);
    const help = read("src/routes/help/index.tsx").replace(/\s+/g, " ");
    expect(help).toContain(
      `${WORDS[minutes]}-minute tour of the main features. Use the jump links to go straight to a chapter.`,
    );
    const readme = read("video/README.md");
    expect(readme).toMatch(new RegExp(`^\\| \`Tutorial\` \\| about ${minutes} min \\| .*the main features \\|$`, "m"));
  });
});
