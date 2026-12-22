import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  assertVisualCount,
  beatCount,
  beatFrames,
  beatStart,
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
