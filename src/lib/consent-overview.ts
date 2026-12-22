/**
 * Which sessions of a study may contribute participant text to a summary, and
 * why the others may not.
 *
 * This mirrors session_participant_text_allowed() and
 * sessions_with_participant_text_ai() as migration 066 replaced them: the time
 * rule of migration 059, and on top of it, for a session that kept the text it
 * accepted, consent_allows_participant_text(): the kept text has to contain the
 * clause, whatever the time. A session from before 066 kept no text and is
 * judged by its time alone, as before. It does not look at
 * ai_participant_text_enabled: both database functions check that flag
 * themselves, and the card showing these counts reads it only for its switch.
 * It is not the enforcement: the database refuses on its own, and the edge
 * function only ever sends what that function returns. This exists so the
 * person running a study can answer the question an ethics reviewer asks,
 * which is not "is it on" but "whose answers went, and whose did not".
 *
 * The case worth noticing is a study that turns this on after running sessions.
 * Enabling stamps the moment it was enabled, so every session already finished
 * consented earlier and is excluded for good. That is correct, and it is also
 * surprising, so the interface says it plainly rather than showing a zero.
 */

export type ConsentState =
  /** Consented at or after the clause was in the consent text. */
  | "eligible"
  /** Consented, but before this study turned participant text on. */
  | "before_clause"
  /** Consented after it was turned on, but the text this session kept has no clause. */
  | "text_without_clause"
  /** Never accepted a consent at all. */
  | "no_consent"
  /** A pilot, excluded from every study aggregate. */
  | "pilot";

export interface SessionConsent {
  id: string;
  consent_accepted_at: string | null;
  is_pilot: boolean;
  /** Migration 066. Absent or false: from before texts were kept. */
  consent_text_kept?: boolean;
  /** The text this session accepted, when kept. */
  consent_text?: string | null;
}

export function classifySessionConsent(
  session: SessionConsent,
  /** templates.ai_participant_text_from, or null if never turned on. */
  from: string | null,
  /**
   * ai_consent_clause(). Without it the kept-text check cannot be made, so a
   * caller that shows the result should wait until it has loaded.
   */
  clause?: string | null,
): ConsentState {
  // A pilot is out regardless of consent, so it is checked first and never
  // reported as a consent problem it does not have.
  if (session.is_pilot) return "pilot";
  if (!session.consent_accepted_at) return "no_consent";
  // Not yet turned on: enabling would stamp now, so nothing already run
  // could qualify.
  if (!from) return "before_clause";
  if (session.consent_accepted_at < from) return "before_clause";
  // consent_allows_participant_text(): a plain, case-sensitive substring test
  // on the kept text, as position(ai_consent_clause() in coalesce(text, '')).
  if (
    session.consent_text_kept &&
    clause != null &&
    !(session.consent_text ?? "").includes(clause)
  ) {
    return "text_without_clause";
  }
  return "eligible";
}

export interface ConsentOverview {
  total: number;
  eligible: number;
  beforeClause: number;
  textWithoutClause: number;
  noConsent: number;
  pilots: number;
  states: Record<string, ConsentState>;
  /** True when turning it on now would exclude every session already run. */
  everySessionWouldBeExcluded: boolean;
}

export function consentOverview(
  sessions: readonly SessionConsent[],
  from: string | null,
  clause?: string | null,
): ConsentOverview {
  const states: Record<string, ConsentState> = {};
  let eligible = 0;
  let beforeClause = 0;
  let textWithoutClause = 0;
  let noConsent = 0;
  let pilots = 0;

  for (const s of sessions) {
    const state = classifySessionConsent(s, from, clause);
    states[s.id] = state;
    if (state === "eligible") eligible++;
    else if (state === "before_clause") beforeClause++;
    else if (state === "text_without_clause") textWithoutClause++;
    else if (state === "no_consent") noConsent++;
    else pilots++;
  }

  return {
    total: sessions.length,
    eligible,
    beforeClause,
    textWithoutClause,
    noConsent,
    pilots,
    states,
    everySessionWouldBeExcluded:
      !from && sessions.some((s) => !s.is_pilot) && eligible === 0,
  };
}

/** One sentence a person can read without counting rows. */
export function describeConsent(o: ConsentOverview): string {
  if (o.total === 0) return "No sessions yet.";
  const parts: string[] = [`${o.eligible} of ${o.total - o.pilots} sessions eligible`];
  if (o.beforeClause > 0) parts.push(`${o.beforeClause} consented before the clause`);
  if (o.textWithoutClause > 0) {
    parts.push(`${o.textWithoutClause} accepted a text without the clause`);
  }
  if (o.noConsent > 0) parts.push(`${o.noConsent} never consented`);
  if (o.pilots > 0) parts.push(`${o.pilots} pilot${o.pilots === 1 ? "" : "s"} excluded`);
  return parts.join(", ") + ".";
}
