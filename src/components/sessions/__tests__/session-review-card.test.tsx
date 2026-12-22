import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type {
  OrganizationMember,
  SessionReflection,
  SessionReviewMessage,
  TaskResultWithRelations,
} from "@/types";

/**
 * The Session review card. The class is invented: Marta teaches it, Bruno ran
 * the session, Carla is on Bruno's team, Diogo teaches with Marta and Eva is a
 * full member on no team.
 */
type Q = { data: unknown; status: string; isError: boolean; isFetched: boolean; error: unknown };

const { world, answered, pending, failed, refetching } = vi.hoisted(() => {
  const answered = (data: unknown): Q => ({
    data, status: "success", isError: false, isFetched: true, error: null,
  });
  const pending: Q = {
    data: undefined, status: "pending", isError: false, isFetched: false, error: null,
  };
  const failed = (message: string): Q => ({
    data: undefined, status: "error", isError: true, isFetched: true, error: { message },
  });
  /** A query that failed and is being read again: pending once more, but fetched. */
  const refetching: Q = { ...pending, isFetched: true };
  return {
    answered, pending, failed, refetching,
    world: {
      user: { id: "u-marta" } as { id: string } | null,
      orgs: pending,
      onTeam: pending,
      reflections: pending,
      thread: pending,
      count: pending,
      isPosting: false,
    },
  };
});

const calls = vi.hoisted(() => ({
  thread: vi.fn(),
  count: vi.fn(),
  mutate: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, hash: _hash, children, ...rest }: { to?: string; hash?: string; children?: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/hooks/use-session-review", () => ({
  // Like the real hooks, one that is not enabled answers nothing.
  useSessionReview: (id: string, enabled: boolean) => {
    calls.thread(id, enabled);
    return enabled ? world.thread : pending;
  },
  useSessionReviewCount: (id: string, enabled: boolean) => {
    calls.count(id, enabled);
    return enabled ? world.count : pending;
  },
  useOnSessionTeam: (_id: string, enabled: boolean) => (enabled ? world.onTeam : pending),
  usePostSessionReview: () => ({ mutate: calls.mutate, isPending: world.isPosting }),
}));
vi.mock("@/hooks/use-reflections", () => ({ useSessionReflections: () => world.reflections }));
vi.mock("@/hooks/use-orgs", () => ({
  useMyOrgs: ({ enabled = true }: { enabled?: boolean } = {}) => (enabled ? world.orgs : pending),
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: world.user }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { SessionReviewCard } from "../session-review-card";

// jsdom lacks what Radix asks of the pointer, sizes and the scroll container.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

const task = (n: number, name: string) =>
  ({ id: `tr${n}`, task_id: `k${n}`, template_tasks: { id: `k${n}`, name } }) as unknown as TaskResultWithRelations;
const tasks = [task(1, "Set the living room to 21 °C"), task(2, "Create a weekday heating schedule")];

const member = (name: string, role: OrganizationMember["role"]): OrganizationMember => ({
  org_id: "o1",
  user_id: `u-${name}`,
  role,
  member_email: `${name}@example.edu`,
  created_at: "2026-09-01T09:00:00Z",
});
const org = {
  id: "o1",
  organization_members: [
    member("marta", "owner"),
    member("diogo", "owner"),
    member("bruno", "student"),
    member("carla", "student"),
    member("eva", "member"),
  ],
};

const reflection = (name: string, submitted = true) =>
  ({
    id: `r-${name}`,
    session_id: "s1",
    user_id: `u-${name}`,
    submitted_at: submitted ? "2026-11-02T11:00:00Z" : null,
  }) as SessionReflection;

const post = (seq: number, over: Partial<SessionReviewMessage> = {}): SessionReviewMessage => ({
  id: `m${seq}`,
  seq,
  session_id: "s1",
  author_id: "u-marta",
  author_role: "instructor",
  body: `Post number ${seq}`,
  decision: null,
  task_id: null,
  timer_seconds: null,
  created_at: "2026-11-03T10:00:00Z",
  ...over,
});
const byTeam = (seq: number, name: string | null, over: Partial<SessionReviewMessage> = {}) =>
  post(seq, { author_id: name && `u-${name}`, author_role: "team", ...over });

const as = (name: string, onTeam: boolean) => {
  world.user = { id: `u-${name}` };
  world.onTeam = answered(onTeam);
};

type Session = { id: string; status: "completed" | "in_progress"; org_id: string | null };
const completed: Session = { id: "s1", status: "completed", org_id: "o1" };
const card = (session: Session = completed) => (
  <TooltipProvider>
    <SessionReviewCard session={session} taskResults={tasks} />
  </TooltipProvider>
);

const textBox = () => screen.queryByRole("textbox", { name: /comment|instructor/i }) as HTMLTextAreaElement | null;
const write = (text: string) => fireEvent.change(textBox()!, { target: { value: text } });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const press = (name: string) => fireEvent.click(button(name));
const about = () => screen.getByRole("combobox", { name: "About" });
const pick = (option: string) => {
  fireEvent.keyDown(about(), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: option }));
};
const time = () => screen.queryByLabelText("Time in the task") as HTMLInputElement | null;
const typeTime = (text: string) => fireEvent.change(time()!, { target: { value: text } });
const posts = () => within(screen.getByRole("list")).getAllByRole("listitem");
/** Runs a callback the card gave with its last post, as the mutation would. */
const settle = (how: "onSuccess" | "onError", arg?: unknown) =>
  act(() => {
    const callbacks = calls.mutate.mock.lastCall![1];
    callbacks[how]?.(arg);
    callbacks.onSettled?.();
  });

const EMPTY =
  "No review yet. Comment on the whole session or on one task, and give a decision when you are ready.";
const LOCKED_POSTS =
  "There is a review thread on this session. Submit your reflection above to read it.";
const TASK_2 = "Task 2: Create a weekday heating schedule";

beforeEach(() => {
  vi.clearAllMocks();
  as("marta", false);
  world.orgs = answered([org]);
  world.reflections = answered([]);
  world.thread = answered([]);
  world.count = answered(0);
  world.isPosting = false;
});
afterEach(cleanup);

describe("the instructor", () => {
  it("starts from an empty thread", () => {
    world.reflections = answered([reflection("bruno"), reflection("carla")]);
    render(card());
    expect(screen.getByRole("heading", { level: 2, name: "Session review" })).toBeTruthy();
    expect(screen.getByText(EMPTY)).toBeTruthy();
    expect(screen.getByText("No decision yet")).toBeTruthy();
    expect(
      screen.getByText(
        "Owners of the organization aside, everyone who can open this session reads this only after submitting their own reflection, so your review cannot shape what they write. Reflections submitted: 2.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Posts stay as written, so leave out the participant's name. To change a decision, give a new one.",
      ),
    ).toBeTruthy();
    for (const name of ["Post comment", "Run it again", "Discuss in class"]) {
      expect(button(name).disabled, name).toBe(true);
    }
    expect(button("Fine as it is").disabled).toBe(false);
    // Said on the page too: a tooltip does not open on a touch screen.
    expect(
      screen.getByText(
        "To run it again, say what to do differently. To discuss it in class, say what you want to discuss.",
      ),
    ).toBeTruthy();

    fireEvent.keyDown(about(), { key: "Enter" });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "The whole session",
      "Task 1: Set the living room to 21 °C",
      TASK_2,
    ]);
  });

  it("comments on a moment in a task, and starts over once it is posted", () => {
    render(card());
    expect(time()).toBeNull();
    write("She looked for the days here.");
    pick(TASK_2);
    typeTime("1:04");
    press("Post comment");
    expect(calls.mutate.mock.lastCall![0]).toEqual({
      sessionId: "s1",
      body: "She looked for the days here.",
      decision: null,
      taskId: "k2",
      timerSeconds: 64,
    });
    settle("onSuccess");
    expect(textBox()!.value).toBe("");
    expect(about().textContent).toBe("The whole session");
    expect(time()).toBeNull();
    expect(toast.success).toHaveBeenCalledWith("Comment posted");
  });

  it("refuses a badly written time", () => {
    render(card());
    write("Here.");
    pick(TASK_2);
    typeTime("1");
    typeTime("1:");
    typeTime("1:5");
    const text = "Write the time as minutes and seconds, like 1:05.";
    // Shown at once, but read out only when the field is left, not at each key.
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.blur(time()!);
    expect(screen.getByRole("alert").textContent).toBe(text);
    typeTime("1:5x");
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    for (const name of ["Post comment", "Fine as it is", "Run it again", "Discuss in class"]) {
      expect(button(name).disabled, name).toBe(true);
    }
  });

  it("refuses a time over a day, in the rules' words", () => {
    render(card());
    pick(TASK_2);
    typeTime("1441:00");
    // The text is empty too, and that must not hide what is wrong with the time.
    expect(screen.getByText("Write a time under 24 hours.")).toBeTruthy();
    expect(button("Fine as it is").disabled).toBe(true);
  });

  it("drops the time with the task it was in", () => {
    render(card());
    write("All of it went well.");
    pick(TASK_2);
    typeTime("1:5");
    pick("The whole session");
    expect(time()).toBeNull();
    press("Post comment");
    expect(calls.mutate.mock.lastCall![0]).toMatchObject({ taskId: null, timerSeconds: null });
    pick(TASK_2);
    expect(time()!.value).toBe("");
  });

  it("gives a decision", () => {
    render(card());
    write("Let her find the days alone.");
    press("Run it again");
    expect(calls.mutate.mock.lastCall![0]).toMatchObject({
      body: "Let her find the days alone.",
      decision: "redo",
      taskId: null,
      timerSeconds: null,
    });
    settle("onSuccess");
    expect(toast.success).toHaveBeenCalledWith("Decision posted");
  });

  it("keeps the text of a failed post", () => {
    render(card());
    write("Let her find the days alone.");
    press("Post comment");
    // The hook says why; see use-session-review.test.tsx.
    settle("onError", { message: "that task is not part of this session" });
    expect(textBox()!.value).toBe("Let her find the days alone.");
  });

  it("cannot post twice, or change the text of a post on its way", () => {
    const { rerender } = render(card());
    write("Once.");
    world.isPosting = true;
    rerender(card());
    expect(button("Post comment").disabled).toBe(true);
    expect(button("Fine as it is").disabled).toBe(true);
    expect(textBox()!.readOnly).toBe(true);
  });

  it("is told when the text is too long", () => {
    render(card());
    write("a".repeat(4000));
    expect(button("Post comment").disabled).toBe(false);
    write("a".repeat(4001));
    expect(screen.getByText("Keep it under 4,000 characters.")).toBeTruthy();
    expect(button("Post comment").disabled).toBe(true);
    expect(button("Fine as it is").disabled).toBe(true);
  });

  it("posts as instructor on a session they ran", () => {
    as("marta", true);
    render(card());
    expect(button("Run it again")).toBeTruthy();
  });
});

describe("the thread", () => {
  it("shows the posts in order, with their authors, moment and decisions", () => {
    as("bruno", true);
    world.reflections = answered([reflection("bruno")]);
    world.thread = answered([
      post(5, { body: "Good now.", decision: "fine" }),
      byTeam(2, "bruno", { body: "Why again?" }),
      post(1, { body: "Too much help.", decision: "redo", task_id: "k2", timer_seconds: 64 }),
      byTeam(4, null, { body: "Done." }),
      byTeam(3, "carla", { body: "I agree." }),
    ]);
    render(card());
    const items = posts();
    expect(items.map((li) => li.querySelector("[data-slot=author]")!.textContent)).toEqual([
      "Your instructor",
      "You",
      "carla",
      "A former member",
      "Your instructor",
    ]);
    expect(items.map((li) => li.querySelector("[data-slot=body]")!.textContent)).toEqual([
      "Too much help.",
      "Why again?",
      "I agree.",
      "Done.",
      "Good now.",
    ]);
    expect(within(items[0]).getByText(`${TASK_2}, at 1:04`)).toBeTruthy();
    expect(within(items[0]).getByText("Decision: Run it again")).toBeTruthy();
    expect(within(items[4]).getByText("Decision: Fine as it is")).toBeTruthy();
    const title = screen.getByRole("heading", { level: 2, name: "Session review" }).parentElement!;
    expect(within(title).getByText("Fine as it is")).toBeTruthy();
    expect(within(title).queryByText("Run it again")).toBeNull();
  });

  it("names a task without a time, and a time whose task is gone", () => {
    world.thread = answered([
      post(1, { task_id: "k2" }),
      post(2, { timer_seconds: 64 }),
    ]);
    render(card());
    expect(within(posts()[0]).getByText(TASK_2)).toBeTruthy();
    expect(within(posts()[1]).getByText("A task no longer in the protocol, at 1:04")).toBeTruthy();
  });

  it("names another owner to an owner, and says when an author has left", () => {
    world.thread = answered([post(1, { author_id: "u-diogo" }), byTeam(2, "filipa"), post(3)]);
    render(card());
    expect(posts().map((li) => li.querySelector("[data-slot=author]")!.textContent)).toEqual([
      "diogo",
      "A former member",
      "You",
    ]);
  });
});

describe("the team", () => {
  it("is told of a review it has not earned yet, and nothing of what it says", () => {
    as("bruno", true);
    // Someone else's reflection, and a draft of their own, open nothing.
    world.reflections = answered([reflection("carla"), reflection("bruno", false)]);
    world.thread = answered([post(1, { body: "Too much help.", decision: "redo" })]);
    world.count = answered(2);
    render(card());
    expect(screen.getByText(LOCKED_POSTS)).toBeTruthy();
    expect(screen.queryByText(/Too much help|Run it again|No decision yet/)).toBeNull();
    expect(textBox()).toBeNull();
    expect(calls.thread).toHaveBeenCalled();
    for (const [, enabled] of calls.thread.mock.calls) expect(enabled).toBe(false);
  });

  it("is told where the review will appear when there is none", () => {
    as("bruno", true);
    render(card());
    expect(
      screen.getByText(
        "Your instructor's review of this session will appear here. You can read it, and ask about the session, once you have submitted your reflection.",
      ),
    ).toBeTruthy();
  });

  it("replies once it has reflected", () => {
    as("bruno", true);
    world.reflections = answered([reflection("bruno")]);
    world.thread = answered([post(1)]);
    render(card());
    expect(posts()).toHaveLength(1);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByText("Decision")).toBeNull();
    expect(screen.queryByRole("button", { name: "Fine as it is" })).toBeNull();
    expect(textBox()!.placeholder).toBe("Reply to your instructor");
    expect(screen.getByText("Posts stay as written, so leave out the participant's name.")).toBeTruthy();
    expect(screen.queryByText(/To change a decision/)).toBeNull();
    write("We will.");
    press("Post reply");
    expect(calls.mutate.mock.lastCall![0]).toEqual({
      sessionId: "s1", body: "We will.", decision: null, taskId: null, timerSeconds: null,
    });
    settle("onSuccess");
    expect(toast.success).toHaveBeenCalledWith("Reply posted");
  });

  it("asks when the instructor has not written", () => {
    as("bruno", true);
    world.reflections = answered([reflection("bruno")]);
    world.thread = answered([byTeam(1, "carla")]);
    render(card());
    expect(textBox()!.placeholder).toBe("Ask your instructor about this session");
    expect(button("Ask your instructor").disabled).toBe(true);
  });

  it("includes an organization member who is on the session's team", () => {
    as("eva", true);
    world.reflections = answered([reflection("eva")]);
    render(card());
    expect(textBox()).toBeTruthy();
  });
});

describe("a reader", () => {
  it("reads after reflecting and never writes", () => {
    as("eva", false);
    world.reflections = answered([reflection("eva")]);
    world.thread = answered([post(1)]);
    render(card());
    expect(posts()).toHaveLength(1);
    expect(textBox()).toBeNull();
  });

  it("is not promised that it can ask", () => {
    as("eva", false);
    render(card());
    expect(
      screen.getByText(
        "Your instructor's review of this session will appear here. You can read it once you have submitted your reflection.",
      ),
    ).toBeTruthy();
  });
});

describe("a session outside any organization", () => {
  const personal: Session = { ...completed, org_id: null };
  beforeEach(() => {
    as("bruno", true);
    world.orgs = pending;
    world.reflections = answered([reflection("bruno")]);
  });

  it("still shows the thread it has, with no composer", () => {
    world.thread = answered([post(1), byTeam(2, "carla"), byTeam(3, null)]);
    render(card(personal));
    // With no list of members, nobody can be said to have left it.
    expect(posts().map((li) => li.querySelector("[data-slot=author]")!.textContent)).toEqual([
      "Your instructor",
      "A member",
      "A member",
    ]);
    expect(textBox()).toBeNull();
  });

  it("shows nothing without posts, reflected or not, read or still being read", () => {
    const { container, rerender } = render(card(personal));
    expect(container.innerHTML).toBe("");
    world.thread = pending;
    rerender(card(personal));
    expect(container.innerHTML).toBe("");
    world.reflections = answered([]);
    rerender(card(personal));
    expect(container.innerHTML).toBe("");
    world.count = pending;
    rerender(card(personal));
    expect(container.innerHTML).toBe("");
  });

  it("says that a review is waiting for a reflection", () => {
    world.reflections = answered([]);
    world.count = answered(1);
    render(card(personal));
    expect(screen.getByText(LOCKED_POSTS)).toBeTruthy();
  });
});

describe("what is not known yet, or cannot be read", () => {
  it("calls nobody a former member of an organization whose list it does not have", () => {
    as("bruno", true);
    world.orgs = answered([]);
    world.reflections = answered([reflection("bruno")]);
    world.thread = answered([byTeam(1, "carla")]);
    render(card());
    expect(screen.getByText("A member")).toBeTruthy();
    expect(screen.queryByText("A former member")).toBeNull();
  });

  it.each([
    ["pending", pending],
    ["failed", failed("timeout")],
  ])("does not make an owner wait for the team: %s", (_, onTeam) => {
    world.onTeam = onTeam;
    render(card());
    expect(textBox()).toBeTruthy();
    expect(button("Fine as it is").disabled).toBe(false);
    expect(screen.queryByText(/Could not load/)).toBeNull();
  });

  it("shows no error from the team call while the role is still being read", () => {
    world.orgs = pending;
    world.onTeam = failed("timeout");
    const { container } = render(card());
    expect(container.innerHTML).toBe("");
  });

  it("shows nothing until the role and the team are known", () => {
    as("bruno", true);
    world.reflections = answered([reflection("bruno")]);
    world.orgs = pending;
    const { container, rerender } = render(card());
    expect(container.innerHTML).toBe("");
    world.orgs = answered([org]);
    world.onTeam = pending;
    rerender(card());
    expect(container.innerHTML).toBe("");
    world.onTeam = answered(true);
    rerender(card());
    expect(textBox()).toBeTruthy();
  });

  it("shows nothing until the reader's reflection is known", () => {
    as("bruno", true);
    world.reflections = pending;
    const { container } = render(card());
    expect(container.innerHTML).toBe("");
  });

  it("shows nothing on a session that is not completed", () => {
    const { container } = render(card({ ...completed, status: "in_progress" }));
    expect(container.innerHTML).toBe("");
  });

  it.each(["orgs", "onTeam", "reflections"] as const)(
    "guesses no composer and no locked text when %s fails",
    (name) => {
      as("bruno", true);
      world.reflections = answered([reflection("bruno")]);
      world[name] = failed("timeout");
      const { rerender } = render(card());
      const check = () => {
        expect(screen.getByText(/^Could not load this review/)).toBeTruthy();
        expect(textBox()).toBeNull();
        expect(screen.queryByText(/Submit your reflection/)).toBeNull();
      };
      check();
      world[name] = refetching;
      rerender(card());
      check();
    },
  );

  it("leaves the number of reflections out for an instructor when they cannot be read", () => {
    world.reflections = failed("timeout");
    render(card());
    expect(screen.getByText(/reads this only after submitting/).textContent).not.toContain(
      "Reflections submitted",
    );
    expect(button("Fine as it is").disabled).toBe(false);
  });

  it("does not call a thread that failed empty, and still lets the instructor write", () => {
    world.thread = failed("no such table");
    const { rerender } = render(card());
    expect(screen.getByText("Could not load this review: no such table")).toBeTruthy();
    expect(screen.queryByText(/No review yet|No decision yet/)).toBeNull();
    write("Half a thought");
    const box = textBox();
    world.thread = refetching;
    rerender(card());
    expect(screen.queryByText(/No review yet/)).toBeNull();
    expect(textBox()).toBe(box);
    expect(box!.value).toBe("Half a thought");
  });

  it("does not call a count that failed zero", () => {
    as("bruno", true);
    world.count = failed("timeout");
    render(card());
    expect(screen.getByText("Could not load this review: timeout")).toBeTruthy();
    expect(screen.queryByText(/will appear here/)).toBeNull();
  });

  it("says so when a thread already shown cannot be read again", () => {
    world.thread = { ...failed("timeout"), data: [post(1)] };
    render(card());
    expect(posts()).toHaveLength(1);
    expect(screen.getByText("Could not load this review: timeout")).toBeTruthy();
  });
});

describe("a half-typed post", () => {
  it("survives the thread and the reflections being read again", () => {
    const { rerender } = render(card());
    write("Half a thought");
    pick(TASK_2);
    typeTime("1:0");
    const box = textBox();
    world.thread = answered([byTeam(1, "carla")]);
    world.reflections = answered([reflection("bruno"), reflection("carla")]);
    rerender(card());
    expect(textBox()).toBe(box);
    expect(box!.value).toBe("Half a thought");
    expect(about().textContent).toBe(TASK_2);
    expect(time()!.value).toBe("1:0");
  });

  it("does not follow the reader to another session", () => {
    const { rerender } = render(card());
    write("Half a thought");
    rerender(card({ ...completed, id: "s2" }));
    expect(textBox()!.value).toBe("");
  });
});
