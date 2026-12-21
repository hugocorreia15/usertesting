import { describe, it, expect } from "vitest";
import {
  classifySessionConsent,
  consentOverview,
  describeConsent,
} from "../consent-overview";

const FROM = "2026-09-15T12:00:00.000Z";
const s = (id: string, at: string | null, is_pilot = false) => ({
  id,
  consent_accepted_at: at,
  is_pilot,
});

describe("classifySessionConsent", () => {
  it("counts a session that consented after the clause", () => {
    expect(classifySessionConsent(s("a", "2026-09-15T13:00:00.000Z"), FROM)).toBe("eligible");
  });

  it("excludes one that consented before it", () => {
    expect(classifySessionConsent(s("a", "2026-09-01T00:00:00.000Z"), FROM)).toBe("before_clause");
  });

  it("treats the exact instant as eligible, as the database does", () => {
    expect(classifySessionConsent(s("a", FROM), FROM)).toBe("eligible");
  });

  it("excludes one that never consented", () => {
    expect(classifySessionConsent(s("a", null), FROM)).toBe("no_consent");
  });

  it("reports a pilot as a pilot, not as a consent problem", () => {
    expect(classifySessionConsent(s("a", "2026-09-15T13:00:00.000Z", true), FROM)).toBe("pilot");
    // A pilot with no consent is still reported as a pilot.
    expect(classifySessionConsent(s("b", null, true), FROM)).toBe("pilot");
  });

  it("excludes everything while the study has never turned it on", () => {
    expect(classifySessionConsent(s("a", "2026-09-15T13:00:00.000Z"), null)).toBe("before_clause");
  });
});

// Migration 066: a session that kept the text it accepted needs the clause in
// that text; one from before texts were kept is judged by its time, as in 059.
describe("classifySessionConsent with a kept consent text", () => {
  const CLAUSE = "CLAUSE";
  const AFTER = "2026-09-15T13:00:00.000Z";
  const BEFORE = "2026-09-01T00:00:00.000Z";
  const kept = (at: string, consent_text: string | null) => ({
    ...s("k", at),
    consent_text_kept: true,
    consent_text,
  });

  it("excludes a kept text without the clause, even after it was turned on", () => {
    expect(
      classifySessionConsent(kept(AFTER, "Taking part is voluntary."), FROM, CLAUSE),
    ).toBe("text_without_clause");
  });

  it("counts a kept text that carries the clause", () => {
    expect(
      classifySessionConsent(kept(AFTER, "Taking part is voluntary. CLAUSE"), FROM, CLAUSE),
    ).toBe("eligible");
  });

  it("judges a session from before texts were kept by its time alone", () => {
    expect(
      classifySessionConsent({ ...s("o", AFTER), consent_text_kept: false }, FROM, CLAUSE),
    ).toBe("eligible");
  });

  it("a kept text with the clause but before the switch stays excluded", () => {
    expect(
      classifySessionConsent(kept(BEFORE, "Taking part is voluntary. CLAUSE"), FROM, CLAUSE),
    ).toBe("before_clause");
  });

  it("excludes a session kept on a study with no consent text, as the database does", () => {
    expect(classifySessionConsent(kept(AFTER, null), FROM, CLAUSE)).toBe("text_without_clause");
  });

  it("matches the clause exactly, case and all, as position() does", () => {
    expect(
      classifySessionConsent(kept(AFTER, "Taking part is voluntary. clause"), FROM, CLAUSE),
    ).toBe("text_without_clause");
  });
});

describe("consentOverview", () => {
  const sessions = [
    s("1", "2026-09-15T13:00:00.000Z"),
    s("2", "2026-09-15T14:00:00.000Z"),
    s("3", "2026-09-01T00:00:00.000Z"),
    s("4", null),
    s("5", "2026-09-15T13:00:00.000Z", true),
  ];

  it("counts each reason separately", () => {
    const o = consentOverview(sessions, FROM);
    expect(o).toMatchObject({
      total: 5,
      eligible: 2,
      beforeClause: 1,
      noConsent: 1,
      pilots: 1,
    });
  });

  it("warns when turning it on now would exclude every session already run", () => {
    const o = consentOverview(sessions, null);
    expect(o.everySessionWouldBeExcluded).toBe(true);
    expect(o.eligible).toBe(0);
  });

  it("does not warn once some session qualifies", () => {
    expect(consentOverview(sessions, FROM).everySessionWouldBeExcluded).toBe(false);
  });

  it("does not warn for a study with only pilots", () => {
    expect(consentOverview([s("p", null, true)], null).everySessionWouldBeExcluded).toBe(false);
  });

  it("says nothing confusing about an empty study", () => {
    expect(describeConsent(consentOverview([], null))).toBe("No sessions yet.");
  });

  it("reads as a sentence, counting pilots out of the denominator", () => {
    expect(describeConsent(consentOverview(sessions, FROM))).toBe(
      "2 of 4 sessions eligible, 1 consented before the clause, 1 never consented, 1 pilot excluded.",
    );
  });

  it("counts a kept text without the clause on its own, not as a pilot", () => {
    const withKept = [
      ...sessions,
      {
        ...s("6", "2026-09-15T15:00:00.000Z"),
        consent_text_kept: true,
        consent_text: "Taking part is voluntary.",
      },
    ];
    const o = consentOverview(withKept, FROM, "CLAUSE");
    expect(o).toMatchObject({ total: 6, eligible: 2, textWithoutClause: 1, pilots: 1 });
    expect(o.states["6"]).toBe("text_without_clause");
    expect(describeConsent(o)).toContain("1 accepted a text without the clause");
    expect(describeConsent(o)).toContain("2 of 5 sessions eligible");
  });
});
