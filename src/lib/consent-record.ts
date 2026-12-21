/**
 * How to read a session's consent record (migration 066).
 *
 * The database is the source of the record: when consent is recorded it copies
 * the study's consent text into the session, stamps the time with its own clock
 * and sets consent_text_kept. Nothing here writes; these rules only decide what
 * a record says, so the session page, the participant page, the exports and the
 * PDF all say the same thing.
 *
 * Four kinds of record:
 * - none: no consent was ever recorded.
 * - kept: the database kept the exact text the participant accepted.
 * - kept_without_text: recorded after 066 on a study that had no consent text,
 *   so only the date and time are kept.
 * - not_kept: recorded before 066. The text was not kept then, and there is no
 *   reliable way to tell which text that session saw.
 */

import type { TestSession } from "@/types";

/** The DETAIL the database raises when the text shown is not the study's text. */
export const CONSENT_TEXT_CHANGED = "consent_text_changed";

/** The study's consent text changed after the person recording consent saw it. */
export class ConsentTextChangedError extends Error {
  constructor(message = "The study's consent text changed while this page was open.") {
    super(message);
    this.name = "ConsentTextChangedError";
  }
}

/** True for the database's refusal, which PostgREST returns as `details`. */
export function isConsentTextChangedError(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { details?: unknown }).details === CONSENT_TEXT_CHANGED
  );
}

/** A text with nothing but whitespace is no text, as consent_text_or_null() says. */
export function hasConsentText(t: string | null | undefined): boolean {
  return typeof t === "string" && /\S/.test(t);
}

/** consent_text_or_null() in migration 066: the raw text, or null when blank. */
function textOrNull(t: string | null | undefined): string | null {
  return hasConsentText(t) ? (t as string) : null;
}

/**
 * Whether the text a person was shown differs from the study's text now.
 *
 * The same comparison the database makes before it keeps a text:
 * consent_text_or_null(shown) IS DISTINCT FROM consent_text_or_null(current).
 * Raw strings, never trimmed, so "A" and "A " differ, while an empty or
 * all-space text and no text at all are the same.
 */
export function consentTextChanged(
  shown: string | null | undefined,
  current: string | null | undefined,
): boolean {
  return textOrNull(shown) !== textOrNull(current);
}

export type ConsentRecordKind = "none" | "kept" | "kept_without_text" | "not_kept";

export type ConsentRecordInput = Pick<
  TestSession,
  "id" | "consent_accepted_at" | "consent_method" | "consent_text" | "consent_text_kept"
>;

export function consentRecordKind(s: ConsentRecordInput): ConsentRecordKind {
  if (!s.consent_accepted_at) return "none";
  if (s.consent_text_kept !== true) return "not_kept";
  return hasConsentText(s.consent_text) ? "kept" : "kept_without_text";
}

const defaultFormatDate = (iso: string) => new Date(iso).toLocaleDateString();

/**
 * One line for a session's consent, for lists and reports:
 * "Consent accepted 3 May 2026", "Consent recorded 3 May 2026",
 * "No consent on file", with " (text not kept)" for sessions from before 066.
 *
 * Only the join form says "accepted"; anything else says "recorded", as the
 * session page's badge always has.
 */
export function consentLine(
  s: ConsentRecordInput,
  formatDate: (iso: string) => string = defaultFormatDate,
): string {
  const kind = consentRecordKind(s);
  if (kind === "none" || !s.consent_accepted_at) return "No consent on file";
  const verb = s.consent_method === "join_form" ? "accepted" : "recorded";
  const line = `Consent ${verb} ${formatDate(s.consent_accepted_at)}`;
  return kind === "not_kept" ? `${line} (text not kept)` : line;
}

export interface ConsentVersion {
  version: number;
  text: string;
  sessionIds: string[];
  firstAcceptedAt: string;
  lastAcceptedAt: string;
}

/**
 * Each distinct kept text once, numbered 1, 2, ... by when it was first
 * accepted, with the sessions that accepted it.
 *
 * Texts are grouped byte for byte, as the database keeps them, so two texts
 * that differ only by a trailing space are two versions. Only "kept" sessions
 * get a version: a session from before 066, or one kept on a study with no
 * text, has no text to number.
 */
export function consentVersions(sessions: readonly ConsentRecordInput[]): {
  versions: ConsentVersion[];
  versionOf: Map<string, number>;
} {
  interface Group {
    text: string;
    sessionIds: string[];
    first: string;
    firstMs: number;
    last: string;
    lastMs: number;
  }
  const byText = new Map<string, Group>();

  for (const s of sessions) {
    if (consentRecordKind(s) !== "kept") continue;
    const text = s.consent_text as string;
    const at = s.consent_accepted_at as string;
    const ms = Date.parse(at);
    const g = byText.get(text);
    if (!g) {
      byText.set(text, { text, sessionIds: [s.id], first: at, firstMs: ms, last: at, lastMs: ms });
      continue;
    }
    g.sessionIds.push(s.id);
    if (ms < g.firstMs) {
      g.first = at;
      g.firstMs = ms;
    }
    if (ms > g.lastMs) {
      g.last = at;
      g.lastMs = ms;
    }
  }

  // Array.prototype.sort is stable, so a tie keeps the order the texts were met.
  const ordered = [...byText.values()].sort((a, b) => a.firstMs - b.firstMs);
  const versionOf = new Map<string, number>();
  const versions = ordered.map((g, i) => {
    const version = i + 1;
    for (const id of g.sessionIds) versionOf.set(id, version);
    return {
      version,
      text: g.text,
      sessionIds: g.sessionIds,
      firstAcceptedAt: g.first,
      lastAcceptedAt: g.last,
    };
  });

  return { versions, versionOf };
}
