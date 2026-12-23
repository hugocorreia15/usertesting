/**
 * How user-written names are quoted back inside system messages.
 *
 * A protocol warning names the tasks it is about, and those names are the
 * author's own words, in the author's own language. Run together with commas
 * they stop reading as quotations and start reading as part of the sentence,
 * which is how "Siga o tutorial e responda às seguintes questões quando
 * terminar., Cybersickness Pós-Experiência" ends up looking like the system
 * lapsing into another language, complete with the stray "., " where one name
 * already ended in a full stop.
 *
 * Quoting them fixes the reading. It also makes the boundary between the
 * platform's words and the study's words visible, which matters for a tool
 * used in languages it does not itself speak.
 */

/** Long enough to identify a task, short enough not to swallow the message. */
const MAX_NAME = 52;

const withoutFinalStop = (text: string) => text.trim().replace(/[.,;:]+$/, "").trim();

export function quoteName(name: string, max = MAX_NAME): string {
  const trimmed = withoutFinalStop(name ?? "");
  if (!trimmed) return '"untitled"';
  const shortened =
    trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
  return `"${shortened}"`;
}

/**
 * Quotes a text so that `word`, found at `at`, is in sight. A long text loses
 * its beginning when the word would otherwise be cut off.
 */
export function quoteAround(text: string, at: number, word: string, max = MAX_NAME): string {
  const whole = withoutFinalStop(text);
  if (whole.length <= max || at + word.length < max) return quoteName(text, max);
  // The word in the middle, or the end of the text when that comes first.
  const from = Math.min(at - Math.floor((max - word.length) / 2), whole.length - max + 1);
  const space = whole.indexOf(" ", from);
  const start = space < 0 || space >= at ? at : space + 1;
  const end = start + max - 1;
  if (end >= whole.length) return `"…${whole.slice(start)}"`;
  return `"…${whole.slice(start, end - 1).trimEnd()}…"`;
}

/**
 * A readable list of quoted names, capped so a protocol with forty tasks does
 * not produce a paragraph.
 */
export function quoteNames(names: readonly string[], max = 3): string {
  return listQuoted(names.map((n) => quoteName(n)), max);
}

/** The same list, of texts that are quoted already. */
export function listQuoted(quoted: readonly string[], max = 3): string {
  if (quoted.length === 0) return "";
  if (quoted.length <= max) {
    if (quoted.length === 1) return quoted[0];
    return `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
  }
  return `${quoted.slice(0, max).join(", ")} and ${quoted.length - max} more`;
}
