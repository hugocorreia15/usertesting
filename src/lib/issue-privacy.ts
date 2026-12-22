/**
 * A problem sent to an issue tracker may be public. These guards run over the
 * text a team typed before it leaves Avalux. They cannot spot a paraphrase, so
 * the preview is still the human check.
 */
import { HIDDEN_PARTICIPANT } from "./participant-name";

// With a scheme, with "www.", or a dotted host ending in letters and followed by
// a path. Without a scheme, a word, a dot or an "@" just before means that this
// is part of something else, such as an email.
const LINK =
  /(?:https?:\/\/|(?<![\p{L}\p{N}_@]|[\p{L}\p{N}]\.)www\.|(?<![\p{L}\p{M}\p{N}_@-]|[\p{L}\p{M}\p{N}_-]\.)(?:[\p{L}\p{M}\p{N}_-]+\.)+\p{L}{2,}\/(?=\S))\S+/giu;
// An address ends at a "," or ";", so that the next one is found too. A match
// may only start where a run of address characters starts: without that, a long
// run with no "@" is rescanned from every position.
const EMAIL = /(?<![^\s@,;])[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/gu;
// Nine or more digits, with at most three separators between two of them. A list
// of numbers such as "1000 2000 3000" is taken too: better than a number missed.
const PHONE = /[+(]{0,3}\d(?:(?:[^\S\r\n]|[+().-]){0,3}\d){8,}/gu;
// Year first or day first, with a time if one follows. These are not phone
// numbers. A month-first date is not recognised.
const DATE =
  /(?<!\d)(?:(?:19|20)\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])([./-])(?:0?[1-9]|1[0-2])\1(?:19|20)\d\d)(?:[ T](?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?(?!\d)/gu;

/** The bracket or quote that each closing one answers to. */
const OPENER: Record<string, string> = {
  ")": "(", "]": "[", "}": "{", ">": "<", '"': '"', "'": "'", "”": "“", "’": "‘", "»": "«",
};
const OPENERS = new Set(Object.values(OPENER));
const PUNCTUATION = new Set(".,;:!?…");

/**
 * Splits an email or link match into the punctuation before it, the address,
 * and the punctuation after it. A closing bracket that the address itself
 * opened, as in "/a_(b)", stays part of it.
 */
function peel(match: string): [string, string, string] {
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
  return [match.slice(0, start), match.slice(start, end), match.slice(end)];
}

// Letters that NFD does not take apart, and the apostrophes that stand for "'".
const PLAIN: Record<string, string> = {
  "ø": "o", "ł": "l", "đ": "d", "ß": "ss", "ẞ": "ss", "æ": "ae", "œ": "oe",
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

/** Whether one word is enough of a name to be worth looking for. */
function isNameWord(word: string, minLetters: number): boolean {
  return (word.match(/\p{L}/gu)?.length ?? 0) >= minLetters && !GENERIC.has(word.toLowerCase());
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One expression for every full name and name part, without accents, or null if there is nothing to look for. */
function namePattern(people: readonly string[]): RegExp | null {
  const found = new Set<string>();
  const add = (name: string) => found.add(fold(name.toLowerCase()).folded);
  for (const person of people) {
    const name = person.normalize("NFC").trim();
    if (name.toLowerCase() === HIDDEN_PARTICIPANT.toLowerCase()) continue;
    // A comma too: some lists give the surname first.
    const words = name.split(/[\s,]+/).filter(Boolean);
    // A full name of one word may be as short as "Li", but not a lone letter.
    if (words.length > 1 || (words.length === 1 && isNameWord(words[0], 2))) add(words.join(" "));
    for (const part of name.split(/[\s,-]+/)) {
      if (isNameWord(part, 3)) add(part);
    }
  }
  if (found.size === 0) return null;
  // Longest first, so that a full name is taken before its parts and counts once.
  const alternatives = [...found]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.split(" ").map(escapeRegex).join("[\\s,]+"));
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}_])`, "giu");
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
      const [before, , after] = peel(match);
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
  let cleared = "";
  let done = 0;
  for (const date of result.matchAll(DATE)) {
    cleared += withoutPhones(result.slice(done, date.index)) + date[0];
    done = date.index + date[0].length;
  }
  result = cleared + withoutPhones(result.slice(done));

  const names = namePattern(people);
  if (names) {
    const { folded, origin } = fold(result);
    let named = "";
    let kept = 0;
    for (const match of folded.matchAll(names)) {
      named += result.slice(kept, origin[match.index]) + "[name removed]";
      kept = origin[match.index + match[0].length];
      removed += 1;
    }
    result = named + result.slice(kept);
  }
  return { text: result, removed };
}

/** Puts a zero-width space after each "@" of a handle, so that GitHub notifies nobody. */
export function noMentions(text: string): string {
  return text.replace(/@(?=[\p{L}\p{N}_-])/gu, "@\u200b");
}
