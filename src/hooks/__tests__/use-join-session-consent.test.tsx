import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { SessionInvitation } from "@/types";
import { ConsentTextChangedError } from "@/lib/consent-record";

/**
 * The join form says which consent text it showed and never a time: the
 * database copies the study's text and stamps the time itself (migration 066).
 * A participant who read a text that has changed since is asked to read it
 * again, and nothing of theirs is written before they do.
 */
type Reply = { data: unknown; error: Record<string, unknown> | null };

const calls = vi.hoisted(() => ({
  log: [] as string[],
  inserts: {} as Record<string, Record<string, unknown>>,
  currentText: null as string | null,
  sessionError: null as Record<string, unknown> | null,
}));

vi.mock("@/lib/supabase", () => {
  // A request that can be awaited anywhere along its chain, as a PostgREST
  // builder can.
  const request = (reply: () => Reply) => {
    const chain = {
      eq: (column: string, value: unknown) => {
        calls.log.push(`  where ${column} = ${String(value)}`);
        return chain;
      },
      in: () => chain,
      order: () => chain,
      select: () => chain,
      single: async () => reply(),
      maybeSingle: async () => reply(),
      then: (done: (r: Reply) => unknown, fail?: (e: unknown) => unknown) =>
        Promise.resolve(reply()).then(done, fail),
    };
    return chain;
  };
  return {
    setParticipantCodes: () => {},
    supabase: {
      from: (table: string) => ({
        select: (columns: string) => {
          calls.log.push(`select ${table} (${columns})`);
          return request(() =>
            table === "templates"
              ? { data: { consent_text: calls.currentText }, error: null }
              : { data: [], error: null },
          );
        },
        insert: (values: Record<string, unknown>) => {
          calls.log.push(`insert ${table}`);
          calls.inserts[table] = values;
          return request(() =>
            table === "test_sessions" && calls.sessionError
              ? { data: null, error: calls.sessionError }
              : { data: { id: "session-1", ...values }, error: null },
          );
        },
      }),
      rpc: async (fn: string) => {
        calls.log.push(`rpc ${fn}`);
        return { error: null };
      },
    },
  };
});

import { useJoinSession } from "../use-invitations";

const INVITATION = {
  id: "invitation-1",
  code: "invite01",
  template_id: "template-1",
  user_id: "owner-1",
  evaluator_name: "The ticket app team",
  selected_task_ids: [],
  collected_fields: ["name"],
  task_order_strategy: "fixed",
  is_active: true,
  max_responses: null,
  response_count: 0,
  created_at: "2026-05-03T10:00:00Z",
  expires_at: null,
} satisfies SessionInvitation;

afterEach(() => {
  cleanup();
  calls.log.length = 0;
  calls.inserts = {};
  calls.currentText = null;
  calls.sessionError = null;
});

function join(consent_text_shown: string | null) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useJoinSession(), { wrapper });
  return result.current.mutateAsync({
    invitation: INVITATION,
    participant: { name: "Participant four" },
    consent_text_shown,
  });
}

const inserted = () => calls.log.filter((line) => line.startsWith("insert"));

describe("useJoinSession and the consent text", () => {
  it("sends the text exactly as loaded and never a time", async () => {
    calls.currentText = "Voluntary.\n ";
    await join("Voluntary.\n ");
    const session = calls.inserts.test_sessions;
    expect(session).toMatchObject({ consent_method: "join_form", consent_text: "Voluntary.\n " });
    expect(session).not.toHaveProperty("consent_accepted_at");
    // The study's text is read for this invitation's template, before anything is written.
    expect(calls.log.slice(0, 2)).toEqual([
      "select templates (consent_text)",
      "  where id = template-1",
    ]);
  });

  it("stops before writing anything when the text changed", async () => {
    calls.currentText = "Voluntary. Recorded.";
    await expect(join("Voluntary.")).rejects.toBeInstanceOf(ConsentTextChangedError);
    expect(calls.log).not.toContain("insert participants");
    expect(inserted()).toEqual([]);
  });

  it("asks again when a study gained a consent text", async () => {
    calls.currentText = "Voluntary.";
    await expect(join(null)).rejects.toBeInstanceOf(ConsentTextChangedError);
    expect(inserted()).toEqual([]);
  });

  it("maps the database's refusal to the same error", async () => {
    // The owner edits the text between the check and the insert.
    calls.currentText = "Voluntary.";
    calls.sessionError = {
      code: "P0001",
      message: "consent text changed since it was shown",
      details: "consent_text_changed",
      hint: null,
    };
    await expect(join("Voluntary.")).rejects.toBeInstanceOf(ConsentTextChangedError);
  });

  it("passes any other refusal of the session through as it came", async () => {
    calls.currentText = "Voluntary.";
    const refusal = { code: "42501", message: "permission denied", details: null, hint: null };
    calls.sessionError = refusal;
    await expect(join("Voluntary.")).rejects.toBe(refusal);
  });

  it("sends no consent fields when there was no consent step", async () => {
    calls.currentText = null;
    await join(null);
    const session = calls.inserts.test_sessions;
    expect(session).toBeDefined();
    expect(session).not.toHaveProperty("consent_method");
    expect(session).not.toHaveProperty("consent_text");
    expect(session).not.toHaveProperty("consent_accepted_at");
  });
});
