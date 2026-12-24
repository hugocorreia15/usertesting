import { useEffect, useRef, useState } from "react";

/**
 * A text that is saved when its field is left. `unsaved` says that what is
 * written is neither stored nor on its way there: still being typed, or its
 * save failed. A failed one is tried again the next time the field is left.
 */
export function useSavedText(
  stored: string,
  send: (text: string) => Promise<unknown>,
  onFailed: () => void,
) {
  const [text, setText] = useState(stored);
  /** What the database holds, as far as this field knows. */
  const [kept, setKept] = useState(stored);
  const [sending, setSending] = useState<string | null>(null);
  /** The latest save sent, and the latest that was kept: replies can cross. */
  const last = useRef(0);
  const keptTurn = useRef(0);
  const keptNow = useRef(stored);
  // The page reads its data again while it is open. A field with nothing of its
  // own follows it, one that was written in keeps its text.
  useEffect(() => {
    setKept(stored);
    setText((now) => (now === keptNow.current ? stored : now));
  }, [stored]);
  useEffect(() => {
    keptNow.current = kept;
  }, [kept]);

  // At once, also while an earlier one is on its way: `send` can take as long as
  // reading the page again.
  const leave = async () => {
    if (text === (sending ?? kept)) return;
    const turn = ++last.current;
    setSending(text);
    try {
      await send(text);
      if (turn > keptTurn.current) {
        keptTurn.current = turn;
        setKept(text);
      }
    } catch {
      onFailed();
    } finally {
      if (turn === last.current) setSending(null);
    }
  };

  return { text, setText, leave, unsaved: text !== (sending ?? kept) };
}

/**
 * A choice that is saved when it is made. When its save fails the field goes
 * back to what is stored, so that it never shows an answer nobody has.
 */
export function useSavedChoice<T>(
  stored: T,
  send: (value: T) => Promise<unknown>,
  onFailed: () => void,
) {
  const [value, setValue] = useState(stored);
  const kept = useRef({ value: stored, turn: 0 });
  const last = useRef(0);
  const pending = useRef(0);

  // The participant can answer while the page is open. By content: a list is a
  // new one at every read.
  const content = JSON.stringify(stored);
  useEffect(() => {
    const now = JSON.parse(content) as T;
    kept.current.value = now;
    if (pending.current === 0) setValue(now);
  }, [content]);

  const choose = async (next: T) => {
    const turn = ++last.current;
    pending.current++;
    setValue(next);
    try {
      await send(next);
      if (turn > kept.current.turn) kept.current = { value: next, turn };
    } catch {
      onFailed();
    } finally {
      if (--pending.current === 0) setValue(kept.current.value);
    }
  };

  return [value, choose] as const;
}
