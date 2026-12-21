// Comparing two versions of a design, each tested as its own template.
// Everything here is pure: the page only renders what these functions return.

export type Side = "before" | "after";

/** The fields of a `template_tasks` row that matching needs. */
export interface ComparableTask {
  id: string;
  name: string;
  sort_order: number;
  is_practice: boolean;
}

export interface TaskPair {
  before: ComparableTask;
  after: ComparableTask;
  by: "name" | "hand";
}

export interface TaskMatch {
  /** In Before's sort_order, pairs by hand and by name together. */
  pairs: TaskPair[];
  /** In Before's sort_order. */
  onlyBefore: ComparableTask[];
  /** In After's sort_order. */
  onlyAfter: ComparableTask[];
}

/**
 * The form of a task name that matching compares: accents dropped, lower
 * case, runs of white space made one space, no space at the ends. So
 * "  Buy a  Single ticket " and "buy a single ticket" are the same task,
 * and so are "Café menu" and "Cafe menu".
 */
export function taskNameKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Measured tasks only, in sort_order, without touching the caller's array. */
function measured(tasks: readonly ComparableTask[]): ComparableTask[] {
  return tasks
    .filter((t) => !t.is_practice)
    .sort((a, b) => a.sort_order - b.sort_order);
}

/**
 * Pair the tasks of two versions. Never by position: one task inserted in
 * After would shift every pair after it and the page would look right while
 * being wrong.
 *
 * 1. Pairs by hand come first, in the order given. A pair is ignored when
 *    its Before id is not a measured task of Before, its After id is not a
 *    measured task of After, or either task is already in an earlier pair.
 *    Such pairs go stale when a template changes after a link was shared.
 * 2. The tasks left are paired by `taskNameKey`. Where several tasks share a
 *    name, the first in sort_order on each side pair, then the second, and
 *    so on; the extra ones stay unpaired.
 *
 * Practice tasks are in no list, as on the Analytics page.
 */
export function matchTasks(
  before: readonly ComparableTask[],
  after: readonly ComparableTask[],
  byHand: readonly (readonly [beforeId: string, afterId: string])[] = [],
): TaskMatch {
  const beforeTasks = measured(before);
  const afterTasks = measured(after);
  const beforeById = new Map(beforeTasks.map((t) => [t.id, t]));
  const afterById = new Map(afterTasks.map((t) => [t.id, t]));
  // Kept per side: the same template may be on both sides.
  const usedBefore = new Set<string>();
  const usedAfter = new Set<string>();
  const pairs: TaskPair[] = [];

  for (const [beforeId, afterId] of byHand) {
    const b = beforeById.get(beforeId);
    const a = afterById.get(afterId);
    if (!b || !a || usedBefore.has(b.id) || usedAfter.has(a.id)) continue;
    pairs.push({ before: b, after: a, by: "hand" });
    usedBefore.add(b.id);
    usedAfter.add(a.id);
  }

  // After's remaining tasks by name, each list in sort_order.
  const afterByKey = new Map<string, ComparableTask[]>();
  for (const a of afterTasks) {
    if (usedAfter.has(a.id)) continue;
    const key = taskNameKey(a.name);
    const list = afterByKey.get(key);
    if (list) list.push(a);
    else afterByKey.set(key, [a]);
  }

  for (const b of beforeTasks) {
    if (usedBefore.has(b.id)) continue;
    const a = afterByKey.get(taskNameKey(b.name))?.shift();
    if (!a) continue;
    pairs.push({ before: b, after: a, by: "name" });
    usedBefore.add(b.id);
    usedAfter.add(a.id);
  }

  const beforeRank = new Map(beforeTasks.map((t, i) => [t.id, i]));
  pairs.sort(
    (p, q) => beforeRank.get(p.before.id)! - beforeRank.get(q.before.id)!,
  );

  return {
    pairs,
    onlyBefore: beforeTasks.filter((t) => !usedBefore.has(t.id)),
    onlyAfter: afterTasks.filter((t) => !usedAfter.has(t.id)),
  };
}
