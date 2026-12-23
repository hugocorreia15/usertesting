import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { TemplateParticipantField } from "@/types/database";
import { SharedLinksCard } from "../shared-links-card";

const hooks = vi.hoisted(() => ({
  links: {} as Record<string, unknown>,
  counts: {} as Record<string, unknown>,
  countsOf: vi.fn(),
  close: vi.fn(),
  setCap: vi.fn(),
  closing: false,
}));

vi.mock("@/hooks/use-invitations", () => ({
  useTemplateInvitations: () => hooks.links,
  useInvitationClaims: (id?: string) => {
    hooks.countsOf(id);
    return hooks.counts;
  },
  useDeactivateInvitation: () => ({ mutate: hooks.close, isPending: hooks.closing }),
  useUpdateAnswerCap: () => ({ mutate: hooks.setCap, isPending: false }),
}));

const field = {
  id: "tf1",
  label: "How often do you take the bus?",
  field_type: "select",
  options: ["Every day", "Hardly ever"],
  sort_order: 0,
} as TemplateParticipantField;

const accepted = (id: string, answer: string, cap: number | null, full = 0) => ({
  id,
  invitation_id: "i1",
  field_id: "tf1",
  answer,
  cap,
  full_count: full,
});

const link = (over: Record<string, unknown> = {}) => ({
  id: "i1",
  code: "abcd1234",
  is_active: true,
  expires_at: null,
  max_responses: 12,
  response_count: 7,
  screened_out_count: 5,
  screening_field_ids: ["tf1"],
  created_at: "2026-12-20T10:00:00Z",
  invitation_accepted_answers: [
    accepted("a2", "Hardly ever", 3, 2),
    accepted("a1", "Every day", null),
  ],
  ...over,
});

const loaded = (data: unknown) => ({ data, isError: false, refetch: vi.fn() });

const show = (links: unknown[], fields = [field]) => {
  hooks.links = loaded(links);
  return render(<SharedLinksCard templateId="t1" fields={fields} />);
};

const cells = (answer: string) =>
  within(screen.getByRole("rowheader", { name: answer }).closest("tr")!).getAllByRole("cell");

const limitBox = (answer: string) => screen.getByRole("spinbutton", { name: `Limit for ${answer}` });

const click = (el: HTMLElement) => {
  // As a pointer or the keyboard would: fireEvent.click alone moves no focus.
  el.focus();
  fireEvent.click(el);
};
const type = (answer: string, text: string) => {
  limitBox(answer).focus();
  fireEvent.input(limitBox(answer), { target: { value: text } });
};
const enter = (answer: string) => fireEvent.keyDown(limitBox(answer), { key: "Enter" });
const leave = (answer: string) => fireEvent.blur(limitBox(answer));
const shown = (answer: string) => (limitBox(answer) as HTMLInputElement).value;

const WHY_NOT_ELIGIBLE =
  "People whose answers you don't accept. Each attempt counts, so one person who tries twice counts twice.";
const GONE_QUESTION =
  "A screening question was deleted from the template, so this link turns everyone away. Close it and create a new one.";
const NO_ANSWERS =
  "This link has no accepted answers, so it turns everyone away. Close it and create a new one.";

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  hooks.closing = false;
  hooks.counts = loaded([
    { answer_id: "a1", joined: 4 },
    { answer_id: "a2", joined: 3 },
  ]);
});

describe("the shared links of a template", () => {
  it("shows who joined, per answer, and who was turned away", () => {
    show([link()]);
    expect(screen.getByText("Shared links")).toBeTruthy();
    expect(screen.getByText("Who has joined through each link, and who was turned away.")).toBeTruthy();
    expect(screen.getByText("7 of 12 joined")).toBeTruthy();
    expect(screen.getByText("Open")).toBeTruthy();
    expect(screen.getByRole("table", { name: field.label })).toBeTruthy();
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Answer", "Joined", "Limit", "Turned away, group full",
    ]);
    // In the order of the question's options, not of the rows.
    expect(screen.getAllByRole("rowheader").map((h) => h.textContent)).toEqual([
      "Every day", "Hardly ever",
    ]);
    const [joined, , turnedAway] = cells("Hardly ever");
    expect(joined.textContent).toBe("3");
    expect((limitBox("Hardly ever") as HTMLInputElement).value).toBe("3");
    expect(turnedAway.textContent).toBe("2");
    expect(screen.getByText("Not eligible: 5")).toBeTruthy();
    // Read without a pointer: a phone has no hover.
    expect(screen.getByText(WHY_NOT_ELIGIBLE)).toBeTruthy();
  });

  // Newest first, as they are read.
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      link({ id: `l${i + 1}`, code: `code${i + 1}`, response_count: i + 1, max_responses: 100 }),
    );
  const headings = () => screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
  const asked = () => [...new Set(hooks.countsOf.mock.calls.map(([id]) => id))];

  it.each([1, 3])("shows %i links with no button to see more", (n) => {
    show(many(n));
    expect(headings()).toHaveLength(n);
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  });

  it("shows the three newest links, and the others on request", () => {
    show(many(22));
    expect(headings()).toEqual(["1 of 100 joined", "2 of 100 joined", "3 of 100 joined"]);
    expect(asked()).toEqual(["l1", "l2", "l3"]);

    const button = screen.getByRole("button", { name: "Show all 22 links" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    click(button);
    expect(headings()).toHaveLength(22);
    expect(asked()).toHaveLength(22);
    expect(button.textContent).toBe("Show fewer links");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(button);

    click(button);
    expect(headings()).toHaveLength(3);
    expect(button.textContent).toBe("Show all 22 links");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

  const reread = (view: ReturnType<typeof show>, links: unknown[], fields = [field]) => {
    hooks.links = loaded(links);
    view.rerender(<SharedLinksCard templateId="t1" fields={fields} />);
  };
  const names = (...n: number[]) => n.map((i) => `${i} of 100 joined`);
  const closed = (l: ReturnType<typeof link>) => ({ ...l, is_active: false });

  it("puts open links before closed ones, each newest first", () => {
    const [a, b, c, d, e] = many(5);
    show([closed(a), closed(b), closed(c), d, { ...e, expires_at: "2020-01-01T00:00:00Z" }]);
    expect(headings()).toEqual(names(4, 1, 2));
    click(screen.getByRole("button", { name: "Show all 5 links" }));
    expect(headings()).toEqual(names(4, 1, 2, 3, 5));
  });

  it.each([
    ["a deleted question", { screening_field_ids: ["gone"] }],
    ["no accepted answers", { invitation_accepted_answers: [] }],
    [
      "an answer no longer offered",
      { invitation_accepted_answers: [accepted("a1", "Every day", null), accepted("a3", "Weekly", null)] },
    ],
  ])("always shows an open link with %s", (_, over) => {
    const links = many(6);
    links[4] = { ...links[4], ...over };
    show(links);
    expect(headings()).toEqual(names(1, 2, 3, 5));
    expect(screen.getByRole("button", { name: "Show all 6 links" })).toBeTruthy();
  });

  it("has no button when the warned link is the only other one", () => {
    const links = many(4);
    links[3] = { ...links[3], invitation_accepted_answers: [] };
    show(links);
    expect(headings()).toHaveLength(4);
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  });

  it("does not single out a closed link that would be warned about", () => {
    const links = many(4);
    links[3] = closed({ ...links[3], invitation_accepted_answers: [] });
    show(links);
    expect(headings()).toEqual(names(1, 2, 3));
  });

  it("leaves a link that is closed where it is until the list is opened or shut", () => {
    const [a, b, c, d] = many(4);
    const view = show([a, b, c, d]);
    const title = screen.getByRole("heading", { name: "1 of 100 joined" });
    title.focus();
    reread(view, [closed(a), b, c, d]);
    expect(headings()).toEqual(names(1, 2, 3));
    expect(document.activeElement).toBe(title);
    click(screen.getByRole("button", { name: "Show all 4 links" }));
    expect(headings()).toEqual(names(2, 3, 4, 1));
    reread(view, [closed(a), closed(b), c, d]);
    expect(headings()).toEqual(names(2, 3, 4, 1));
    click(screen.getByRole("button", { name: "Show fewer links" }));
    expect(headings()).toEqual(names(3, 4, 1));
  });

  it("leaves a warned link in place too when it is closed", () => {
    const links = many(5);
    links[4] = { ...links[4], invitation_accepted_answers: [] };
    const view = show(links);
    const title = screen.getByRole("heading", { name: "5 of 100 joined" });
    title.focus();
    reread(view, [...links.slice(0, 4), closed(links[4])]);
    expect(headings()).toEqual(names(1, 2, 3, 5));
    expect(document.activeElement).toBe(title);
  });

  it("counts only shared links among those to show", () => {
    show([...many(3), link({ id: "p", max_responses: 1, screening_field_ids: [] })]);
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  });

  it("says how many joined a link with no total", () => {
    show([link({ max_responses: null, screening_field_ids: [], invitation_accepted_answers: [] })]);
    expect(screen.getByText("7 joined")).toBeTruthy();
    expect(screen.queryByText(/Not eligible/)).toBeNull();
    expect(screen.queryByText(NO_ANSWERS)).toBeNull();
  });

  it("shows the questions of a link in its order, each with its own answers", () => {
    const phone = { ...field, id: "tf2", label: "Which phone?", options: ["Android", "iPhone"] };
    show(
      [
        link({
          screening_field_ids: ["tf2", "tf1"],
          invitation_accepted_answers: [
            accepted("a1", "Every day", null),
            { ...accepted("b1", "Android", 2), field_id: "tf2" },
          ],
        }),
      ],
      [field, phone],
    );
    const [first, second] = screen.getAllByRole("table");
    expect(first.querySelector("caption")!.textContent).toBe("Which phone?");
    expect(within(first).getAllByRole("rowheader").map((c) => c.textContent)).toEqual(["Android"]);
    expect(within(second).getAllByRole("rowheader").map((c) => c.textContent)).toEqual(["Every day"]);
    expect(screen.queryByText(NO_ANSWERS)).toBeNull();
  });

  it("warns about the one question of a link that accepts nothing", () => {
    const phone = { ...field, id: "tf2", label: "Which phone?", options: ["Android", "iPhone"] };
    show([link({ screening_field_ids: ["tf1", "tf2"] })], [field, phone]);
    expect(screen.getAllByText(NO_ANSWERS)).toHaveLength(1);
    expect(screen.getByText("Which phone?")).toBeTruthy();
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });

  it("says that a link is being closed", () => {
    hooks.closing = true;
    show([link()]);
    const button = screen.getByRole("button", { name: "Closing..." }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("drops what was typed in a limit once the link is closed", () => {
    const { rerender } = show([link()]);
    type("Hardly ever", "0");
    expect(screen.getByText("A limit must be a whole number of 1 or more.")).toBeTruthy();
    hooks.links = loaded([link({ is_active: false })]);
    rerender(<SharedLinksCard templateId="t1" fields={[field]} />);
    expect(screen.queryByText("A limit must be a whole number of 1 or more.")).toBeNull();
    expect(shown("Hardly ever")).toBe("3");
    expect(limitBox("Hardly ever").getAttribute("aria-invalid")).toBeNull();
  });

  it("asks for no counts by answer on a link that does not screen", () => {
    hooks.counts = { data: undefined, isError: true, refetch: vi.fn() };
    show([link({ screening_field_ids: [], invitation_accepted_answers: [] })]);
    expect(hooks.countsOf).toHaveBeenCalledWith(undefined);
    expect(hooks.countsOf).not.toHaveBeenCalledWith("i1");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not let a limit of a closed link be changed", () => {
    show([link({ is_active: false })]);
    expect((limitBox("Hardly ever") as HTMLInputElement).disabled).toBe(true);
  });

  it("warns about an accepted answer the question no longer offers", () => {
    show([link({ invitation_accepted_answers: [accepted("a3", "Weekly", null)] })]);
    expect(
      screen.getByText(
        "“Weekly” is no longer an option of this question, so nobody can be accepted with it.",
      ),
    ).toBeTruthy();
  });

  it("warns about a deleted screening question, whose answers went with it", () => {
    show([link({ invitation_accepted_answers: [] })], []);
    expect(screen.getByText(GONE_QUESTION)).toBeTruthy();
    expect(screen.queryByText(NO_ANSWERS)).toBeNull();
  });

  it("warns about a screened link that accepts nothing", () => {
    show([link({ invitation_accepted_answers: [] })]);
    expect(screen.getByText(NO_ANSWERS)).toBeTruthy();
  });

  it.each([
    ["closed", { is_active: false }],
    ["past its date", { expires_at: "2020-01-01T00:00:00Z" }],
  ])("offers nothing to do with a link that is %s", (_, over) => {
    show([link(over)], []);
    expect(screen.getByText("Closed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close link" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
    expect(screen.queryByText(GONE_QUESTION)).toBeNull();
  });

  it("copies the join address", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    show([link()]);
    click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/join/abcd1234`);
  });

  it("closes a link once confirmed, and keeps the keyboard on that link", async () => {
    show([link()]);
    const open = screen.getByRole("button", { name: "Close link" });
    click(open);
    expect(screen.getByText("Close this link?")).toBeTruthy();
    expect(
      screen.getByText("Nobody new can join with it. Sessions already created are not affected."),
    ).toBeTruthy();
    click(screen.getByRole("button", { name: "Keep open" }));
    expect(hooks.close).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(open));

    click(open);
    click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close link" }));
    expect(hooks.close).toHaveBeenCalledWith("i1");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "7 of 12 joined" })),
    );
  });

  it("refuses a limit of 0 and saves nothing", () => {
    show([link()]);
    type("Hardly ever", "0");
    enter("Hardly ever");
    leave("Hardly ever");
    expect(screen.getByText("A limit must be a whole number of 1 or more.")).toBeTruthy();
    expect(limitBox("Hardly ever").getAttribute("aria-invalid")).toBe("true");
    expect(hooks.setCap).not.toHaveBeenCalled();
  });

  it.each([
    ["5", 5],
    ["", null],
  ])("saves the limit %j on leaving the box, not while typing", (text, cap) => {
    show([link()]);
    type("Hardly ever", text);
    expect(hooks.setCap).not.toHaveBeenCalled();
    leave("Hardly ever");
    expect(hooks.setCap).toHaveBeenCalledTimes(1);
    expect(hooks.setCap).toHaveBeenCalledWith({ id: "a2", cap }, expect.anything());
  });

  it("saves nothing when the limit is left as it was", () => {
    show([link()]);
    type("Hardly ever", "3");
    leave("Hardly ever");
    expect(hooks.setCap).not.toHaveBeenCalled();
  });

  it("goes back to what the server holds after a save that failed", () => {
    hooks.setCap.mockImplementation((_, options) => options.onError(new Error("no")));
    show([link()]);
    type("Hardly ever", "5");
    const box = limitBox("Hardly ever");
    enter("Hardly ever");
    expect(shown("Hardly ever")).toBe("3");
    // A new box, which the keyboard goes to.
    expect(limitBox("Hardly ever")).not.toBe(box);
    expect(document.activeElement).toBe(limitBox("Hardly ever"));
  });

  it("keeps the box and the keyboard after a save, then follows the server", () => {
    hooks.setCap.mockImplementation((_, options) => options.onSuccess());
    const { rerender } = show([link()]);
    const serverHolds = (cap: number) => {
      hooks.links = loaded([
        link({ invitation_accepted_answers: [accepted("a2", "Hardly ever", cap, 2)] }),
      ]);
      rerender(<SharedLinksCard templateId="t1" fields={[field]} />);
    };
    type("Hardly ever", "5");
    const box = limitBox("Hardly ever");
    enter("Hardly ever");
    serverHolds(5);
    expect(limitBox("Hardly ever")).toBe(box);
    expect(document.activeElement).toBe(box);
    // Somebody else's limit, arriving with a later read.
    serverHolds(9);
    expect(shown("Hardly ever")).toBe("9");
  });

  it.each([
    ["none", []],
    ["only personal ones", [link({ max_responses: 1, screening_field_ids: [] })]],
  ])("shows nothing when there are %s", (_, links) => {
    expect(show(links).container.innerHTML).toBe("");
  });

  it("says that the links could not be loaded, and tries again", async () => {
    const refetch = vi.fn();
    hooks.links = { data: undefined, isError: true, refetch };
    render(<SharedLinksCard templateId="t1" fields={[field]} />);
    expect(screen.getByText("The shared links could not be loaded.")).toBeTruthy();
    click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalled();
  });

  it("never passes off counts that did not load as zeros", async () => {
    const refetch = vi.fn();
    hooks.counts = { data: undefined, isError: true, refetch };
    show([link()]);
    expect(screen.getByText("How many joined with each answer could not be loaded.")).toBeTruthy();
    expect(cells("Hardly ever")[0].textContent).toBe("…");
    click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalled();
  });
});
