import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/** Deleting a participant: what is said before, and what goes. */
const db = vi.hoisted(() => ({
  sessions: [] as { id: string }[],
  error: null as { message: string } | null,
  log: [] as string[],
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/use-sessions", () => ({
  deleteSessionMedia: async (id: string) => void db.log.push(`media ${id}`),
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => {
      let deleting = false;
      const chain: Record<string, unknown> = {
        delete: () => ((deleting = true), chain),
        then: (resolve: (r: unknown) => unknown) => {
          if (deleting) db.log.push(`delete ${table}`);
          return Promise.resolve(
            deleting ? { error: null } : { data: db.error ? null : db.sessions, error: db.error },
          ).then(resolve);
        },
      };
      for (const m of ["select", "eq", "order", "range"]) chain[m] = () => chain;
      return chain;
    },
  },
}));

import { useDeleteParticipant } from "@/hooks/use-participants";
import { DeleteParticipantDialog } from "../delete-participant-dialog";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const show = () =>
  render(
    <DeleteParticipantDialog participant={{ id: "p1", name: "Rita" }} open onOpenChange={() => {}} />,
    { wrapper },
  );

afterEach(() => {
  cleanup();
  Object.assign(db, { sessions: [], error: null, log: [] });
});

describe("deleting a participant", () => {
  it("says how many sessions go along, and only then lets it happen", async () => {
    db.sessions = [{ id: "s1" }, { id: "s2" }];
    show();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Delete" }).disabled).toBe(true);
    await screen.findByText("This participant has 2 sessions");
    fireEvent.click(screen.getByRole("button", { name: "Delete participant and 2 sessions" }));
    await waitFor(() => expect(db.log).toEqual(["media s1", "media s2", "delete participants"]));
  });

  it("says nothing more of a participant with no session", async () => {
    show();
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(""));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Delete" }).disabled).toBe(false);
  });

  it("says so when it could not look", async () => {
    db.error = { message: "offline" };
    show();
    await screen.findByText(/Could not check whether this participant has sessions/);
  });

  it("deletes nothing when the sessions cannot be read, as their recordings would stay", async () => {
    db.error = { message: "offline" };
    const { result } = renderHook(() => useDeleteParticipant(), { wrapper });
    await expect(result.current.mutateAsync("p1")).rejects.toBeTruthy();
    expect(db.log).toEqual([]);
  });
});
