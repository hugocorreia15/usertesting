import { describe, expect, it } from "vitest";
import {
  leadingSignals,
  leadingTerms,
  reviewTemplate,
  summarizeReview,
} from "../protocol-review";
import { emptyDefinition } from "../custom-instruments";
import type { CustomInstrument, CustomItem, TemplateTask, TemplateWithRelations } from "@/types";

let seq = 0;
const task = (over: Partial<TemplateTask> = {}): TemplateTask => ({
  id: `t${++seq}`,
  template_id: "tpl",
  group_id: null,
  sort_order: seq,
  name: "Find yesterday's energy usage",
  description: "Done when the daily total for yesterday is on screen.",
  optimal_time_seconds: 45,
  optimal_actions: 3,
  is_practice: false,
  created_at: "",
  from_problem_id: null,
  ...over,
});

const template = (over: Partial<TemplateWithRelations> = {}): TemplateWithRelations =>
  ({
    id: "tpl",
    name: "Panel",
    description: null,
    user_id: "u",
    is_public: false,
    instruments: ["sus"],
    task_groups: [],
    template_tasks: [task(), task(), task()],
    template_error_types: [{ id: "e1", template_id: "tpl", code: "E1", label: "Nav", created_at: "" }],
    template_questions: [],
    template_participant_fields: [],
    ...over,
  }) as TemplateWithRelations;

const ids = (t: TemplateWithRelations) => reviewTemplate(t).map((f) => f.id);

describe("a well-formed template", () => {
  it("passes clean", () => {
    expect(ids(template())).toEqual([]);
  });
});

describe("leadingTerms", () => {
  it("flags interface nouns and procedural verbs", () => {
    expect(leadingTerms({ name: "Click the Settings tab", description: null }))
      .toEqual(expect.arrayContaining(["click", "tab"]));
  });

  it("flags quoted labels", () => {
    expect(leadingTerms({ name: "Open the 'Cloud Studies' page", description: null }))
      .toContain('"Cloud Studies"');
    expect(leadingTerms({ name: "Press \u201cExport\u201d", description: null }))
      .toContain('"Export"');
    expect(leadingTerms({ name: "Choose \u2018Save as\u2019", description: null }))
      .toContain('"Save as"');
  });

  it("does not read apostrophes inside words as quotes", () => {
    // Two possessives, one in the name and one in the description, used to
    // bracket the text between them and flag it as a quoted label.
    expect(
      leadingSignals({
        name: "Find last week's energy use",
        description: "Done when last week's total is on screen.",
      }).strong,
    ).toEqual([]);
    expect(
      leadingSignals({ name: "Check the user's profile", description: "Done when it's open." })
        .strong,
    ).toEqual([]);
  });

  it("still finds a quoted label next to a contraction", () => {
    expect(
      leadingSignals({ name: "Don't worry, just find 'Away mode'", description: null }).strong,
    ).toEqual(['"Away mode"']);
  });

  it("leaves goal-oriented wording alone", () => {
    // "open", "select", "choose" are ordinary goal verbs and are not flagged.
    expect(leadingTerms({ name: "Select a study to work on", description: "Open yesterday's recording." }))
      .toEqual([]);
  });

  it("separates procedure from mere mention", () => {
    // A hardware study legitimately says "panel"; only the verb makes it a walkthrough.
    expect(leadingSignals({ name: "Wake up the panel", description: null }))
      .toEqual({ strong: [], weak: ["panel"] });
    expect(leadingSignals({ name: "Tap the panel to wake it", description: null }).strong)
      .toEqual(["tap"]);
  });

  it("matches whole words only", () => {
    expect(leadingTerms({ name: "Establish a link between two recordings", description: null }))
      .toContain("link");
    expect(leadingTerms({ name: "Set the tablet up", description: null })).toEqual([]);
  });
});

describe("reviewTemplate", () => {
  it("stops at 'no tasks' rather than piling on", () => {
    expect(ids(template({ template_tasks: [] }))).toEqual(["no-tasks"]);
  });

  it("counts only measured tasks when judging study size", () => {
    const t = template({
      template_tasks: [task({ is_practice: true }), task(), task()],
    });
    expect(ids(t)).toContain("few-tasks");
  });

  it("names the tasks that lead the participant", () => {
    const t = template({
      template_tasks: [
        task({ name: "Tap the Export button" }),
        task(),
        task(),
      ],
    });
    const f = reviewTemplate(t).find((x) => x.id === "leading-task");
    expect(f?.severity).toBe("warn");
    expect(f?.taskIds).toHaveLength(1);
    // Quoted, so the author's own wording is visibly a quotation rather than
    // part of the platform's sentence. This matters most for a protocol
    // written in a language the interface does not speak.
    expect(f?.detail).toContain('"Tap the Export button"');
    expect(f?.detail).toMatch(/tap|button/);
  });

  it("quotes a task named as a sentence without colliding with the list", () => {
    const t = template({
      template_tasks: [
        task({ name: "Siga o tutorial e responda quando terminar.", description: null }),
        task({ name: "Cybersickness Pós-Experiência", description: null }),
        task(),
      ],
    });
    const f = reviewTemplate(t).find((x) => x.id === "no-success-criterion");
    // Before quoting this read "...terminar., Cybersickness...", which looks
    // like the platform lapsing into another language mid-sentence.
    expect(f?.detail).not.toContain(".,");
    expect(f?.detail).toContain('"Siga o tutorial e responda quando terminar"');
  });

  it("downgrades noun-only mentions to a note", () => {
    const t = template({
      template_tasks: [task({ name: "Wake up the panel" }), task(), task()],
    });
    const found = reviewTemplate(t);
    expect(found.map((f) => f.id)).toContain("interface-nouns");
    expect(found.map((f) => f.id)).not.toContain("leading-task");
    expect(found.find((f) => f.id === "interface-nouns")?.severity).toBe("info");
  });

  it("treats an empty description as a missing success criterion", () => {
    const t = template({
      template_tasks: [task({ description: "   " }), task(), task()],
    });
    expect(ids(t)).toContain("no-success-criterion");
  });

  it("does not require a criterion of a practice task", () => {
    const t = template({
      template_tasks: [task({ is_practice: true, description: null }), task(), task(), task()],
    });
    expect(ids(t)).not.toContain("no-success-criterion");
  });

  it("accepts either baseline as an optimal path", () => {
    const onlyTime = template({
      template_tasks: [task({ optimal_actions: null }), task(), task()],
    });
    const neither = template({
      template_tasks: [task({ optimal_actions: null, optimal_time_seconds: null }), task(), task()],
    });
    expect(ids(onlyTime)).not.toContain("no-baseline");
    expect(ids(neither)).toContain("no-baseline");
  });

  it("flags a missing error taxonomy as a warning", () => {
    const f = reviewTemplate(template({ template_error_types: [] })).find(
      (x) => x.id === "no-error-taxonomy",
    );
    expect(f?.severity).toBe("warn");
  });

  it("suggests a practice task once there is something to warm up for", () => {
    expect(ids(template())).not.toContain("no-practice-task");
    const four = template({ template_tasks: [task(), task(), task(), task()] });
    expect(ids(four)).toContain("no-practice-task");
    expect(ids(template({ template_tasks: [task(), task()] }))).not.toContain("no-practice-task");
  });

  it("notes when no questionnaire is administered", () => {
    expect(ids(template({ instruments: [] }))).toContain("no-instrument");
  });

  it("advises counterbalancing from four measured tasks", () => {
    expect(ids(template())).not.toContain("counterbalance");
    const four = template({ template_tasks: [task(), task(), task(), task()] });
    const f = reviewTemplate(four).find((x) => x.id === "counterbalance");
    expect(f?.severity).toBe("info");
    expect(f?.help).toBe("sessions");
  });

  it("flags long task text", () => {
    const long = Array(70).fill("word").join(" ");
    const t = template({ template_tasks: [task({ description: long }), task(), task()] });
    expect(ids(t)).toContain("long-task-text");
  });

  it("suggests groups for a long flat task list", () => {
    const six = template({ template_tasks: Array.from({ length: 6 }, () => task()) });
    expect(ids(six)).toContain("no-groups");
    const grouped = template({
      template_tasks: Array.from({ length: 6 }, () => task()),
      task_groups: [{ id: "g", template_id: "tpl", name: "Setup", sort_order: 0, created_at: "" }],
    });
    expect(ids(grouped)).not.toContain("no-groups");
  });

  it("links every finding to a help anchor and explains why", () => {
    const messy = template({
      template_tasks: [task({ name: "Click the menu", description: null, optimal_actions: null, optimal_time_seconds: null })],
      template_error_types: [],
      instruments: [],
    });
    for (const f of reviewTemplate(messy)) {
      expect(f.why.length).toBeGreaterThan(40);
      expect(["templates", "sessions", "live", "analytics"]).toContain(f.help);
    }
  });
});

describe("questionnaires the evaluator wrote", () => {
  const item = (number: number, text: string, subscale: string | null = null): CustomItem => ({
    number,
    text,
    reversed: false,
    subscale,
    low_anchor: null,
    high_anchor: null,
  });
  const own = (over: Partial<CustomInstrument> = {}): CustomInstrument => ({
    ...emptyDefinition("en"),
    id: "q1",
    template_id: "tpl",
    sort_order: 0,
    name: "Confidence with the ticket app",
    items: [item(1, "Buying a ticket was quick."), item(2, "I knew what I would pay.")],
    revision: 1,
    archived_at: null,
    superseded_by: null,
    created_at: "",
    ...over,
  });
  const review = (custom_instruments: CustomInstrument[], instruments = ["sus"]) =>
    reviewTemplate(template({ instruments, custom_instruments }));
  const find = (id: string, ...args: Parameters<typeof review>) =>
    review(...args).find((f) => f.id === id);

  it("notes a study that asks nothing else", () => {
    const found = review([own()], []);
    expect(found.map((f) => f.id)).toEqual(["own-questionnaire-only"]);
    expect(found[0]).toMatchObject({
      severity: "info",
      help: "questionnaires",
      title: "Only questionnaires you wrote",
      detail:
        '"Confidence with the ticket app" is the only questionnaire at the end. SUS, NASA-TLX and UEQ-S are switched off.',
    });
  });

  it("names them all when there are several", () => {
    expect(find("own-questionnaire-only", [own(), own({ id: "q2", name: "Paying" })], [])?.detail).toBe(
      '"Confidence with the ticket app" and "Paying" are the only questionnaires at the end. SUS, NASA-TLX and UEQ-S are switched off.',
    );
  });

  it("says nothing when a standard one is asked beside it", () => {
    expect(review([own()])).toEqual([]);
  });

  it("does not count an archived one, nor review its items", () => {
    const archived = own({
      archived_at: "2026-12-01T10:00:00Z",
      items: [item(1, "Quick and easy.", "Trust"), item(2, "I knew what I would pay.")],
    });
    expect(review([archived], []).map((f) => f.id)).toEqual(["no-instrument"]);
    expect(review([archived])).toEqual([]);
  });

  it("warns about a subscale of one item", () => {
    const one = own({
      items: [item(1, "a", "Finding"), item(2, "b", "Finding"), item(3, "c", "Trust")],
    });
    expect(find("single-item-subscale", [one])).toMatchObject({
      severity: "warn",
      help: "questionnaires",
      title: "1 subscale has only one item",
      detail: '"Trust" in "Confidence with the ticket app".',
    });
    const two = own({ items: [item(1, "a", "Finding"), item(2, "b", "Trust")] });
    expect(find("single-item-subscale", [two])).toMatchObject({
      title: "2 subscales have only one item",
      detail:
        '"Finding" in "Confidence with the ticket app" and "Trust" in "Confidence with the ticket app".',
    });
    const five = own({ name: "Paying", items: ["A", "B", "C", "D", "E"].map((s, i) => item(i + 1, "a", s)) });
    expect(find("single-item-subscale", [five])).toMatchObject({
      title: "5 subscales have only one item",
      detail: '"A" in "Paying", "B" in "Paying", "C" in "Paying" and 2 more.',
    });
  });

  it("does not add up subscales of the same name in two questionnaires", () => {
    const items = [item(1, "a", "Trust"), item(2, "b")];
    expect(find("single-item-subscale", [own({ items }), own({ id: "q2", items })])?.title).toBe(
      "2 subscales have only one item",
    );
  });

  it("notes an item that may ask two things at once", () => {
    const items = [item(1, "The app was quick and easy to use."), item(2, "Buying a ticket was quick.")];
    expect(find("double-barrelled-item", [own({ items })])).toMatchObject({
      severity: "info",
      help: "questionnaires",
      title: "1 item may ask two things at once",
      detail: '"The app was quick and easy to use". Fine if it is one idea.',
    });
  });

  it("quotes at most three of them", () => {
    const items = [1, 2, 3, 4].map((n) => item(n, `Quick or easy ${n}`));
    expect(find("double-barrelled-item", [own({ items })])).toMatchObject({
      title: "4 items may ask two things at once",
      detail: '"Quick or easy 1", "Quick or easy 2", "Quick or easy 3" and 1 more. Fine if it is one idea.',
    });
  });

  it("quotes the part of a long item that holds the joining word", () => {
    const detail = (text: string) =>
      find("double-barrelled-item", [own({ items: [item(1, text), item(2, "b")] })])!.detail;
    const long = "When I had chosen the ticket I needed for my journey, paying for it was quick and easy.";
    expect(detail(long)).toBe(
      '"…for my journey, paying for it was quick and easy". Fine if it is one idea.',
    );
    const middle = `${long.slice(0, -1)}, whatever the card I had with me on that particular day.`;
    expect(detail(middle)).toMatch(/^"…\S.* and .*\S…"\. Fine/);
    expect(detail(middle).length).toBeLessThan(85);
    // One that is in sight already is quoted from its start.
    expect(detail(`Quick and easy, ${"whatever the card I had with me, ".repeat(3)}`)).toMatch(/^"Quick and easy, /);
  });

  it.each([
    ["en", "The price was more or less clear.", false],
    ["en", "The price was more or less clear and fair.", true],
    ["en", "I needed one more or a cheaper ticket.", true],
    ["en", "I paid by card and/or phone.", true],
    ["pt", "O preço era mais ou menos claro.", false],
    ["pt", "O preço era mais ou menos claro e justo.", true],
    ["pt", "Paguei com cartão e/ou telemóvel.", true],
  ] as const)("in %s, %s asks two things: %s", (language, text, flagged) => {
    const q = own({ language, items: [item(1, text), item(2, "b")] });
    expect(!!find("double-barrelled-item", [q])).toBe(flagged);
  });

  it("reads each questionnaire in its own language", () => {
    const portuguese = (text: string) =>
      own({ language: "pt", items: [item(1, text), item(2, "Foi claro.")] });
    expect(find("double-barrelled-item", [portuguese("Foi rápido e fácil.")])).toBeDefined();
    expect(find("double-barrelled-item", [portuguese("Foi rápido ou fácil.")])).toBeDefined();
    expect(find("double-barrelled-item", [portuguese("A aplicação é rápida.")])).toBeUndefined();
    expect(
      find("double-barrelled-item", [own({ items: [item(1, "Plan e was clear."), item(2, "b")] })]),
    ).toBeUndefined();
  });
});

describe("summarizeReview", () => {
  it("splits warnings from notes", () => {
    const messy = template({ template_error_types: [], instruments: [] });
    expect(summarizeReview(reviewTemplate(messy))).toEqual({ warnings: 1, notes: 1 });
  });
});
