import { describe, expect, it } from "vitest";
import {
  DECISION_LABEL,
  MAX_REVIEW_LENGTH,
  REVIEW_DECISIONS,
  canPost,
  canReadThread,
  currentDecision,
  formatMoment,
  parseMoment,
  reviewText,
  reviewViewer,
  validateReviewPost,
  waitingOnInstructor,
} from "@/lib/session-review";
import type { OrgRole } from "@/lib/review-gate";
import type { SessionReviewDecision, SessionReviewMessage } from "@/types/database";

const v = (orgRole: OrgRole, onTeam: boolean) => reviewViewer({ orgRole, onTeam });

const msg = (seq: number, decision: SessionReviewDecision | null): SessionReviewMessage => ({
  id: `m${seq}`,
  seq,
  session_id: "s",
  author_id: "c",
  author_role: "instructor",
  body: "Note",
  decision,
  task_id: null,
  timer_seconds: null,
  created_at: "2026-12-22T10:00:00Z",
});

const post = (over: Partial<Parameters<typeof validateReviewPost>[0]>) =>
  validateReviewPost({ body: "", decision: null, taskId: null, timerSeconds: null, ...over });

describe("REVIEW_DECISIONS", () => {
  it("lists the three decisions with their copy", () => {
    expect(REVIEW_DECISIONS).toEqual([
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
    ]);
    expect(DECISION_LABEL).toEqual({ fine: "Fine as it is", redo: "Run it again", discuss: "Discuss in class" });
    expect(MAX_REVIEW_LENGTH).toBe(4000);
  });
});

describe("reviewViewer", () => {
  it("puts the instructor first, then the team, then readers", () => {
    expect(v("owner", true)).toBe("instructor");
    expect(v("owner", false)).toBe("instructor");
    expect(v("student", true)).toBe("team");
    expect(v("member", false)).toBe("reader");
  });

  it("takes a member on the template's group as team", () => {
    expect(v("member", true)).toBe("team");
  });

  it("keeps the team after the template left the organization", () => {
    expect(v("none", true)).toBe("team");
  });
});

describe("canReadThread and canPost", () => {
  it("opens the thread to the instructor, and to others after their reflection", () => {
    expect(canReadThread("instructor", false)).toBe(true);
    expect(canReadThread("team", false)).toBe(false);
    expect(canReadThread("reader", true)).toBe(true);
  });

  it("lets the instructor and a reflected team post on a completed org session", () => {
    expect(canPost("reader", true, { status: "completed", org_id: "o" })).toBe(false);
    expect(canPost("team", false, { status: "completed", org_id: "o" })).toBe(false);
    expect(canPost("team", true, { status: "completed", org_id: "o" })).toBe(true);
    expect(canPost("instructor", false, { status: "completed", org_id: "o" })).toBe(true);
    expect(canPost("instructor", false, { status: "in_progress", org_id: "o" })).toBe(false);
    expect(canPost("instructor", false, { status: "completed", org_id: null })).toBe(false);
  });
});

describe("currentDecision", () => {
  it("takes the latest decision by seq, whatever order the messages come in", () => {
    expect(currentDecision([msg(4, "fine"), msg(1, null), msg(2, "redo"), msg(3, null)])?.decision).toBe("fine");
    expect(currentDecision([msg(1, "redo"), msg(2, null)])?.decision).toBe("redo");
    expect(currentDecision([msg(1, null)])).toBeNull();
  });
});

describe("waitingOnInstructor", () => {
  it("is true only when the team spoke last", () => {
    expect(waitingOnInstructor([])).toBe(false);
    expect(waitingOnInstructor([{ seq: 1, author_role: "team" }])).toBe(true);
    expect(
      waitingOnInstructor([
        { seq: 2, author_role: "instructor" },
        { seq: 1, author_role: "team" },
      ]),
    ).toBe(false);
  });
});

describe("validateReviewPost", () => {
  it("asks for text unless the decision is fine", () => {
    expect(post({ body: "  " })).toBe("Write something first.");
    expect(post({ decision: "fine" })).toBeNull();
    expect(post({ decision: "redo" })).toBe("Say what to do differently first.");
    expect(post({ decision: "discuss" })).toBe("Say what you want to discuss first.");
  });

  it("limits the length", () => {
    expect(post({ body: "a".repeat(4000) })).toBeNull();
    expect(post({ body: "a".repeat(4001) })).toBe("Keep it under 4,000 characters.");
    // Counted as the database counts them: one for each, not two.
    expect(post({ body: "\u{1F600}".repeat(4000) })).toBeNull();
    expect(post({ body: "\u{1F600}".repeat(4001) })).toBe("Keep it under 4,000 characters.");
  });

  it("measures the text that will be sent", () => {
    expect(reviewText(" \n\t\u00a0 Good start. \r\n ")).toBe("Good start.");
    expect(post({ body: `\n${"a".repeat(4000)}\n\t` })).toBeNull();
    expect(post({ body: "\n\t\u00a0" })).toBe("Write something first.");
  });

  it("refuses a time over 24 hours", () => {
    expect(post({ body: "ok", taskId: "k", timerSeconds: 86400 })).toBeNull();
    expect(post({ body: "ok", taskId: "k", timerSeconds: 86401 })).toBe("Write a time under 24 hours.");
  });

  it("needs a task for a time", () => {
    expect(post({ body: "ok", timerSeconds: 5 })).toBe("Choose a task for this time.");
    expect(post({ body: "ok", taskId: "k", timerSeconds: 0 })).toBeNull();
  });
});

describe("parseMoment and formatMoment", () => {
  it("reads minutes and seconds, or seconds alone", () => {
    expect(parseMoment("")).toEqual({ valid: true, seconds: null });
    expect(parseMoment("1:05")).toEqual({ valid: true, seconds: 65 });
    expect(parseMoment(" 0:07 ")).toEqual({ valid: true, seconds: 7 });
    expect(parseMoment("65")).toEqual({ valid: true, seconds: 65 });
  });

  it.each(["1:5", "1:60", "abc", "-3", "1:05:00", "NaN", "1e3", "9".repeat(400)])("refuses %s", (bad) => {
    expect(parseMoment(bad)).toEqual({ valid: false, seconds: null });
  });

  it("writes a time as m:ss", () => {
    expect(formatMoment(65)).toBe("1:05");
    expect(formatMoment(65.4)).toBe("1:05");
    expect(formatMoment(3600)).toBe("60:00");
  });
});
