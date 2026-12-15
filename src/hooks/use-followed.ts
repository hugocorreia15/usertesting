import { useLayoutEffect, useRef, useState } from "react";

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export interface Followed<T> {
  value: T;
  change: (value: T) => void;
  /**
   * The field is left. Put back as it was, it follows what is stored again.
   * Returns what it holds now, and whether that is still a change of its own.
   */
  leave: () => { value: T; changed: boolean };
  /**
   * The field is left, or its choice is final: saves it if there is a change.
   * Saves of one field run one after the other, so the last one wins in the
   * database too. `send` rejects when the save failed, and so does the result.
   */
  save: (send: (value: T) => Promise<unknown>) => Promise<void> | undefined;
}

/**
 * A field that shows a stored value until it is changed here, on a page that
 * reads its data again while it is open.
 *
 * Whether there is something to save is decided against what the field was
 * changed from: the stored value it last showed, or the last one it saved. Not
 * against what is stored now. Otherwise "typed and deleted" would count as a
 * correction of an answer that arrived in between, and a deletion right after a
 * save as no change at all, because the save has not been read back.
 *
 * A failed save changes nothing: what was typed stays, and putting it back is
 * still no change.
 */
export function useFollowed<T>(
  stored: T,
  same: (kept: T, next: T) => boolean = sameJson,
): Followed<T> {
  const [value, setValue] = useState(stored);
  const field = useRef({
    value: stored,
    /** What the field was changed from. */
    base: stored,
    /** What the last read brought. */
    latest: stored,
    /** Saves from here that no read has shown yet, oldest first. */
    unread: [] as T[],
    /** Changes made here, and how many of them are dealt with. Equal: untouched. */
    changes: 0,
    settled: 0,
    sending: false,
    waiting: 0,
    queue: Promise.resolve() as Promise<void>,
  }).current;

  const settle = (upTo: number) => {
    field.settled = Math.max(field.settled, upTo);
    // Until a read shows the last save, this field knows better than the read.
    if (field.changes !== field.settled || field.unread.length > 0) return;
    field.base = field.value = field.latest;
    setValue(field.latest);
  };

  const differs = (next: T) =>
    !same(field.base, next) && (field.unread.length > 0 || !same(field.latest, next));

  // Before the next paint, so that the field is never left while it still shows
  // the old value.
  useLayoutEffect(() => {
    const own = field.unread.map((sent) => same(sent, stored)).lastIndexOf(true);
    field.unread =
      own >= 0
        ? field.unread.slice(own + 1)
        : // Someone else's: newer than the saves that are done, not than the one on its way.
          field.sending ? field.unread.slice(-1) : [];
    field.latest = stored;
    settle(field.settled);
    // Only when the stored value changes, not for a new object with the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(stored)]);

  const leave = () => {
    // With a save on its way, what to compare with is known only after it.
    if (field.waiting === 0 && !differs(field.value)) settle(field.changes);
    return { value: field.value, changed: field.changes !== field.settled };
  };

  return {
    value,
    change: (next) => {
      field.changes++;
      field.value = next;
      setValue(next);
    },
    leave,
    save: (send) => {
      const { value: next, changed } = leave();
      if (!changed) return;
      const upTo = field.changes;
      const run = async () => {
        try {
          if (differs(next)) {
            field.unread.push(next);
            field.sending = true;
            await send(next);
            field.base = next;
          }
          settle(upTo);
        } catch (error) {
          field.unread.pop();
          throw error;
        } finally {
          field.sending = false;
          field.waiting--;
        }
      };
      field.waiting++;
      const turn = field.queue.then(run);
      field.queue = turn.catch(() => {});
      return turn;
    },
  };
}
