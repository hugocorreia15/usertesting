/**
 * Every screenshot of the walkthrough as data: where it plays, what part of the
 * picture it shows and what it rings. No Remotion here, so the app's tests can
 * read it.
 */
import type { ChapterKey } from "./chapters";

export type Region = {
  /** Left edge of the visible region, 0 to 1 of the picture's width. */
  x: number;
  /** Top edge, 0 to 1 of the picture's height. */
  y: number;
  /** Visible width, 0 to 1. The visible height is `w` too: the shell has the picture's shape. */
  w: number;
};

/**
 * A ring to draw over the picture, in *picture* coordinates (0 to 1). The
 * screenshot converts them against the live crop, so a ring stays on its
 * element while the shot moves. Times are frames from the start of the beat.
 */
export type Annotation = {
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
  delay?: number;
  color?: string;
  labelSide?: "top" | "bottom" | "right";
  /** Which edge of the ring a label above or below it lines up with. Without it, the place in the shell decides. */
  labelAlign?: "left" | "center" | "right";
  fadeOutAt?: number;
};

export type ShotSpec = {
  chapter: ChapterKey;
  /** 0-based. */
  beat: number;
  /** Under video/public. */
  file: `help/${string}.png` | `extra/${string}.png`;
  dark?: `extra/${string}.png`;
  from: Region;
  to?: Region;
  /** Frames over which `from` becomes `to`. */
  duration: number;
  delay: number;
  url: string;
  annotations?: Annotation[];
};

const shots = {
  templatesTask: {
    chapter: "templates",
    beat: 0,
    file: "help/03-task-editor.png",
    from: { x: 0.15, y: 0, w: 0.85 },
    to: { x: 0.17, y: 0.01, w: 0.81 },
    duration: 240,
    delay: 8,
    url: "avalux.pt/templates/edit",
    annotations: [
      { x: 0.22, y: 0.205, w: 0.482, h: 0.052, label: "Task title", delay: 40, fadeOutAt: 140, labelSide: "top" },
      { x: 0.701, y: 0.205, w: 0.213, h: 0.052, label: "Optimal time and expected actions", delay: 150 },
    ],
  },
  templatesErrors: {
    chapter: "templates",
    beat: 2,
    file: "help/04-error-types-fields.png",
    from: { x: 0.16, y: 0.04, w: 0.84 },
    to: { x: 0.17, y: 0.055, w: 0.815 },
    duration: 240,
    delay: 8,
    url: "avalux.pt/templates/edit",
  },
  // The participant's page, where a study's own fields are filled in ("Extra Info").
  templatesFields: {
    chapter: "templates",
    beat: 4,
    file: "help/12-participant-detail.png",
    from: { x: 0.15, y: 0.15, w: 0.85 },
    to: { x: 0.17, y: 0.18, w: 0.82 },
    duration: 240,
    delay: 8,
    url: "avalux.pt/participants",
  },
  sessionsNew: {
    chapter: "sessions",
    beat: 0,
    file: "help/05-session-new.png",
    from: { x: 0.15, y: 0.15, w: 0.85 },
    to: { x: 0.17, y: 0.16, w: 0.815 },
    duration: 280,
    delay: 8,
    url: "avalux.pt/sessions/new",
    annotations: [
      { x: 0.188, y: 0.209, w: 0.128, h: 0.084, label: "Pick the template", delay: 40, fadeOutAt: 130, labelSide: "right" },
      { x: 0.193, y: 0.34, w: 0.774, h: 0.252, label: "Choose which tasks run", delay: 140 },
    ],
  },
  liveTimer: {
    chapter: "live",
    beat: 0,
    file: "help/08-live-evaluator.png",
    from: { x: 0.14, y: 0.05, w: 0.86 },
    to: { x: 0.17, y: 0.08, w: 0.826 },
    duration: 200,
    delay: 8,
    url: "avalux.pt/sessions/live",
    annotations: [
      // Short and to the right: the word "Errors" stays readable under it.
      { x: 0.275, y: 0.465, w: 0.299, h: 0.197, label: "Survives a reload", delay: 50, labelAlign: "right" },
    ],
  },
  resultsSession: {
    chapter: "results",
    beat: 0,
    file: "help/06-session-detail.png",
    from: { x: 0.14, y: 0, w: 0.86 },
    to: { x: 0.17, y: 0, w: 0.82 },
    duration: 220,
    delay: 8,
    url: "avalux.pt/sessions/detail",
  },
  resultsDashboards: {
    chapter: "results",
    beat: 3,
    file: "help/09-analytics-completion.png",
    from: { x: 0.14, y: 0, w: 0.86 },
    to: { x: 0.17, y: 0.01, w: 0.82 },
    duration: 220,
    delay: 8,
    url: "avalux.pt/analytics",
  },
  // No picture of a report itself exists, so the ring shows where it comes from.
  exportsReport: {
    chapter: "exports",
    beat: 0,
    file: "help/13-export.png",
    from: { x: 0.15, y: 0, w: 0.85 },
    to: { x: 0.17, y: 0, w: 0.82 },
    duration: 180,
    delay: 8,
    url: "avalux.pt/templates/detail",
    annotations: [{ x: 0.783, y: 0.122, w: 0.103, h: 0.053, label: "Makes the PDF report", delay: 40, labelSide: "top" }],
  },
  codingRecord: {
    chapter: "coding",
    beat: 0,
    file: "help/12-participant-detail.png",
    from: { x: 0.14, y: 0, w: 0.86 },
    to: { x: 0.17, y: 0.01, w: 0.82 },
    duration: 180,
    delay: 8,
    url: "avalux.pt/participants",
  },
  reviewRecord: {
    chapter: "review",
    beat: 2,
    file: "help/28-consent-record.png",
    from: { x: 0.15, y: 0.14, w: 0.76 },
    to: { x: 0.17, y: 0.197, w: 0.645 },
    duration: 300,
    delay: 8,
    url: "avalux.pt/sessions/detail",
  },
  classModel: {
    chapter: "classAndModel",
    beat: 1,
    file: "help/26-session-summary.png",
    // Below the lamp, whose tip would be a dot in the corner.
    from: { x: 0.15, y: 0.056, w: 0.85 },
    to: { x: 0.17, y: 0.06, w: 0.815 },
    duration: 300,
    delay: 8,
    url: "avalux.pt/templates/detail",
  },
} satisfies Record<string, ShotSpec>;

/** Each entry as a `ShotSpec`, with the names still checked. */
export const SHOTS: Record<keyof typeof shots, ShotSpec> = shots;
