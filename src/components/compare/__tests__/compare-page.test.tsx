import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentType, ReactElement, ReactNode } from "react";
import type { ComparableResult, ComparableSession, ComparableTask, ComparisonRow } from "@/lib/compare-versions";
import type { LoadedSide } from "@/hooks/use-version-comparison";

/**
 * The page at /analytics/compare, with both sides and the template list
 * mocked. Data is the invented transit ticket app: v1 as Before, v2 as After.
 */
const state = vi.hoisted(() => ({
  search: {} as Record<string, unknown>,
  navigate: vi.fn(),
  templates: {
    data: undefined as { id: string; name: string }[] | undefined,
    isLoading: false,
    isError: false,
  },
  /** What `useComparisonSide` returns for each id it is given. */
  sides: {} as Record<string, LoadedSide>,
  /** Ids whose side is still on its way. */
  loading: new Set<string>(),
  analytics: undefined as unknown,
}));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
// The CSV is written by the real helpers; only the download itself is caught.
vi.mock("@/lib/export-data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/export-data")>()),
  downloadBlob: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useSearch: () => state.search }),
  useNavigate: () => state.navigate,
  Link: ({ to, search, children, ...rest }: { to: string; search?: object; children: ReactNode }) => (
    <a href={to} data-search={JSON.stringify(search ?? {})} {...rest}>
      {children}
    </a>
  ),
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
      <p>{description}</p>
      {actions}
      {children}
    </main>
  ),
}));
// A marker that tells which rows the chart was given.
vi.mock("@/components/compare/version-dumbbell", () => ({
  VersionDumbbell: ({ rows, measure }: { rows: { measure: string }[]; measure: string }) => (
    <div data-testid="dumbbell" data-measure={measure} data-measures={rows.map((r) => r.measure).join(",")} />
  ),
}));
vi.mock("@/components/charts/exportable-chart", () => ({ ExportableChart: () => null }));
vi.mock("@/hooks/use-templates", () => ({ useTemplates: () => state.templates }));
vi.mock("@/hooks/use-analytics", () => ({ useTemplateAnalytics: () => ({ data: state.analytics, isLoading: false }) }));
vi.mock("@/hooks/use-version-comparison", () => ({
  useComparisonSide: vi.fn((id: string | undefined) => {
    if (!id) return { data: undefined, isLoading: false, error: null };
    if (state.loading.has(id)) return { data: undefined, isLoading: true, error: null };
    return { data: state.sides[id], isLoading: false, error: null };
  }),
}));
// jsdom cannot open a Radix Select, so each picker is a native one with the
// same items. The trigger's id stays on it, so its label still names it.
vi.mock("@/components/ui/select", async () => {
  const { Children, isValidElement } = await import("react");
  const SelectTrigger = (_: { id?: string; children?: ReactNode }) => null;
  const SelectContent = (_: { children?: ReactNode }) => null;
  const SelectValue = (_: { placeholder?: string }) => null;
  const SelectItem = ({ value, children }: { value: string; children: ReactNode }) => (
    <option value={value}>{children}</option>
  );
  const Select = ({
    value,
    onValueChange,
    children,
  }: {
    value?: string;
    onValueChange?: (v: string) => void;
    children: ReactNode;
  }) => {
    const parts = Children.toArray(children).filter(isValidElement) as ReactElement<{
      id?: string;
      children?: ReactNode;
    }>[];
    const trigger = parts.find((p) => p.type === SelectTrigger);
    const content = parts.find((p) => p.type === SelectContent);
    return (
      <select id={trigger?.props.id} value={value ?? ""} onChange={(e) => onValueChange?.(e.target.value)}>
        <option value="" />
        {content?.props.children}
      </select>
    );
  };
  return { Select, SelectTrigger, SelectContent, SelectValue, SelectItem };
});

import { useComparisonSide } from "@/hooks/use-version-comparison";
import { emptyDefinition } from "@/lib/custom-instruments";
import { downloadBlob } from "@/lib/export-data";
import { parseCompareSearch, Route } from "@/routes/analytics/compare";
import { Route as AnalyticsRoute } from "@/routes/analytics/index";
import { QuestionnaireComparison } from "@/components/compare/questionnaire-comparison";
import { TemplateOverviewTab } from "@/components/templates/template-overview-tab";

const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
const AnalyticsPage = (AnalyticsRoute as unknown as { options: { component: ComponentType } }).options.component;

const BEFORE = "11111111-1111-4111-8111-111111111111";
const AFTER = "22222222-2222-4222-8222-222222222222";
/** A template another team owns: not in the list, and it reads as no row. */
const HIDDEN = "33333333-3333-4333-8333-333333333333";
const HIDDEN_NAME = "Bike sharing app";
const M = "\u2212";

const TEMPLATES = [
  { id: BEFORE, name: "Transit ticket app" },
  { id: AFTER, name: "Transit ticket app v2" },
];

/** SUS answers that score `score` (a multiple of 2.5). */
function susAnswers(score: number) {
  let left = score / 2.5;
  return Array.from({ length: 10 }, (_, i) => {
    const give = Math.min(4, left);
    left -= give;
    const q = i + 1;
    return { question_number: q, score: q % 2 === 1 ? give + 1 : 5 - give };
  });
}

function session(id: string, participant: string, sus: number | null): ComparableSession {
  return {
    id,
    participant_id: participant,
    task_results: [],
    sus_answers: sus == null ? [] : susAnswers(sus),
    instrument_answers: [],
  };
}

function side(
  id: string,
  name: string,
  scores: (number | null)[],
  more: { instruments?: string[]; pilotCount?: number; people?: string } = {},
): LoadedSide {
  return {
    template: { id, name, instruments: more.instruments ?? ["sus"], template_tasks: [] },
    sessions: scores.map((s, i) => session(`${id}-s${i}`, `${more.people ?? id}-p${i}`, s)),
    pilotCount: more.pilotCount ?? 0,
  };
}

const SUS_BEFORE = [50, 55, 62.5, 47.5, 57.5];
const SUS_AFTER = [80, 85, 72.5, 90, 77.5, 75];

const sideCalls = () => vi.mocked(useComparisonSide).mock.calls.map(([id]) => id);
const picker = (name: "Before" | "After") => screen.getByLabelText(name) as HTMLSelectElement;
const lastSearch = () => {
  const calls = state.navigate.mock.calls;
  return calls[calls.length - 1]?.[0].search as Record<string, unknown>;
};

beforeEach(() => {
  state.search = {};
  state.navigate = vi.fn();
  state.templates = { data: TEMPLATES, isLoading: false, isError: false };
  state.sides = {
    [BEFORE]: side(BEFORE, "Transit ticket app", SUS_BEFORE),
    [AFTER]: side(AFTER, "Transit ticket app v2", SUS_AFTER),
    [HIDDEN]: { template: null, sessions: [], pilotCount: 0 },
  };
  state.loading = new Set();
  state.analytics = undefined;
  vi.mocked(useComparisonSide).mockClear();
});
afterEach(cleanup);

describe("parseCompareSearch", () => {
  it("keeps text ids and pairs of two texts, and drops the rest", () => {
    expect(parseCompareSearch({ before: "a", after: 3, pairs: [["x", "y"], ["z"], "w", [1, 2]] })).toEqual({
      before: "a",
      pairs: [["x", "y"]],
    });
  });
});

describe("the compare page", () => {
  it("asks for two versions when it has none", () => {
    render(<Page />);
    expect(screen.getByText("Compare versions")).toBeTruthy();
    expect(screen.getByText("Two versions of a design, tested with the same tasks.")).toBeTruthy();
    expect(screen.getByText("Pick two versions")).toBeTruthy();
    expect(
      screen.getByText(
        "Choose the template you tested first as Before and its later version as After. Both should use the same tasks.",
      ),
    ).toBeTruthy();
  });

  it("with only Before, holds it and asks for After without reading After", () => {
    state.search = { before: BEFORE };
    render(<Page />);
    expect(picker("Before").value).toBe(BEFORE);
    expect(picker("After").value).toBe("");
    expect(screen.getByText("Now pick the version to compare it with as After.")).toBeTruthy();
    expect(screen.queryByText("SUS before")).toBeNull();
    expect(sideCalls()).toContain(undefined);
    expect(sideCalls().every((id) => id === BEFORE || id === undefined)).toBe(true);
  });

  it("says when both sides are the same template", () => {
    state.search = { before: BEFORE, after: BEFORE };
    render(<Page />);
    expect(screen.getByText("Before and After are the same template. Pick two different ones.")).toBeTruthy();
    expect(screen.queryByText("SUS before")).toBeNull();
    expect(sideCalls().every((id) => id === undefined)).toBe(true);
  });

  it("sees the same template in two letter cases, and reads neither side", () => {
    // A hand-edited link: a UUID names the same template in either case.
    const id = "abcdef12-3456-4789-8abc-def012345678";
    state.search = { before: id.toUpperCase(), after: id };
    render(<Page />);
    expect(screen.getByText("Before and After are the same template. Pick two different ones.")).toBeTruthy();
    expect(screen.queryByText("SUS before")).toBeNull();
    expect(sideCalls().length).toBeGreaterThan(0);
    expect(sideCalls().every((id) => id === undefined)).toBe(true);
  });

  it("says a template that reads as no row is not available, and names it nowhere", () => {
    state.search = { before: BEFORE, after: HIDDEN };
    render(<Page />);
    expect(screen.getByText("This template is not available to you.")).toBeTruthy();
    expect(document.body.textContent).not.toContain(HIDDEN_NAME);
    expect(screen.queryByText("SUS before")).toBeNull();
  });

  it("does not read an id that is neither a UUID nor in the list, and says it is not available", () => {
    state.search = { before: BEFORE, after: "abc" };
    render(<Page />);
    expect(screen.getByText("This template is not available to you.")).toBeTruthy();
    expect(sideCalls()).not.toContain("abc");
    expect(sideCalls()).toContain(undefined);
  });

  it("reads an id that is not a UUID when the list holds it (the demo's ids)", () => {
    state.templates.data = [...TEMPLATES, { id: "tpl-transit", name: "Transit ticket app (demo)" }];
    state.sides["tpl-transit"] = side("tpl-transit", "Transit ticket app (demo)", SUS_BEFORE);
    state.search = { before: "tpl-transit", after: AFTER };
    render(<Page />);
    expect(sideCalls()).toContain("tpl-transit");
    expect(screen.queryByText("This template is not available to you.")).toBeNull();
    expect(screen.getByText("SUS before")).toBeTruthy();
  });

  it("waits for the list before calling an id that is not a UUID unavailable", () => {
    state.templates = { data: undefined, isLoading: true, isError: false };
    state.search = { before: BEFORE, after: "tpl-transit" };
    render(<Page />);
    expect(screen.queryByText("This template is not available to you.")).toBeNull();
    expect(sideCalls()).not.toContain("tpl-transit");
    expect(screen.queryByText("SUS before")).toBeNull();
  });

  it("with the list failed, goes by the UUID test alone", () => {
    state.templates = { data: undefined, isLoading: false, isError: true };
    state.search = { before: BEFORE, after: "abc" };
    render(<Page />);
    expect(screen.getByText("This template is not available to you.")).toBeTruthy();
    expect(sideCalls()).not.toContain("abc");
  });

  it("names pilots left out and a side with no sessions", () => {
    state.sides[AFTER] = side(AFTER, "Transit ticket app v2", [], { pilotCount: 7 });
    state.search = { before: BEFORE, after: AFTER };
    render(<Page />);
    expect(screen.getByText("7 pilot sessions in After are left out, as on the Analytics page.")).toBeTruthy();
    expect(screen.getByText("No completed sessions in After yet.")).toBeTruthy();
    const tile = (label: string) => screen.getByText(label).parentElement!;
    expect(within(tile("SUS after")).getByText("Not answered")).toBeTruthy();
    expect(within(tile("Change")).getByText("Too few to tell")).toBeTruthy();
  });

  it("shows SUS as three tiles, each side's interval under its own tile", () => {
    state.search = { before: BEFORE, after: AFTER };
    render(<Page />);
    const tile = (label: string) => screen.getByText(label).parentElement!;
    expect(within(tile("SUS before")).getByText("54.5")).toBeTruthy();
    expect(within(tile("SUS before")).getByText("95% CI [47.1, 61.9] · n=5")).toBeTruthy();
    expect(within(tile("SUS after")).getByText("80.0")).toBeTruthy();
    expect(within(tile("SUS after")).getByText("95% CI [73.2, 86.8] · n=6")).toBeTruthy();
    expect(within(tile("Change")).getByText("+25.5")).toBeTruthy();
    expect(within(tile("Change")).getByText("95% CI +16.8 to +34.2")).toBeTruthy();
    expect(within(tile("Change")).getByText("Better after")).toBeTruthy();
    expect(within(tile("Change")).getByText("Better after").className).toContain("text-good");
  });

  it("does not compare SUS asked in one version only, and says so", () => {
    state.sides[AFTER] = side(AFTER, "Transit ticket app v2", SUS_AFTER, { instruments: [] });
    state.search = { before: BEFORE, after: AFTER };
    render(<Page />);
    expect(screen.getByText("SUS was asked only in Before, so it is not compared.")).toBeTruthy();
    expect(screen.queryByText("SUS before")).toBeNull();
    expect(screen.queryByText("SUS after")).toBeNull();
  });

  it("names the questionnaires written by the team that it leaves out, one line each", () => {
    const own = (id: string, name: string) => ({
      ...emptyDefinition("en"),
      id,
      name,
      template_id: BEFORE,
      sort_order: 0,
      revision: 1,
      archived_at: null,
      superseded_by: null,
      created_at: "2026-01-01T00:00:00Z",
    });
    const name = "Confidence with the ticket app";
    state.sides[BEFORE].template!.custom_instruments = [own("q1", name), own("q2", name), own("q3", name)];
    state.search = { before: BEFORE, after: AFTER };
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Page />);
    expect(screen.getAllByText(`"${name}" is only in the Before template as it is now, so it is not compared.`)).toHaveLength(3);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    expect(screen.getByText("SUS before")).toBeTruthy();
  });

  it("picking After keeps Before and drops the pairs", () => {
    state.search = { before: BEFORE, pairs: [["b-buy", "a-buy"]] };
    render(<Page />);
    fireEvent.change(picker("After"), { target: { value: AFTER } });
    expect(state.navigate).toHaveBeenCalledTimes(1);
    expect(state.navigate.mock.calls[0][0]).toMatchObject({ replace: true });
    expect(lastSearch()).toEqual({ before: BEFORE, after: AFTER });
    expect("pairs" in lastSearch()).toBe(false);
  });

  it("swap exchanges the two ids and turns each pair round", () => {
    state.search = {
      before: BEFORE,
      after: AFTER,
      pairs: [
        ["b-buy", "a-buy-new"],
        ["b-route", "a-plan"],
      ],
    };
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Swap before and after" }));
    expect(state.navigate.mock.calls[0][0]).toMatchObject({ replace: true });
    expect(lastSearch()).toEqual({
      before: AFTER,
      after: BEFORE,
      pairs: [
        ["a-buy-new", "b-buy"],
        ["a-plan", "b-route"],
      ],
    });
  });
});

describe("the tasks of two versions", () => {
  const NAMES = [
    "Buy a single ticket to the airport",
    "Add a monthly pass",
    "Read the next departures",
    "Show the ticket to an inspector",
    "Ask for a refund",
  ];
  const LAST_LINE =
    "An interval that includes no change means these sessions cannot tell the versions apart on that measure. It does not show they are the same. Even with no real change, about one in twenty intervals reads Better after or Worse after by chance, so trust a reading more when the task's other measures and the sessions agree.";

  const tasksOf = (prefix: string, names: string[]): ComparableTask[] =>
    names.map((name, i) => ({ id: `${prefix}-t${i + 1}`, name, sort_order: i, is_practice: false }));

  /**
   * Before: five sessions with times, means and rates that do not come out
   * round. After: four sessions, faster, and on its fifth task only the
   * first session ran it, so that task has one value on the After side.
   */
  function results(prefix: string, s: number, side: "before" | "after"): ComparableResult[] {
    return [0, 1, 2, 3, 4].map((t) => {
      const task_id = `${prefix}-t${t + 1}`;
      if (side === "after" && t === 4 && s > 0) {
        return { task_id, completion_status: "skipped", time_seconds: null, action_count: null, error_count: 0, seq_rating: null };
      }
      return side === "before"
        ? {
            task_id,
            completion_status: s === 1 ? "partial" : s === 3 ? "failure" : "success",
            time_seconds: 50 + 13.7 * s + 4.1 * t,
            action_count: 6 + ((s * 2 + t) % 5),
            error_count: (s + t) % 3,
            seq_rating: 3 + ((s + t) % 4),
          }
        : {
            task_id,
            completion_status: "success",
            time_seconds: 30 + 9.3 * s + 3.7 * t,
            action_count: 5 + ((s + t) % 3),
            error_count: (s + t) % 2,
            seq_rating: 5 + ((s + t) % 3),
          };
    });
  }

  function taskSide(id: string, name: string, tasks: ComparableTask[], count: number, which: "before" | "after", pilotCount = 0): LoadedSide {
    return {
      template: { id, name, instruments: ["sus"], template_tasks: tasks },
      sessions: Array.from({ length: count }, (_, s) => ({
        ...session(`${id}-s${s}`, `${id}-p${s}`, which === "before" ? SUS_BEFORE[s] : SUS_AFTER[s]),
        task_results: results(which === "before" ? "b" : "a", s, which),
      })),
      pilotCount,
    };
  }

  /** After with its first task renamed and a task of its own at the end. */
  const RENAMED = ["Buy a ticket to the airport", ...NAMES.slice(1), "Plan a trip with a change"];

  function show(afterNames: string[] = NAMES, pairs?: [string, string][]) {
    state.sides[BEFORE] = taskSide(BEFORE, "Transit ticket app", tasksOf("b", NAMES), 5, "before");
    state.sides[AFTER] = taskSide(AFTER, "Transit ticket app v2", tasksOf("a", afterNames), 4, "after");
    state.search = { before: BEFORE, after: AFTER, ...(pairs && { pairs }) };
    return render(<Page />);
  }

  const taskTable = () => screen.getAllByRole("table").find((t) => within(t).queryByText("Reading") && within(t).queryByText("Task"))!;
  const bodyRows = () => within(taskTable()).getAllByRole("row").slice(1);
  const rowOf = (name: string) => bodyRows().find((r) => r.textContent!.includes(name))!;
  /** The cells of a row, by the names of the columns. */
  const cellsOf = (row: HTMLElement) => {
    const [task, before, after, change, reading, n] = within(row).getAllByRole("cell");
    return { task, before, after, change, reading, n };
  };
  const measure = (label: string) =>
    fireEvent.click(within(screen.getByRole("group", { name: "Measure" })).getByRole("button", { name: label }));
  const options = (select: HTMLSelectElement) =>
    [...select.options].map((o) => o.textContent ?? "").filter((t) => t !== "");
  const handRow = (name: string) =>
    screen
      .getAllByText("Paired by hand")
      .map((e) => e.closest("li")!)
      .find((li) => li.textContent!.includes(name))!;

  beforeEach(() => vi.mocked(downloadBlob).mockClear());

  const COMMAS = /^CSV\s*Commas, decimal points\. For R, SPSS and English Excel\.$/;
  const PORTUGUESE = /^CSV for Excel in Portuguese\s*Semicolons, decimal commas\.$/;
  const downloadButton = () => screen.getByRole("button", { name: "Download table" }) as HTMLButtonElement;
  /** Opens the menu from the keyboard, which jsdom can do, and picks a file. */
  function choose(item: RegExp) {
    fireEvent.keyDown(downloadButton(), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: item }));
  }

  it("pairs tasks of the same names and lists none to pair", () => {
    show();
    expect(screen.getByText("5 tasks paired by name.")).toBeTruthy();
    expect(screen.queryByText("Only in Before")).toBeNull();
    expect(screen.queryByText("Only in After")).toBeNull();
    expect(screen.queryByText("Paired by hand")).toBeNull();
    expect(bodyRows().map((r) => cellsOf(r).task.textContent)).toEqual(NAMES);
  });

  it("lists a renamed task under Only in Before, with the After tasks left and Leave out", () => {
    show(RENAMED);
    expect(screen.getByText("4 tasks paired by name.")).toBeTruthy();
    expect(screen.getByText("Only in Before")).toBeTruthy();
    expect(screen.getByText("Only in After")).toBeTruthy();
    const picker = screen.getByLabelText(NAMES[0]) as HTMLSelectElement;
    expect(options(picker)).toEqual(["Leave out", "Buy a ticket to the airport", "Plan a trip with a change"]);
    // Left out until someone pairs it, so it has no row in the table.
    expect(picker.selectedOptions[0].textContent).toBe("Leave out");
    expect(bodyRows().some((r) => r.textContent!.includes(NAMES[0]))).toBe(false);

    fireEvent.change(picker, { target: { value: "a-t1" } });
    expect(state.navigate).toHaveBeenCalledTimes(1);
    expect(state.navigate.mock.calls[0][0]).toMatchObject({ to: "/analytics/compare", replace: true });
    expect(lastSearch()).toEqual({ before: BEFORE, after: AFTER, pairs: [["b-t1", "a-t1"]] });
  });

  it("keeps the pairs that are already made when it adds one", () => {
    const after = ["Buy a ticket to the airport", ...NAMES.slice(1, 4), "Get my money back"];
    show(after, [["b-t5", "a-t5"]]);
    fireEvent.change(screen.getByLabelText(NAMES[0]), { target: { value: "a-t1" } });
    expect(lastSearch().pairs).toEqual([
      ["b-t5", "a-t5"],
      ["b-t1", "a-t1"],
    ]);
  });

  it("shows a pair made by hand from the URL with both names, and Unpair removes just that pair", () => {
    const after = ["Buy a ticket to the airport", ...NAMES.slice(1, 4), "Get my money back"];
    show(after, [
      ["b-t1", "a-t1"],
      ["b-t5", "a-t5"],
    ]);
    expect(screen.getByText("3 tasks paired by name, 2 by hand.")).toBeTruthy();
    expect(screen.queryByText("Only in Before")).toBeNull();
    // Each Unpair button names the task it unpairs, so a screen reader can tell them apart.
    expect(screen.getAllByRole("button", { name: /Unpair/ }).map((b) => b.getAttribute("aria-label"))).toEqual([
      `Unpair ${NAMES[0]}`,
      `Unpair ${NAMES[4]}`,
    ]);
    const row = handRow(NAMES[0]);
    expect(row.textContent).toContain("Buy a ticket to the airport");
    // The table names both tasks of a pair made by hand.
    expect(cellsOf(rowOf(NAMES[0])).task.textContent).toContain("Buy a ticket to the airport");

    fireEvent.click(within(row).getByRole("button", { name: /Unpair/ }));
    expect(state.navigate.mock.calls[0][0]).toMatchObject({ replace: true });
    expect(lastSearch()).toEqual({ before: BEFORE, after: AFTER, pairs: [["b-t5", "a-t5"]] });
  });

  it("keeps a pair made by hand through a reload and a swap", () => {
    show(RENAMED);
    fireEvent.change(screen.getByLabelText(NAMES[0]), { target: { value: "a-t1" } });

    // What the URL now holds, read again as a reload would.
    const reload = () => {
      cleanup();
      state.search = lastSearch();
      state.navigate = vi.fn();
      render(<Page />);
    };
    reload();
    expect(handRow(NAMES[0]).textContent).toContain("In After: Buy a ticket to the airport");

    fireEvent.click(screen.getByRole("button", { name: "Swap before and after" }));
    // The sides are read by id, so the swapped ids put v2 as Before.
    reload();
    expect(picker("Before").value).toBe(AFTER);
    expect(screen.getByText("4 tasks paired by name, 1 by hand.")).toBeTruthy();
    const row = handRow("Buy a ticket to the airport");
    expect(row.textContent).toContain("In After: Buy a single ticket to the airport");
    expect(within(row).getByRole("button", { name: /Unpair/ })).toBeTruthy();
    expect(cellsOf(rowOf("Buy a ticket to the airport")).task.textContent).toContain(
      "In After: Buy a single ticket to the airport",
    );
  });

  it("drops pairs from the URL when the last one is unpaired", () => {
    show(RENAMED, [["b-t1", "a-t1"]]);
    fireEvent.click(within(handRow(NAMES[0])).getByRole("button", { name: /Unpair/ }));
    expect(lastSearch()).toEqual({ before: BEFORE, after: AFTER });
  });

  it("switches between five measures; Time shows the typical time and each change in percent", () => {
    show();
    const group = screen.getByRole("group", { name: "Measure" });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Completion",
      "Time",
      "Errors",
      "Actions",
      "Ease",
    ]);
    expect(within(group).getByRole("button", { name: "Completion" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("dumbbell").dataset.measures).toBe("completion,completion,completion,completion,completion");

    measure("Time");
    expect(screen.getByText("Typical time (geometric mean)")).toBeTruthy();
    // The chart gets the rows of the chosen measure only.
    expect(screen.getByTestId("dumbbell").dataset.measure).toBe("time");
    expect(screen.getByTestId("dumbbell").dataset.measures).toBe("time,time,time,time,time");
    const shown = bodyRows().filter((r) => cellsOf(r).reading.textContent !== "Too few to tell");
    expect(shown).toHaveLength(4);
    for (const row of shown) {
      expect(cellsOf(row).change.textContent).toMatch(/^[+\u2212]\d+%.*%$/);
      expect(cellsOf(row).before.textContent).toMatch(/^\d+\.\ds$/);
    }
    expect(cellsOf(rowOf(NAMES[0])).n.textContent).toBe("5 / 4");
  });

  it("reads a task with one value on a side as Too few to tell, with no interval", () => {
    show();
    measure("Time");
    const cells = cellsOf(rowOf("Ask for a refund"));
    expect(cells.reading.textContent).toBe("Too few to tell");
    expect(cells.change.textContent).toBe("");
    expect(cells.n.textContent).toBe("5 / 1");
  });

  it("ends the table with what an interval that includes no change means, and that some read by chance", () => {
    show();
    const line = screen.getByText(LAST_LINE);
    expect(taskTable().compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("writes every number of the task table rounded, never as a raw float", () => {
    show();
    for (const label of ["Completion", "Time", "Errors", "Actions", "Ease"]) {
      measure(label);
      // Cell by cell: the text of two cells run together would look like a long float.
      for (const cell of within(taskTable()).getAllByRole("cell")) {
        expect(cell.textContent).not.toMatch(/\d\.\d{3,}/);
      }
    }
  });

  it("draws no chart when a side has no sessions, since the notice says so", () => {
    state.sides[BEFORE] = taskSide(BEFORE, "Transit ticket app", tasksOf("b", NAMES), 5, "before");
    state.sides[AFTER] = taskSide(AFTER, "Transit ticket app v2", tasksOf("a", NAMES), 0, "after", 7);
    state.search = { before: BEFORE, after: AFTER };
    render(<Page />);
    expect(screen.getByText("No completed sessions in After yet.")).toBeTruthy();
    expect(screen.queryByTestId("dumbbell")).toBeNull();
    expect(screen.queryByText("No task has a value in both versions for this measure.")).toBeNull();
    expect(bodyRows()).toHaveLength(5);
  });

  it("downloads every row as a CSV named after both versions", async () => {
    show();
    expect(downloadButton().disabled).toBe(false);
    choose(COMMAS);
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    const [blob, filename] = vi.mocked(downloadBlob).mock.calls[0];
    expect(filename).toBe("compare-transit-ticket-app-vs-transit-ticket-app-v2.csv");
    expect(blob.type.split(";")[0]).toBe("text/csv");
    const lines = (await blob.text()).trim().split("\n");
    expect(lines[0]).toBe(
      "section,measure,task_before,task_after,paired_by,unit,n_before,before,n_after,after,change,ci_low,ci_high,reading,method",
    );
    // SUS, then five tasks on five measures.
    expect(lines).toHaveLength(1 + 1 + 5 * 5);
  });

  /** The downloaded file as it is on disk, a byte order mark included. */
  async function downloaded(item = COMMAS): Promise<{ bytes: Uint8Array; text: string }> {
    choose(item);
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    const [blob] = vi.mocked(downloadBlob).mock.calls[0];
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // Blob.text() drops a leading byte order mark, so the bytes are decoded here, keeping it.
    return { bytes, text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes) };
  }

  it("starts the CSV with one byte order mark, so Excel reads its accents", async () => {
    show();
    const { bytes, text } = await downloaded();
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(text.startsWith("\uFEFF")).toBe(true);
    expect(text.startsWith("\uFEFF\uFEFF")).toBe(false);
    expect(text.slice(1).split("\n")[0]).toMatch(/^section,measure,/);
  });

  it("writes the UEQ-S range with a plain minus, and no U+2212 anywhere", async () => {
    const withUeq = (s: LoadedSide): LoadedSide => ({ ...s, template: { ...s.template!, instruments: ["sus", "ueq_s"] } });
    state.sides[BEFORE] = withUeq(taskSide(BEFORE, "Transit ticket app", tasksOf("b", NAMES), 5, "before"));
    state.sides[AFTER] = withUeq(taskSide(AFTER, "Transit ticket app v2", tasksOf("a", NAMES), 4, "after"));
    state.search = { before: BEFORE, after: AFTER };
    render(<Page />);
    const { text } = await downloaded();
    const ueq = text.split("\n").filter((line) => line.includes("UEQ-S"));
    expect(ueq).toHaveLength(3);
    for (const line of ueq) expect(line.split(",")[5]).toBe("-3 to +3");
    expect(text).not.toContain(M);
  });

  /** One CSV line split into its cells, by the quoting rules of RFC 4180. */
  function cells(line: string): string[] {
    const out: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") {
        out.push(cell);
        cell = "";
      } else cell += c;
    }
    out.push(cell);
    return out;
  }

  it("quotes a task name that holds a comma and a double quote", async () => {
    const name = 'Pay with "Tap and go", then keep the receipt';
    const names = [name, ...NAMES.slice(1)];
    state.sides[BEFORE] = taskSide(BEFORE, "Transit ticket app", tasksOf("b", names), 5, "before");
    state.sides[AFTER] = taskSide(AFTER, "Transit ticket app v2", tasksOf("a", names), 4, "after");
    state.search = { before: BEFORE, after: AFTER };
    render(<Page />);
    const { text } = await downloaded();
    const lines = text.split("\n").filter((line) => line.includes("Tap and go"));
    // The task on each of the five measures.
    expect(lines).toHaveLength(5);
    const quoted = '"Pay with ""Tap and go"", then keep the receipt"';
    for (const line of lines) {
      expect(line).toContain(`,${quoted},${quoted},name,`);
      const row = cells(line);
      expect(row).toHaveLength(15);
      expect(row.slice(0, 5)).toEqual(["task", row[1], name, name, "name"]);
    }
  });

  it("offers the same table for Excel in Portuguese, with semicolons and decimal commas", async () => {
    const name = "Open v1.5; then pay";
    const names = [name, ...NAMES.slice(1)];
    state.sides[BEFORE] = taskSide(BEFORE, "Transit ticket app", tasksOf("b", names), 5, "before");
    state.sides[AFTER] = taskSide(AFTER, "Transit ticket app v2", tasksOf("a", names), 4, "after");
    state.search = { before: BEFORE, after: AFTER };
    render(<Page />);
    const { bytes, text } = await downloaded(PORTUGUESE);
    expect(vi.mocked(downloadBlob).mock.calls[0][1]).toBe(
      "compare-transit-ticket-app-vs-transit-ticket-app-v2-excel-pt.csv",
    );
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(text.startsWith("\uFEFF\uFEFF")).toBe(false);
    const lines = text.slice(1).trim().split("\n");
    expect(lines[0]).toBe(
      "section;measure;task_before;task_after;paired_by;unit;n_before;before;n_after;after;change;ci_low;ci_high;reading;method",
    );
    expect(lines).toHaveLength(1 + 1 + 5 * 5);
    // A semicolon in a name is quoted, and its "1.5" stays as written.
    expect(lines.filter((l) => l.includes(`;"${name}";"${name}";name;`))).toHaveLength(5);

    vi.mocked(downloadBlob).mockClear();
    const comma = await downloaded();
    const commaLines = comma.text.slice(1).trim().split("\n");
    // Line for line the same table: only the separator and the decimal mark differ.
    const time = (all: string[]) => all.find((l) => l.startsWith("task") && l.includes("s (change in %)"))!;
    expect(time(commaLines)).toMatch(/,\d+\.\d,/);
    expect(time(lines)).toMatch(/;\d+,\d;/);
    expect(time(lines)).not.toMatch(/;-?\d+\.\d+(;|$)/);
  });

  it("keeps the download off until both sides are loaded", () => {
    state.sides[BEFORE] = taskSide(BEFORE, "Transit ticket app", tasksOf("b", NAMES), 5, "before");
    state.search = { before: BEFORE, after: AFTER };
    state.loading.add(AFTER);
    render(<Page />);
    expect(downloadButton().disabled).toBe(true);
    fireEvent.keyDown(downloadButton(), { key: "Enter" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(downloadBlob).not.toHaveBeenCalled();
  });
});

describe("QuestionnaireComparison", () => {
  const tlx: ComparisonRow = {
    measure: "tlx",
    nBefore: 5,
    nAfter: 6,
    before: 59.999999999999986,
    after: 41.66666666666667,
    change: -18.333333333333314,
    low: -27.123456789,
    high: -9.54321,
    reading: "better",
    sides: { before: null, after: null },
  };
  const ueq: ComparisonRow = {
    measure: "ueq_overall",
    nBefore: 5,
    nAfter: 1,
    before: -0.3333333333333333,
    after: 1.125,
    change: null,
    low: null,
    high: null,
    reading: "too_few",
    sides: { before: null, after: null },
  };

  it("writes every number rounded, never as a raw float", () => {
    render(<QuestionnaireComparison rows={[tlx, ueq]} />);
    const table = screen.getByRole("table");
    expect(within(table).getByText("60.0")).toBeTruthy();
    expect(within(table).getByText("41.7")).toBeTruthy();
    expect(within(table).getByText(`${M}18.3`)).toBeTruthy();
    expect(within(table).getByText(`${M}27.1 to ${M}9.5`)).toBeTruthy();
    expect(within(table).getByText(`${M}0.33`)).toBeTruthy();
    expect(within(table).getByText("Too few to tell")).toBeTruthy();
    // Cell by cell: the text of two cells run together would look like a long float.
    for (const cell of within(table).getAllByRole("cell")) {
      expect(cell.textContent).not.toMatch(/\d\.\d{3,}/);
    }
  });

  it("has no SUS tiles without a SUS row", () => {
    render(<QuestionnaireComparison rows={[tlx]} />);
    expect(screen.queryByText("SUS before")).toBeNull();
  });
});

describe("the ways in", () => {
  const summary = {
    totalSessions: 3,
    avgCompletionRate: 80,
    avgTaskTime: 42,
    totalErrors: 2,
    avgSusScore: 70,
    susCi: null,
  };
  const analytics = (totalSessions: number) => ({
    summary: { ...summary, totalSessions },
    taskCompletion: [],
    timeEfficiency: [],
    errorsByType: [],
    errorsByTask: [],
    questionnaires: [],
  });

  it("Analytics opens the comparison with its template as Before", () => {
    state.analytics = analytics(0);
    render(<AnalyticsPage />);
    const link = screen.getByText("Compare two versions").closest("a")!;
    expect(link.getAttribute("href")).toBe("/analytics/compare");
    expect(JSON.parse(link.getAttribute("data-search")!)).toEqual({ before: BEFORE });
  });

  it("a template's Overview offers the comparison only with completed sessions", () => {
    state.analytics = analytics(0);
    const { unmount } = render(<TemplateOverviewTab templateId={BEFORE} />);
    expect(screen.queryByText("Compare with another version")).toBeNull();
    unmount();

    state.analytics = analytics(3);
    render(<TemplateOverviewTab templateId={BEFORE} />);
    const link = screen.getByText("Compare with another version").closest("a")!;
    expect(link.getAttribute("href")).toBe("/analytics/compare");
    expect(JSON.parse(link.getAttribute("data-search")!)).toEqual({ before: BEFORE });
  });
});
