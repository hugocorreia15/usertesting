import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TemplateWithRelations, TestSessionWithRelations } from "@/types";

/** What the data export does when part of it cannot be read. */
const calls = vi.hoisted(() => ({
  zip: vi.fn(),
  json: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  failing: [] as string[],
}));

const { source } = vi.hoisted(() => ({
  /** A fetcher that answers one row naming itself, or fails. */
  source: (name: string, answer: unknown) => async () => {
    if (calls.failing.includes(name)) throw { message: "timeout" };
    return answer;
  },
}));

vi.mock("@/hooks/use-auto-events", () => ({ fetchAutoEventsForSessions: source("auto", ["auto"]) }));
vi.mock("@/hooks/use-observer-notes", () => ({ fetchObserverNotesForSessions: source("notes", ["notes"]) }));
vi.mock("@/hooks/use-rater-scores", () => ({ fetchRaterScoresForSessions: source("scores", ["scores"]) }));
vi.mock("@/hooks/use-reflections", () => ({ fetchReflectionsForSessions: source("reflections", ["reflections"]) }));
vi.mock("@/hooks/use-review-events", () => ({ fetchReviewEvents: source("history", ["history"]) }));
vi.mock("@/hooks/use-moderation-events", () => ({ fetchModerationEventsForSessions: source("moderation", ["moderation"]) }));
vi.mock("@/hooks/use-session-review", () => ({ fetchSessionReviewsForSessions: source("reviews", ["reviews"]) }));
vi.mock("@/hooks/use-participants", () => ({ fetchParticipantFieldValues: source("fields", ["fields"]) }));
vi.mock("@/hooks/use-inspections", () => ({
  fetchInspectionsForExport: source("inspections", { inspections: ["inspection"] }),
}));
vi.mock("@/hooks/use-synthesis", () => ({
  fetchSynthesisForExport: source("synthesis", { testProblems: ["problem"] }),
}));
vi.mock("@/lib/export-data", async (orig) => ({
  ...(await orig<typeof import("@/lib/export-data")>()),
  exportDataZip: calls.zip,
  exportDataJson: calls.json,
}));
vi.mock("sonner", () => ({ toast: { warning: calls.warning, error: calls.error } }));

import { buildExportTables } from "@/lib/export-data";
import { exportStudyData } from "../export-study-data";

const template = {
  id: "t1", template_questions: [], template_error_types: [], template_tasks: [],
} as unknown as TemplateWithRelations;
const sessions = [{ id: "s1" }] as unknown as TestSessionWithRelations[];
const everything = {
  autoEvents: ["auto"],
  observerNotes: ["notes"],
  raterScores: ["scores"],
  reflections: ["reflections"],
  reviewEvents: ["history"],
  moderationEvents: ["moderation"],
  sessionReviews: ["reviews"],
  participantFieldValues: ["fields"],
  inspections: ["inspection"],
  testProblems: ["problem"],
};
const said = () => calls.warning.mock.calls[0][0] as string;

beforeEach(() => {
  vi.clearAllMocks();
  calls.failing = [];
  calls.zip.mockReset();
});

describe("exportStudyData", () => {
  it("puts everything read in the file, and says nothing", async () => {
    await exportStudyData(template, sessions, "csv");
    expect(calls.zip).toHaveBeenCalledWith(template, sessions, everything);
    await exportStudyData(template, sessions, "json");
    expect(calls.json).toHaveBeenCalledWith(template, sessions, everything);
    expect(calls.warning).not.toHaveBeenCalled();
    expect(calls.error).not.toHaveBeenCalled();
  });

  it("still downloads when the reviews cannot be read, and says they are not known to be empty", async () => {
    calls.failing = ["reviews"];
    await exportStudyData(template, sessions, "csv");
    expect(calls.zip).toHaveBeenCalledWith(template, sessions, { ...everything, sessionReviews: undefined });
    expect(calls.warning).toHaveBeenCalledTimes(1);
    expect(said()).toBe(
      "Exported, but these tables could not be read: session_reviews. They are empty in the file, which does not mean that nothing was recorded. Export again to get them.",
    );
  });

  it("names every table in one message, as the file names them", async () => {
    calls.failing = [
      "auto", "notes", "scores", "reflections", "history", "moderation", "reviews", "fields", "inspections", "synthesis",
    ];
    await exportStudyData(template, sessions, "csv");
    expect(calls.zip).toHaveBeenCalledTimes(1);
    expect(calls.warning).toHaveBeenCalledTimes(1);
    const named = said().match(/read: ([^.]*)\./)![1].split(", ");
    expect(named).toHaveLength(14);
    const inFile = Object.keys(buildExportTables(template, []));
    for (const table of named) expect(inFile).toContain(table);
  });

  it("says it failed when the file itself cannot be made", async () => {
    calls.failing = ["reviews"];
    calls.zip.mockImplementation(() => {
      throw new Error("no memory");
    });
    await exportStudyData(template, sessions, "csv");
    expect(calls.error).toHaveBeenCalledWith("Failed to export data");
    expect(calls.warning).not.toHaveBeenCalled();
  });
});
