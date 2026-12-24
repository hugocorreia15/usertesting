import { beforeEach, describe, expect, it, vi } from "vitest";

/** Tables that, like the server, give at most a thousand rows an answer and say nothing of the rest. */
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, fails: "", failsFrom: 0, longest: 0 }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => {
      const filters: ((r: Row) => boolean)[] = [];
      const orders: string[] = [];
      let span = [0, 999];
      let head = false;
      const chain = {
        select: (_columns: string, options?: { head?: boolean }) => ((head = !!options?.head), chain),
        maybeSingle: async () => ({ data: db.tables[table][0], error: null }),
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), chain),
        in: (c: string, v: unknown[]) => ((db.longest = Math.max(db.longest, v.length)), filters.push((r) => v.includes(r[c])), chain),
        order: (c: string) => (orders.push(c), chain),
        range: (from: number, to: number) => ((span = [from, Math.min(to, from + 999)]), chain),
        then: (done: (r: unknown) => unknown) => {
          if (head) return Promise.resolve({ data: null, count: 0, error: null }).then(done);
          if (db.fails === table && span[0] >= db.failsFrom) return Promise.resolve({ data: null, error: { message: "timeout" } }).then(done);
          // Without a unique order, two pages need not agree on where one ends.
          const unique = orders.some((c) => c === "id" || c === "seq");
          const rows = (db.tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
          const data = (unique || span[0] === 0 ? rows : [...rows].reverse()).slice(span[0], span[1] + 1);
          return Promise.resolve({ data, error: null }).then(done);
        },
      };
      return chain;
    },
  },
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({}) }));

import { fetchAutoEventsForSessions } from "../use-auto-events";
import { fetchInspectionsForExport } from "../use-inspections";
import { fetchModerationEventsForSessions } from "../use-moderation-events";
import { fetchObserverNotesForSessions } from "../use-observer-notes";
import { fetchRaterScoresForSessions } from "../use-rater-scores";
import { fetchReflectionsForSessions } from "../use-reflections";
import { fetchReviewEvents } from "../use-review-events";
import { fetchSynthesisForExport } from "../use-synthesis";
import { fetchComparisonSide } from "../use-version-comparison";

const SESSIONS = Array.from({ length: 150 }, (_, i) => `s${i}`);
/** 2500 rows, most of them in the first hundred sessions. */
const rows = (over: (i: number) => Row) =>
  Array.from({ length: 2500 }, (_, i) => ({ id: `r${i}`, seq: i, template_id: "t", ...over(i) }));
const ofSessions = (fetch: (ids: string[]) => Promise<unknown[]>) => () => fetch([...SESSIONS, ...SESSIONS]);

beforeEach(() => Object.assign(db, { tables: {}, fails: "", failsFrom: 0, longest: 0 }));

describe.each<[string, () => Promise<unknown[]>]>([
  ["auto_events", ofSessions(fetchAutoEventsForSessions)],
  ["observer_notes", ofSessions(fetchObserverNotesForSessions)],
  ["rater_scores", ofSessions(fetchRaterScoresForSessions)],
  ["session_reflections", ofSessions(fetchReflectionsForSessions)],
  ["moderation_events", ofSessions(fetchModerationEventsForSessions)],
  ["template_review_events", () => fetchReviewEvents("t")],
  ["inspections", async () => (await fetchInspectionsForExport("t")).inspections],
  ["inspection_evaluators", async () => (await fetchInspectionsForExport("t")).inspectionEvaluators],
  ["inspection_findings", async () => (await fetchInspectionsForExport("t")).inspectionFindings],
  ["inspection_problems", async () => (await fetchInspectionsForExport("t")).inspectionProblems],
  ["test_problems", async () => (await fetchSynthesisForExport("t")).testProblems],
  ["test_sessions", async () => (await fetchComparisonSide("t")).sessions],
  ["problem_evidence", async () => (await fetchSynthesisForExport("t")).problemEvidence],
])("the export's read of %s", (table, read) => {
  beforeEach(() => {
    db.tables.inspections = [{ id: "i", template_id: "t" }];
    db.tables.templates = [{ id: "t", name: "Tickets" }];
    db.tables[table] = rows((i) => ({ status: "completed", is_pilot: false, session_id: SESSIONS[i % 150], inspection_id: "i" }));
  });

  it("gives every row once, past a thousand", async () => {
    const got = (await read()) as Row[];
    expect(new Set(got.map((r) => r.id)).size).toBe(2500);
    expect(got).toHaveLength(2500);
    if (table !== "inspections") expect(db.longest).toBeLessThanOrEqual(100);
  });

  it("fails as a whole when a later part cannot be read, so that the export says so", async () => {
    Object.assign(db, { fails: table, failsFrom: 1000 });
    await expect(read()).rejects.toMatchObject({ message: "timeout" });
  });
});
