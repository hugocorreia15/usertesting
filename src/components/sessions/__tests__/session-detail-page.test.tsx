import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type {
  ObserverNote,
  RaterScore,
  SessionReflection,
  TaskResultWithRelations,
  TestSessionWithRelations,
} from "@/types";
import type { ModerationEvent, ModerationKind } from "@/lib/moderation";
import { answersTo, confidence, earlierConfidence } from "./own-questionnaire";

/**
 * The session page: what it shows, and where. Every hook it reads answers from
 * `world`, so a test changes only the part of the session it is about. The study
 * is invented: a thermostat app, run by Bruno Costa with Rita Fernandes.
 */
const { world, q, waited, mutation } = vi.hoisted(() => {
  const world = {
    session: null as unknown as TestSessionWithRelations,
    user: { id: "u-bruno" } as { id: string } | null,
    notes: [] as ObserverNote[] | undefined,
    scores: [] as RaterScore[] | undefined,
    reflections: [] as SessionReflection[] | undefined,
    moderation: [] as ModerationEvent[] | undefined,
    autoEvents: [] as unknown[] | undefined,
    codes: [] as unknown[] | undefined,
    answerCodes: [] as unknown[] | undefined,
    search: {} as Record<string, unknown>,
    /** Queries the page waits for that cannot be read. */
    failing: [] as Waited[],
    /** Queries that failed once and are being fetched again (focus, reconnect, an invalidate). */
    refetching: [] as Waited[],
    /** The signed-in user is not known yet, as on a reload before the session is read. */
    authLoading: false,
    orgs: [] as unknown[],
  };
  type Waited = "notes" | "scores" | "reflections" | "moderation";
  /** A query as the page reads it: pending until it has data. */
  const q = <T,>(data: T | undefined) => ({
    data,
    status: data === undefined ? "pending" : "success",
  });
  /**
   * One of the four queries the page waits for. Like the real hooks
   * (`enabled: !!sessionId`), it stays pending without a session id, and has
   * never been fetched. A failing one is answered with an error and no data. One
   * that failed and is fetched again is pending once more, as query-core makes
   * any query without data while it fetches, but it has been fetched.
   */
  const waited = (name: Waited, sessionId: string | undefined) =>
    !sessionId
      ? q(undefined)
      : world.refetching.includes(name)
        ? { data: undefined, status: "pending", isFetched: true }
        : world.failing.includes(name)
          ? { data: undefined, status: "error", isFetched: true }
          : q(world[name]);
  const mutation = () => ({ mutate: () => {}, mutateAsync: async () => {}, isPending: false });
  return { world, q, waited, mutation };
});

vi.mock("@tanstack/react-router", () => ({
  // The address is read through the route's validateSearch, as the router does.
  createFileRoute:
    () => (options: { validateSearch?: (search: Record<string, unknown>) => unknown }) => ({
      options,
      useParams: () => ({ sessionId: world.session?.id ?? "s1" }),
      useSearch: () => options.validateSearch?.(world.search) ?? world.search,
    }),
  Link: ({
    to,
    params: _params,
    hash: _hash,
    search: _search,
    children,
    ...rest
  }: {
    to?: string;
    params?: unknown;
    hash?: string;
    search?: unknown;
    children?: ReactNode;
  }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({
    title,
    description,
    actions,
    children,
  }: {
    title: string;
    description?: ReactNode;
    actions?: ReactNode;
    children: ReactNode;
  }) => (
    <main>
      <h1>{title}</h1>
      <div data-testid="description">{description}</div>
      <div data-testid="actions">{actions}</div>
      {children}
    </main>
  ),
}));
vi.mock("@/hooks/use-sessions", () => ({
  useOpenSession: () => ({ data: world.session, isLoading: false }),
  // The co-rate page reads the session this way.
  useSession: () => ({ data: world.session, isLoading: false }),
  useDeleteSession: mutation,
  useAnonymizeSession: mutation,
  useRecordConsent: mutation,
}));
vi.mock("@/hooks/use-codes", () => ({
  useTemplateCodes: () => q(world.codes),
  useSessionAnswerCodes: () => q(world.answerCodes),
  useTagAnswer: mutation,
  useUntagAnswer: mutation,
}));
// What decides whether codes can be suggested is tested in suggest-codes.test.tsx.
vi.mock("@/hooks/use-code-suggestions", async (original) => ({
  ...(await original<typeof import("@/hooks/use-code-suggestions")>()),
  useSuggestionGate: () => ({ loading: false, blocked: "no-codes" }),
}));
vi.mock("@/hooks/use-observer-notes", () => ({
  useObserverNotes: (id?: string) => waited("notes", id),
}));
vi.mock("@/hooks/use-rater-scores", () => ({
  useRaterScores: (id?: string) => waited("scores", id),
  useUpsertRaterScore: mutation,
}));
vi.mock("@/hooks/use-moderation-events", () => ({
  useSessionModerationEvents: (id?: string) => waited("moderation", id),
}));
vi.mock("@/hooks/use-reflections", () => ({
  useSessionReflections: (id?: string) => waited("reflections", id),
  useSaveReflection: mutation,
  useSubmitReflection: mutation,
}));
vi.mock("@/hooks/use-auto-events", () => ({
  useAutoEvents: () => q(world.autoEvents),
}));
// By default nobody is on the team and no session has a post.
vi.mock("@/hooks/use-session-review", () => ({
  useSessionReview: (_id: string, enabled: boolean) => q(enabled ? [] : undefined),
  useSessionReviewCount: (_id: string, enabled: boolean) => q(enabled ? 0 : undefined),
  useReviewAtStake: () => ({ data: { posts: 0, decision: null }, isFetching: false, isError: false }),
  useOnSessionTeam: () => q(false),
  usePostSessionReview: mutation,
}));
vi.mock("@/hooks/use-orgs", () => ({ useMyOrgs: () => q(world.orgs) }));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: world.authLoading ? null : world.user, isLoading: world.authLoading }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { Route } from "@/routes/sessions/$sessionId/index";
import { Route as CoRateRoute } from "@/routes/sessions/$sessionId/corate";

const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
const CoRatePage = (CoRateRoute as unknown as { options: { component: ComponentType } }).options.component;

const AT = "2026-03-12T10:00:00.000Z";

function result(
  n: number,
  name: string,
  over: Partial<TaskResultWithRelations> & { practice?: boolean } = {},
) {
  const { practice = false, ...rest } = over;
  return {
    id: `tr-${n}`,
    session_id: "s1",
    task_id: `task-${n}`,
    completion_status: "success",
    time_seconds: 30,
    action_count: 4,
    error_count: 0,
    hesitation_count: 0,
    seq_rating: 6,
    sort_order: n,
    notes: null,
    created_at: AT,
    template_tasks: {
      id: `task-${n}`,
      template_id: "t-thermo",
      group_id: null,
      sort_order: n,
      name,
      description: null,
      optimal_time_seconds: 30,
      optimal_actions: 4,
      is_practice: practice,
      created_at: AT,
      from_problem_id: null,
      task_questions: [],
    },
    error_logs: [],
    hesitation_logs: [],
    task_question_answers: [],
    ...rest,
  };
}

/** A completed session of an invented thermostat study. */
function makeSession(): TestSessionWithRelations {
  return {
    id: "s1",
    template_id: "t-thermo",
    participant_id: "p-rita",
    evaluator_name: "Bruno Costa",
    status: "completed",
    started_at: AT,
    completed_at: "2026-03-12T10:24:00.000Z",
    notes: null,
    user_id: "u-bruno",
    org_id: null,
    join_code: null,
    current_task_index: 3,
    task_order_strategy: "fixed",
    is_pilot: false,
    consent_accepted_at: "2026-03-12T09:58:00.000Z",
    consent_method: "join_form",
    consent_text: "This study tests a thermostat app. You can stop at any time.",
    consent_text_kept: true,
    created_at: AT,
    templates: {
      id: "t-thermo",
      name: "Thermostat app",
      instruments: ["sus"],
      consent_text: "This study tests a thermostat app. You can stop at any time.",
    },
    participants: { id: "p-rita", name: "Rita Fernandes", is_anonymous: false },
    task_results: [
      result(0, "Open the app", { practice: true, action_count: 3, error_count: 2, time_seconds: 20 }),
      result(1, "Set the living room to 21 °C", { action_count: 4, time_seconds: 25, seq_rating: 7 }),
      result(2, "Create a weekday heating schedule", {
        completion_status: "failure",
        time_seconds: 95,
        action_count: 12,
        error_count: 3,
        hesitation_count: 2,
        seq_rating: 2,
        hesitation_logs: [
          { id: "h1", task_result_id: "tr-2", timestamp_seconds: 12, note: "Scrolled the schedule", created_at: AT },
        ],
        error_logs: [
          {
            id: "e1",
            task_result_id: "tr-2",
            error_type_id: "et-1",
            timestamp_seconds: 40,
            description: null,
            created_at: AT,
            template_error_types: { code: "E1", label: "Wrong control" },
          },
          {
            id: "e2",
            task_result_id: "tr-2",
            error_type_id: null,
            timestamp_seconds: null,
            description: null,
            created_at: AT,
            template_error_types: null,
          },
        ],
      }),
      result(3, "Turn on away mode", {
        completion_status: "partial",
        time_seconds: 48,
        action_count: 6,
        error_count: 1,
        seq_rating: 4,
      }),
    ],
    interview_answers: [],
    sus_answers: [4, 2, 4, 2, 3, 3, 4, 2, 3, 3].map((score, i) => ({
      id: `sus-${i + 1}`,
      session_id: "s1",
      question_number: i + 1,
      score,
      created_at: AT,
    })),
    instrument_answers: [],
  } as unknown as TestSessionWithRelations;
}

const carlaNote: ObserverNote = {
  id: "n1",
  session_id: "s1",
  author_id: "u-carla",
  author_email: "carla@example.edu",
  note: "Asked whether 21 was already the default",
  task_index: 1,
  created_at: "2026-03-12T10:05:00.000Z",
};

const carlaScore = (task: number, over: Partial<RaterScore>): RaterScore => ({
  id: `rs-${task}`,
  session_id: "s1",
  task_id: `task-${task}`,
  rater_id: "u-carla",
  rater_email: "carla@example.edu",
  completion_status: "success",
  action_count: 4,
  error_count: 0,
  hesitation_count: 0,
  seq_rating: 7,
  created_at: AT,
  updated_at: AT,
  ...over,
});

const page = () => (
  <TooltipProvider>
    <Page />
  </TooltipProvider>
);
const renderPage = () => render(page());

/** A reflection on this session, submitted unless `over` says otherwise. */
const reflectionBy = (user_id: string, over: Partial<SessionReflection> = {}): SessionReflection => ({
  id: `r-${user_id}`,
  session_id: "s1",
  user_id,
  surprised: answerOf(user_id),
  protocol_change: "Name the days in the schedule task, so nobody has to ask.",
  may_have_led: "I pointed at the screen once, on the away mode task.",
  submitted_at: "2026-03-12T11:00:00.000Z",
  created_at: "2026-03-12T10:30:00.000Z",
  updated_at: "2026-03-12T10:40:00.000Z",
  ...over,
});
/** The first answer of someone's reflection, so a test can tell whose is shown. */
const answerOf = (user_id: string) => `${user_id} did not expect the schedule to hide its days.`;

/** True when `a` comes before `b` in the page. */
const before = (a: Node, b: Node) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

// Radix tabs switch on mouse down, not on a bare click.
const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }));
const openPanel = () => within(screen.getByRole("tabpanel"));
const tabNames = () => screen.getAllByRole("tab").map((t) => t.textContent);
/** The six NASA-TLX answers, 10 to 60 in steps of 10: a workload of 35. */
const tlxAnswers = [10, 20, 30, 40, 50, 60].map((score, i) => ({
  id: `tlx-${i + 1}`,
  session_id: "s1",
  instrument: "nasa_tlx",
  item_number: i + 1,
  score,
  created_at: AT,
}));

const howItWasRun = () => screen.getByRole("region", { name: "How the session was run" });
/** A line of How the session was run: the button that opens it, named by its label. */
const part = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label}`) });

beforeAll(() => {
  // jsdom has no ResizeObserver; tooltips and charts measure with one.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  Object.assign(world, {
    session: makeSession(),
    user: { id: "u-bruno" },
    notes: [carlaNote],
    scores: [
      carlaScore(1, {}),
      carlaScore(2, { completion_status: "failure", action_count: 11, error_count: 3, hesitation_count: 1, seq_rating: 2 }),
    ],
    reflections: [],
    moderation: [],
    autoEvents: [],
    codes: [],
    answerCodes: [],
    search: {},
    failing: [],
    refetching: [],
    authLoading: false,
    orgs: [],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the session page", () => {
  it("names the template, the participant and the evaluator", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Thermostat app");
    const description = screen.getByTestId("description").textContent;
    expect(description).toContain("Rita Fernandes");
    expect(description).toContain("Bruno Costa");
  });

  it("shows one table row per task and badges the practice task", () => {
    renderPage();
    const body = screen.getByRole("table").querySelector("tbody")!;
    expect(within(body).getAllByRole("row")).toHaveLength(4);
    expect(screen.getAllByText("practice")).toHaveLength(1);
  });

  it("opens the reflection form for the person who ran it", () => {
    renderPage();
    expect(screen.getByLabelText("What happened that you did not expect?")).toBeTruthy();
  });

  it("has five tabs in this order", () => {
    renderPage();
    expect(tabNames()).toEqual([
      "Tasks",
      "Errors and hesitations",
      "Answers",
      "Questionnaires",
      "Charts",
    ]);
    expect(screen.getByRole("tab", { name: "Tasks" }).getAttribute("aria-selected")).toBe("true");
  });

  it("leaves the Tasks tab with the table alone", () => {
    renderPage();
    const panel = openPanel();
    expect(panel.getByRole("table")).toBeTruthy();
    expect(panel.queryByText("Event Timeline")).toBeNull();
    expect(panel.queryByText("Task Completion Status")).toBeNull();
    expect(panel.queryByText("Errors & Hesitations per Task")).toBeNull();
    expect(panel.queryByText("Task Performance Radar")).toBeNull();
    expect(panel.queryByRole("img", { name: /^Task timeline/ })).toBeNull();
  });

  it("draws the charts on their own tab, without a second chart of errors", () => {
    renderPage();
    openTab("Charts");
    const panel = openPanel();
    expect(panel.getByText("Task Completion Status")).toBeTruthy();
    expect(panel.getByText("Errors & Hesitations per Task")).toBeTruthy();
    expect(panel.getByText("Task Performance Radar")).toBeTruthy();
    expect(panel.queryByText("Errors by Task")).toBeNull();
  });

  const selectedTab = () => screen.getByRole("tab", { selected: true }).textContent;

  it.each([
    ["Charts", () => (world.session.task_results = world.session.task_results.slice(0, 1))],
    [
      "Questionnaires",
      () => {
        world.session.templates.instruments = [];
        world.session.sus_answers = [];
      },
    ],
  ])("goes back to Tasks when the selected %s tab disappears", (name, takeAway) => {
    const { rerender } = render(page());
    openTab(name);
    expect(selectedTab()).toBe(name);

    takeAway();
    rerender(page());
    expect(screen.queryByRole("tab", { name })).toBeNull();
    expect(selectedTab()).toBe("Tasks");
    expect(openPanel().getByRole("table")).toBeTruthy();
  });

  it("has no Charts tab when only practice tasks were run", () => {
    world.session.task_results = world.session.task_results.slice(0, 1);
    renderPage();
    expect(screen.queryByRole("tab", { name: "Charts" })).toBeNull();
  });

  it("shows the SUS score on its tab", () => {
    renderPage();
    openTab("Questionnaires");
    expect(openPanel().getByText("65.0")).toBeTruthy();
  });

  it("shows NASA-TLX for a study that gives it without SUS", () => {
    world.session.templates.instruments = ["nasa_tlx"];
    world.session.sus_answers = [];
    world.session.instrument_answers = tlxAnswers as TestSessionWithRelations["instrument_answers"];
    renderPage();
    openTab("Questionnaires");
    const panel = openPanel();
    expect(panel.getByText("NASA-TLX (Raw)")).toBeTruthy();
    expect(panel.getByText("35.0")).toBeTruthy();
    expect(panel.queryByText("No SUS questionnaire completed.")).toBeNull();
    expect(panel.queryByText("No questionnaire answered yet.")).toBeNull();
  });

  it("says when a study's questionnaire has no answers yet", () => {
    world.session.templates.instruments = ["ueq_s"];
    world.session.sus_answers = [];
    renderPage();
    openTab("Questionnaires");
    const panel = openPanel();
    expect(panel.getByText("No questionnaire answered yet.")).toBeTruthy();
    expect(panel.queryByText("No SUS questionnaire completed.")).toBeNull();
  });

  it("shows an own questionnaire between NASA-TLX and SUS", () => {
    world.session.templates.custom_instruments = [confidence, earlierConfidence];
    world.session.instrument_answers = [
      ...answersTo(confidence, [5, 1, 4, 2]),
      ...(tlxAnswers as TestSessionWithRelations["instrument_answers"]),
    ];
    renderPage();
    openTab("Questionnaires");
    const text = screen.getByRole("tabpanel").textContent!;
    const places = ["NASA-TLX (Raw)", "Confidence with the ticket app", "4.50", "SUS Score"].map((t) => text.indexOf(t));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    // One result for what was answered, none for the version that was not.
    expect(openPanel().getAllByText("Written for this study")).toHaveLength(1);
  });

  it("shows the earlier version a session answered, in the words it was asked in", () => {
    world.session.templates.custom_instruments = [confidence, earlierConfidence];
    world.session.instrument_answers = answersTo(earlierConfidence, [4, 2, 4, 3]);
    renderPage();
    openTab("Questionnaires");
    expect(openPanel().getByText("Earlier version")).toBeTruthy();
    expect(openPanel().getByText("Finding the ticket was slow.")).toBeTruthy();
  });

  it("lists the answers when no definition of the questionnaire can be read", () => {
    world.session.templates.instruments = [];
    world.session.sus_answers = [];
    world.session.instrument_answers = answersTo(confidence, [5, 1, 4, 2]);
    renderPage();
    openTab("Questionnaires");
    expect(openPanel().getByText(/wording could not be read/)).toBeTruthy();
    expect(openPanel().getAllByRole("listitem")).toHaveLength(4);
  });

  it("says when an own questionnaire has no answers yet", () => {
    world.session.templates.instruments = [];
    world.session.templates.custom_instruments = [confidence];
    world.session.sus_answers = [];
    renderPage();
    openTab("Questionnaires");
    expect(openPanel().getByText("No questionnaire answered yet.")).toBeTruthy();
    expect(openPanel().queryByText("Written for this study")).toBeNull();
  });

  it("opens a session whose template has no such field", () => {
    expect("custom_instruments" in world.session.templates).toBe(false);
    renderPage();
    openTab("Questionnaires");
    expect(openPanel().getByText("65.0")).toBeTruthy();
    expect(openPanel().queryByText("Written for this study")).toBeNull();
  });

  it("hides Questionnaires when the study gives none and nothing was answered", () => {
    world.session.templates.instruments = [];
    world.session.sus_answers = [];
    renderPage();
    expect(tabNames()).toEqual(["Tasks", "Errors and hesitations", "Answers", "Charts"]);
  });

  /** The events listed under a task, on Errors and hesitations. */
  const eventsOf = (task: string) =>
    within(openPanel().getByText(task).closest("section")!).getAllByRole("listitem");

  it("lists an error with its type and time", () => {
    renderPage();
    openTab("Errors and hesitations");
    const error = within(eventsOf("Create a weekday heating schedule")[1]);
    expect(error.getByText("Error")).toBeTruthy();
    expect(error.getByText("E1: Wrong control")).toBeTruthy();
    expect(error.getByText("40.0s")).toBeTruthy();
  });

  it("lists a task's errors and hesitations in the order they happened", () => {
    renderPage();
    openTab("Errors and hesitations");
    const times = eventsOf("Create a weekday heating schedule").map(
      (li) => li.firstElementChild!.textContent,
    );
    expect(times).toEqual(["12.0s", "40.0s", "No time"]);
    // One strip and one list, for the one task that logged anything.
    expect(openPanel().getAllByRole("img", { name: /^Task timeline/ })).toHaveLength(1);
    expect(openPanel().getAllByRole("list")).toHaveLength(1);
    expect(openPanel().queryByText(/hover/)).toBeNull();
  });

  it("badges a practice task's events", () => {
    world.session.task_results[0].hesitation_logs = [
      { id: "h0", task_result_id: "tr-0", timestamp_seconds: 3, note: null, created_at: AT },
    ];
    renderPage();
    openTab("Errors and hesitations");
    const practice = openPanel().getByText("Open the app").closest("section")!;
    expect(within(practice).getByText("practice")).toBeTruthy();
    expect(within(practice).getByText("No note")).toBeTruthy();
  });

  it("says when no errors or hesitations were logged", () => {
    for (const tr of world.session.task_results) {
      tr.error_logs = [];
      tr.hesitation_logs = [];
    }
    renderPage();
    openTab("Errors and hesitations");
    expect(openPanel().getByText("No errors or hesitations logged.")).toBeTruthy();
  });

  it("puts How the session was run under the results, one line per part", () => {
    renderPage();
    expect(before(screen.getByRole("tablist"), screen.getByText("How the session was run"))).toBe(true);
    const parts = within(howItWasRun())
      .getAllByRole("button")
      .filter((b) => b.hasAttribute("aria-expanded"));
    expect(parts.map((b) => b.textContent)).toEqual([
      expect.stringMatching(/^Corrections/),
      expect.stringMatching(/^Observer notes/),
      expect.stringMatching(/^Agreement/),
    ]);
    const panel = within(screen.getByRole("tabpanel", { name: "Tasks" }));
    expect(panel.queryByText("Observer Notes")).toBeNull();
    expect(panel.queryByText("Inter-rater Agreement")).toBeNull();

    // What the notes and the agreement showed is one click away, under the table.
    expect(part("Observer notes").textContent).toContain("1 note by carla@example.edu");
    expect(part("Agreement").textContent).toContain("carla@example.edu: kappa 1.00, almost perfect");
    fireEvent.click(part("Observer notes"));
    fireEvent.click(part("Agreement"));
    const card = within(howItWasRun());
    const table = screen.getByRole("table");
    expect(before(table, card.getByText("Asked whether 21 was already the default"))).toBe(true);
    expect(before(table, card.getByText("(2 shared tasks)"))).toBe(true);
    expect(card.getByText("Completion (kappa)")).toBeTruthy();
  });

  it("offers Live Mode only to whoever runs a session not yet completed", () => {
    Object.assign(world.session, { status: "planned", started_at: null, completed_at: null });
    renderPage();
    expect(screen.getByRole("link", { name: "Live Mode" })).toBeTruthy();
    cleanup();

    world.user = { id: "u-dana" };
    renderPage();
    expect(screen.getByRole("link", { name: "Co-rate" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Live Mode" })).toBeNull();
  });

  it("shows the session's badges in one row, and its notes", () => {
    Object.assign(world.session, {
      is_pilot: true,
      task_order_strategy: "latin_square",
      notes: "Rita used her own phone for the second half.",
    });
    renderPage();
    const row = within(screen.getByText("Completed").parentElement!);
    expect(row.getByText("Pilot")).toBeTruthy();
    expect(row.getByRole("button", { name: /Consent accepted/ })).toBeTruthy();
    expect(row.getByText(/^Started: /)).toBeTruthy();
    expect(row.getByText(/^Completed: /)).toBeTruthy();
    expect(row.getByText("Task order: Latin square")).toBeTruthy();
    expect(screen.getByText("Notes:").parentElement!.textContent).toBe(
      "Notes: Rita used her own phone for the second half.",
    );
  });

  it("shows the join link only on a session with a join code", () => {
    renderPage();
    expect(screen.queryByText("Participant Join Link")).toBeNull();
    cleanup();

    world.session.join_code = "THERMO1";
    renderPage();
    expect(screen.getByText("Participant Join Link")).toBeTruthy();
    expect(screen.getByText(/\/join\/THERMO1$/)).toBeTruthy();
  });

  it("shows the corrections under the tabs once the session is completed", () => {
    renderPage();
    expect(before(screen.getByRole("tablist"), part("Corrections"))).toBe(true);
    cleanup();

    // Before then the notes and the agreement are there, the corrections not.
    Object.assign(world.session, { status: "planned", started_at: null, completed_at: null });
    renderPage();
    expect(part("Observer notes")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Corrections/ })).toBeNull();
  });

  it("keeps the auto-captured events under the results, not on a tab", () => {
    world.autoEvents = [
      { id: "ae1", session_id: "s1", event_type: "click", occurred_at: "2026-03-12T10:01:00.000Z", path: "/", detail: null, created_at: AT },
      { id: "ae2", session_id: "s1", event_type: "keydown", occurred_at: "2026-03-12T10:03:00.000Z", path: "/", detail: null, created_at: AT },
    ];
    renderPage();
    expect(openPanel().queryByText("Auto-captured events")).toBeNull();
    openTab("Charts");
    expect(openPanel().queryByText("Auto-captured events")).toBeNull();

    // Every task's actions, the practice task's included: 3 + 4 + 12 + 6.
    expect(part("Auto-captured events").textContent).toContain("2 events captured, 25 actions counted by hand");
    fireEvent.click(part("Auto-captured events"));
    expect(within(howItWasRun()).getByText("Auto total")).toBeTruthy();
  });

  const event = (seq: number, kind: ModerationKind, task_id: string | null = null): ModerationEvent => ({
    seq,
    session_id: "s1",
    task_id,
    task_index: null,
    kind,
    timer_seconds: null,
    occurred_at: AT,
  });
  /** The table row of a task, found by its name. */
  const taskRow = (name: string) =>
    within(within(screen.getByRole("table")).getByText(name).closest("tr")!);

  it("opens Corrections by itself when a task was reset", () => {
    world.moderation = [event(1, "logging_started"), event(2, "task_reset", "task-3")];
    renderPage();
    expect(part("Corrections").getAttribute("aria-expanded")).toBe("true");
    expect(within(howItWasRun()).getByText("A task was reset")).toBeTruthy();
    expect(taskRow("Turn on away mode").getByText("reset")).toBeTruthy();
    expect(within(screen.getByRole("table")).getAllByText(/^reset/)).toHaveLength(1);
    cleanup();

    world.moderation = [
      event(1, "logging_started"),
      event(2, "task_reset", "task-3"),
      event(3, "task_reset", "task-3"),
    ];
    renderPage();
    expect(taskRow("Turn on away mode").getByText("reset 2 times")).toBeTruthy();
  });

  it("tells a session nobody recorded from a clean one", () => {
    renderPage();
    expect(within(part("Corrections")).getByText("Not recorded for this session")).toBeTruthy();
    cleanup();

    world.moderation = [event(1, "logging_started")];
    renderPage();
    expect(within(part("Corrections")).getByText("None: nothing undone, reset or revisited")).toBeTruthy();
    expect(part("Corrections").getAttribute("aria-expanded")).toBe("false");
  });

  it("opens Corrections for a reset of a task no longer in the protocol", () => {
    world.moderation = [event(1, "logging_started"), event(2, "task_reset", "gone")];
    renderPage();
    expect(part("Corrections").getAttribute("aria-expanded")).toBe("true");
    expect(within(howItWasRun()).getByText("a task no longer in the protocol")).toBeTruthy();
    expect(within(screen.getByRole("table")).queryByText(/^reset/)).toBeNull();
  });

  it("reads only a part it knows from the address", () => {
    const { validateSearch } = (Route as unknown as {
      options: { validateSearch?: (search: Record<string, unknown>) => unknown };
    }).options;
    expect(validateSearch?.({ show: "agreement" })).toStrictEqual({ show: "agreement" });
    expect(validateSearch?.({ show: "everything" })).toStrictEqual({});
  });

  it("opens and scrolls to the part named in the address", () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    world.user = { id: "u-carla" };
    world.reflections = [reflectionBy("u-carla")];
    world.search = { show: "agreement" };
    const { rerender } = render(page());
    expect(part("Agreement").getAttribute("aria-expanded")).toBe("true");
    expect(part("Observer notes").getAttribute("aria-expanded")).toBe("false");
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll).toHaveBeenCalledWith({ block: "start" });
    expect(scroll.mock.contexts[0]).toBe(document.getElementById("run-agreement"));

    rerender(page());
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("does not scroll past a reflection the co-rater still owes", () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    world.user = { id: "u-carla" };
    world.search = { show: "agreement" };
    const { rerender } = render(page());
    expect(part("Agreement").getAttribute("aria-expanded")).toBe("true");
    expect(scroll).not.toHaveBeenCalled();
    expect(screen.getByLabelText(firstQuestion)).toBeTruthy();

    // She submits: the page stays where she is, under what she just unlocked.
    world.reflections = [reflectionBy("u-carla")];
    rerender(page());
    expect(screen.getByText("Yours is in.")).toBeTruthy();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("scrolls to the part named in the address on a session still running, where no reflection is shown", () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    Object.assign(world.session, { status: "in_progress", completed_at: null });
    world.user = { id: "u-carla" };
    world.search = { show: "agreement" };
    renderPage();
    expect(screen.queryByLabelText(firstQuestion)).toBeNull();
    expect(part("Agreement").getAttribute("aria-expanded")).toBe("true");
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(document.getElementById("run-agreement"));
  });

  it("shows nothing of the kind on a planned session without notes", () => {
    Object.assign(world.session, { status: "planned", started_at: null, completed_at: null });
    world.notes = [];
    world.scores = [];
    world.autoEvents = [];
    renderPage();
    expect(screen.queryByText("How the session was run")).toBeNull();
  });

  it("lists a hesitation with its note and time", () => {
    renderPage();
    openTab("Errors and hesitations");
    const hesitation = within(eventsOf("Create a weekday heating schedule")[0]);
    expect(hesitation.getByText("Hesitation")).toBeTruthy();
    expect(hesitation.getByText("Scrolled the schedule")).toBeTruthy();
    expect(hesitation.getByText("12.0s")).toBeTruthy();
  });

  it("says when there are no task or interview answers", () => {
    renderPage();
    openTab("Answers");
    expect(openPanel().getByText("No question answers recorded yet.")).toBeTruthy();
    expect(openPanel().getByText("No interview questions.")).toBeTruthy();
  });

  it("puts task answers and interview answers on one tab", () => {
    const tr = world.session.task_results[2];
    tr.template_tasks.task_questions = [
      {
        id: "q-hard",
        task_id: "task-2",
        sort_order: 0,
        question_text: "What made the schedule hard to set?",
        question_type: "open",
        options: null,
        rating_min: null,
        rating_max: null,
        created_at: AT,
        answer_timing: "after",
      },
    ];
    tr.task_question_answers = [
      {
        id: "ans-hard",
        task_result_id: "tr-2",
        question_id: "q-hard",
        answer_text: "The days were hidden behind a menu",
        selected_options: null,
        rating_value: null,
        media_url: null,
        created_at: AT,
      },
    ];
    world.session.interview_answers = [
      {
        id: "ia-1",
        session_id: "s1",
        question_id: "iq-1",
        answer_text: "I would look for a weekly view",
        created_at: AT,
        template_questions: { question_text: "Where did you expect the schedule to be?" },
      },
    ];
    renderPage();

    openTab("Answers");
    const panel = openPanel();
    expect(panel.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Task questions",
      "Interview",
    ]);
    expect(panel.getByText("Create a weekday heating schedule")).toBeTruthy();
    expect(panel.getByText("What made the schedule hard to set?")).toBeTruthy();
    expect(panel.getByText("The days were hidden behind a menu")).toBeTruthy();
    expect(panel.getByText("Where did you expect the schedule to be?")).toBeTruthy();
    expect(panel.getByText("I would look for a weekly view")).toBeTruthy();
  });

  it("keeps the header actions in one order", () => {
    Object.assign(world.session, { status: "in_progress", completed_at: null });
    renderPage();
    const actions = within(screen.getByTestId("actions"));
    const inOrder = [
      actions.getByRole("link", { name: "Observe" }),
      actions.getByRole("link", { name: "Co-rate" }),
      actions.getByRole("link", { name: "Live Mode" }),
      actions.getByRole("link", { name: "Edit Data" }),
      actions.getByRole("button", { name: "More actions" }),
    ];
    inOrder.slice(1).forEach((next, i) => expect(before(inOrder[i], next)).toBe(true));
  });

  it("names the participant and who ran the session, without a dash", () => {
    renderPage();
    expect(screen.getByTestId("description").textContent).toBe("Rita Fernandes, run by Bruno Costa");
    cleanup();

    world.session.evaluator_name = null as unknown as string;
    renderPage();
    expect(screen.getByTestId("description").textContent).toBe("Rita Fernandes");
  });

  const moreActions = () => screen.getByRole("button", { name: "More actions" });
  // Radix menus open from the keyboard in jsdom; a bare click does nothing.
  const openMenu = () => fireEvent.keyDown(moreActions(), { key: "Enter" });
  const menuItems = () => screen.getAllByRole("menuitem").map((item) => item.textContent);

  it("keeps Anonymize and Delete in the More actions menu", () => {
    renderPage();
    expect(screen.queryByRole("button", { name: "Anonymize" })).toBeNull();
    openMenu();
    expect(menuItems()).toEqual(["Anonymize", "Delete session"]);
  });

  it("asks before deleting", () => {
    renderPage();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete session" }));
    const dialog = screen.getByRole("dialog", { name: "Delete Session" });
    expect(dialog.textContent).toContain("(task results, answers, logs, reflections and the session review)");
  });

  it("offers no Anonymize for a participant already anonymous", () => {
    world.session.participants.is_anonymous = true;
    renderPage();
    openMenu();
    expect(menuItems()).toEqual(["Delete session"]);
  });

  it("has no More actions for anyone but the person who ran the session", () => {
    // Both actions are the owner's alone on the server.
    world.user = { id: "u-dana" };
    renderPage();
    expect(screen.queryByRole("button", { name: "More actions" })).toBeNull();
    expect(screen.getByRole("link", { name: "Co-rate" })).toBeTruthy();
  });

  it("offers no Anonymize before the session is completed", () => {
    Object.assign(world.session, { status: "in_progress", completed_at: null });
    renderPage();
    openMenu();
    expect(menuItems()).toEqual(["Delete session"]);
  });

  it("gives focus back to More actions when anonymizing is confirmed", async () => {
    renderPage();
    const trigger = moreActions();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Anonymize" }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Anonymize" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  // jsdom fires no tooltip on a real focus() either way; the event is enough.
  it.each([
    ["the mouse, then Escape", 0, () => fireEvent.keyDown(document.body, { key: "Escape" })],
    ["the mouse alone", 0, () => {}],
    ["the mouse, then Tab", 1, () => fireEvent.keyDown(document.body, { key: "Tab" })],
  ])(
    "names More actions when focus arrives after %s: %i tooltip",
    (_how, tooltips, then) => {
      // A closing menu or dialog hands focus back after a mouse action too.
      renderPage();
      fireEvent.pointerDown(document.body);
      then();
      fireEvent.focus(moreActions());
      expect(screen.queryAllByRole("tooltip")).toHaveLength(tooltips);
    },
  );

  it.each(["Anonymize", "Delete session"])(
    "gives focus back to More actions when the %s dialog is cancelled",
    async (item) => {
      renderPage();
      const trigger = moreActions();
      openMenu();
      fireEvent.click(screen.getByRole("menuitem", { name: item }));
      // The closing menu hands focus around on a timer. Let it finish, as it has
      // by the time a person presses Cancel, or it would do the dialog's work.
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(trigger));
    },
  );

  it("offers Observe only while the session is in progress", () => {
    renderPage();
    expect(within(screen.getByTestId("actions")).queryByRole("link", { name: "Observe" })).toBeNull();
    cleanup();

    Object.assign(world.session, { status: "in_progress", completed_at: null });
    renderPage();
    expect(within(screen.getByTestId("actions")).getByRole("link", { name: "Observe" })).toBeTruthy();
  });

  const glance = () => screen.getByRole("region", { name: "Session at a glance" });
  /** A figure of the glance: the `dd` that follows its term. */
  const figure = (term: string) => within(glance()).getByText(term).nextElementSibling!.textContent;

  it("shows a completed session at a glance", () => {
    renderPage();
    // Without the practice task: 3 tasks, of which 1 succeeded and 1 partly.
    expect(figure("Succeeded")).toBe("1 of 3, 1 partly");
    expect(figure("Errors")).toBe("4");
    expect(figure("Hesitations")).toBe("2");
    expect(figure("SUS")).toBe("65.0 OK");
    expect(before(screen.getByText("Completed"), glance())).toBe(true);
    expect(before(glance(), screen.getByLabelText("What happened that you did not expect?"))).toBe(true);
  });

  it("takes the glance's figures from the table's counts, not from the marks", () => {
    const tr = world.session.task_results;
    tr[2].error_logs = tr[2].error_logs.slice(0, 1);
    tr[3].error_count = 0;
    renderPage();
    expect(figure("Errors")).toBe("3");
    // The tape draws what was logged: one error and one hesitation.
    expect(within(glance()).getByText("1 error, 1 hesitation logged")).toBeTruthy();
  });

  it("has no glance before the session is completed", () => {
    Object.assign(world.session, { status: "in_progress", completed_at: null });
    renderPage();
    expect(screen.queryByRole("region", { name: "Session at a glance" })).toBeNull();
  });

  const firstQuestion = "What happened that you did not expect?";
  const reflectionTrigger = () => screen.getByRole("button", { name: /^Reflection/ });

  it("puts your reflection first, open, until you submit it", () => {
    renderPage();
    expect(before(screen.getByLabelText(firstQuestion), screen.getByRole("tablist"))).toBe(true);
    expect(screen.queryByRole("button", { name: /^Reflection/, expanded: false })).toBeNull();
  });

  it("keeps it open for a co-rater who has not submitted", () => {
    world.user = { id: "u-carla" };
    renderPage();
    expect(screen.getByLabelText(firstQuestion)).toBeTruthy();
  });

  it("folds a submitted reflection into one line above the results", () => {
    world.reflections = [reflectionBy("u-bruno"), reflectionBy("u-carla")];
    renderPage();
    const line = screen.getByText("Yours is in. 1 other to read.");
    expect(reflectionTrigger().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(answerOf("u-bruno"))).toBeNull();
    expect(screen.queryByText(answerOf("u-carla"))).toBeNull();

    fireEvent.click(reflectionTrigger());
    expect(screen.getByText(answerOf("u-bruno"))).toBeTruthy();
    expect(screen.getByText(answerOf("u-carla"))).toBeTruthy();
    expect(before(line, screen.getByRole("tablist"))).toBe(true);
  });

  it("lets a teammate who took no part write one, and keeps what they type when the draft is saved", () => {
    world.user = { id: "u-dana" };
    const { rerender } = render(page());
    expect(screen.getByText("None you can read yet.")).toBeTruthy();
    fireEvent.click(reflectionTrigger());
    fireEvent.click(screen.getByRole("button", { name: "Write a reflection" }));

    const typed = "On the schedule task she never found Save.";
    const first = screen.getByLabelText(firstQuestion) as HTMLTextAreaElement;
    fireEvent.change(first, { target: { value: typed } });

    // The first save lands and the reflections are read again, now with her draft.
    world.reflections = [
      reflectionBy("u-dana", { surprised: typed, protocol_change: "", may_have_led: "", submitted_at: null }),
    ];
    rerender(page());
    expect(screen.getByLabelText(firstQuestion)).toBe(first);
    expect(first.value).toBe(typed);
  });

  it("folds a teammate's reflection like the owner's once she submits it, and keeps it open", () => {
    world.user = { id: "u-dana" };
    const { rerender } = render(page());
    fireEvent.click(reflectionTrigger());
    fireEvent.click(screen.getByRole("button", { name: "Write a reflection" }));
    expect(screen.getByLabelText(firstQuestion)).toBeTruthy();

    world.reflections = [reflectionBy("u-dana")];
    rerender(page());
    expect(screen.getByText(answerOf("u-dana"))).toBeTruthy();
    expect(screen.getByText("Yours is in.")).toBeTruthy();
    expect(reflectionTrigger().getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByLabelText(firstQuestion)).toBeNull();
  });

  it("stays open when a reflection owed after the page opened is submitted", () => {
    // Dana took no part, so the card starts folded. A draft of hers appears (she
    // started one elsewhere), which makes it owed, and then she submits it.
    world.user = { id: "u-dana" };
    const { rerender } = render(page());
    expect(reflectionTrigger().getAttribute("aria-expanded")).toBe("false");

    world.reflections = [reflectionBy("u-dana", { submitted_at: null })];
    rerender(page());
    expect(screen.getByLabelText(firstQuestion)).toBeTruthy();

    world.reflections = [reflectionBy("u-dana")];
    rerender(page());
    expect(reflectionTrigger().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Yours is in.")).toBeTruthy();
    expect(screen.getByText(answerOf("u-dana"))).toBeTruthy();
  });

  it("stays open after you submit, until you leave", () => {
    const { rerender } = render(page());
    expect(screen.getByLabelText(firstQuestion)).toBeTruthy();

    world.reflections = [reflectionBy("u-bruno")];
    rerender(page());
    expect(screen.getByText(answerOf("u-bruno"))).toBeTruthy();
    expect(screen.getByText("Yours is in.")).toBeTruthy();
    expect(reflectionTrigger().getAttribute("aria-expanded")).toBe("true");
  });

  it("opens the submitted reflections for an organization owner", () => {
    world.user = { id: "u-ana" };
    world.reflections = [reflectionBy("u-bruno"), reflectionBy("u-carla")];
    renderPage();
    expect(screen.getByText("2 submitted.")).toBeTruthy();
    expect(reflectionTrigger().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(answerOf("u-bruno"))).toBeTruthy();
    expect(screen.getByText(answerOf("u-carla"))).toBeTruthy();
    expect(screen.queryByLabelText(firstQuestion)).toBeNull();
  });

  it("waits for reflections, notes, scores and corrections before drawing the page", () => {
    for (const name of ["reflections", "notes", "scores", "moderation"] as const) {
      const kept = world[name];
      Object.assign(world, { [name]: undefined });
      const { rerender, unmount } = render(page());
      expect(screen.getByText("Loading...")).toBeTruthy();
      expect(screen.queryByRole("tablist")).toBeNull();

      Object.assign(world, { [name]: kept });
      rerender(page());
      expect(screen.getByRole("tablist")).toBeTruthy();
      unmount();
    }
  });

  it("waits for the signed-in user before deciding whether the reflection is open", () => {
    // Bruno's reflection is in. Read without knowing who is looking, it would
    // count as someone else's and open the card.
    world.reflections = [reflectionBy("u-bruno"), reflectionBy("u-carla")];
    world.authLoading = true;
    const { rerender } = render(page());
    expect(screen.getByText("Loading...")).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();

    world.authLoading = false;
    rerender(page());
    expect(screen.getByRole("tablist")).toBeTruthy();
    expect(screen.getByText("Yours is in. 1 other to read.")).toBeTruthy();
    expect(reflectionTrigger().getAttribute("aria-expanded")).toBe("false");
  });

  it("still opens when the notes cannot be read", () => {
    world.failing = ["notes"];
    renderPage();
    expect(screen.getByRole("tablist")).toBeTruthy();
    expect(screen.getByLabelText(firstQuestion)).toBeTruthy();
  });

  it("keeps the page and what the owner typed when a read that failed is fetched again", () => {
    for (const name of ["notes", "scores", "moderation", "reflections"] as const) {
      world.failing = [name];
      world.refetching = [];
      const { rerender, unmount } = render(page());
      const typed = "On the schedule task she never found Save.";
      const first = screen.getByLabelText(firstQuestion) as HTMLTextAreaElement;
      fireEvent.change(first, { target: { value: typed } });

      // The window regains focus (or a save invalidates): the failed query runs again.
      world.failing = [];
      world.refetching = [name];
      rerender(page());
      expect(screen.getByRole("tablist")).toBeTruthy();
      expect(screen.getByLabelText(firstQuestion)).toBe(first);
      expect(first.value).toBe(typed);
      unmount();
    }
  });

  const headings = () =>
    screen.getAllByRole("heading").map((h) => `${h.tagName} ${h.textContent}`);

  it("has one heading per part, in the order of the page", () => {
    renderPage();
    const around = (...inside: string[]) => [
      "H1 Thermostat app",
      "H2 Reflection",
      "H2 Results",
      ...inside,
      "H2 How the session was run",
    ];
    expect(headings()).toEqual(around());
    openTab("Answers");
    expect(headings()).toEqual(around("H3 Task questions", "H3 Interview"));
    openTab("Errors and hesitations");
    expect(headings()).toEqual(around("H3 Create a weekday heating schedule"));
  });

  /** Marta teaches the class this session belongs to. */
  const asInstructor = () => {
    world.user = { id: "u-marta" };
    world.session = { ...makeSession(), org_id: "o1" };
    world.orgs = [
      {
        id: "o1",
        organization_members: [
          { org_id: "o1", user_id: "u-marta", role: "owner", member_email: "marta@example.edu", created_at: AT },
        ],
      },
    ];
  };
  const comment = () => screen.getByLabelText("Your comment") as HTMLTextAreaElement;

  it("ends with the Session review of a completed session in an organization", () => {
    asInstructor();
    const { rerender } = render(page());
    expect(headings().slice(-2)).toEqual(["H2 How the session was run", "H2 Session review"]);
    world.session = { ...world.session, status: "in_progress" };
    rerender(page());
    expect(headings()).not.toContain("H2 Session review");
  });

  it("keeps a half-typed review through a refetch, and starts the next session without it", () => {
    asInstructor();
    const { rerender } = render(page());
    fireEvent.change(comment(), { target: { value: "Half a thought" } });
    world.session = { ...world.session };
    world.reflections = [reflectionBy("u-bruno")];
    rerender(page());
    expect(comment().value).toBe("Half a thought");
    world.session = { ...world.session, id: "s2" };
    rerender(page());
    expect(comment().value).toBe("");
  });

  it.each([
    [
      "o1",
      "It will be frozen and your instructor will be able to read it. You will then be able to read your instructor's review of this session, and what teammates wrote once they have submitted theirs.",
    ],
    [null, "It will be frozen. You will then be able to read what teammates wrote once they have submitted theirs."],
  ])("says what submitting a reflection opens, with an instructor only in an organization: %s", (org_id, text) => {
    world.session = { ...makeSession(), org_id };
    renderPage();
    for (const box of screen.getAllByRole("textbox")) {
      fireEvent.change(box, { target: { value: "On the schedule task she never found Save." } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Submit reflection" }));
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("keeps the folded reflection a heading, around its button", () => {
    world.reflections = [reflectionBy("u-bruno")];
    renderPage();
    const heading = screen.getByRole("heading", { level: 2, name: /^Reflection/ });
    expect(heading.contains(reflectionTrigger())).toBe(true);
  });

  it("starts the next session afresh: the Tasks tab and an empty form", () => {
    const { rerender } = render(page());
    fireEvent.change(screen.getByLabelText(firstQuestion), {
      target: { value: "On the schedule task she never found Save." },
    });
    openTab("Questionnaires");

    // Everything about the other session is read already, so no "Loading..." between.
    world.session = { ...makeSession(), id: "s2" };
    rerender(page());
    expect((screen.getByLabelText(firstQuestion) as HTMLTextAreaElement).value).toBe("");
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Tasks");
  });

  it("gives up the scroll once a reflection has become owed", () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    world.user = { id: "u-carla" };
    world.search = { show: "agreement" };
    world.notes = [];
    world.failing = ["scores"];
    const { rerender } = render(page());
    expect(scroll).not.toHaveBeenCalled();

    // The scores are read: she took part, so she owes one, and Agreement appears.
    world.failing = [];
    rerender(page());
    expect(screen.getByLabelText(firstQuestion)).toBeTruthy();
    expect(part("Agreement").getAttribute("aria-expanded")).toBe("true");
    expect(scroll).not.toHaveBeenCalled();

    world.reflections = [reflectionBy("u-carla")];
    rerender(page());
    expect(scroll).not.toHaveBeenCalled();
  });

  it("keeps Corrections closed once the reader closes it", () => {
    world.moderation = [event(1, "logging_started"), event(2, "task_reset", "task-3")];
    const { rerender } = render(page());
    fireEvent.click(part("Corrections"));
    rerender(page());
    expect(part("Corrections").getAttribute("aria-expanded")).toBe("false");
  });

  it("leaves practice tasks out of the glance's tape", () => {
    world.session.task_results[0].error_logs = [
      { id: "e0", task_result_id: "tr-0", error_type_id: null, timestamp_seconds: 5, description: null, created_at: AT, template_error_types: null },
    ];
    renderPage();
    expect(
      within(glance()).getByText("2 errors, 1 hesitation logged (1 without a time)"),
    ).toBeTruthy();
  });

  it("says a session that cannot be read is not found, though the queries it waits for never start", () => {
    world.session = null as unknown as TestSessionWithRelations;
    renderPage();
    expect(screen.getByText("Session not found.")).toBeTruthy();
  });
});

/** The co-rate page shares this harness: the same session, read with `useSession`. */
describe("the co-rate page", () => {
  const renderCoRate = () =>
    render(
      <TooltipProvider>
        <CoRatePage />
      </TooltipProvider>,
    );

  it("names the participant and the primary evaluator, and never a missing name", () => {
    world.user = { id: "u-carla" };
    renderCoRate();
    expect(screen.getByTestId("description").textContent).toBe(
      "Rita Fernandes, primary evaluator Bruno Costa",
    );
    cleanup();

    world.session.evaluator_name = null as unknown as string;
    renderCoRate();
    expect(screen.getByTestId("description").textContent).toBe("Rita Fernandes");
  });
});
