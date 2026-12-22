import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentType, ReactElement, ReactNode } from "react";
import type { ComparableSession, ComparisonRow } from "@/lib/compare-versions";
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
  PageWrapper: ({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) => (
    <main>
      <h1>{title}</h1>
      <p>{description}</p>
      {children}
    </main>
  ),
}));
vi.mock("@/components/compare/version-dumbbell", () => ({ VersionDumbbell: () => null }));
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
