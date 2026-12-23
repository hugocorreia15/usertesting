import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TemplateForm } from "../template-form";
import { emptyDefinition } from "@/lib/custom-instruments";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

// No vitest setup file in this project, so cleanup is explicit.
afterEach(cleanup);

// jsdom has no ResizeObserver; Radix measures its checkbox indicator with one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const renderForm = (onSubmit = vi.fn().mockResolvedValue(undefined)) => {
  render(<TemplateForm onSubmit={onSubmit} submitLabel="Save Template" />);
  return onSubmit;
};

// Radix tabs activate on focus and pointer events, not on a bare click, so a
// plain fireEvent.click leaves the panel unchanged in jsdom.
const selectTab = (name: RegExp | string) => {
  const trigger = screen.getByRole("tab", { name });
  fireEvent.focus(trigger);
  fireEvent.mouseDown(trigger);
  fireEvent.click(trigger);
  return trigger;
};

describe("TemplateForm sections", () => {
  it("says what a GitHub repository link is for", () => {
    renderForm();
    const hint = screen.getByText(
      "With a GitHub address, problems from an inspection or a test can be opened as issues there.",
    );
    expect(hint.parentElement).toBe(screen.getByLabelText("Repository URL (optional)").parentElement);
  });

  it("opens on Basics with the other sections closed", () => {
    renderForm();
    expect(screen.getByLabelText("Template Name")).toBeTruthy();
    // "Error Types" is also a tab label, so identify the panel by its control.
    expect(screen.queryByRole("button", { name: /Add Error Type/i })).toBeNull();
  });

  it("shows one section at a time", () => {
    renderForm();
    selectTab(/Error Types/);
    expect(screen.queryByLabelText("Template Name")).toBeNull();
    expect(screen.getByRole("button", { name: /Add Error Type/i })).toBeTruthy();
  });

  it("keeps edits when moving between sections", () => {
    // The whole point of splitting the form: switching sections unmounts the
    // previous one, so the values have to live above it.
    renderForm();
    fireEvent.change(screen.getByLabelText("Template Name"), {
      target: { value: "Checkout study" },
    });

    selectTab(/Tasks/);
    selectTab(/Basics/);

    expect(
      (screen.getByLabelText("Template Name") as HTMLInputElement).value,
    ).toBe("Checkout study");
  });

  it("reports unsaved changes once something is edited", () => {
    renderForm();
    expect(screen.getByText("All changes saved")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Template Name"), {
      target: { value: "Checkout study" },
    });

    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });

  it("returns to Basics when saving without a name", () => {
    // The required field is on Basics, which may not be the open section.
    const onSubmit = renderForm();
    selectTab(/Error Types/);
    expect(screen.queryByLabelText("Template Name")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Save Template" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Template Name")).toBeTruthy();
  });

  it("submits the whole form, not just the open section", async () => {
    const onSubmit = renderForm();
    fireEvent.change(screen.getByLabelText("Template Name"), {
      target: { value: "Checkout study" },
    });
    selectTab(/Questionnaires/);
    fireEvent.click(screen.getByRole("button", { name: "Save Template" }));

    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ name: "Checkout study" });
  });
});

describe("TemplateForm during-task questions", () => {
  const loaded = (timing?: "during" | "after") =>
    ({
      id: "t1",
      name: "Meters",
      description: null,
      repo_url: null,
      is_public: false,
      consent_text: null,
      instruments: [],
      task_groups: [{ id: "g1", name: "Main", sort_order: 0 }],
      template_tasks: [
        {
          id: "k1",
          name: "Read the meters",
          description: null,
          group_id: "g1",
          optimal_time_seconds: null,
          optimal_actions: null,
          is_practice: false,
          sort_order: 0,
          task_questions: [
            {
              id: "q1",
              question_text: "Meter 1",
              question_type: "number",
              options: null,
              rating_min: null,
              rating_max: null,
              sort_order: 0,
              ...(timing ? { answer_timing: timing } : {}),
            },
          ],
        },
      ],
      template_error_types: [],
      template_questions: [],
      template_participant_fields: [],
    }) as never;

  const save = async (initial: never) => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<TemplateForm initial={initial} onSubmit={onSubmit} submitLabel="Save Template" />);
    fireEvent.click(screen.getByRole("button", { name: "Save Template" }));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    return onSubmit.mock.calls[0][0].tasks[0].task_questions[0];
  };

  it("passes a loaded during-task question through unchanged", async () => {
    expect((await save(loaded("during"))).answer_timing).toBe("during");
  });

  it("reads a question without a timing as at the end", async () => {
    expect((await save(loaded())).answer_timing).toBe("after");
  });
});

describe("TemplateForm questionnaires you write", () => {
  const NAME = "Confidence with the ticket app";
  const stored = (id: string, name: string, sort_order: number, over: object = {}) => ({
    id,
    template_id: "t1",
    sort_order,
    revision: 1,
    archived_at: null,
    superseded_by: null,
    created_at: "2026-01-01T00:00:00Z",
    ...emptyDefinition("en"),
    name,
    items: [1, 2].map((number) => ({
      number,
      text: `Statement ${number}.`,
      reversed: false,
      subscale: null,
      low_anchor: null,
      high_anchor: null,
    })),
    ...over,
  });
  const template = (custom_instruments?: object[]) =>
    ({
      id: "t1",
      name: "Meters",
      instruments: ["sus"],
      template_tasks: [],
      template_error_types: [],
      template_questions: [],
      template_participant_fields: [],
      ...(custom_instruments && { custom_instruments }),
    }) as never;

  const open = (custom?: object[], onSubmit = vi.fn().mockResolvedValue(undefined), answerCounts?: Map<string, number>) => {
    render(
      <TemplateForm
        initial={template(custom)}
        onSubmit={onSubmit}
        submitLabel="Save Template"
        answerCounts={answerCounts}
      />,
    );
    return onSubmit;
  };
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Template" }));
  const sent = async (onSubmit: ReturnType<typeof vi.fn>, call = 0) => {
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(call + 1));
    // The button is enabled again once the save is over.
    await vi.waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save Template" }).disabled).toBe(false),
    );
    return onSubmit.mock.calls[call];
  };
  const rename = (from: string, to: string) => {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${from}`) }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: to } });
  };

  it("has the two parts, the validated ones first", () => {
    open([]);
    selectTab(/Questionnaires/);
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(headings).toEqual(["Validated questionnaires", "Questionnaires you write"]);
  });

  // jsdom lays nothing out, so the class is what can be checked.
  it("keeps the hidden inputs of the validated checkboxes inside their labels", () => {
    open([]);
    selectTab(/Questionnaires/);
    for (const box of screen.getAllByRole("checkbox")) {
      expect(box.closest("label")?.className.split(" ")).toContain("relative");
    }
  });

  it("refuses to save a questionnaire with one item, opens Questionnaires and names it", () => {
    const onSubmit = open([stored("c1", NAME, 0, { items: stored("x", "x", 0).items.slice(0, 1) })]);
    selectTab(/Questionnaires/);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${NAME}`) }));
    fireEvent.change(screen.getByLabelText("Low end label"), { target: { value: "Never" } });
    selectTab(/Basics/);
    save();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("tab", { name: /Questionnaires/ }).getAttribute("aria-selected")).toBe("true");
    expect(toastError).toHaveBeenLastCalledWith(`"${NAME}" is not ready to save: Write at least 2 items.`);
  });

  it("says a questionnaire has no name", () => {
    const onSubmit = renderForm();
    fireEvent.change(screen.getByLabelText("Template Name"), { target: { value: "Meters" } });
    selectTab(/Questionnaires/);
    fireEvent.click(screen.getByRole("button", { name: "Add a questionnaire" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Template" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenLastCalledWith(
      "A questionnaire without a name is not ready to save: Give the questionnaire a name.",
    );
  });

  it("does not hold up another change over a stored questionnaire nobody touched", async () => {
    const onSubmit = open([stored("c1", NAME, 0, { items: [] })]);
    fireEvent.change(screen.getByLabelText("Template Name"), { target: { value: "Meters 2" } });
    save();
    expect((await sent(onSubmit))[1]).toEqual({ ownQuestionnaires: false });
  });

  it("submits questionnaires with their keys, in order", async () => {
    const onSubmit = open([stored("c2", "Second", 1), stored("c1", "First", 0)]);
    save();
    const [data] = await sent(onSubmit);
    expect(data.custom_instruments.map((q: { key: string }) => q.key)).toEqual(["c1", "c2"]);
    expect(Object.keys(data.custom_instruments[0]).sort()).toEqual(
      ["key", ...Object.keys(emptyDefinition("en"))].sort(),
    );
  });

  it("opens with the active questionnaires only", async () => {
    const onSubmit = open([stored("c0", "Old", 0, { archived_at: "2026-01-01T00:00:00Z" }), stored("c1", "First", 0)]);
    selectTab(/Questionnaires/);
    expect(screen.queryByText("Old")).toBeNull();
    save();
    const [data] = await sent(onSubmit);
    expect(data.custom_instruments.map((q: { name: string }) => q.name)).toEqual(["First"]);
  });

  it("counts the questionnaires written in the section's number", () => {
    open([stored("c1", "First", 0), stored("c2", "Second", 1)]);
    expect(screen.getByRole("tab", { name: /Questionnaires/ }).textContent).toBe("Questionnaires3");
  });

  it("opens a template without the field and submits an empty list", async () => {
    const onSubmit = open();
    save();
    expect((await sent(onSubmit))[0].custom_instruments).toEqual([]);
    expect(screen.getByText("All changes saved")).toBeTruthy();
  });

  it("says whether the section was edited since it opened or was last saved", async () => {
    const onSubmit = open([stored("c1", "First", 0)]);
    save();
    expect((await sent(onSubmit))[1]).toEqual({ ownQuestionnaires: false });
    selectTab(/Questionnaires/);
    rename("First", "First, reworded");
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    save();
    expect((await sent(onSubmit, 1))[1]).toEqual({ ownQuestionnaires: true });
    expect(screen.getByText("All changes saved")).toBeTruthy();
    save();
    expect((await sent(onSubmit, 2))[1]).toEqual({ ownQuestionnaires: false });
  });

  it("still counts as unsaved and edited after a failed save, even when the change is undone", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    const onSubmit = open([stored("c1", "First", 0)], vi.fn().mockRejectedValueOnce(new Error("no")).mockResolvedValue(undefined));
    selectTab(/Questionnaires/);
    rename("First", "Changed");
    save();
    await sent(onSubmit);
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "First" } });
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    save();
    expect((await sent(onSubmit, 1))[1]).toEqual({ ownQuestionnaires: true });
    expect(screen.getByText("All changes saved")).toBeTruthy();
  });

  it("sends the stored ids after a save that changed them, and keeps the card open", async () => {
    const onSubmit = open(
      [stored("c1", "First", 0)],
      vi.fn().mockResolvedValueOnce(new Map([["c1", "v2"]])).mockResolvedValueOnce(new Map([["v2", "v3"]])).mockResolvedValue(undefined),
      new Map([["c1", 3], ["v3", 2]]),
    );
    selectTab(/Questionnaires/);
    rename("First", "Second wording");
    expect(screen.getByText(/Answered in 3 sessions/)).toBeTruthy();
    save();
    expect((await sent(onSubmit))[0].custom_instruments[0].key).toBe("c1");
    // Still open, and the new version holds no answers.
    expect(screen.getByLabelText("Name")).toBeTruthy();
    expect(screen.queryByText(/Answered in/)).toBeNull();
    expect(screen.getByText("All changes saved")).toBeTruthy();
    save();
    expect((await sent(onSubmit, 1))[0].custom_instruments[0].key).toBe("v2");
    expect(screen.getByText(/Answered in 2 sessions/)).toBeTruthy();
    save();
    expect((await sent(onSubmit, 2))[0].custom_instruments[0].key).toBe("v3");
  });

  const statements = (count: number) => stored("x", "x", 0).items.slice(0, count);
  const card = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name} \\d`) });

  it("opens the refused questionnaire's card and moves the focus to it", () => {
    open([stored("c1", "First", 0), stored("c2", "Second", 1, { items: statements(1) })]);
    selectTab(/Questionnaires/);
    rename("Second", "Second wording");
    fireEvent.click(card("Second wording"));
    selectTab(/Basics/);
    save();
    expect(card("Second wording").getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(card("Second wording"));
    expect(card("First").getAttribute("aria-expanded")).toBe("false");
    // Refused again without leaving the section: the focus comes back.
    screen.getByRole<HTMLButtonElement>("button", { name: "Save Template" }).focus();
    fireEvent.click(card("Second wording"));
    save();
    expect(card("Second wording").getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(card("Second wording"));
    // Coming back to the section later takes the focus nowhere.
    selectTab(/Basics/);
    selectTab(/Questionnaires/);
    expect(document.activeElement).not.toBe(card("Second wording"));
  });

  it("tells two questionnaires without a name apart by the focus", () => {
    open([stored("c1", "", 0), stored("c2", "", 1)]);
    selectTab(/Questionnaires/);
    fireEvent.click(screen.getByRole("button", { name: "Add a questionnaire" }));
    save();
    const [first, second, added] = screen.getAllByRole("button", { name: /^Untitled questionnaire \d/ });
    expect(document.activeElement).toBe(first);
    expect([second, added]).not.toContain(document.activeElement);
  });

  it.each(["Source (optional)", "Instructions (optional)", "Item 1 subscale"])(
    "is not edited after typing in %s and clearing it again",
    async (label) => {
      const onSubmit = open([stored("c1", "First", 0, { instructions: null })]);
      selectTab(/Questionnaires/);
      fireEvent.click(card("First"));
      fireEvent.change(screen.getByLabelText(label), { target: { value: "x" } });
      expect(screen.getByText("Unsaved changes")).toBeTruthy();
      fireEvent.change(screen.getByLabelText(label), { target: { value: "" } });
      expect(screen.getByText("All changes saved")).toBeTruthy();
      save();
      expect((await sent(onSubmit))[1]).toEqual({ ownQuestionnaires: false });
    },
  );

  it("logs why a save failed", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const reason = new Error("no");
    const onSubmit = open([], vi.fn().mockRejectedValue(reason));
    save();
    await sent(onSubmit);
    expect(log).toHaveBeenCalledWith("Template save failed:", reason);
    log.mockRestore();
  });
});
