import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { emptyDefinition } from "@/lib/custom-instruments";

/** What the two template forms send about the questionnaires an evaluator wrote. */
const mutateAsync = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/hooks/use-templates", async (original) => ({
  ...(await original<typeof import("@/hooks/use-templates")>()),
  useUpdateTemplate: () => ({ mutateAsync }),
  useCreateTemplate: () => ({ mutateAsync }),
}));
vi.mock("@/hooks/use-orgs", () => ({ useMyOrgs: () => ({ data: [] }) }));
vi.mock("@/hooks/use-answer-counts", () => ({ useAnswerCounts: () => ({ data: undefined }) }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({ options }),
  useNavigate: () => vi.fn(),
  useBlocker: () => ({ status: "idle" }),
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { TemplateEditTab } from "../template-edit-tab";
import { Route } from "@/routes/templates/new";

const NewPage = Route.options.component as ComponentType;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const EXPECTED = ["Template update failed:", "Template create failed:", "Template save failed:"];

const renderTab = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TemplateEditTab template={template} />
    </QueryClientProvider>,
  );
beforeEach(() => {
  vi.clearAllMocks();
  // What the forms log about a failed save; anything else is still printed.
  const print = console.error;
  vi.spyOn(console, "error").mockImplementation((...args) => {
    if (!EXPECTED.includes(args[0])) print(...args);
  });
  mutateAsync.mockResolvedValue(new Map());
});

const DEFINITION = {
  ...emptyDefinition("en"),
  name: "Confidence",
  items: [1, 2].map((number) => ({
    number,
    text: `Statement ${number}.`,
    reversed: false,
    subscale: null,
    low_anchor: null,
    high_anchor: null,
  })),
};

const template = {
  id: "t1",
  name: "Meters",
  instruments: [],
  template_tasks: [],
  task_groups: [],
  template_error_types: [],
  template_questions: [],
  template_participant_fields: [],
  custom_instruments: [
    { ...DEFINITION, id: "c1", template_id: "t1", sort_order: 0, revision: 2, archived_at: null, superseded_by: null, created_at: "" },
  ],
} as never;

const selectTab = (name: RegExp) => {
  const trigger = screen.getByRole("tab", { name });
  fireEvent.focus(trigger);
  fireEvent.mouseDown(trigger);
  fireEvent.click(trigger);
};

async function save(label = "Save Changes", call = mutateAsync.mock.calls.length) {
  fireEvent.click(screen.getByRole("button", { name: label }));
  await vi.waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(call + 1));
  await vi.waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>("button", { name: label }).disabled).toBe(false),
  );
  return mutateAsync.mock.calls[call][0];
}

const openCard = () => {
  selectTab(/Questionnaires/);
  fireEvent.click(screen.getByRole("button", { name: /^Confidence/ }));
};
const rename = (to: string) => fireEvent.change(screen.getByLabelText("Name"), { target: { value: to } });

describe("saving from the edit tab", () => {
  it("does not mention questionnaires nobody touched", async () => {
    renderTab();
    fireEvent.change(screen.getByLabelText("Template Name"), { target: { value: "Meters 2" } });
    expect(await save()).not.toHaveProperty("custom_instruments");
  });

  it("sends an edited section whole, with the ids and the order", async () => {
    renderTab();
    openCard();
    rename("Confidence in paying");
    fireEvent.click(screen.getByRole("button", { name: "Add a questionnaire" }));
    fireEvent.click(screen.getAllByRole("button", { name: /^Remove Untitled/ })[0]);
    expect((await save()).custom_instruments).toEqual([
      { ...DEFINITION, name: "Confidence in paying", id: "c1", sort_order: 0 },
    ]);
  });

  it("sends an empty list once the last one is removed", async () => {
    renderTab();
    selectTab(/Questionnaires/);
    fireEvent.click(screen.getByRole("button", { name: "Remove Confidence" }));
    expect((await save()).custom_instruments).toEqual([]);
  });

  it("shows the database's message after a refused save, and sends the section again", async () => {
    const message = "Somebody has just answered a questionnaire you removed. Save again to archive it.";
    mutateAsync.mockRejectedValueOnce({ message, code: "P0001" });
    renderTab();
    selectTab(/Questionnaires/);
    fireEvent.click(screen.getByRole("button", { name: "Remove Confidence" }));
    await save();
    expect(toast.error).toHaveBeenCalledWith(`Failed to update template: ${message}`);
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    expect((await save()).custom_instruments).toEqual([]);
    expect(screen.getByText("All changes saved")).toBeTruthy();
  });

  it("names a new version by its own id at the next save", async () => {
    mutateAsync.mockResolvedValueOnce(new Map([["c1", "v2"]]));
    renderTab();
    openCard();
    rename("Second wording");
    await save();
    rename("Third wording");
    expect((await save()).custom_instruments).toEqual([expect.objectContaining({ id: "v2", name: "Third wording" })]);
  });
});

describe("creating a template", () => {
  it("always sends the questionnaires, none included", async () => {
    mutateAsync.mockResolvedValue({ id: "t2" });
    render(<NewPage />);
    fireEvent.change(screen.getByLabelText("Template Name"), { target: { value: "Meters" } });
    expect((await save("Create Template")).custom_instruments).toEqual([]);
  });

  it("stays unsaved and shows the message when it fails", async () => {
    mutateAsync.mockRejectedValue({ message: "permission denied" });
    render(<NewPage />);
    fireEvent.change(screen.getByLabelText("Template Name"), { target: { value: "Meters" } });
    await save("Create Template");
    expect(toast.error).toHaveBeenCalledWith("Failed to create template: permission denied");
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });
});

describe("telling the page what is not saved", () => {
  it("is told of a change, that a failed save keeps it, that a good one ends it, and when the form goes", async () => {
    const told = vi.fn();
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <TemplateEditTab template={template} onUnsaved={told} />
      </QueryClientProvider>,
    );
    const last = () => told.mock.calls.slice(-1)[0]?.[0];
    expect(last()).toBe(false);
    const field = screen.getByDisplayValue((template as { name: string }).name);
    fireEvent.change(field, { target: { value: "Renamed" } });
    expect(last()).toBe(true);
    mutateAsync.mockRejectedValueOnce(new Error("down"));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(last()).toBe(true);
    fireEvent.click(await screen.findByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(last()).toBe(false));
    fireEvent.change(field, { target: { value: "Again" } });
    expect(last()).toBe(true);
    view.unmount();
    expect(last()).toBe(false);
  });
});
