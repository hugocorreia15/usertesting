import { beatCount, beatFrames, beatStart } from "./chapters";
import { TUTORIAL_CHAPTERS, TUTORIAL_DURATION, tutorialStarts } from "./timeline";

export type CheckFrame = { id: string; frame: number };

/** One frame of the Tutorial for each thing worth looking at, in play order. */
export function checkFrames(): CheckFrame[] {
  const starts = tutorialStarts();
  const frames: CheckFrame[] = [{ id: "intro", frame: 300 }];

  for (const { key } of TUTORIAL_CHAPTERS) {
    frames.push({ id: `${key}.card`, frame: starts[key] + 60 });
    for (let i = 0; i < beatCount(key); i++) {
      // Late in the beat, when everything has arrived and nothing is fading.
      frames.push({ id: `${key}.${i + 1}`, frame: beatStart(key, i) + beatFrames(key) - 20 });
    }
  }

  frames.push({ id: "outro", frame: TUTORIAL_DURATION - 10 });
  return frames.sort((a, b) => a.frame - b.frame);
}
