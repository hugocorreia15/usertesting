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
    // A combining mark with no composed form goes with the name it sits on.
    expect(redactPersonal("Sam\u0303\u0303 screen", people).text).toBe("[name removed] screen");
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

  it.each([
    "(555) 123-4567",
    "+351 (912) 345 678",
    "(+351) 912 345 678",
    "555 - 123 - 4567",
  ])("takes the whole of the phone number %s", (phone) => {
    expect(redactPersonal(`Call ${phone} now`, [])).toEqual({ text: "Call [phone removed] now", removed: 1 });
  });

  it.each(["2026-12-22", "2026-12-22 14:30", "2026-12-22T14:30:05", "22/12/2026 14:30", "22.12.2026 14:30", "2026-12-22 - 2026-12-23"])(
    "keeps the date %s",
    (date) => {
      expect(redactPersonal(`Seen ${date} twice`, [])).toEqual({ text: `Seen ${date} twice`, removed: 0 });
    },
  );

  it("still finds a phone number next to a date", () => {
    expect(redactPersonal("On 2026-12-22 912 345 678 rang", []).text).toBe("On 2026-12-22 [phone removed] rang");
  });

  it("matches a name whatever the accents, and leaves the text's own accents alone", () => {
    expect(redactPersonal("Ação: Ines não viu", people).text).toBe("Ação: [name removed] não viu");
    expect(redactPersonal("Inês não viu", ["Ines Duarte"]).text).toBe("[name removed] não viu");
    expect(redactPersonal("É o João.", ["Joao"]).text).toBe("É o [name removed].");
    expect(redactPersonal("🙂 inci é", ["İnci"]).text).toBe("🙂 [name removed] é");
    expect(redactPersonal("민준 gave up, Zoë too", ["민준", "Zoe"]).text).toBe("[name removed] gave up, [name removed] too");
  });

  it("splits a name written surname first", () => {
    expect(redactPersonal("Duarte gave up, Inês too", ["Duarte, Inês"]).removed).toBe(2);
    expect(redactPersonal("Duarte, Inês", ["Duarte, Inês"])).toEqual({ text: "[name removed]", removed: 1 });
  });

  it("treats a www address as a link", () => {
    expect(redactPersonal("See www.example.test/x now", []).text).toBe("See [link removed] now");
    expect(redactPersonal("Mail a@www.example.test", []).text).toBe("Mail [email removed]");
  });

  it.each([
    ["(mail a@example.test).", "(mail [email removed])."],
    ["(a@example.test)", "([email removed])"],
    ['"a@example.test", she said', '"[email removed]", she said'],
    ["Ask a@example.test?!", "Ask [email removed]?!"],
    ["(see https://example.test/a).", "(see [link removed])."],
    ["<https://example.test/a>;", "<[link removed]>;"],
    ["“www.example.test”:", "“[link removed]”:"],
    ["[at https://example.test/a_(b)]", "[at [link removed]]"],
  ])("leaves the punctuation around a match in %s", (input, expected) => {
    expect(redactPersonal(input, []).text).toBe(expected);
  });

  it.each(["a@x.test;b@y.test", "a@x.test,b@y.test"])("takes both addresses of %s", (input) => {
    expect(redactPersonal(input, [])).toEqual({
      text: `[email removed]${input[8]}[email removed]`,
      removed: 2,
    });
  });

  it("matches straight and curly apostrophes to each other", () => {
    expect(redactPersonal("O’Brien gave up", ["Liam O'Brien"]).text).toBe("[name removed] gave up");
    expect(redactPersonal("O'Brien, O‘Brien", ["Liam O’Brien"]).text).toBe("[name removed], [name removed]");
  });

  it.each([
    "x.supabase.co/storage/a.mp4?token=t",
    "my_app.example.test/x",
    "sub-domain.example.test/a/b#c",
  ])("treats %s as a link without its scheme", (link) => {
    expect(redactPersonal(`See ${link}.`, [])).toEqual({ text: "See [link removed].", removed: 1 });
    expect(redactPersonal(`See...${link}`, []).text).toBe("See...[link removed]");
  });

  it("does not take words around a slash for a link", () => {
    const text = "Use and/or, v1.2/v1.3, Settings/Account, e.g./i.e. and example.test alone";
    expect(redactPersonal(text, [])).toEqual({ text, removed: 0 });
  });

  it.each([
    ["Soren", "Søren"],
    ["Lukasz", "Łukasz"],
    ["Dorde", "Đorđe"],
    ["Strauss", "Strauß"],
    ["Laerke", "Lærke"],
    ["Coeur", "Cœur"],
    ["Orsted", "ØRSTED"],
  ])("matches %s and %s to each other", (plain, written) => {
    expect(redactPersonal(`ß ${written} ø, æ`, [plain]).text).toBe("ß [name removed] ø, æ");
    expect(redactPersonal(`Æ ${plain} left`, [written]).text).toBe("Æ [name removed] left");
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
      "1".repeat(n),
      "1   ".repeat(n / 4),
      "(".repeat(n),
      "www.".repeat(n / 4),
      `https://${")".repeat(n)}`,
      `a@b.c${".)".repeat(n / 2)}`,
      "2026-12-22 ".repeat(n / 10),
      "é\u0301".repeat(n / 2),
      "a.".repeat(n / 2),
      "a-".repeat(n / 2),
      `${"ab.".repeat(n / 3)}/`,
      "a@b,".repeat(n / 4),
      "ß æ ".repeat(n / 4),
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
