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

  it.each([
    ["Robert (Bob) Smith", "Bob"],
    ['João "Janjão" Silva', "Janjão"],
    ["João 'Janjão' Silva", "Janjão"],
    ["Inês (Duarte)", "Duarte"],
    ["Ana Silva.", "Silva"],
    ["Ana/Rui", "Rui"],
    ["P1–Inês", "Inês"],
    ["Marta_P3", "Marta"],
    ["P3_Marta", "Marta"],
  ])("finds the part of %s that is a name", (person, part) => {
    expect(redactPersonal(`Then ${part} left`, [person])).toEqual({ text: "Then [name removed] left", removed: 1 });
  });

  it("takes only what is before the @ of a participant stored as an address", () => {
    for (const person of ["sam.reed@example.test", "Sam Reed <sam.reed@gmail.com>"]) {
      expect(redactPersonal("Then sam.reed left", [person]).text).toBe("Then [name removed] left");
      expect(redactPersonal("Sam and Reed left", [person]).removed).toBe(2);
      const domain = "For example, gmail dot com";
      expect(redactPersonal(domain, [person])).toEqual({ text: domain, removed: 0 });
    }
  });

  it.each([
    "0171/1234567",
    "030/1234567",
    "212/555-0123",
    "912/345/678",
    "555–123–4567",
    "912\u2011345\u2011678",
    "912\u2010345\u2012678",
    "912\u2014345\u2015678",
  ])("reads %s as a phone number", (phone) => {
    expect(redactPersonal(`Call ${phone} now`, [])).toEqual({ text: "Call [phone removed] now", removed: 1 });
  });

  it.each([
    "22/12/2026",
    "22/12/2026 14:30",
    "12/22/2026 14:30",
    "2026/12/22 14:30",
    "2026\u201112\u201122 14:30",
    "22/12/2026–23/12/2026",
  ])("still keeps the date %s", (date) => {
    expect(redactPersonal(`Seen ${date} twice`, [])).toEqual({ text: `Seen ${date} twice`, removed: 0 });
  });

  it.each([
    ["Yildiz", "Yıldız"],
    ["Gudrun", "Guðrun"],
    ["Thor", "Þor"],
  ])("matches %s and %s to each other too", (plain, written) => {
    expect(redactPersonal(`${written} left`, [plain]).text).toBe("[name removed] left");
    expect(redactPersonal(`${plain} left`, [written]).text).toBe("[name removed] left");
  });

  it("leaves the placeholders alone", () => {
    const people = ["Email Test", "Link Phone", "Name Removed"];
    expect(redactPersonal("a@x.test https://x.test 912 345 678", people))
      .toEqual({ text: "[email removed] [link removed] [phone removed]", removed: 3 });
    expect(redactPersonal("[name removed] by email", people).text).toBe("[name removed] by [name removed]");
  });

  it.each(["User Test", "Test Session", "test_user@example.test"])(
    "ignores %s, a name of generic words only",
    (person) => {
      const text = "The user test session, test user";
      expect(redactPersonal(text, [person])).toEqual({ text, removed: 0 });
    },
  );

  it("ignores dos and das as parts, not as part of the full name", () => {
    const people = ["Rui dos Santos", "Ana das Neves"];
    expect(redactPersonal("Um dos ecrãs das definições", people).removed).toBe(0);
    expect(redactPersonal("Rui dos Santos left", people)).toEqual({ text: "[name removed] left", removed: 1 });
  });

  it("finds a name next to an underscore", () => {
    expect(redactPersonal("Inês_Duarte clicked", ["Inês Duarte"]).text).toBe("[name removed]_[name removed] clicked");
  });

  it("reads a port before the path as part of a link", () => {
    expect(redactPersonal("See x.example.test:3000/a now", []).text).toBe("See [link removed] now");
  });

  it.each([
    ["Marta", "Marta2 gave up", "[name removed]2 gave up"],
    ["Marta", "P1Marta gave up", "P1[name removed] gave up"],
    ["Marta2", "Marta gave up", "[name removed] gave up"],
    ["Marta2", "Marta2 gave up", "[name removed] gave up"],
    ["P1Marta", "Marta gave up", "[name removed] gave up"],
    ["Rui Costa 07", "Rui Costa gave up", "[name removed] gave up"],
    ["P 1", "P 12 gave up", "P 12 gave up"],
  ])("finds %s next to digits in %s", (person, text, expected) => {
    expect(redactPersonal(text, [person]).text).toBe(expected);
  });

  it.each(["Li2", "User2", "3f", "ID4", "No1", "Participant-1add23", "Participant-9cafe0", "Participant-decade"])(
    "does not make a word of %s without its digits",
    (person) => {
      const text = "Add the user to a cafe this decade, no ID, li";
      expect(redactPersonal(text, [person])).toEqual({ text, removed: 0 });
    },
  );

  it.each([
    "Aluno1", "Aluna2", "Student4", "Estudante3", "Tester2", "Guest5", "Group6", "Grupo7", "User8", "Utilizador9",
  ])("replaces the code %s as a whole, and keeps its word in a sentence", (code) => {
    const word = code.slice(0, -1);
    const text = `The ${word} and one more ${word.toLowerCase()} gave up`;
    expect(redactPersonal(text, [code])).toEqual({ text, removed: 0 });
    expect(redactPersonal(`${code} gave up`, [code])).toEqual({ text: "[name removed] gave up", removed: 1 });
  });

  it("still replaces an anonymized participant's label", () => {
    expect(redactPersonal("Participant-1add23 gave up", ["Participant-1add23"]).text).toBe("[name removed] gave up");
  });

  it.each(["\u00ad", "\u200b", "\u200c", "\u200d", "\u2060", "\ufeff", "\u200e"])(
    "is not fooled by an invisible character (%j)",
    (hidden) => {
      const split = `Mar${hidden}ta`;
      expect(redactPersonal(`${split} left`, ["Marta"]).text).toBe("[name removed] left");
      expect(redactPersonal("Marta left", [split]).text).toBe("[name removed] left");
      expect(redactPersonal(`912${hidden}345 ${hidden.repeat(4)} 678`, []).text).toBe("[phone removed]");
      expect(redactPersonal(`a${hidden}na@exam${hidden}ple.test`, []).text).toBe("[email removed]");
    },
  );

  it("reads text broken over lines or spaced out as one line", () => {
    expect(redactPersonal("Call 912\n345 678", []).text).toBe("Call [phone removed]");
    expect(redactPersonal("Call 912    345 \t\n 678", []).text).toBe("Call [phone removed]");
    expect(redactPersonal("Gave\n\n up", []).text).toBe("Gave up");
  });

  it.each([
    "912\u2212345\u2212678",
    "912_345_678",
    "912\u00b7345\u00b7678",
    // Shaped like dates with two-digit years, but the digits go on.
    "06.12.34.56.78",
    "01-02-03-04-05",
    "06/12/34/56/78",
    "21/12/26 34 56 78",
    "351 21/12/26 34",
  ])("reads %s as a phone number too", (phone) => {
    expect(redactPersonal(`Call ${phone} now`, [])).toEqual({ text: "Call [phone removed] now", removed: 1 });
  });

  it.each([
    "22/12/26",
    "22/12/26 - 23/12/26",
    "22/12/26 14:30 - 23/12/26 15:00",
    "12/22/26–12/23/26",
    "22 / 12 / 2026",
    "22 / 12 / 2026 - 23 / 12 / 2026",
    "2026\u221212\u221222 14:30",
  ])("keeps the date %s too", (date) => {
    expect(redactPersonal(`Seen ${date} twice`, [])).toEqual({ text: `Seen ${date} twice`, removed: 0 });
  });

  it("ignores dos and das only where they join two names", () => {
    expect(redactPersonal("Das gave up", ["Priya Das"]).text).toBe("[name removed] gave up");
    expect(redactPersonal("das gave up", ["priya das"]).text).toBe("[name removed] gave up");
    expect(redactPersonal("Dos gave up", ["Dos, Maria"]).text).toBe("[name removed] gave up");
    // Written small beside a capital, it is still the particle.
    for (const person of ["dos Santos, Rui", "Santos, Rui dos"]) {
      expect(redactPersonal("Um dos ecrãs", [person]).removed).toBe(0);
      expect(redactPersonal("Santos gave up", [person]).removed).toBe(1);
    }
  });

  it("drops what follows an @ only when it is a domain", () => {
    expect(redactPersonal("Marta gave up", ["P1@Marta"]).text).toBe("[name removed] gave up");
    expect(redactPersonal("Marta gave up", ["P1@Marta."]).text).toBe("[name removed] gave up");
    expect(redactPersonal("example, test", ["marta@example.test"]).removed).toBe(0);
  });

  it.each(["ftp://host/marta", "HTTP://x", "slack://user?id=U1", "vscode+x://a/b", "file:///home/marta/a.png"])(
    "treats %s as a link",
    (link) => {
      expect(redactPersonal(`See ${link} now`, []).text).toBe("See [link removed] now");
      expect(redactPersonal(`See...${link}`, []).text).toBe("See...[link removed]");
    },
  );

  it.each([
    ["Sam Reed <sam.reed@example.test>", "Sam Reed"],
    ["sam.reed@example.test", "Sam Reed"],
    ["Ana Silva.", "Ana Silva"],
    ["Ana (Silva)", "Ana Silva"],
    ["Marta2 Silva", "Marta Silva"],
  ])("counts a name once when it is stored as %s", (person, written) => {
    expect(redactPersonal(`${written} left`, [person])).toEqual({ text: "[name removed] left", removed: 1 });
  });

  // Linear work grows with the input, quadratic work with its square. Seconds say
  // more about how busy the machine is, so only the growth is held to a limit.
  const SHORT = 4_000;
  const TIMES = 8;
  const LIMIT = 24; // Linear is about 8, quadratic about 64.

  const milliseconds = (run: () => void) => {
    const started = performance.now();
    run();
    return performance.now() - started;
  };

  /** How many times longer `work` takes on an input 8 times as long: the best of a few tries, since a pause only adds. */
  const growth = (work: (input: string) => void, make: (n: number) => string) => {
    const [short, long] = [make(SHORT), make(SHORT * TIMES)];
    // Under a quarter of a millisecond the clock and the first run weigh more than the work.
    let base = Infinity;
    for (let i = 0; i < 5; i++) base = Math.min(base, milliseconds(() => work(short)));
    base = Math.max(base, 0.25);
    let best = Infinity;
    for (let i = 0; i < 6 && best / base >= LIMIT; i++) best = Math.min(best, milliseconds(() => work(long)));
    return best / base;
  };

  const redact = (input: string) => void redactPersonal(input, people);

  it.each<[string, (n: number) => string]>([
    [String.raw`"a".repeat(n)`, (n) => "a".repeat(n)],
    [String.raw`"a@".repeat(n / 2)`, (n) => "a@".repeat(n / 2)],
    [String.raw`'a@{"a".repeat(n)}'`, (n) => `a@${"a".repeat(n)}`],
    [String.raw`'a@{".".repeat(n)} '`, (n) => `a@${".".repeat(n)} `],
    [String.raw`"1-".repeat(n / 2)`, (n) => "1-".repeat(n / 2)],
    [String.raw`"12345678 x ".repeat(n / 10)`, (n) => "12345678 x ".repeat(n / 10)],
    [String.raw`"http".repeat(n / 4)`, (n) => "http".repeat(n / 4)],
    [String.raw`"Inês Duart ".repeat(n / 10)`, (n) => "Inês Duart ".repeat(n / 10)],
    [String.raw`"1".repeat(n)`, (n) => "1".repeat(n)],
    [String.raw`"1   ".repeat(n / 4)`, (n) => "1   ".repeat(n / 4)],
    [String.raw`"(".repeat(n)`, (n) => "(".repeat(n)],
    [String.raw`"www.".repeat(n / 4)`, (n) => "www.".repeat(n / 4)],
    [String.raw`'https://{")".repeat(n)}'`, (n) => `https://${")".repeat(n)}`],
    [String.raw`'a@b.c{".)".repeat(n / 2)}'`, (n) => `a@b.c${".)".repeat(n / 2)}`],
    [String.raw`"2026-12-22 ".repeat(n / 10)`, (n) => "2026-12-22 ".repeat(n / 10)],
    [String.raw`"é\u0301".repeat(n / 2)`, (n) => "é\u0301".repeat(n / 2)],
    [String.raw`"a.".repeat(n / 2)`, (n) => "a.".repeat(n / 2)],
    [String.raw`"a-".repeat(n / 2)`, (n) => "a-".repeat(n / 2)],
    [String.raw`'{"ab.".repeat(n / 3)}/'`, (n) => `${"ab.".repeat(n / 3)}/`],
    [String.raw`"a@b,".repeat(n / 4)`, (n) => "a@b,".repeat(n / 4)],
    [String.raw`"ß æ ".repeat(n / 4)`, (n) => "ß æ ".repeat(n / 4)],
    [String.raw`"a1".repeat(n / 2)`, (n) => "a1".repeat(n / 2)],
    [String.raw`"a+".repeat(n / 2)`, (n) => "a+".repeat(n / 2)],
    [String.raw`"a:/".repeat(n / 3)`, (n) => "a:/".repeat(n / 3)],
    [String.raw`"22/12/26 ".repeat(n / 9)`, (n) => "22/12/26 ".repeat(n / 9)],
    [String.raw`"22/12/26 - ".repeat(n / 11)`, (n) => "22/12/26 - ".repeat(n / 11)],
    [String.raw`"1 / ".repeat(n / 4)`, (n) => "1 / ".repeat(n / 4)],
    [String.raw`"\u200b".repeat(n)`, (n) => "\u200b".repeat(n)],
    [String.raw`" ".repeat(n)`, (n) => " ".repeat(n)],
  ])("takes time in step with the length of %s", (_, make) => {
    expect(growth(redact, make)).toBeLessThan(LIMIT);
  }, 60_000);

  it("takes time in step with the length of a run of handles", () => {
    expect(growth(noMentions, (n) => "@".repeat(n))).toBeLessThan(LIMIT);
  }, 60_000);

  // The search for an address without the check that keeps it from starting again at every letter.
  it("would notice a search that is quadratic", () => {
    const slow = (input: string) => void input.replace(/[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/gu, "");
    expect(growth(slow, (n) => "a".repeat(n))).toBeGreaterThan(LIMIT);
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
