// The PDFs are set in jsPDF's built-in Helvetica, which has the characters of
// Windows-1252 and no others. A character outside them does not print as a gap:
// it spoils the text around it.

const SPELLED: Record<string, string> = {
  "\u2212": "-",
  "\u2010": "-",
  "\u2011": "-",
  "\u2192": "->",
  "\u21d2": "->",
  "\u2190": "<-",
  "\u21d0": "<-",
  "\u2194": "<->",
  "\u21d4": "<->",
  "\u2264": "<=",
  "\u2265": ">=",
};

// Drawn as nothing: zero-width space and joiners, and the emoji selector.
const UNSEEN = /[\u200b-\u200d\ufe0f]/;

// Line breaks, ASCII, Latin-1, and what Windows-1252 adds to them.
const PRINTED =
  /[\n\r\x20-\x7e\xa0-\xff\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178]/;

/** Text somebody typed, in characters the PDF font can print. */
export function pdfText(text: string): string {
  return Array.from(text.normalize("NFC"), (c) => {
    if (PRINTED.test(c)) return c;
    if (UNSEEN.test(c)) return "";
    return SPELLED[c] ?? (/[\t\p{Zs}]/u.test(c) ? " " : "?");
  }).join("");
}
