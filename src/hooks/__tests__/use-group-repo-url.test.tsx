import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/** A student assigned to a study need not be in its group, and then no row comes back. */
const server = vi.hoisted(() => ({
  row: null as { repo_url: string | null } | null,
  error: null as { message: string } | null,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: server.row, error: server.error }) }),
      }),
    }),
  },
}));

import { useGroupRepoUrl } from "../use-orgs";

afterEach(() => {
  cleanup();
  Object.assign(server, { row: null, error: null });
});

function read() {
  const qc = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(() => useGroupRepoUrl("g1"), { wrapper }).result;
}

describe("useGroupRepoUrl", () => {
  it("gives the group's repository", async () => {
    server.row = { repo_url: "https://github.com/acme/ticket-app" };
    const result = read();
    await waitFor(() => expect(result.current.data).toBe("https://github.com/acme/ticket-app"));
  });

  it("gives null, not an error, when the reader is given no row", async () => {
    const result = read();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it("hands a database error to the caller", async () => {
    server.error = { message: "nope" };
    const result = read();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toEqual({ message: "nope" });
  });
});
