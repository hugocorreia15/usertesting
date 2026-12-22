/**
 * A problem sent to an issue tracker may be public. These guards run over the
 * text a team typed before it leaves Avalux. They cannot spot a paraphrase, so
 * the preview is still the human check.
 */
import { HIDDEN_PARTICIPANT } from "./participant-name";

const LINK = /https?:\/\/\S+/giu;
// A match may only start where a run of address characters starts. Without
// that, a long run with no "@" is rescanned from every position.
const EMAIL = /(?<![^\s@])[^\s@]+@[^\s@]+\.[^\s@]+/gu;
// Nine or more digits, with at most one separator between two of them.
const PHONE = /[+(]{0,2}\d(?:(?:[^\S\r\n]|[+().-])?\d){8,}/gu;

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

/** One expression for every full name and name part, or null if there is nothing to look for. */
function namePattern(people: readonly string[]): RegExp | null {
  // Keyed by lower case to drop repeats, but the pattern keeps the name as typed:
  // "İ" lowercases to two code points, which would no longer match "İ".
  const found = new Map<string, string>();
  const add = (name: string) => found.set(name.toLowerCase(), name);
  for (const person of people) {
    const name = person.normalize("NFC").trim();
    if (name.toLowerCase() === HIDDEN_PARTICIPANT.toLowerCase()) continue;
    const words = name.split(/\s+/);
    // A full name of one word may be as short as "Li", but not a lone letter.
    if (words.length > 1 || isNameWord(name, 2)) add(words.join(" "));
    for (const part of name.split(/[\s-]+/)) {
      if (isNameWord(part, 3)) add(part);
    }
  }
  if (found.size === 0) return null;
  // Longest first, so that a full name is taken before its parts and counts once.
  const alternatives = [...found.values()]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.split(" ").map(escapeRegex).join("\\s+"));
  return new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}_])(?:${alternatives.join("|")})(?![\\p{L}\\p{M}\\p{N}_])`,
    "giu",
  );
}

/**
 * Replaces links, emails, phone numbers and the names of `people` in `text`.
 * The result is in NFC, so that an accented name is found however it was typed.
 */
export function redactPersonal(text: string, people: readonly string[]): { text: string; removed: number } {
  let removed = 0;
  let result = text.normalize("NFC");
  const replace = (pattern: RegExp, placeholder: string) => {
    result = result.replace(pattern, () => {
      removed += 1;
      return placeholder;
    });
  };
  // Links go first: an address inside one must not be replaced on its own.
  replace(LINK, "[link removed]");
  replace(EMAIL, "[email removed]");
  replace(PHONE, "[phone removed]");
  const names = namePattern(people);
  if (names) replace(names, "[name removed]");
  return { text: result, removed };
}

/** Puts a zero-width space after each "@" of a handle, so that GitHub notifies nobody. */
export function noMentions(text: string): string {
  return text.replace(/@(?=[\p{L}\p{N}_-])/gu, "@\u200b");
}
