/**
 * Rules for a number typed on the participant's keypad, one key at a time.
 *
 * A value is up to four digits, optionally followed by one fraction, or a
 * fraction alone. A key that would break that shape leaves the text unchanged:
 * the participant is mid-task and the keypad has no room for an error message.
 */

export type KeypadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "½" | "¼" | "¾" | "delete";

const FRACTIONS = { "½": 0.5, "¼": 0.25, "¾": 0.75 } as const;
type FractionChar = keyof typeof FRACTIONS;

/** Index is the number of quarters, so 2 is "½". */
const QUARTER_CHARS = ["", "¼", "½", "¾"] as const;

const VALUE_FORM = /^(\d{0,4})([½¼¾]?)$/;

function hasFraction(text: string): boolean {
  return /[½¼¾]/.test(text);
}

function digitCount(text: string): number {
  return text.replace(/\D/g, "").length;
}

/**
 * The text after one key. `fresh` means the field was just selected, so a
 * digit replaces the whole value and delete removes its last character.
 */
export function pressKey(text: string, key: KeypadKey, fresh: boolean): string {
  if (key === "delete") return text.slice(0, -1);

  // A leading zero is only a placeholder, so the next key replaces it.
  if (text === "0") return key;

  if (key in FRACTIONS) {
    // A fraction ends the number, so it follows the digits and comes once.
    return hasFraction(text) ? text : text + key;
  }

  if (fresh) return key;
  if (hasFraction(text) || digitCount(text) >= 4) return text;
  return text + key;
}

/** The value of keypad text, or null when there is none to read. */
export function numberValue(text: string): number | null {
  const match = VALUE_FORM.exec(text);
  if (!match || (match[1] === "" && match[2] === "")) return null;
  const whole = match[1] === "" ? 0 : Number(match[1]);
  const fraction = match[2] ? FRACTIONS[match[2] as FractionChar] : 0;
  return whole + fraction;
}

/** The keypad's own form of a value, or null when the keypad cannot write it. */
function keypadForm(value: number): string | null {
  if (!Number.isInteger(value * 4)) return null;
  const whole = Math.floor(value);
  const quarters = Math.round((value - whole) * 4);
  const wholeText = whole === 0 && quarters > 0 ? "" : String(whole);
  return wholeText + QUARTER_CHARS[quarters];
}

/**
 * A number typed on a keyboard by an evaluator. Accepts the keypad form, and
 * a decimal with a dot or a comma. Returns the keypad's form when it can be
 * written that way, otherwise the typed text with a dot.
 *
 * A mark followed by exactly three digits is refused unless the whole part is
 * zero: "1,234" is a decimal to some and a thousand and more to others, and a
 * guess would be stored without a word.
 */
export function parseTypedNumber(input: string): { text: string; value: number } | null {
  const typed = input.trim();

  if (VALUE_FORM.test(typed)) {
    const value = numberValue(typed);
    if (value === null) return null;
    return { text: keypadForm(value) ?? typed, value };
  }

  // Needs a separator, so a bare whole number is handled above.
  const match = /^(\d*)[.,](\d+)$/.exec(typed);
  if (!match || match[1].length > 4) return null;
  const whole = match[1] || "0";
  if (match[2].length === 3 && Number(whole) !== 0) return null;
  const value = Number(`${whole}.${match[2]}`);
  return { text: keypadForm(value) ?? `${whole}.${match[2]}`, value };
}

/** The three columns that make up a number answer, always written together. */
export interface NumberAnswerColumns {
  answer_text: string | null;
  number_value: number | null;
  not_understood: boolean;
}

/**
 * What to write for a number answer typed on a keyboard.
 *
 * All three columns are sent every time, with explicit null and false: an
 * upsert that leaves one out keeps the old value, and a stored 1.5 next to a
 * new "didn't catch it" is refused by the database (not_understood and a
 * number exclude each other). Blank text clears the answer.
 */
export function numberAnswerColumns(text: string, notUnderstood: boolean): NumberAnswerColumns {
  if (notUnderstood) return { answer_text: null, number_value: null, not_understood: true };
  const parsed = parseTypedNumber(text);
  if (!parsed) return { answer_text: null, number_value: null, not_understood: false };
  return { answer_text: parsed.text, number_value: parsed.value, not_understood: false };
}

/** Shown beside a field whose text is not a number. */
export const NUMBER_HINT = "Enter a number, such as 2, 1.5 or 1½";

/** What the evaluator's edit of one number field comes to. */
export type Correction =
  | { action: "none" }
  | { action: "invalid" }
  | { action: "save"; columns: NumberAnswerColumns };

/**
 * Whether typed text and the checkbox are a correction of what is stored.
 *
 * Compared by value, not by text: "1.5" over "1½" is the same answer, and
 * looking at a field must never stamp it as corrected. A blank over nothing is
 * also no change.
 */
export function planCorrection(
  stored: { answer_text?: string | null; number_value?: number | null; not_understood?: boolean } | null | undefined,
  text: string,
  notUnderstood: boolean,
): Correction {
  if (!notUnderstood && text.trim() && !parseTypedNumber(text)) return { action: "invalid" };
  const columns = numberAnswerColumns(text, notUnderstood);
  const same =
    columns.not_understood === !!stored?.not_understood &&
    columns.number_value === (stored?.number_value ?? null);
  return same ? { action: "none" } : { action: "save", columns };
}
