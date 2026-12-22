import { beatCount, beatFrames, beatStart } from "./chapters";
import { SHOTS } from "./shots";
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

  // Each ring once it is drawn: one that fades out is in no late still.
  for (const [id, shot] of Object.entries(SHOTS)) {
    (shot.annotations ?? []).forEach((a, j) => {
      const frame = beatStart(shot.chapter, shot.beat) + (a.delay ?? 0) + 30;
      frames.push({ id: `${id}.ring${j + 1}`, frame });
    });
  }

  frames.push({ id: "outro", frame: TUTORIAL_DURATION - 10 });
  return frames.sort((a, b) => a.frame - b.frame);
}
