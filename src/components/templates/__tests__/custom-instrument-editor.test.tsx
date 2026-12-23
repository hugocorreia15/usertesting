import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { CustomInstrumentList, type CustomInstrumentItem } from "../custom-instrument-editor";
import { CustomInstrumentPreview } from "../custom-instrument-preview";
import { emptyDefinition } from "@/lib/custom-instruments";
import type { CustomInstrumentDefinition, CustomItem } from "@/types/database";

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const item = (text: string, over: Partial<CustomItem> = {}): CustomItem => ({
  number: 1,
  text,
  reversed: false,
  subscale: null,
  low_anchor: null,
  high_anchor: null,
  ...over,
});

const definition = (over: Partial<CustomInstrumentDefinition> = {}): CustomInstrumentDefinition => ({
  ...emptyDefinition("en"),
  name: "Confidence with the ticket app",
  items: [
    item("I knew which ticket to buy."),
    item("I worried about paying twice."),
    item("I knew that I had paid."),
    item("I would trust it with my card."),
  ].map((i, index) => ({ ...i, number: index + 1 })),
  ...over,
});

// The list is controlled, so a test needs something that holds its state.
let latest: CustomInstrumentItem[] = [];
beforeEach(() => {
  latest = [];
});
function Harness({ initial, counts }: { initial: CustomInstrumentItem[]; counts?: Map<string, number> }) {
  const [items, setItems] = useState(initial);
  latest = items;
  return <CustomInstrumentList items={items} onChange={setItems} answerCounts={counts} />;
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

/** Renders one saved questionnaire and opens its card. */
function openCard(over: Partial<CustomInstrumentDefinition> = {}, sessions = 0) {
  render(
    <Harness initial={[{ ...definition(over), key: "q1" }]} counts={new Map([["q1", sessions]])} />,
  );
  click(/^Confidence with the ticket app/);
}

/** Clicks a rating in the nth item of the preview, counted from 1. */
function rate(nth: number, score: number) {
  const form = screen.getByRole("region", { name: "What the participant sees" });
  fireEvent.click(within(form).getAllByRole("button", { name: new RegExp(`^Rating ${score} of`) })[nth - 1]);
}

describe("CustomInstrumentList", () => {
  it("a new questionnaire starts with two empty items on a 1 to 5 scale", () => {
    render(<Harness initial={[]} />);
    expect(screen.getByText(/^None yet\. Write one when/)).toBeTruthy();
    click("Add a questionnaire");

    expect(latest[0]).toMatchObject({ scale_min: 1, scale_max: 5, scoring: "mean" });
    expect(latest[0].items.map((i) => i.text)).toEqual(["", ""]);
    expect(screen.getByRole("button", { name: "1 to 5" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("Item 2 text")).toBeTruthy();
    expect(screen.queryByText(/^None yet/)).toBeNull();
  });

  it("both notes are always shown", () => {
    const notes = [/has not been validated/, /If an item asks about something personal/];
    render(<Harness initial={[]} />);
    for (const note of notes) expect(screen.getByText(note)).toBeTruthy();
    click("Add a questionnaire");
    for (const note of notes) expect(screen.getByText(note)).toBeTruthy();
  });

  it("new questionnaires get different keys", () => {
    render(<Harness initial={[]} />);
    click("Add a questionnaire");
    click("Add a questionnaire");
    expect(latest[0].key).toBeTruthy();
    expect(latest[0].key).not.toBe(latest[1].key);
  });

  it("adds one also where crypto.randomUUID is missing", () => {
    const real = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
    try {
      render(<Harness initial={[]} />);
      click("Add a questionnaire");
      expect(latest[0].key).toMatch(/^[0-9a-f-]{36}$/);
    } finally {
      if (real) Object.defineProperty(crypto, "randomUUID", real);
      else delete (crypto as { randomUUID?: unknown }).randomUUID;
    }
  });

  it("says in the header what the questionnaire holds", () => {
    openCard({ scoring: "sum" });
    expect(screen.getByText("4 items, scale 1 to 5, total")).toBeTruthy();
  });

  it("marking item 2 reversed and clicking 5 on it in the preview shows Counts as 1", () => {
    openCard();
    fireEvent.click(screen.getByRole("checkbox", { name: "Item 2 reversed" }));
    expect(latest[0].items[1].reversed).toBe(true);
    rate(1, 5);
    expect(screen.queryByText(/^Counts as/)).toBeNull();
    rate(2, 5);

    // Beside the item it is about.
    const card = screen.getByText("Counts as 1").closest('[data-slot="card"]')!;
    expect(card.textContent).toContain("I worried about paying twice.");
  });

  it("marking an answered item reversed shows Counts as 1 at once", () => {
    openCard();
    rate(2, 5);
    expect(screen.queryByText(/^Counts as/)).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Item 2 reversed" }));
    expect(screen.getByText("Counts as 1")).toBeTruthy();
  });

  it("the score help says Total runs from 4 to 20 with 4 items", () => {
    openCard();
    const help = "Average keeps the score on the scale, 1 to 5. Total runs from 4 to 20 with these 4 items.";
    expect(screen.getByText(help)).toBeTruthy();
    click("Add item");
    expect(screen.getByText(/Total runs from 5 to 25 with these 5 items\./)).toBeTruthy();
  });

  it("switching to Portuguese replaces untouched end labels and keeps edited ones", () => {
    openCard({ high_anchor: "Completely sure" });
    click("Portuguese");
    expect(latest[0]).toMatchObject({
      key: "q1",
      language: "pt",
      low_anchor: "Discordo totalmente",
      high_anchor: "Completely sure",
    });
  });

  it("an answered questionnaire shows the answered note, with 1 session in the singular", () => {
    openCard({}, 3);
    expect(screen.getByText(/^Answered in 3 sessions\. Those answers stay with this version\./)).toBeTruthy();
    cleanup();
    openCard({}, 1);
    expect(screen.getByText(/^Answered in 1 session\. Those answers stay/)).toBeTruthy();
    cleanup();
    openCard({}, 0);
    expect(screen.queryByText(/^Answered in/)).toBeNull();
  });

  it("asks before removing an answered questionnaire", () => {
    openCard({}, 3);
    click("Remove Confidence with the ticket app, 3 responses recorded");
    expect(latest).toHaveLength(1);
    click("Remove from the protocol");
    expect(latest).toHaveLength(0);
  });

  it("move up swaps two items, renumbers them and keeps the focus", () => {
    openCard();
    const press = (name: string) => {
      const button = screen.getByRole("button", { name });
      button.focus();
      fireEvent.click(button);
    };
    const focused = () => document.activeElement?.getAttribute("aria-label");
    press("Move item 3 up");
    expect(latest[0].items.map((i) => [i.number, i.text])).toEqual([
      [1, "I knew which ticket to buy."],
      [2, "I knew that I had paid."],
      [3, "I worried about paying twice."],
      [4, "I would trust it with my card."],
    ]);
    // The focus goes with the item, so that pressing again carries it on.
    expect(focused()).toBe("Move item 2 up");
    press("Move item 2 up");
    expect(latest[0].items[0].text).toBe("I knew that I had paid.");

    // At the top the button keeps the focus and does nothing.
    expect(focused()).toBe("Move item 1 up");
    const before = latest;
    press("Move item 1 up");
    expect(latest).toBe(before);
  });

  it("removing the last item leaves the focus on the one before it", () => {
    openCard();
    click("Remove item 4");
    expect(latest[0].items).toHaveLength(3);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove item 3");
    click("Remove item 1");
    expect(latest[0].items.map((i) => i.number)).toEqual([1, 2]);
  });

  it("takes another scale, and shows no preview while it cannot be used", () => {
    openCard();
    click("Other");
    expect(latest[0].scale_max).toBe(5);
    const preview = within(screen.getByRole("region", { name: "What the participant sees" }));
    for (const value of ["", "0", "1", "2.5", "12", "900000000"]) {
      fireEvent.change(screen.getByLabelText("Ends at"), { target: { value } });
      expect(preview.queryByRole("button")).toBeNull();
      expect(preview.getByText("The scale has to go up in whole numbers, by 1 to 10 steps.")).toBeTruthy();
      expect(screen.getByLabelText("Ends at").getAttribute("aria-invalid")).toBe("true");
    }
    fireEvent.change(screen.getByLabelText("Ends at"), { target: { value: "4" } });
    expect(screen.getAllByRole("button", { name: "Rating 4 of 4" })).toHaveLength(4);
    click("0 to 10");
    expect(latest[0]).toMatchObject({ scale_min: 0, scale_max: 10 });
    expect(screen.queryByLabelText("Ends at")).toBeNull();
  });

  it("gives an item end labels of its own, and takes them away", () => {
    openCard();
    const own = screen.getByRole("checkbox", { name: "Item 1 own end labels" });
    fireEvent.click(own);
    fireEvent.change(screen.getByLabelText("Item 1 low end label"), { target: { value: "Lost" } });
    expect(latest[0].items[0].low_anchor).toBe("Lost");
    fireEvent.click(own);
    expect(latest[0].items[0]).toMatchObject({ low_anchor: null, high_anchor: null });
  });

  it("offers the subscale names already used, each once", () => {
    openCard({
      items: [item("a", { subscale: "Trust" }), item("b", { subscale: " Trust " }), item("c", { subscale: "Finding" })],
    });
    const list = document.getElementById(screen.getByLabelText("Item 1 subscale").getAttribute("list")!)!;
    expect([...list.querySelectorAll("option")].map((o) => o.value)).toEqual(["Trust", "Finding"]);
  });
});

describe("CustomInstrumentPreview", () => {
  const scored = definition({
    items: [item("a", { subscale: "Finding " }), item("b", { subscale: "Trust", reversed: true })],
  });

  it("shows the score and the subscales once every item is answered", () => {
    render(<CustomInstrumentPreview definition={scored} />);
    rate(1, 5);
    expect(screen.queryByText(/^With these answers/)).toBeNull();
    rate(2, 2);
    expect(
      screen.getByText("With these answers: average 4.50. Finding 5.00, Trust 4.00."),
    ).toBeTruthy();
  });

  it("holds the form in a plain block, where it takes the whole width", () => {
    render(<CustomInstrumentPreview definition={scored} />);
    const root = screen.getByRole("heading", { name: scored.name }).parentElement!.parentElement!;
    expect(root.parentElement!.className).not.toMatch(/(^|\s|:)(inline-)?(flex|grid)(\s|$)/);
  });

  it("keeps the answers while words, labels, reversal, subscales, language or score change", () => {
    const [first, second] = scored.items;
    const { rerender } = render(<CustomInstrumentPreview definition={{ ...scored, items: [first, { ...second, reversed: false }] }} />);
    rate(1, 5);
    rate(2, 5);
    expect(screen.queryByText(/^Counts as/)).toBeNull();
    const changes: Partial<CustomInstrumentDefinition>[] = [
      scored,
      { items: [{ ...first, text: "Reworded" }, second] },
      { items: [first, { ...second, subscale: "Paying" }] },
      { items: [first, { ...second, low_anchor: "Never", high_anchor: "Always" }] },
      { low_anchor: "No", high_anchor: "Yes" },
      { language: "pt", instructions: "Escolha." },
      { scoring: "sum" },
    ];
    for (const change of changes) {
      rerender(<CustomInstrumentPreview definition={{ ...scored, ...change }} />);
      expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(2);
      expect(screen.getByText("Counts as 1")).toBeTruthy();
      expect(screen.getByText(/^With these answers/)).toBeTruthy();
    }
  });

  it("starts again when the scale, or the number or order of the items, changes", () => {
    const [first, second] = scored.items;
    const changes: Partial<CustomInstrumentDefinition>[] = [
      { scale_max: 7 },
      { scale_min: 0 },
      { items: [first] },
      { items: [first, second, item("c")] },
      { items: [second, first] },
    ];
    for (const change of changes) {
      const { rerender } = render(<CustomInstrumentPreview definition={scored} />);
      rate(1, 5);
      rate(2, 5);
      rerender(<CustomInstrumentPreview definition={{ ...scored, ...change }} />);
      expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
      expect(screen.queryByText(/^With these answers|^Counts as/)).toBeNull();
      cleanup();
    }
  });

  it("starts again when a reworded item is then moved", () => {
    const [first, second] = scored.items;
    const reworded = { ...first, text: "Reworded" };
    const { rerender } = render(<CustomInstrumentPreview definition={scored} />);
    rate(1, 5);
    rerender(<CustomInstrumentPreview definition={{ ...scored, items: [reworded, second] }} />);
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(1);
    rerender(<CustomInstrumentPreview definition={{ ...scored, items: [second, reworded] }} />);
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  });

  it("does not bring the answers back when a change is undone", () => {
    const { rerender } = render(<CustomInstrumentPreview definition={scored} />);
    rate(1, 5);
    rate(2, 5);
    rerender(<CustomInstrumentPreview definition={{ ...scored, scale_max: 7 }} />);
    rerender(<CustomInstrumentPreview definition={scored} />);
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
    expect(screen.queryByText(/^With these answers|^Counts as/)).toBeNull();
  });
});
