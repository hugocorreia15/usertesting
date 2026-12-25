import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

/** What is said before a session is deleted, above all when an instructor reviewed it. */
const { world, remove } = vi.hoisted(() => ({
  world: { review: {} as Record<string, unknown> },
  remove: vi.fn(async (_id: string) => {}),
}));
vi.mock("@/hooks/use-sessions", () => ({
  useDeleteSession: () => ({ mutateAsync: remove, isPending: false }),
}));
vi.mock("@/hooks/use-session-review", () => ({
  useReviewAtStake: () => ({ isFetching: false, isError: false, data: undefined, ...world.review }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { DeleteSessionDialog } from "../delete-session-dialog";

const show = (review: Record<string, unknown>) => {
  world.review = review;
  const onOpenChange = vi.fn();
  render(
    <DeleteSessionDialog
      sessionId="s1"
      open
      onOpenChange={onOpenChange}
      returnFocus={{ current: null }}
    />,
  );
  return onOpenChange;
};
const said = () => screen.getByRole("status").textContent;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("DeleteSessionDialog", () => {
  it("says nothing more when there is no review", () => {
    show({ data: { posts: 0, decision: null } });
    expect(said()).toBe("");
    expect(screen.getByRole("button", { name: "Delete" })).toBeTruthy();
  });

  it("names the instructor's decision and what is lost", () => {
    show({ data: { posts: 3, decision: "redo" } });
    expect(said()).toContain('The instructor decided "Run it again", and the review has 3 posts.');
    expect(said()).toContain("the instructor is not told");
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete session and review" })).toBeTruthy();
  });

  it("tells of a review whose decision the reader may not know", () => {
    show({ data: { posts: 1, decision: null } });
    expect(said()).toContain("The review of this session has one post.");
    expect(said()).not.toContain("decided");
  });

  it("does not delete before it knows", () => {
    show({ isFetching: true });
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Delete" });
    expect(button.disabled).toBe(true);
  });

  it("says so when it could not look, and still lets the session go", async () => {
    const onOpenChange = show({ isError: true });
    expect(said()).toContain("Could not check whether this session has an instructor's review");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("s1"));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});
