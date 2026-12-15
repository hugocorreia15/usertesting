/**
 * A member of an organization can read a shared session without being allowed
 * to read its participant, so the name may be missing from a session that
 * loads perfectly well. Pages that assumed a name failed to open.
 */
export const HIDDEN_PARTICIPANT = "Hidden participant";

export function participantName(session: {
  participants?: { name?: string | null } | null;
}): string {
  return session.participants?.name || HIDDEN_PARTICIPANT;
}
