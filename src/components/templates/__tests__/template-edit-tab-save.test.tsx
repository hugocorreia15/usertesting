import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fakeTables, type FakeTables, type Row } from "@/hooks/__tests__/helpers/fake-tables";
import { emptyDefinition } from "@/lib/custom-instruments";

/** The edit tab with the real hooks over tables in memory, through a save that fails part of the way. */
const holder = vi.hoisted(() => ({ fake: null as unknown as FakeTables }));
vi.mock("@/lib/supabase", () => ({
  supabase: new Proxy({}, { get: (_t, key: string) => (holder.fake.client as Record<string, unknown>)[key] }),
}));
vi.mock("@/hooks/use-orgs", () => ({ useMyOrgs: () => ({ data: [] }) }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { TemplateEditTab } from "../template-edit-tab";
import { useTemplate } from "@/hooks/use-templates";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const TEMPLATE = "10000000-0000-4000-8000-000000000001";
const V1 = "30000000-0000-4000-8000-000000000001";
const FIELD = "40000000-0000-4000-8000-000000000001";

/** Reads of the template wait for this, so that one can be caught under way. */
let held: Promise<void>;
let release: () => void;

beforeEach(() => {
  holder.fake = fakeTables();
  held = Promise.resolve();
  release = () => {};
  const rows = (table: string) => structuredClone(holder.fake.tables[table] ?? []);
  holder.fake.tables = {
    templates: [
      {
        id: TEMPLATE,
        name: "Meters",
        instruments: [],
        task_groups: [],
        template_tasks: [],
        template_error_types: [],
        template_questions: [],
        // The fake embeds nothing, so the relations are read on demand.
        get template_participant_fields() {
          return rows("template_participant_fields");
        },
        get custom_instruments() {
          return rows("custom_instruments");
        },
      },
    ],
    template_participant_fields: [
      { id: FIELD, template_id: TEMPLATE, label: "Age", field_type: "number", options: null, sort_order: 0 },
    ],
    custom_instruments: [
      {
        ...emptyDefinition("en"),
        id: V1,
        template_id: TEMPLATE,
        sort_order: 0,
        revision: 1,
        archived_at: null,
        superseded_by: null,
        name: "Confidence",
        items: [1, 2].map((number) => ({
          number,
          text: `Statement ${number}.`,
          reversed: false,
          subscale: null,
          low_anchor: null,
          high_anchor: null,
        })),
      },
    ],
  };
  const client = holder.fake.client as { from: (table: string) => { then: (...a: unknown[]) => unknown } };
  const from = client.from;
  client.from = (table) => {
    const chain = from(table);
    if (table === "templates") {
      const then = chain.then;
      chain.then = (...args) => held.then(() => then(...args));
    }
    return chain;
  };
  const print = console.error;
  vi.spyOn(console, "error").mockImplementation((...args) => {
    if (args[0] !== "Template update failed:" && args[0] !== "Template save failed:") print(...args);
  });
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

/** The part of the template's page that matters: its read, and the tab that may be left. */
function Page({ open }: { open: boolean }) {
  const { data } = useTemplate(TEMPLATE);
  return data && open ? <TemplateEditTab template={data} /> : null;
}

function openPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const page = (open: boolean) => (
    <QueryClientProvider client={client}>
      <Page open={open} />
    </QueryClientProvider>
  );
  const { rerender } = render(page(true));
  return { leave: () => rerender(page(false)), comeBack: () => rerender(page(true)) };
}

const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save Changes" });
const save = () => fireEvent.click(saveButton());
const saveOver = () => vi.waitFor(() => expect(saveButton().disabled).toBe(false));
const questionnaires = () => holder.fake.tables.custom_instruments as Row[];

async function rename(to: string) {
  const trigger = await screen.findByRole("tab", { name: /Questionnaires/ });
  fireEvent.focus(trigger);
  fireEvent.mouseDown(trigger);
  fireEvent.click(screen.getByRole("button", { name: /^Confidence \d/ }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: to } });
}

async function showsName(name: string) {
  const trigger = await screen.findByRole("tab", { name: /Questionnaires/ });
  fireEvent.focus(trigger);
  fireEvent.mouseDown(trigger);
  expect(screen.getByRole("button", { name: new RegExp(`^${name} \\d`) })).toBeTruthy();
}

/** The participant fields are written last, after the questionnaires. */
const failAtTheEnd = () => holder.fake.failWrites.add("template_participant_fields");

describe("a save that fails after it stored a questionnaire", () => {
  it("is shown as stored by a form opened while the template is read again", async () => {
    const page = openPage();
    await rename("Confidence in paying");
    failAtTheEnd();
    holder.fake.before.set("upsert template_participant_fields", () => {
      held = new Promise((done) => (release = done));
    });
    save();
    await vi.waitFor(() => expect(holder.fake.before.size).toBe(0));
    page.leave();
    page.comeBack();
    expect(screen.queryByRole("button", { name: "Save Changes" })).toBeNull();
    expect(screen.getByText("Loading...")).toBeTruthy();
    release();
    await showsName("Confidence in paying");
  });

  it("is shown as stored by a form opened after it", async () => {
    const page = openPage();
    await rename("Confidence in paying");
    failAtTheEnd();
    save();
    await saveOver();
    page.leave();
    page.comeBack();
    await showsName("Confidence in paying");
  });

  it("does not open a form on the old copy when the template cannot be read again", async () => {
    const page = openPage();
    await rename("Confidence in paying");
    failAtTheEnd();
    holder.fake.before.set("upsert template_participant_fields", () => holder.fake.failReads.add("templates"));
    save();
    await saveOver();
    page.leave();
    page.comeBack();
    expect(screen.queryByRole("button", { name: "Save Changes" })).toBeNull();
    expect(
      screen.getByText("The template could not be read again. Check the connection and try again."),
    ).toBeTruthy();
    holder.fake.failReads.clear();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await showsName("Confidence in paying");
  });

  it("says why at once, without waiting for the template to be read", async () => {
    openPage();
    await rename("Confidence in paying");
    failAtTheEnd();
    holder.fake.before.set("upsert template_participant_fields", () => {
      held = new Promise(() => {});
    });
    toast.error.mockClear();
    save();
    await saveOver();
    expect(toast.error).toHaveBeenCalledWith("Failed to update template: could not write template_participant_fields");
  });

  it("can be repeated from the same form when a new version had been made", async () => {
    holder.fake.counts.set(V1, 3);
    openPage();
    await rename("Confidence in paying");
    expect(await screen.findByText(/Answered in 3 sessions/)).toBeTruthy();
    failAtTheEnd();
    save();
    await saveOver();
    const next = questionnaires().find((q) => !q.archived_at)!.id;
    expect(next).not.toBe(V1);
    expect(screen.getByText("Unsaved changes")).toBeTruthy();

    holder.fake.failWrites.clear();
    save();
    await vi.waitFor(() => expect(screen.getByText("All changes saved")).toBeTruthy());
    expect(questionnaires()).toHaveLength(2);
    expect(questionnaires().filter((q) => !q.archived_at)).toEqual([
      expect.objectContaining({ id: next, name: "Confidence in paying" }),
    ]);
    expect(screen.queryByText(/Answered in/)).toBeNull();
  });
});

describe("a save made without a connection", () => {
  it("says so in place of the form until the connection is back", async () => {
    const page = openPage();
    await rename("Confidence in paying");
    onlineManager.setOnline(false);
    save();
    await screen.findByRole("button", { name: "Saving..." });
    page.leave();
    page.comeBack();
    expect(screen.getByText("Your changes will be saved when the connection is back.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save Changes" })).toBeNull();
    onlineManager.setOnline(true);
    await showsName("Confidence in paying");
  });
});
