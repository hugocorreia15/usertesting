import { copy } from "./copy/en";
import { FPS, TUTORIAL, TUTORIAL_CHAPTERS, tutorialStarts } from "./timeline";

export type ChapterKey = (typeof TUTORIAL_CHAPTERS)[number]["key"];

export type Part = "neutral" | "templates" | "sessions" | "participants" | "analytics";

/** Length of the title card that opens each chapter. */
export const CHAPTER_INTRO_FRAMES = 96;

/** 1-based place in play order. */
export function chapterNumber(key: ChapterKey): number {
  return TUTORIAL_CHAPTERS.findIndex((c) => c.key === key) + 1;
}

export function beatCount(key: ChapterKey): number {
  return copy.tutorial.chapters[key].beats.length;
}

/** Fails the render loudly when a scene and its copy fall out of step. */
export function assertVisualCount(key: ChapterKey, visuals: number): void {
  if (visuals !== beatCount(key)) {
    throw new Error(`Chapter ${key} has ${visuals} visuals for ${beatCount(key)} beats`);
  }
}

/** The beats share what is left of the chapter after its card. */
export function beatFrames(key: ChapterKey): number {
  return Math.floor((TUTORIAL[key] - CHAPTER_INTRO_FRAMES) / beatCount(key));
}

/** Absolute frame on the Tutorial timeline where a beat (0-based) starts. */
export function beatStart(key: ChapterKey, beat: number): number {
  return tutorialStarts()[key] + CHAPTER_INTRO_FRAMES + beat * beatFrames(key);
}

/** Where each chapter starts, in whole seconds, for jump links. */
export function chapterStartSeconds(): { key: ChapterKey; at: number }[] {
  const starts = tutorialStarts();
  return TUTORIAL_CHAPTERS.map(({ key }) => ({ key, at: Math.floor(starts[key] / FPS) }));
}
