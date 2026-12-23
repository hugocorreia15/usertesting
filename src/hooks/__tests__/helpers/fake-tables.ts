// A few tables in memory behind the part of the Supabase client the template
// hooks use. It copies two habits of PostgREST that a save depends on: a key
// missing from one row of a batch arrives as null, not as the column's default,
// and an id that is already in the table is refused.

// Kept from the start: a test may take randomUUID away, as plain http does.
const newId = crypto.randomUUID.bind(crypto);

export type Row = Record<string, unknown>;
type Reply = { data: unknown; error: { code?: string; message: string } | null };

export interface FakeTables {
  tables: Record<string, Row[]>;
  /** Participant records per question or error type, as the database counts them. */
  counts: Map<string, number>;
  /** Tables whose reads fail. */
  failReads: Set<string>;
  /** Tables whose inserts, upserts, updates and deletes fail and change nothing. */
  failWrites: Set<string>;
  /** Calls the database refuses with a reason of its own, by their name in the log. */
  refuse: Map<string, { code: string; message: string }>;
  /** Calls that are carried out but whose reply never arrives, by their name in the log. */
  lost: Set<string>;
  /** What somebody else does just before a call reaches the table, once. */
  before: Map<string, () => void>;
  /** What each insert and update sent, under the same name as in the log. */
  sent: { call: string; values: Row[] }[];
  /** Every call that reached a table, such as "insert task_questions". */
  log: string[];
  client: unknown;
}

export function fakeTables(): FakeTables {
  const state: FakeTables = {
    tables: {},
    counts: new Map(),
    failReads: new Set(),
    failWrites: new Set(),
    refuse: new Map(),
    lost: new Set(),
    before: new Map(),
    sent: [],
    log: [],
    client: null,
  };
  const rowsOf = (table: string) => (state.tables[table] ??= []);

  function insertRows(table: string, input: Row | Row[]): Reply {
    const batch = Array.isArray(input) ? input : [input];
    const columns = new Set(batch.flatMap((r) => Object.keys(r)));
    const made: Row[] = [];
    for (const row of batch) {
      const full: Row = { archived_at: null, superseded_by: null };
      if (!columns.has("id")) full.id = newId();
      for (const c of columns) full[c] = row[c] ?? null;
      if (full.id === null) return { data: null, error: { code: "23502", message: "null value in column id" } };
      if ([...rowsOf(table), ...made].some((r) => r.id === full.id)) {
        return { data: null, error: { code: "23505", message: "duplicate key value" } };
      }
      made.push(full);
    }
    rowsOf(table).push(...made);
    return { data: made, error: null };
  }

  function request(table: string) {
    const filters: ((r: Row) => boolean)[] = [];
    let run: () => Reply = () => ({ data: null, error: null });
    let one = false;
    let name = "";
    const matching = () => rowsOf(table).filter((r) => filters.every((f) => f(r)));
    const act = (verb: string, what: () => Reply) => {
      const call = `${verb} ${table}`;
      name = call;
      state.log.push(call);
      const refusal = state.refuse.get(call);
      run = refusal
        ? () => ({ data: null, error: refusal })
        : verb !== "select" && state.failWrites.has(table)
          ? () => ({ data: null, error: { message: `could not write ${table}` } })
          : what;
      return chain;
    };
    const chain = {
      select: (..._columns: unknown[]) => {
        // After an insert, select only asks for the new rows back.
        if (started) {
          returning = true;
          return chain;
        }
        started = true;
        return act("select", () =>
          state.failReads.has(table)
            ? { data: null, error: { message: `could not read ${table}` } }
            : { data: matching(), error: null },
        );
      },
      insert: (rows: Row | Row[]) => {
        started = true;
        state.sent.push({ call: `insert ${table}`, values: Array.isArray(rows) ? rows : [rows] });
        return act("insert", () => insertRows(table, rows));
      },
      upsert: (rows: Row[]) => {
        started = true;
        return act("upsert", () => {
          for (const r of rows) {
            const at = rowsOf(table).findIndex((x) => x.id === r.id);
            if (at < 0) rowsOf(table).push({ ...r });
            else Object.assign(rowsOf(table)[at], r);
          }
          return { data: null, error: null };
        });
      },
      update: (values: Row) => {
        started = true;
        state.sent.push({ call: `update ${table}`, values: [values] });
        return act("update", () => {
          const hit = matching();
          for (const r of hit) Object.assign(r, values);
          return { data: returning ? hit.map((r) => ({ ...r })) : null, error: null };
        });
      },
      delete: () => {
        started = true;
        return act("delete", () => {
          const gone = new Set(matching());
          state.tables[table] = rowsOf(table).filter((r) => !gone.has(r));
          return { data: null, error: null };
        });
      },
      eq: (column: string, value: unknown) => (filters.push((r) => r[column] === value), chain),
      is: (column: string, value: unknown) => (filters.push((r) => (r[column] ?? null) === value), chain),
      in: (column: string, values: unknown[]) => (filters.push((r) => values.includes(r[column])), chain),
      // Rows stay in the order they were added, whatever the column.
      order: (..._by: unknown[]) => chain,
      single: () => ((one = true), chain),
      maybeSingle: () => ((one = true), chain),
      then: (resolve: (r: Reply) => unknown, reject?: (e: unknown) => unknown) => {
        const elsewhere = state.before.get(name);
        state.before.delete(name);
        elsewhere?.();
        const done = run();
        const reply = state.lost.delete(name) ? { data: null, error: { message: "Failed to fetch" } } : done;
        const data = one && Array.isArray(reply.data) ? (reply.data[0] ?? null) : reply.data;
        return Promise.resolve({ ...reply, data }).then(resolve, reject);
      },
    };
    let started = false;
    let returning = false;
    return chain;
  }

  state.client = {
    auth: { getUser: async () => ({ data: { user: { id: "user" } } }) },
    from: request,
    rpc: async () => ({
      data: [...state.counts].map(([ref_id, n]) => ({ ref_id, n })),
      error: null,
    }),
  };
  return state;
}
