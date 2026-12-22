import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { SessionReviewMessage } from "@/types";

/**
 * Posting from the Session review card, with the real hooks over a fake
 * database: posts are permanent, so what matters is what happens between the
 * answer to a post and the thread being read again.
 */
type Reply = { data: unknown; error: { message: string } | null };

const db = vi.hoisted(() => ({
  thread: [] as unknown[],
  posts: [] as Record<string, unknown>[],
  reads: 0,
  /** Set to hold, or to fail, the next reads of the thread. */
  onRead: null as null | (() => Promise<{ data: unknown; error: { message: string } | null }>),
  onPost: null as null | (() => Promise<{ data: unknown; error: { message: string } | null }>),
}));

vi.mock("@/lib/supabase", () => {
  const read = async (table: string): Promise<Reply> => {
    if (table === "organizations") {
      return {
        data: [{ id: "o1", organization_members: [{ user_id: "u-marta", role: "owner", member_email: "marta@example.edu" }] }],
        error: null,
      };
    }
    if (table !== "session_review_messages") return { data: [], error: null };
    db.reads++;
    return db.onRead ? db.onRead() : { data: [...db.thread], error: null };
  };
  return {
    supabase: {
      from: (table: string) => {
        const chain: Record<string, unknown> = {
          then: (ok: (r: Reply) => unknown, no: (e: unknown) => unknown) => read(table).then(ok, no),
        };
        for (const method of ["select", "eq", "order"]) chain[method] = () => chain;
        return chain;
      },
      rpc: async (name: string, args: Record<string, unknown>): Promise<Reply> => {
        if (name === "on_session_team") return { data: false, error: null };
        if (name !== "post_session_review") return { data: 0, error: null };
        db.posts.push(args);
        if (db.onPost) return db.onPost();
        store(args);
        return { data: `m${db.thread.length}`, error: null };
      },
    },
  };
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, hash: _hash, children, ...rest }: { to?: string; hash?: string; children?: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u-marta" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { SessionReviewCard } from "../session-review-card";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

function store(args: Record<string, unknown>) {
  const seq = db.thread.length + 1;
  db.thread.push({
    id: `m${seq}`,
    seq,
    session_id: "s1",
    author_id: "u-marta",
    author_role: "instructor",
    body: args.body_in as string,
    decision: args.decision_in as SessionReviewMessage["decision"],
    task_id: null,
    timer_seconds: null,
    created_at: "2026-11-03T10:00:00Z",
  } satisfies SessionReviewMessage);
}

/** A reply that comes when the test says so. */
function held() {
  let release!: (r: Reply) => void;
  const reply = new Promise<Reply>((resolve) => (release = resolve));
  return { reply: () => reply, release: (r: Reply) => act(async () => release(r)) };
}

let client: QueryClient;
const open = async () => {
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <button type="button">Elsewhere</button>
        <SessionReviewCard session={{ id: "s1", status: "completed", org_id: "o1" }} taskResults={[]} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("No decision yet");
};
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const box = () => screen.getByLabelText("Your comment") as HTMLTextAreaElement;
/** Presses a button as the keyboard does: it has the focus first. */
const press = (name: string) => {
  button(name).focus();
  fireEvent.click(button(name));
};

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  Object.assign(db, { thread: [], posts: [], reads: 0, onRead: null, onPost: null });
});
afterEach(() => {
  cleanup();
  client.clear();
});

describe("a post is stored once", () => {
  it("cannot be given again before the thread shows it", async () => {
    await open();
    const reread = held();
    db.onRead = reread.reply;
    press("Fine as it is");
    await waitFor(() => expect(db.reads).toBe(2));
    // Stored, and the page still says there is no decision.
    expect(screen.getByText("No decision yet")).toBeTruthy();
    expect(button("Fine as it is").disabled).toBe(true);
    fireEvent.click(button("Fine as it is"));

    await reread.release({ data: [...db.thread], error: null });
    await waitFor(() => expect(button("Fine as it is").disabled).toBe(false));
    expect(screen.getByText("Decision: Fine as it is")).toBeTruthy();
    expect(db.posts).toHaveLength(1);
  });

  it("goes once for two clicks in the same tick, and the next one goes too", async () => {
    await open();
    act(() => {
      fireEvent.click(button("Fine as it is"));
      fireEvent.click(button("Fine as it is"));
    });
    await screen.findByText("Decision: Fine as it is");
    await waitFor(() => expect(button("Fine as it is").disabled).toBe(false));
    expect(db.posts).toHaveLength(1);
    press("Fine as it is");
    await waitFor(() => expect(db.posts).toHaveLength(2));
  });

  it("is not stuck when the thread cannot be read again", async () => {
    await open();
    db.onRead = async () => ({ data: null, error: { message: "timeout" } });
    press("Fine as it is");
    expect((await screen.findByRole("alert")).textContent).toBe("Could not load this review: timeout");
    await waitFor(() => expect(button("Fine as it is").disabled).toBe(false));
    expect(toast.success).toHaveBeenCalledWith("Decision posted");
  });

  it("shows a post whose answer was lost, and keeps the text", async () => {
    await open();
    fireEvent.change(box(), { target: { value: "Let her find it." } });
    db.onPost = async () => {
      store(db.posts[0]);
      return { data: null, error: { message: "Failed to fetch" } };
    };
    press("Post comment");
    expect((await screen.findByRole("listitem")).textContent).toContain("Let her find it.");
    expect(toast.error).toHaveBeenCalledWith("Failed to fetch");
    expect(box().value).toBe("Let her find it.");
  });

  it("says that it failed before the thread has been read again", async () => {
    await open();
    db.onRead = held().reply;
    db.onPost = async () => ({ data: null, error: { message: "Failed to fetch" } });
    press("Fine as it is");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Failed to fetch"));
    expect(button("Fine as it is").disabled).toBe(true);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});

describe("the keyboard after a post", () => {
  it("goes back to the text box when a decision is posted", async () => {
    await open();
    press("Fine as it is");
    await screen.findByText("Decision: Fine as it is");
    await waitFor(() => expect(document.activeElement).toBe(box()));
  });

  it("goes back to the text box when a comment is posted, and when it fails", async () => {
    await open();
    fireEvent.change(box(), { target: { value: "Let her find it." } });
    db.onPost = async () => ({ data: null, error: { message: "timeout" } });
    press("Post comment");
    await waitFor(() => expect(button("Post comment").disabled).toBe(false));
    expect(toast.error).toHaveBeenCalled();
    expect(document.activeElement).toBe(box());

    db.onPost = null;
    press("Post comment");
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(document.activeElement).toBe(box());
  });

  it("is left alone when the person has gone elsewhere", async () => {
    await open();
    const answer = held();
    db.onPost = answer.reply;
    press("Fine as it is");
    await waitFor(() => expect(db.posts).toHaveLength(1));
    button("Elsewhere").focus();
    await answer.release({ data: "m1", error: null });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(document.activeElement).toBe(button("Elsewhere"));
  });
});
