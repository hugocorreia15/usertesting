import { describe, it, expect } from "vitest";
import {
  CONSENT_TEXT_CHANGED,
  ConsentTextChangedError,
  consentLine,
  consentRecordKind,
  consentTextChanged,
  consentVersions,
  hasConsentText,
  isConsentTextChangedError,
  type ConsentRecordInput,
} from "../consent-record";

const AT = "2026-05-03T10:00:00.000Z";
const s = (over: Partial<ConsentRecordInput> = {}): ConsentRecordInput => ({
  id: "s1",
  consent_accepted_at: AT,
  consent_method: "join_form",
  consent_text: "Voluntary.",
  consent_text_kept: true,
  ...over,
});
const day = () => "3 May 2026";

describe("consentRecordKind", () => {
  it("is none without a consent time", () => {
    expect(consentRecordKind(s({ consent_accepted_at: null }))).toBe("none");
  });

  it("is kept when the database kept a text", () => {
    expect(consentRecordKind(s())).toBe("kept");
  });

  it("is kept_without_text when kept on a study with no text", () => {
    expect(consentRecordKind(s({ consent_text: null }))).toBe("kept_without_text");
  });

  it("is not_kept for a session from before the text was kept", () => {
    expect(consentRecordKind(s({ consent_text_kept: false, consent_text: null }))).toBe("not_kept");
  });

  it("is not_kept when the flag is missing, as in older fixtures", () => {
    const { consent_text_kept: _omit, ...rest } = s({ consent_text: null });
    expect(consentRecordKind(rest)).toBe("not_kept");
  });
});

describe("hasConsentText", () => {
  it("needs a character that is not a space", () => {
    expect(hasConsentText("A")).toBe(true);
    expect(hasConsentText(" \n")).toBe(false);
    expect(hasConsentText("")).toBe(false);
    expect(hasConsentText(null)).toBe(false);
    expect(hasConsentText(undefined)).toBe(false);
  });
});

describe("consentTextChanged", () => {
  it("is false for the same raw text, spaces and newlines included", () => {
    expect(consentTextChanged("A\n ", "A\n ")).toBe(false);
  });

  it("compares raw strings, as the database does", () => {
    expect(consentTextChanged("A", "A ")).toBe(true);
  });

  it("treats no text and an empty text alike", () => {
    expect(consentTextChanged(null, "")).toBe(false);
  });

  it("treats a text of only spaces as no text", () => {
    expect(consentTextChanged("  ", null)).toBe(false);
    expect(consentTextChanged("", null)).toBe(false);
  });

  it("is true when a study gained a text", () => {
    expect(consentTextChanged(null, "A")).toBe(true);
  });

  it("is true when a study lost its text", () => {
    expect(consentTextChanged("A", null)).toBe(true);
  });
});

describe("consentLine", () => {
  it("says accepted for the join form", () => {
    expect(consentLine(s(), day)).toBe("Consent accepted 3 May 2026");
  });

  it("says recorded for an evaluator's record", () => {
    expect(consentLine(s({ consent_method: "recorded_by_evaluator" }), day)).toBe(
      "Consent recorded 3 May 2026",
    );
  });

  it("says there is no consent on file", () => {
    expect(consentLine(s({ consent_accepted_at: null, consent_method: null }), day)).toBe(
      "No consent on file",
    );
  });

  it("says when the text was not kept", () => {
    expect(consentLine(s({ consent_text_kept: false, consent_text: null }), day)).toBe(
      "Consent accepted 3 May 2026 (text not kept)",
    );
  });

  it("adds nothing for a kept record on a study with no text", () => {
    expect(
      consentLine(s({ consent_method: "recorded_by_evaluator", consent_text: null }), day),
    ).toBe("Consent recorded 3 May 2026");
  });

  it("passes the consent time to formatDate", () => {
    const seen: string[] = [];
    consentLine(s(), (iso) => {
      seen.push(iso);
      return "x";
    });
    expect(seen).toEqual([AT]);
  });
});

describe("consentVersions", () => {
  // The later text comes first, so ordering by input would fail.
  const sessions: ConsentRecordInput[] = [
    s({ id: "c", consent_text: "Second.", consent_accepted_at: "2026-05-04T09:00:00.000Z" }),
    s({ id: "a", consent_text: "First.", consent_accepted_at: "2026-05-01T09:00:00.000Z" }),
    s({ id: "old", consent_text_kept: false, consent_text: null, consent_accepted_at: "2026-04-01T09:00:00.000Z" }),
    s({ id: "b", consent_text: "First.", consent_accepted_at: "2026-05-06T09:00:00.000Z" }),
    s({ id: "notext", consent_text: null, consent_accepted_at: "2026-04-02T09:00:00.000Z" }),
    s({ id: "none", consent_accepted_at: null, consent_method: null, consent_text: null, consent_text_kept: false }),
  ];

  it("numbers distinct texts by first acceptance", () => {
    const { versions } = consentVersions(sessions);
    expect(versions.map((v) => [v.version, v.text])).toEqual([
      [1, "First."],
      [2, "Second."],
    ]);
  });

  it("maps every session with a kept text, and only those", () => {
    const { versionOf } = consentVersions(sessions);
    expect([...versionOf.entries()].sort()).toEqual([
      ["a", 1],
      ["b", 1],
      ["c", 2],
    ]);
    expect(versionOf.has("old")).toBe(false);
    expect(versionOf.has("notext")).toBe(false);
    expect(versionOf.has("none")).toBe(false);
  });

  it("lists the sessions and the earliest and latest acceptance of each version", () => {
    const { versions } = consentVersions(sessions);
    expect([...versions[0].sessionIds].sort()).toEqual(["a", "b"]);
    expect(versions[0].firstAcceptedAt).toBe("2026-05-01T09:00:00.000Z");
    expect(versions[0].lastAcceptedAt).toBe("2026-05-06T09:00:00.000Z");
    expect(versions[1].sessionIds).toEqual(["c"]);
    expect(versions[1].firstAcceptedAt).toBe("2026-05-04T09:00:00.000Z");
    expect(versions[1].lastAcceptedAt).toBe("2026-05-04T09:00:00.000Z");
  });

  it("numbers by first acceptance when sessions arrive newest first", () => {
    // The order the app loads them: "First." is met at its later acceptance.
    const { versions } = consentVersions([
      s({ id: "c", consent_text: "First.", consent_accepted_at: "2026-05-06T09:00:00.000Z" }),
      s({ id: "b", consent_text: "Second.", consent_accepted_at: "2026-05-04T09:00:00.000Z" }),
      s({ id: "a", consent_text: "First.", consent_accepted_at: "2026-05-01T09:00:00.000Z" }),
    ]);
    expect(versions.map((v) => [v.version, v.text])).toEqual([
      [1, "First."],
      [2, "Second."],
    ]);
    expect(versions[0].firstAcceptedAt).toBe("2026-05-01T09:00:00.000Z");
    expect(versions[0].lastAcceptedAt).toBe("2026-05-06T09:00:00.000Z");
  });

  it("keeps texts that differ only by a trailing space apart", () => {
    const { versions } = consentVersions([
      s({ id: "x", consent_text: "A", consent_accepted_at: "2026-05-01T09:00:00.000Z" }),
      s({ id: "y", consent_text: "A ", consent_accepted_at: "2026-05-02T09:00:00.000Z" }),
    ]);
    expect(versions.map((v) => v.text)).toEqual(["A", "A "]);
  });

  it("orders by time, not by how the time is written", () => {
    const { versions } = consentVersions([
      s({ id: "x", consent_text: "Later.", consent_accepted_at: "2026-05-01T10:00:00+00:00" }),
      s({ id: "y", consent_text: "Earlier.", consent_accepted_at: "2026-05-01T11:00:00+02:00" }),
    ]);
    expect(versions.map((v) => v.text)).toEqual(["Earlier.", "Later."]);
    expect(versions[0].firstAcceptedAt).toBe("2026-05-01T11:00:00+02:00");
  });

  it("is empty when nothing was kept", () => {
    const { versions, versionOf } = consentVersions([]);
    expect(versions).toEqual([]);
    expect(versionOf.size).toBe(0);
  });
});

describe("isConsentTextChangedError", () => {
  it("recognises the database's refusal by its detail", () => {
    expect(isConsentTextChangedError({ details: "consent_text_changed" })).toBe(true);
    expect(CONSENT_TEXT_CHANGED).toBe("consent_text_changed");
  });

  it("is false for other errors and for nothing", () => {
    expect(isConsentTextChangedError({ message: "x" })).toBe(false);
    expect(isConsentTextChangedError(null)).toBe(false);
    expect(isConsentTextChangedError(undefined)).toBe(false);
    expect(isConsentTextChangedError("consent_text_changed")).toBe(false);
  });

  it("has an error class callers can test with instanceof", () => {
    const e = new ConsentTextChangedError();
    expect(e).toBeInstanceOf(ConsentTextChangedError);
    expect(e).toBeInstanceOf(Error);
  });
});
