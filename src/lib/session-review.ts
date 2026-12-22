/**
 * Instructor review of a completed session: who the viewer is, what they may
 * do, and how a post and a time are checked.
 *
 * These mirror the SQL in migration 068; the database decides. This file lets
 * the UI explain a refusal before it happens. One difference: reviewViewer is
 * not told who is assigned to the project, so an organization member (not a
 * student) on its assignments or group list reads as "reader" here, while
 * on_session_team() would let them post.
 */

import type { OrgRole } from "@/lib/review-gate";
import type { SessionReviewDecision, SessionReviewMessage } from "@/types/database";

export const MAX_REVIEW_LENGTH = 4000;

export const REVIEW_DECISIONS: readonly {
  value: SessionReviewDecision;
  label: string;
  hint: string;
  needsText: boolean;
}[] = [
  { value: "fine", label: "Fine as it is", hint: "Nothing to change. A note is optional.", needsText: false },
  {
    value: "redo",
    label: "Run it again",
    hint: "Ask the team to run this session again. Say what to do differently.",
    needsText: true,
  },
  {
    value: "discuss",
    label: "Discuss in class",
    hint: "Bring this session to class. Say what you want to discuss.",
    needsText: true,
  },
];

export const DECISION_LABEL = Object.fromEntries(
  REVIEW_DECISIONS.map((d) => [d.value, d.label]),
) as Record<SessionReviewDecision, string>;

export type ReviewViewer = "instructor" | "team" | "reader";

/**
 * Only for someone who can already read the session. A student who can is
 * assigned to its project (042, 047), so the role stands in for those lists.
 */
export function reviewViewer(input: {
  userId: string;
  orgRole: OrgRole;
  sessionOwnerId: string | null;
  templateOwnerId: string | null;
}): ReviewViewer {
  const { userId, orgRole, sessionOwnerId, templateOwnerId } = input;
  if (orgRole === "owner") return "instructor";
  if (orgRole === "student" || sessionOwnerId === userId || templateOwnerId === userId) return "team";
  return "reader";
}

/** Everyone but the instructor reads only after submitting their own reflection. */
export function canReadThread(viewer: ReviewViewer, reflectionSubmitted: boolean): boolean {
  return viewer === "instructor" || reflectionSubmitted;
}

export function canPost(
  viewer: ReviewViewer,
  reflectionSubmitted: boolean,
  session: { status: string; org_id: string | null },
): boolean {
  if (session.org_id === null || session.status !== "completed") return false;
  return viewer !== "reader" && canReadThread(viewer, reflectionSubmitted);
}

/** The latest post by seq that carries a decision. */
export function currentDecision(messages: readonly SessionReviewMessage[]): SessionReviewMessage | null {
  let current: SessionReviewMessage | null = null;
  for (const m of messages) {
    if (m.decision && (!current || m.seq > current.seq)) current = m;
  }
  return current;
}

/** A session waits for the instructor when the team spoke last. */
export function waitingOnInstructor(
  messages: readonly Pick<SessionReviewMessage, "seq" | "author_role">[],
): boolean {
  let last: Pick<SessionReviewMessage, "seq" | "author_role"> | null = null;
  for (const m of messages) {
    if (!last || m.seq > last.seq) last = m;
  }
  return last?.author_role === "team";
}

/** Why a post would be refused, or null. */
export function validateReviewPost(input: {
  body: string;
  decision: SessionReviewDecision | null;
  taskId: string | null;
  timerSeconds: number | null;
}): string | null {
  const body = input.body.trim();
  if (body.length > MAX_REVIEW_LENGTH) return "Keep it under 4,000 characters.";
  if (!body) {
    if (input.decision === null) return "Write something first.";
    if (input.decision === "redo") return "Say what to do differently first.";
    if (input.decision === "discuss") return "Say what you want to discuss first.";
  }
  if (input.timerSeconds !== null && !input.taskId) return "Choose a task for this time.";
  return null;
}

/** A typed time, as "1:05" or "65". Empty means no time. */
export function parseMoment(text: string): { valid: boolean; seconds: number | null } {
  const t = text.trim();
  if (!t) return { valid: true, seconds: null };
  const match = /^(?:(\d+):([0-5]\d)|(\d+))$/.exec(t);
  const seconds = match ? Number(match[1] ?? 0) * 60 + Number(match[2] ?? match[3]) : NaN;
  // Enough digits overflow to Infinity, which is not a time either.
  return Number.isFinite(seconds) ? { valid: true, seconds } : { valid: false, seconds: null };
}

export function formatMoment(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
