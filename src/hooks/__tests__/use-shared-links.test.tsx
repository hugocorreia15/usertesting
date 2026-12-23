import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { fakeTables, type FakeTables } from "./helpers/fake-tables";
import { SharedLinksCard } from "@/components/templates/shared-links-card";
import type { TemplateParticipantField } from "@/types/database";
import {
  useDeactivateInvitation,
  useInvitationClaims,
  useTemplateInvitations,
  useUpdateAnswerCap,
} from "../use-invitations";

const h = vi.hoisted(() => ({ db: null as unknown, toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/supabase", () => ({
  get supabase() {
    return (h.db as FakeTables).client;
  },
  setParticipantCodes: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: h.toast }));

let db: FakeTables;
let qc: QueryClient;
let rpc: ReturnType<typeof vi.fn>;

const field = {
  id: "tf1",
  label: "How often do you take the bus?",
  field_type: "select",
  options: ["Every day", "Hardly ever"],
  sort_order: 0,
} as TemplateParticipantField;

const answer = () => ({
  id: "a2",
  invitation_id: "i1",
  field_id: "tf1",
  answer: "Hardly ever",
  cap: 3,
  full_count: 0,
});

const link = (over: Record<string, unknown> = {}) => ({
  id: "i1",
  code: "abcd1234",
  template_id: "t1",
  user_id: "user",
  is_active: true,
  expires_at: null,
  max_responses: 12,
  response_count: 3,
  screened_out_count: 0,
  screening_field_ids: ["tf1"],
  created_at: "2026-12-20T10:00:00Z",
  invitation_accepted_answers: [answer()],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  db = fakeTables();
  h.db = db;
  rpc = vi.fn(async () => ({ data: [{ answer_id: "a2", joined: 3 }], error: null }));
  (db.client as { rpc: unknown }).rpc = rpc;
  db.tables.session_invitations = [link()];
  db.tables.invitation_accepted_answers = [answer()];
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(cleanup);

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={qc}>{children}</QueryClientProvider>
);
const hook = <T,>(use: () => T) => renderHook(use, { wrapper }).result;
const invalidated = () => vi.spyOn(qc, "invalidateQueries");
const BOTH = [[{ queryKey: ["invitations"] }], [{ queryKey: ["invitation-claims"] }]];

describe("the hooks of the shared links", () => {
  it("lists the links the signed-in user made for this study", async () => {
    db.tables.session_invitations = [
      link(),
      link({ id: "i2", template_id: "t2" }),
      link({ id: "i3", user_id: "somebody else" }),
    ];
    const result = hook(() => useTemplateInvitations("t1"));
    await waitFor(() => expect(result.current.data?.map((l) => l.id)).toEqual(["i1"]));
    expect(db.log).toEqual(["select session_invitations"]);
  });

  it("counts by answer with invitation_answer_counts", async () => {
    const result = hook(() => useInvitationClaims("i1"));
    await waitFor(() => expect(result.current.data).toEqual([{ answer_id: "a2", joined: 3 }]));
    expect(rpc).toHaveBeenCalledWith("invitation_answer_counts", { p_invitation_id: "i1" });
  });

  it("changes a limit and refreshes the links and the counts", async () => {
    const spy = invalidated();
    const result = hook(() => useUpdateAnswerCap());
    result.current.mutate({ id: "a2", cap: 5 });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(db.tables.invitation_accepted_answers[0].cap).toBe(5);
    expect(spy.mock.calls).toEqual(BOTH);
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  it("takes a limit that changed no row for a failure, and says so", async () => {
    const spy = invalidated();
    const result = hook(() => useUpdateAnswerCap());
    result.current.mutate({ id: "gone", cap: 5 });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(h.toast.error).toHaveBeenCalledWith("The limit was not saved. Try again.");
    expect(spy.mock.calls).toEqual(BOTH);
  });

  it("closes a link and refreshes the links and the counts", async () => {
    const spy = invalidated();
    const result = hook(() => useDeactivateInvitation());
    result.current.mutate("i1");
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(db.tables.session_invitations[0].is_active).toBe(false);
    expect(spy.mock.calls).toEqual(BOTH);
  });

  it("takes a close that changed no row for a failure, and says so", async () => {
    const spy = invalidated();
    const result = hook(() => useDeactivateInvitation());
    result.current.mutate("gone");
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(h.toast.error).toHaveBeenCalledWith("The link was not closed. Try again.");
    expect(spy.mock.calls).toEqual(BOTH);
  });

  it.each([
    ["close", () => useDeactivateInvitation(), "i1", { is_active: false }],
    [
      "limit",
      () => useUpdateAnswerCap(),
      { id: "a2", cap: 5 },
      { invitation_accepted_answers: [{ ...answer(), cap: 5 }] },
    ],
  ] as const)("keeps a saved %s over a read that began before it", async (_, use, input, saved) => {
    const queryKey = ["invitations", "template", "t1"];
    qc.setQueryData(queryKey, [link()]);
    let arrive = () => {};
    // Nobody is looking at the list, so the refresh does not replace this read.
    const slow = qc
      .fetchQuery({
        queryKey,
        queryFn: () => new Promise((resolve) => (arrive = () => resolve([link()]))),
      })
      .catch(() => {});
    const result = hook(use as () => ReturnType<typeof useDeactivateInvitation>);
    result.current.mutate(input as string);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    arrive();
    await slow;
    expect(qc.getQueryData(queryKey)).toEqual([link(saved)]);
  });

  it("refreshes after a close that failed too: it may have happened", async () => {
    const spy = invalidated();
    db.failWrites.add("session_invitations");
    const result = hook(() => useDeactivateInvitation());
    result.current.mutate("i1");
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(h.toast.error).toHaveBeenCalledWith("The link was not closed. Try again.");
    expect(spy.mock.calls).toEqual(BOTH);
  });
});

describe("the card over the real hooks", () => {
  const show = async () => {
    const view = render(<SharedLinksCard templateId="t1" fields={[field]} />, { wrapper });
    await screen.findByRole("spinbutton");
    return view;
  };
  const box = () => screen.getByRole("spinbutton") as HTMLInputElement;
  const save = (text: string) => {
    box().focus();
    fireEvent.input(box(), { target: { value: text } });
    fireEvent.keyDown(box(), { key: "Enter" });
  };
  const stored = () => db.tables.invitation_accepted_answers[0].cap;
  const confirmClose = () => {
    fireEvent.click(screen.getByRole("button", { name: "Close link" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close link" }));
  };

  it("saves the old limit again when the refresh after a save failed", async () => {
    await show();
    db.failReads.add("session_invitations");
    save("5");
    await screen.findByText("The shared links could not be refreshed, so this may be out of date.");
    expect(stored()).toBe(5);
    await waitFor(() => expect(box().readOnly).toBe(false));
    expect(box().value).toBe("5");
    save("3");
    await waitFor(() => expect(stored()).toBe(3));
    expect(box().value).toBe("3");
  });

  it("says Closed after closing, even when the refresh fails", async () => {
    await show();
    db.failReads.add("session_invitations");
    confirmClose();
    await screen.findByText("Closed");
    await screen.findByText("The shared links could not be refreshed, so this may be out of date.");
    db.failReads.clear();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("says that a refresh of the counts failed over the counts shown", async () => {
    await show();
    await screen.findByRole("cell", { name: "3" });
    rpc.mockResolvedValue({ data: null, error: { message: "no" } });
    save("5");
    await screen.findByText(
      "How many joined with each answer could not be refreshed, so it may be out of date.",
    );
  });

  it.each([
    ["session_invitations", "close", "The link was not closed. Try again."],
    ["invitation_accepted_answers", "limit", "The limit was not saved. Try again."],
  ])("still says that a write to %s failed once the card is gone", async (table, what, message) => {
    const view = await show();
    db.failWrites.add(table);
    if (what === "close") confirmClose();
    else save("5");
    view.unmount();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(message));
    expect(h.toast.error).toHaveBeenCalledTimes(1);
  });

  it("keeps a link open, and says why, when closing it failed", async () => {
    await show();
    db.failWrites.add("session_invitations");
    confirmClose();
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith("The link was not closed. Try again."),
    );
    expect(screen.getByText("Open")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Close link" })).toBeTruthy();
  });
});
