import { describe, expect, it } from "vitest";
import { noMentions, redactPersonal } from "../issue-privacy";

const people = ["Inês Duarte", "Sam Reed", "Hidden participant", "Participant-3f9a2c"];

describe("redactPersonal", () => {
  it("replaces each part of a participant's name", () => {
    expect(redactPersonal("Inês could not find Save; Duarte gave up", people))
      .toEqual({ text: "[name removed] could not find Save; [name removed] gave up", removed: 2 });
    expect(redactPersonal("inês duarte hesitated", people).text).toBe("[name removed] hesitated");
  });

  it("counts a full name once", () => {
    expect(redactPersonal("Sam Reed hesitated", people)).toEqual({ text: "[name removed] hesitated", removed: 1 });
    expect(redactPersonal("Sam  \n Reed hesitated", people)).toEqual({ text: "[name removed] hesitated", removed: 1 });
  });

  it("matches whole words only, and ignores generic parts", () => {
    expect(redactPersonal("Same screen, reedited", people).removed).toBe(0);
    expect(redactPersonal("Participants expected a weekly repeat", people).removed).toBe(0);
    expect(redactPersonal("The hidden participant list", people).removed).toBe(0);
  });

  it("replaces emails, phone numbers and links", () => {
    expect(redactPersonal("Write to sam.reed@example.com", []).text).toBe("Write to [email removed]");
    expect(redactPersonal("Call +351 912 345 678 later", []).text).toBe("Call [phone removed] later");
    expect(redactPersonal("See https://x.supabase.co/storage/v1/object/sign/a.mp4?token=t", []).text)
      .toBe("See [link removed]");
    expect(redactPersonal("See HTTP://example.test/a or call 912.345.678", []))
      .toEqual({ text: "See [link removed] or call [phone removed]", removed: 2 });
  });

  it("leaves error codes, counts and plain text alone", () => {
    expect(redactPersonal("ERR_SYNC_402 shown 3 times in 2026", []).removed).toBe(0);
    expect(redactPersonal("Save is hidden", [])).toEqual({ text: "Save is hidden", removed: 0 });
  });

  it("finds an accented name in either Unicode form", () => {
    const decomposed = "Ine\u0302s";
    expect(redactPersonal(`${decomposed} gave up`, people))
      .toEqual({ text: "[name removed] gave up", removed: 1 });
    expect(redactPersonal("Inês gave up", [`${decomposed} Duarte`]).text).toBe("[name removed] gave up");
    // A combining mark with no composed form must not count as the end of a word.
    expect(redactPersonal("Sam\u0303\u0303 screen", people).removed).toBe(0);
  });

  it("finds a name whose lower case is longer than the letter", () => {
    expect(redactPersonal("İnci gave up", ["İnci Kaya"]).text).toBe("[name removed] gave up");
  });

  it("does not turn a blank, one-letter or generic name into a match", () => {
    const text = "Save is a button in step 1 - teste";
    expect(redactPersonal(text, ["", "  ", "A", "1", "-", "Teste"])).toEqual({ text, removed: 0 });
    expect(redactPersonal("Li could not save", ["Li"]).text).toBe("[name removed] could not save");
  });

  it("treats regex characters in a name as text", () => {
    expect(redactPersonal("Ana (Bia) left", ["Ana (Bia)"]).text).toBe("[name removed] left");
    expect(redactPersonal("Anything at all", [".*"]).removed).toBe(0);
  });

  it("stays fast on long input", () => {
    const n = 100_000;
    const inputs = [
      "a".repeat(n),
      "a@".repeat(n / 2),
      `a@${"a".repeat(n)}`,
      `a@${".".repeat(n)} `,
      "1-".repeat(n / 2),
      "12345678 x ".repeat(n / 10),
      "http".repeat(n / 4),
      "Inês Duart ".repeat(n / 10),
    ];
    const started = performance.now();
    for (const input of inputs) redactPersonal(input, people);
    noMentions("@".repeat(n));
    expect(performance.now() - started).toBeLessThan(2000);
  }, 60_000);
});

describe("noMentions", () => {
  it("breaks every handle without changing what is read", () => {
    expect(noMentions("Ask @design-team about it")).not.toMatch(/@[A-Za-z0-9]/);
    expect(noMentions("Ask @design-team about it").replace(/\u200b/g, "")).toBe("Ask @design-team about it");
    expect(noMentions("@@_x @-y")).toBe("@@\u200b_x @\u200b-y");
    expect(noMentions("3 @ 5 seconds")).toBe("3 @ 5 seconds");
  });
});
