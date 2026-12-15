/**
 * Small decisions of the live cockpit, kept apart from the page so they can
 * be tested without rendering it.
 */

/**
 * The list of fields to store when the cockpit closes a task. The list stored
 * by an earlier close wins, so a template edited in between does not change
 * what was on screen; otherwise the current fields. Never left out when the
 * panel applies, because the cached session can be stale just after a reset.
 * undefined means the column is not touched (direct sessions, no fields).
 */
export function duringIdsOnClose(
  applies: boolean,
  currentIds: readonly string[],
  stored: readonly string[] | null | undefined,
): string[] | undefined {
  if (!applies) return undefined;
  return [...(stored ?? currentIds)];
}

/** A skipped task has no list (spec): clear one left by an earlier close. */
export function duringIdsOnSkip(applies: boolean): null | undefined {
  return applies ? null : undefined;
}

/**
 * Whether the panel should say the fields are not on the tablet. Once the task
 * is closed its answers exist whatever the participant is doing now.
 */
export function fieldsNotOnScreen(blockedForParticipant: boolean, completionStatus: string | null | undefined): boolean {
  return blockedForParticipant && !completionStatus;
}

/** Runs a reset; a failure is reported and leaves everything else as it was. */
export async function runReset(
  reset: () => Promise<unknown>,
  notify: { error: (message: string) => void },
): Promise<boolean> {
  try {
    await reset();
    return true;
  } catch {
    notify.error("The task was not fully reset. Try again.");
    return false;
  }
}

/** Saves the answers one by one; true only when every one was saved. */
export async function saveAnswers<T>(
  answers: readonly T[],
  save: (answer: T) => Promise<unknown>,
  notify: { error: (message: string) => void },
): Promise<boolean> {
  try {
    for (const a of answers) await save(a);
    return true;
  } catch {
    notify.error("The answers were not saved. Try again.");
    return false;
  }
}
