/**
 * Stand-in for src/lib/supabase.ts, used only by the help-screenshot build.
 *
 * The real app runs unchanged: routes, layout, hooks and components are the
 * production code. Only the database client is replaced, so every page renders
 * fictional demo data from fixtures.ts, with no network, no login and nothing
 * written anywhere.
 *
 * Reads return the stored rows, which already carry their nested relations, so
 * a select string like "*, template_tasks(*)" needs no parsing. The one part of
 * it that is read is "rel(count)", which the database answers with a count in
 * place of the rows (see withCounts). Filters that matter for picking rows
 * (eq, neq, in, is) are applied; everything else is accepted and ignored.
 * Writes succeed and change nothing.
 */

import { FRESH } from "./base";
import { confidenceAnswerCounts } from "./confidence";
import { DB, userFor } from "./fixtures";
import { transitAnswerCounts } from "./transit";

/**
 * The demo user has accepted the terms, so screenshots show the application
 * rather than the acceptance gate. Set to false to capture the gate itself.
 */
const DEMO_LEGAL_ACCEPTED = true;

type Row = Record<string, unknown>;
type Result = { data: unknown; error: null; count?: number };

/**
 * Whether the signed-in person would be given the row: one that names no one
 * is seen by everyone, except by a new account (FRESH), which has only its own.
 */
function isSeen(r: Row): boolean {
  if (!Array.isArray(r.seen_by)) return !FRESH.has(user.id);
  return r.seen_by.includes(user.id);
}

const isCountShape = (v: unknown) =>
  Array.isArray(v) && v.length === 1 && typeof (v[0] as Row | null)?.count === "number";

/**
 * "rel(count)" in a select asks for how many related rows there are, and the
 * database answers [{ count: n }] in place of the rows. The rows here mostly
 * carry the related rows themselves, which a page that opens one template
 * needs, so the count is worked out per read and the stored row is left as it
 * is:
 * - an array of rows gives its length;
 * - a stored [{ count }] is given as it is;
 * - a relation the row does not carry is counted in its own table, among the
 *   rows the signed-in person sees, by the column that points back here
 *   ("templates" is pointed at by "template_id").
 */
function withCounts(table: string, row: Row, counted: string[]): Row {
  if (counted.length === 0) return row;
  const out: Row = { ...row };
  const back = `${table.replace(/s$/, "")}_id`;
  for (const rel of counted) {
    const stored = row[rel];
    out[rel] = isCountShape(stored)
      ? stored
      : Array.isArray(stored)
        ? [{ count: stored.length }]
        : [{ count: ((DB[rel] as Row[] | undefined) ?? []).filter((r) => isSeen(r) && r[back] === row.id).length }];
  }
  return out;
}

/**
 * Whether the signed-in person ran the session, owns its study, is assigned to
 * it or is in its team, as on_session_team() in migration 068 answers. Like
 * that function, it reads the rows whoever may see them.
 */
function onSessionTeam(sid: unknown): boolean {
  const rows = (table: string) => (DB[table] ?? []) as Row[];
  const s = rows("test_sessions").find((r) => r.id === sid);
  const t = s && rows("templates").find((r) => r.id === s.template_id);
  if (!s || !t) return false;
  const mine = (r: Row) => r.user_id === user.id;
  return (
    mine(s) ||
    mine(t) ||
    rows("template_members").some((r) => r.template_id === t.id && mine(r)) ||
    rows("org_groups").some((g) => g.id === t.org_group_id && (g.org_group_members as Row[]).some(mine))
  );
}

/** What the database functions answer; any other one answers null. */
function answer(name: string, args?: Row): unknown {
  switch (name) {
    // Named, because some RPCs decide whether the application renders at all.
    // has_accepted_legal returning null would leave the demo un-gated only by
    // the accident that the gate tests for false rather than for falsy.
    case "has_accepted_legal":
      return DEMO_LEGAL_ACCEPTED;
    // Every post counts, whoever may read it.
    case "session_review_count":
      return ((DB.session_review_messages ?? []) as Row[]).filter((r) => r.session_id === args?.sid).length;
    // Only the study with a code book shows the suggestions.
    case "session_participant_text_allowed":
      return String(args?.sid).startsWith("cf-");
    case "on_session_team":
      return onSessionTeam(args?.sid);
    // The sessions a read would give, so that no session looks hidden and an
    // issue can be opened.
    case "study_session_count":
      return ((DB.test_sessions ?? []) as Row[]).filter((r) => isSeen(r) && r.template_id === args?.tid).length;
    // Anything but one of its five words reads as a check that failed.
    case "screen_invitation":
      return "admitted";
    case "invitation_answer_counts":
      return transitAnswerCounts[args?.p_invitation_id as string] ?? [];
    // Only the study with questionnaires of its own says what is answered.
    case "template_answer_counts":
      return args?.tid === "tpl-confidence" ? confidenceAnswerCounts : null;
    default:
      return null;
  }
}

function query(table: string) {
  // A row the signed-in person would not be given is left out, unless it is
  // asked for by its code: that is how a participant without an account gets in.
  const all = (DB[table] as Row[] | undefined) ?? [];
  let rows: Row[] = all.filter(isSeen);
  let mode: "many" | "single" | "maybe" = "many";
  let head = false;
  let removing = false;
  let counted: string[] = [];

  const api: Record<string, unknown> = {
    select(cols?: string, opts?: { head?: boolean }) {
      if (opts?.head) head = true;
      counted = [...(cols ?? "").matchAll(/(\w+)\(count\)/g)].map((m) => m[1]);
      return proxy;
    },
    eq(col: string, val: unknown) {
      if (col === "join_code" || col === "id") rows = [...rows, ...all.filter((r) => !isSeen(r))];
      rows = rows.filter((r) => r[col] === val);
      return proxy;
    },
    neq(col: string, val: unknown) {
      rows = rows.filter((r) => r[col] !== val);
      return proxy;
    },
    in(col: string, vals: unknown[]) {
      rows = rows.filter((r) => vals.includes(r[col]));
      return proxy;
    },
    // Codes can be put on answers and taken off, until the page is reloaded.
    insert(row: Row) {
      if (table === "answer_codes") {
        const kept = { id: crypto.randomUUID(), created_at: new Date().toISOString(), suggested_by: null, ...row };
        (DB[table] as Row[]).push({ ...kept, seen_by: [user.id] });
      }
      return proxy;
    },
    delete() {
      removing = table === "answer_codes";
      return proxy;
    },
    // Only the codes of a session's answers are read this way.
    or(filter: string) {
      const ids = filter.match(/[\w-]+(?=[,)])/g) ?? [];
      if (table === "answer_codes") rows = rows.filter((r) => ids.includes(r.interview_answer_id as string));
      return proxy;
    },
    is(col: string, val: unknown) {
      rows = rows.filter((r) => (r[col] ?? null) === val);
      return proxy;
    },
    order(col: string, opts?: { ascending?: boolean }) {
      const dir = opts?.ascending === false ? -1 : 1;
      rows.sort((a, b) => {
        const x = a[col] as string | number | null;
        const y = b[col] as string | number | null;
        if (x === y) return 0;
        if (x === null || x === undefined) return 1;
        if (y === null || y === undefined) return -1;
        return (x < y ? -1 : 1) * dir;
      });
      return proxy;
    },
    limit(n: number) {
      rows = rows.slice(0, n);
      return proxy;
    },
    single() {
      mode = "single";
      return proxy;
    },
    maybeSingle() {
      mode = "maybe";
      return proxy;
    },
    then(resolve: (r: Result) => unknown, reject?: (e: unknown) => unknown) {
      if (removing) DB[table] = (DB[table] as Row[]).filter((r) => !rows.includes(r));
      const read = rows.map((r) => withCounts(table, r, counted));
      const data = mode === "many" ? read : (read[0] ?? null);
      const result: Result = { data: head ? null : data, error: null, count: rows.length };
      return Promise.resolve(result).then(resolve, reject);
    },
  };

  // Any method not listed above (insert, update, gte, or, ilike...) is a
  // no-op that keeps the chain going.
  const proxy: unknown = new Proxy(api, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return () => proxy;
    },
  });
  return proxy;
}

const user = userFor(new URLSearchParams(window.location.search).get("as"));
const session = {
  access_token: "demo",
  refresh_token: "demo",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user,
};

const channel = {
  on: () => channel,
  subscribe: (cb?: (status: string) => void) => {
    cb?.("SUBSCRIBED");
    return channel;
  },
  unsubscribe: async () => "ok",
  send: async () => "ok",
  track: async () => "ok",
  presenceState: () => ({}),
};

export const supabase = {
  from: (table: string) => query(table),
  rpc: (name: string, args?: Row) => Promise.resolve({ data: answer(name, args), error: null }),
  channel: () => channel,
  removeChannel: async () => "ok",
  getChannels: () => [],
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    getUser: async () => ({ data: { user }, error: null }),
    onAuthStateChange: (cb: (event: string, s: unknown) => void) => {
      setTimeout(() => cb("SIGNED_IN", session), 0);
      return { data: { subscription: { unsubscribe() {} } } };
    },
    signOut: async () => ({ error: null }),
    updateUser: async () => ({ data: { user }, error: null }),
  },
  storage: {
    from: () => ({
      createSignedUrl: async () => ({ data: { signedUrl: "" }, error: null }),
      createSignedUrls: async () => ({ data: [], error: null }),
      upload: async () => ({ data: null, error: null }),
      remove: async () => ({ data: null, error: null }),
      getPublicUrl: () => ({ data: { publicUrl: "" } }),
    }),
  },
};

export function setParticipantCodes() {}
export function clearParticipantCodes() {}
