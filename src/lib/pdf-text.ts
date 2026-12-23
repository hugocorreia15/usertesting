// The PDFs are set in the site's own font, or in jsPDF's built-in Helvetica when
// that could not be loaded. Neither has every character, and one that is missing
// does not print as a gap: it is a box, or it spoils the text around it.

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
  "\u00b5": "u",
  "\u03bc": "u",
  "\u2021": "**",
  "\u2030": "0/00",
};

// Drawn as nothing: zero-width space and joiners, the emoji selector, the
// hyphen that shows only at the end of a line, and half of a Windows line break.
const UNSEEN = /[\u200b-\u200d\ufe0f\u00ad\r]/;

// What Helvetica has: line breaks, ASCII, Latin-1, and what Windows-1252 adds.
const IN_HELVETICA =
  /[\n\r\x20-\x7e\xa0-\xff\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178]/;

/**
 * Text somebody typed, in characters the PDF font can print. `inFont` says
 * which those are; without it they are Helvetica's.
 */
export function pdfText(text: string, inFont: (c: string) => boolean = (c) => IN_HELVETICA.test(c)): string {
  const printed = (c: string) => c === "\n" || inFont(c);
  return Array.from(text.normalize("NFC"), (c) => {
    if (printed(c)) return c;
    if (UNSEEN.test(c)) return "";
    if (SPELLED[c]) return SPELLED[c];
    if (/[\t\p{Zs}]/u.test(c)) return " ";
    // A letter whose accent the font lacks is still that letter.
    const letter = c.normalize("NFD")[0];
    return letter !== c && printed(letter) ? letter : "?";
  }).join("");
}
