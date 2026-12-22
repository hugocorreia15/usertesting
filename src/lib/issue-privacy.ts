/**
 * A problem sent to an issue tracker may be public. These guards run over the
 * text a team typed before it leaves Avalux. They cannot spot a paraphrase, so
 * the preview is still the human check.
 */
import { HIDDEN_PARTICIPANT } from "./participant-name";

const SCHEME = String.raw`https?://`;
// "www." after a word, a dot or an "@" is part of something else, such as an email.
const WWW = String.raw`(?<![\p{L}\p{N}_@]|[\p{L}\p{N}]\.)www\.`;
// A dotted host ending in letters, a port if there is one, and a path. It starts
// where a run of host characters starts, so that a long run is scanned once.
const BARE_HOST =
  String.raw`(?<![\p{L}\p{M}\p{N}_@-]|[\p{L}\p{M}\p{N}_-]\.)(?:[\p{L}\p{M}\p{N}_-]+\.)+\p{L}{2,}(?::\d{1,5})?/(?=\S)`;
// Any of the three beginnings, then everything up to the next space.
const LINK = new RegExp(`(?:${SCHEME}|${WWW}|${BARE_HOST})\\S+`, "giu");

// An address ends at a "," or ";", so that the next one is found too. A match
// may only start where a run of address characters starts: without that, a long
// run with no "@" is rescanned from every position.
const EMAIL = /(?<![^\s@,;])[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/gu;
// Nine or more digits, with at most three separators between two of them. The
// dashes are U+2010 to U+2015. A list of numbers such as "1000 2000 3000" is
// taken too: better than a number missed.
const PHONE = /[+(]{0,3}\d(?:(?:[^\S\r\n]|[+()./\u2010-\u2015-]){0,3}\d){8,}/gu;

const YEAR = String.raw`(?:19|20)\d\d`;
const MONTH = String.raw`(?:0?[1-9]|1[0-2])`;
const DAY = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const BETWEEN = String.raw`[-./\u2010-\u2015]`;
const TIME = String.raw`(?:[ T](?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?`;
// Year first, day first, or month first with slashes, with a time if one
// follows. These are not phone numbers. Month first with dashes is not recognised.
const DATE = new RegExp(
  String.raw`(?<!\d)(?:${YEAR}(?<a>${BETWEEN})${MONTH}\k<a>${DAY}|${DAY}(?<b>${BETWEEN})${MONTH}\k<b>${YEAR}|${MONTH}/${DAY}/${YEAR})${TIME}(?!\d)`,
  "gu",
);

const PLACEHOLDER = /\[(?:link|email|phone|name) removed\]/g;

/** Applies `edit` to the stretches of `text` between the matches of `aside`, which stay as they are. */
function outside(text: string, aside: RegExp, edit: (stretch: string) => string): string {
  let result = "";
  let done = 0;
  for (const match of text.matchAll(aside)) {
    result += edit(text.slice(done, match.index)) + match[0];
    done = match.index + match[0].length;
  }
  return result + edit(text.slice(done));
}

/** The bracket or quote that each closing one answers to. */
const OPENER: Record<string, string> = {
  ")": "(", "]": "[", "}": "{", ">": "<", '"': '"', "'": "'", "”": "“", "’": "‘", "»": "«",
};
const OPENERS = new Set(Object.values(OPENER));
const PUNCTUATION = new Set(".,;:!?…");

/**
 * The punctuation around an email or link match, which is not part of the address. A closing bracket that the address itself
 * opened, as in "/a_(b)", stays part of it.
 */
function peel(match: string): [before: string, after: string] {
  let start = 0;
  while (OPENERS.has(match[start])) start += 1;
  const count: Record<string, number> = {};
  for (let i = start; i < match.length; i += 1) count[match[i]] = (count[match[i]] ?? 0) + 1;
  let end = match.length;
  while (end > start) {
    const last = match[end - 1];
    const opener = OPENER[last];
    const unmatched =
      opener !== undefined &&
      (opener === last ? count[last] % 2 === 1 : count[last] > (count[opener] ?? 0));
    if (!unmatched && !PUNCTUATION.has(last)) break;
    count[last] -= 1;
    end -= 1;
  }
  return [match.slice(0, start), match.slice(end)];
}

// Letters that NFD does not take apart, and the apostrophes that stand for "'".
const PLAIN: Record<string, string> = {
  "ø": "o", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i", "ß": "ss", "ẞ": "ss", "æ": "ae", "œ": "oe",
  "’": "'", "‘": "'", "ʼ": "'",
};

/**
 * `text` without accents, and for each position in it (and its end) the
 * position it came from, so that a match can be cut out of the original.
 */
function fold(text: string): { folded: string; origin: number[] } {
  let folded = "";
  const origin: number[] = [];
  let at = 0;
  for (const char of text) {
    const bare = char.normalize("NFD").replace(/\p{M}/gu, "");
    const plain = PLAIN[bare.toLowerCase()] ?? bare;
    for (let i = 0; i < plain.length; i += 1) origin.push(at);
    folded += plain;
    at += char.length;
  }
  origin.push(at);
  return { folded, origin };
}

// Compared with accents, while names are searched without: a participant called
// "Anonimo" also removes "anónimo".
const GENERIC = new Set(
  [
    "participant", "participante", "anonymous", "anónimo", "hidden", "user",
    "utilizador", "test", "teste", "session", "sessão",
  ].map((word) => word.normalize("NFC")),
);

// Ignored as parts of a name, though a full name may hold them.
const PARTICLES = new Set(["dos", "das"]);

// What lies between the parts of a name: anything but letters, digits and apostrophes.
const BETWEEN_PARTS = /[^\p{L}\p{M}\p{N}'’‘ʼ]+/u;

/** Whether one word is enough of a name to be worth looking for. */
function isNameWord(word: string, minLetters: number): boolean {
  return (word.match(/\p{L}/gu)?.length ?? 0) >= minLetters && !GENERIC.has(word.toLowerCase());
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The words of a name, without the quotes some are written in. */
function partsOf(name: string): string[] {
  return name
    .split(BETWEEN_PARTS)
    .map((part) => part.replace(/^['’‘ʼ]+|['’‘ʼ]+$/g, ""))
    .filter(Boolean);
}

/** One expression for every full name and name part, without accents, or null if there is nothing to look for. */
function namePattern(people: readonly string[]): RegExp | null {
  const found = new Set<string>();
  const add = (name: string) => found.add(fold(name.toLowerCase()).folded);
  for (const person of people) {
    const name = person.normalize("NFC").trim();
    if (name.toLowerCase() === HIDDEN_PARTICIPANT.toLowerCase()) continue;
    // Of an address, only what is before the "@" says who it is.
    const parts = partsOf(name.replace(/(?<=[^\s<(])@\S*/g, ""));
    if (parts.every((part) => GENERIC.has(part.toLowerCase()))) continue;
    // A comma too: some lists give the surname first.
    const words = name.split(/[\s,]+/).filter(Boolean);
    // A full name of one word may be as short as "Li", but not a lone letter.
    if (words.length > 1 || (words.length === 1 && isNameWord(words[0], 2))) add(words.join(" "));
    for (const [, local] of name.matchAll(/(?<![^\s<(])([^\s<(@]+)@/g)) {
      if (isNameWord(local, 2)) add(local);
    }
    for (const part of parts) {
      if (isNameWord(part, 3) && !PARTICLES.has(part.toLowerCase())) add(part);
    }
  }
  if (found.size === 0) return null;
  // Longest first, so that a full name is taken before its parts and counts once.
  const alternatives = [...found]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.split(" ").map(escapeRegex).join("[\\s,]+"));
  // "_" ends a word here, as in "Marta_P3".
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}])`, "giu");
}

/**
 * Replaces links, emails, phone numbers and the names of `people` in `text`.
 * Names are found whatever their accents. The result is in NFC.
 */
export function redactPersonal(text: string, people: readonly string[]): { text: string; removed: number } {
  let removed = 0;
  let result = text.normalize("NFC");
  const replaceAddress = (pattern: RegExp, placeholder: string) => {
    result = result.replace(pattern, (match) => {
      const [before, after] = peel(match);
      removed += 1;
      return before + placeholder + after;
    });
  };
  // Links go first: an address inside one must not be replaced on its own.
  replaceAddress(LINK, "[link removed]");
  replaceAddress(EMAIL, "[email removed]");

  const withoutPhones = (part: string) =>
    part.replace(PHONE, () => {
      removed += 1;
      return "[phone removed]";
    });
  // Dates are set aside first, so that their digits are never counted.
  result = outside(result, DATE, withoutPhones);

  const names = namePattern(people);
  if (names) {
    const withoutNames = (stretch: string) => {
      const { folded, origin } = fold(stretch);
      let named = "";
      let kept = 0;
      for (const match of folded.matchAll(names)) {
        named += stretch.slice(kept, origin[match.index]) + "[name removed]";
        kept = origin[match.index + match[0].length];
        removed += 1;
      }
      return named + stretch.slice(kept);
    };
    // A participant called "Email Test" must not reach into "[email removed]".
    result = outside(result, PLACEHOLDER, withoutNames);
  }
  return { text: result, removed };
}

/** Puts a zero-width space after each "@" of a handle, so that GitHub notifies nobody. */
export function noMentions(text: string): string {
  return text.replace(/@(?=[\p{L}\p{N}_-])/gu, "@\u200b");
}
