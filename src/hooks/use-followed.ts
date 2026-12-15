import { useState } from "react";

/**
 * State for a field that shows a stored value until it is changed here.
 *
 * A page can read its data again while it is open. A field that only copied the
 * value when it was mounted would go on showing the old one, and saving it on
 * blur would write that over the new one. What was typed stays, until it is what
 * is stored.
 */
export function useFollowed<T>(stored: T): [T, (value: T) => void] {
  const [edit, setEdit] = useState<{ value: T } | null>(null);
  const isStored = edit !== null && JSON.stringify(edit.value) === JSON.stringify(stored);
  if (isStored) setEdit(null);
  return [edit && !isStored ? edit.value : stored, (value) => setEdit({ value })];
}
