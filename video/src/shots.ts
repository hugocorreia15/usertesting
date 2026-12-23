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
  labelSide?: "top" | "bottom" | "left" | "right";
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

/** The bulb of the lamp in the pictures of the dashboard, where the change of theme starts. */
export const LAMP_BULB = { x: 1400 / 1440, y: 20 / 900 };

/** Frames a ring takes to fade once its `fadeOutAt` comes. */
export const RING_FADE = 14;

const LAMP_RING_OUT = 110;
/** The dark page starts to spread when the ring on the lamp is gone. */
export const LAMP_REVEAL_AT = LAMP_RING_OUT + RING_FADE;

const WHOLE_PAGE: Region = { x: 0, y: 0, w: 1 };

const shots = {
  aroundResume: {
    chapter: "around",
    beat: 0,
    file: "help/01-dashboard.png",
    from: { x: 0.16, y: 0, w: 0.84 },
    to: { x: 0.17, y: 0.06, w: 0.82 },
    duration: 240,
    delay: 8,
    url: "avalux.pt",
    annotations: [
      { x: 0.888, y: 0.218, w: 0.082, h: 0.064, label: "Pick up the open session", delay: 40, fadeOutAt: 145, labelSide: "left" },
      { x: 0.178, y: 0.355, w: 0.805, h: 0.117, label: "Each opens its page", delay: 160, labelSide: "top" },
    ],
  },
  // The four pages arrive one after the other.
  aroundTemplates: {
    chapter: "around",
    beat: 1,
    file: "help/13-export.png",
    from: WHOLE_PAGE,
    duration: 1,
    delay: 8,
    url: "avalux.pt/templates",
  },
  aroundSessions: {
    chapter: "around",
    beat: 1,
    file: "help/08-live-evaluator.png",
    from: WHOLE_PAGE,
    duration: 1,
    delay: 26,
    url: "avalux.pt/sessions",
  },
  aroundParticipants: {
    chapter: "around",
    beat: 1,
    file: "help/11-participants.png",
    from: WHOLE_PAGE,
    duration: 1,
    delay: 44,
    url: "avalux.pt/participants",
  },
  aroundAnalytics: {
    chapter: "around",
    beat: 1,
    file: "help/09-analytics-completion.png",
    from: WHOLE_PAGE,
    duration: 1,
    delay: 62,
    url: "avalux.pt/analytics",
  },
  aroundLamp: {
    chapter: "around",
    beat: 2,
    file: "help/01-dashboard.png",
    dark: "extra/01-dashboard-dark.png",
    from: { x: 0.17, y: 0, w: 0.83 },
    duration: 1,
    delay: 8,
    url: "avalux.pt",
    annotations: [
      { x: 0.956, y: 0, w: 0.032, h: 0.066, label: "The lamp", delay: 20, fadeOutAt: LAMP_RING_OUT, labelSide: "left" },
    ],
  },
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
  liveAnswers: {
    chapter: "live",
    beat: 3,
    file: "help/08-live-evaluator.png",
    from: { x: 0.2, y: 0, w: 0.8 },
    to: { x: 0.27, y: 0.02, w: 0.72 },
    duration: 220,
    delay: 8,
    url: "avalux.pt/sessions/live",
    annotations: [
      { x: 0.672, y: 0.083, w: 0.21, h: 0.194, label: "Each number as it arrives", delay: 60 },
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
  // Close enough to tell the marks apart, with the name of each session still in view.
  resultsTape: {
    chapter: "results",
    beat: 1,
    file: "help/01-dashboard.png",
    from: { x: 0.15, y: 0.15, w: 0.85 },
    to: { x: 0.19, y: 0.29, w: 0.71 },
    duration: 220,
    delay: 8,
    url: "avalux.pt",
    annotations: [
      { x: 0.572, y: 0.712, w: 0.16, h: 0.054, label: "Start to end", delay: 40, fadeOutAt: 130, labelSide: "left" },
      { x: 0.792, y: 0.508, w: 0.098, h: 0.042, label: "What each mark means", delay: 140, labelSide: "left" },
    ],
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
  resultsCompare: {
    chapter: "results",
    beat: 5,
    file: "help/27-compare-versions.png",
    from: { x: 0.12, y: 0.1, w: 0.88 },
    to: { x: 0.13, y: 0.125, w: 0.87 },
    duration: 220,
    delay: 8,
    url: "avalux.pt/analytics/compare",
    annotations: [
      { x: 0.717, y: 0.129, w: 0.26, h: 0.149, label: "Not a clear change", delay: 40, fadeOutAt: 130, labelAlign: "right" },
      { x: 0.596, y: 0.923, w: 0.208, h: 0.056, label: "Clear", delay: 140, labelSide: "right" },
    ],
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
  inspectionIssue: {
    chapter: "inspection",
    beat: 3,
    file: "help/32-open-issue.png",
    from: { x: 0.07, y: 0.06, w: 0.86 },
    to: { x: 0.1, y: 0.1, w: 0.8 },
    duration: 300,
    delay: 8,
    url: "avalux.pt/inspections",
    annotations: [
      { x: 0.339, y: 0.319, w: 0.322, h: 0.296, label: "Read the text first", delay: 40, fadeOutAt: 160, labelSide: "right" },
      // Both buttons: they stand too close for a ring around one of them.
      { x: 0.332, y: 0.663, w: 0.201, h: 0.058, label: "Open or copy it", delay: 170, labelSide: "left" },
    ],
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
  reviewAnswer: {
    chapter: "review",
    beat: 3,
    file: "help/31-session-review.png",
    from: { x: 0.15, y: 0.15, w: 0.84 },
    to: { x: 0.17, y: 0.19, w: 0.8 },
    duration: 300,
    delay: 8,
    url: "avalux.pt/sessions/detail",
    annotations: [
      { x: 0.186, y: 0.344, w: 0.65, h: 0.09, label: "A comment on 1 task", delay: 40, fadeOutAt: 160, labelSide: "top", labelAlign: "right" },
      { x: 0.186, y: 0.491, w: 0.376, h: 0.092, label: "The decision", delay: 170, labelSide: "right" },
    ],
  },
  observingCorate: {
    chapter: "observing",
    beat: 1,
    file: "help/20-corate.png",
    from: { x: 0.15, y: 0.05, w: 0.85 },
    to: { x: 0.17, y: 0.07, w: 0.82 },
    duration: 300,
    delay: 8,
    url: "avalux.pt/sessions/corate",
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
