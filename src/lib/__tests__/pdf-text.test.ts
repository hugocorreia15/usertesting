import { describe, expect, it } from "vitest";
import { pdfText } from "../pdf-text";

describe("pdfText", () => {
  it("leaves what the PDF font prints", () => {
    const printed = "Confian\u00e7a \u00e0s 9h: \u201cok\u201d \u2018sim\u2019 \u2013 \u2014 \u2026 \u20ac5 \u00bd \u00d7 3\nnova linha";
    expect(pdfText(printed)).toBe(printed);
  });

  it("writes signs and arrows the font lacks in ASCII", () => {
    expect(pdfText("\u22123 \u2192 \u2264 1, \u2265 2 \u21d2 \u2190 \u2194")).toBe("-3 -> <= 1, >= 2 -> <- <->");
  });

  it("writes every hyphen as one, and drops what has no width", () => {
    expect(pdfText("e\u2010ticket, non\u2011stop")).toBe("e-ticket, non-stop");
    expect(pdfText("a\u200bb\u200cc\u200dd")).toBe("abcd");
    expect(pdfText("5\ufe0f")).toBe("5");
  });

  it("writes one question mark for each other character it lacks", () => {
    expect(pdfText("\u03b1\u4e2d\u{1F3AB}!")).toBe("???!");
  });

  it("joins an accent typed apart from its letter, and keeps other spaces as spaces", () => {
    expect(pdfText("Confianc\u0327a")).toBe("Confian\u00e7a");
    expect(pdfText("5\u202f%\tand\u2009so")).toBe("5 % and so");
  });

  it("replaces only what the font given lacks", () => {
    const site = (c: string) => /[ -~\u00a0-\u00ac\u2212]/.test(c);
    expect(pdfText("\u22123 \u2264 4 \u2192 5\u00b5s", site)).toBe("\u22123 <= 4 -> 5us");
  });

  it("keeps the letter when the font has it without that accent", () => {
    expect(pdfText("\u0169 \u0144")).toBe("u n");
  });

  it("drops what shows only where a line ends", () => {
    const ascii = (c: string) => /[ -~]/.test(c);
    expect(pdfText("bil\u00adhete\r\nnovo", ascii)).toBe("bilhete\nnovo");
  });
});
