/**
 * One answer of the database holds at most a thousand rows and says nothing
 * when it leaves some out.
 */
const ROWS_PER_READ = 1000;
/** Ids travel in the address, so a long list of them goes in parts. */
const IDS_PER_READ = 100;

type Page = PromiseLike<{ data: unknown; error: unknown }>;

/**
 * Every row of a read, asked for until an answer comes short. `page` must sort
 * by something unique, or a row could be given twice and another never.
 */
export async function readAll<T>(page: (from: number, to: number) => Page): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += ROWS_PER_READ) {
    const { data, error } = await page(from, from + ROWS_PER_READ - 1);
    if (error) throw error;
    const read = (data ?? []) as T[];
    rows.push(...read);
    if (read.length < ROWS_PER_READ) return rows;
  }
}

/** The same for the rows of a list of ids, which come grouped by part of the list. */
export async function readAllOf<T>(
  ids: string[],
  page: (ids: string[], from: number, to: number) => Page,
): Promise<T[]> {
  const wanted = [...new Set(ids)];
  const rows: T[] = [];
  for (let i = 0; i < wanted.length; i += IDS_PER_READ) {
    const some = wanted.slice(i, i + IDS_PER_READ);
    rows.push(...(await readAll<T>((from, to) => page(some, from, to))));
  }
  return rows;
}
