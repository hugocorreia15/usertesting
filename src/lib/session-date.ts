type Dates = { started_at: string | null; completed_at: string | null };

/** When a session ran, or null when it has not. Not the day it was planned. */
export function ranAt(session: Dates): Date | null {
  const at = session.started_at ?? session.completed_at;
  return at ? new Date(at) : null;
}

/** Latest first: by the day a session ran or, until then, was created. */
export function latestFirst<T extends Dates & { created_at: string }>(sessions: T[]): T[] {
  const when = (s: T) => (ranAt(s) ?? new Date(s.created_at)).getTime();
  return [...sessions].sort((a, b) => when(b) - when(a));
}

const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "Today", "Yesterday", "14 Dec", or "14 Dec 2025" for another year. */
export function shortDay(date: Date, now = new Date()): string {
  // Rounded, because a day on which the clocks change has 23 or 25 hours.
  const days = Math.round((dayOf(now) - dayOf(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}
