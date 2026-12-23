import { copy } from "./copy/en";
import { FPS, TUTORIAL, TUTORIAL_CHAPTERS, TUTORIAL_DURATION, tutorialStarts } from "./timeline";

export type ChapterKey = (typeof TUTORIAL_CHAPTERS)[number]["key"];

export type Part = "neutral" | "templates" | "sessions" | "participants" | "analytics";

/** Length of the title card that opens each chapter. */
export const CHAPTER_INTRO_FRAMES = 120;

/** The kind of thing each chapter is about, which gives it that page's colour. */
export const CHAPTER_PART: Record<ChapterKey, Part> = {
  around: "neutral",
  templates: "templates",
  sessions: "sessions",
  live: "sessions",
  participant: "neutral",
  results: "analytics",
  exports: "templates",
  coding: "participants",
  orgs: "neutral",
  inspection: "templates",
  review: "templates",
  observing: "sessions",
  classAndModel: "neutral",
};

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

const timestamp = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The length of the walkthrough as a player shows it. */
export const tutorialLength = () => timestamp(Math.floor(TUTORIAL_DURATION / FPS));

/**
 * The chapter list of the video's YouTube description, one `m:ss Title` a line.
 * YouTube wants the first at 0:00 and each at least ten seconds long, so the
 * short outro has no line of its own.
 */
export function youtubeTimestamps(): string {
  const chapters = chapterStartSeconds().map(
    ({ key, at }) => `${timestamp(at)} ${copy.tutorial.chapters[key].title}`,
  );
  return [`${timestamp(0)} Introduction`, ...chapters].join("\n");
}
