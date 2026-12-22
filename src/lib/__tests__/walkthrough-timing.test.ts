import { describe, expect, it } from "vitest";

import {
  beatCount,
  beatFrames,
  beatStart,
  chapterStartSeconds,
} from "../../../video/src/chapters";
import { checkFrames } from "../../../video/src/checks";
import {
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
