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
} from "../../../video/src/chapters";
import { checkFrames } from "../../../video/src/checks";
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

  // Start times are summed in the order of TUTORIAL; Tutorial.tsx has its own list of scenes.
  it("lists the chapters in the order they are timed and played", () => {
    const keys = TUTORIAL_CHAPTERS.map((c) => c.key);
    const inOrder = ["intro", ...keys, "outro"];
    expect(Object.keys(TUTORIAL)).toEqual(inOrder);
    const scenes = readFileSync(resolve(__dirname, "../../../video/src/Tutorial.tsx"), "utf8");
    const played = [...scenes.matchAll(/durationInFrames=\{TUTORIAL\.(\w+)\}/g)].map((m) => m[1]);
    expect(played).toEqual(inOrder);
  });

  // The order above reads only the slots; this reads what each one shows.
  it("shows in each slot the scene of that chapter", () => {
    const read = (path: string) => readFileSync(resolve(__dirname, "../../../video/src", path), "utf8");
    const tutorial = read("Tutorial.tsx");
    const files = new Map(
      [...tutorial.matchAll(/import \{ (\w+) \} from "\.\/(scenes\/tutorial\/\w+)";/g)].map((m) => [m[1], m[2]]),
    );
    const slots = [...tutorial.matchAll(/durationInFrames=\{TUTORIAL\.(\w+)\}[^>]*>\s*<(\w+) \/>/g)];
    const shown = slots.map(([, slot, scene]) => {
      if (slot === "intro" || slot === "outro") return [slot, scene];
      return [slot, read(`${files.get(scene)}.tsx`).match(/chapter="(\w+)"/)?.[1]];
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
