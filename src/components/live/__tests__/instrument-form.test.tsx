import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { InstrumentForm } from "../instrument-form";
import { toInstrumentDef } from "@/lib/custom-instruments";
import { NASA_TLX, UEQ_S } from "@/lib/instruments";
import type { CustomInstrument } from "@/types/database";

afterEach(cleanup);

/** The evaluator wrote this one in Portuguese, on a 0 to 10 scale. */
const ticketApp = toInstrumentDef({
  id: "q1",
  name: "Confiança na bilhética",
  instructions: "Sobre a aplicação de bilhetes.",
  language: "pt",
  scale_min: 0,
  scale_max: 10,
  low_anchor: "Nada confiante",
  high_anchor: "Muito confiante",
  revision: 1,
  items: [
    { number: 1, text: "O bilhete foi pago." },
    { number: 2, text: "O bilhete é válido." },
  ],
} as CustomInstrument);

const form = (props: Partial<Parameters<typeof InstrumentForm>[0]> = {}) =>
  render(<InstrumentForm def={ticketApp} onSubmit={() => {}} {...props} />);

/** The buttons of the item whose prompt is given. */
const ratings = (prompt: string) =>
  [...screen.getByText(prompt).closest('[data-slot="card"]')!.querySelectorAll("button")];

describe("InstrumentForm", () => {
  it("renders 11 buttons, 0 to 10, for a 0 to 10 questionnaire", () => {
    form();
    const buttons = ratings("O bilhete foi pago.");

    expect(buttons.map((b) => b.textContent)).toEqual(
      ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
    );
    expect(buttons[0].getAttribute("aria-label")).toBe("Rating 0 of 10");
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("still renders six sliders for NASA-TLX", () => {
    form({ def: NASA_TLX });

    expect(screen.getAllByRole("slider")).toHaveLength(6);
  });

  it("still renders seven buttons per item for UEQ-S", () => {
    form({ def: UEQ_S });

    expect(screen.getAllByRole("button", { name: /^Rating / })).toHaveLength(8 * 7);
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("marks the evaluator's words with their language, and not the buttons", () => {
    form();

    for (const text of [
      "Confiança na bilhética",
      "Sobre a aplicação de bilhetes.",
      "O bilhete foi pago.",
    ]) {
      expect(screen.getByText(text).getAttribute("lang")).toBe("pt");
    }
    for (const text of ["Nada confiante", "Muito confiante"]) {
      expect(screen.getAllByText(text)[0].getAttribute("lang")).toBe("pt");
    }
    for (const button of screen.getAllByRole("button")) {
      expect(button.closest('[lang="pt"]')).toBeNull();
    }
  });

  it("marks no language on a standard questionnaire", () => {
    const { container } = form({ def: UEQ_S });

    expect(container.querySelector("[lang]")).toBeNull();
  });

  it("reports each answer", () => {
    const onValuesChange = vi.fn();
    form({ onValuesChange });

    fireEvent.click(ratings("O bilhete foi pago.")[3]);
    fireEvent.click(ratings("O bilhete é válido.")[0]);

    expect(onValuesChange.mock.calls).toEqual([[{ 1: 3 }], [{ 1: 3, 2: 0 }]]);
  });

  it("leaves out Submit when asked to", () => {
    form({ hideSubmit: true });

    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
  });

  it("takes 0 as an answer: pressed, enough to submit and sent as 0", () => {
    const onSubmit = vi.fn();
    form({ onSubmit });
    const submit = screen.getByRole("button", { name: "Submit" }) as HTMLButtonElement;

    fireEvent.click(ratings("O bilhete foi pago.")[0]);
    expect(submit.disabled).toBe(true);
    fireEvent.click(ratings("O bilhete é válido.")[0]);

    expect(ratings("O bilhete foi pago.")[0].getAttribute("aria-pressed")).toBe("true");
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    expect(onSubmit).toHaveBeenCalledWith([
      { item_number: 1, score: 0 },
      { item_number: 2, score: 0 },
    ]);
  });

  it("reports a slider answer once when the thumb is released", () => {
    const onValuesChange = vi.fn();
    form({ def: NASA_TLX, onValuesChange });
    const [first, second] = screen.getAllByRole("slider");

    fireEvent.change(first, { target: { value: "70" } });
    fireEvent.pointerUp(first);
    // released without moving: the midpoint is the answer
    fireEvent.pointerUp(second);

    expect(onValuesChange.mock.calls).toEqual([[{ 1: 70 }], [{ 1: 70, 2: 50 }]]);
  });

  it("draws no paragraph for a questionnaire with no instructions", () => {
    const { container } = form({ def: { ...ticketApp, description: "" } });

    expect(container.querySelector("p")).toBeNull();
  });

  it("renders what it always did without itemNote", () => {
    const { container } = form({
      def: { ...ticketApp, max: 1, items: ticketApp.items.slice(0, 1) },
      hideSubmit: true,
    });

    // The look of the shared Button is not this form's.
    for (const button of container.querySelectorAll("button")) button.removeAttribute("class");

    expect(container.innerHTML).toMatchInlineSnapshot(`"<div class="mx-auto max-w-2xl space-y-4"><div class="text-center"><h2 lang="pt" class="break-words text-xl font-semibold">Confiança na bilhética</h2><p lang="pt" class="mt-1 break-words text-sm text-muted-foreground">Sobre a aplicação de bilhetes.</p></div><div data-slot="card" class="bg-card text-card-foreground flex min-w-0 flex-col gap-4 rounded-xl border py-5 shadow-sm"><div data-slot="card-content" class="px-6 space-y-3 pt-4 pb-3"><div data-slot="card-title" class="break-words text-sm font-medium" lang="pt">O bilhete foi pago.</div><div class="@container"><div class="grid grid-cols-2 gap-x-4 gap-y-2 @min-[384px]:flex @min-[384px]:flex-wrap @min-[384px]:items-center @min-[384px]:gap-2"><span lang="pt" class="col-start-1 row-start-1 min-w-0 break-words text-xs text-muted-foreground @min-[384px]:w-24 @min-[384px]:text-right">Nada confiante</span><div class="col-span-2 justify-center gap-1.5 flex"><button data-slot="button" data-variant="outline" data-size="sm" aria-label="Rating 0 of 1" type="button" aria-pressed="false">0</button><button data-slot="button" data-variant="outline" data-size="sm" aria-label="Rating 1 of 1" type="button" aria-pressed="false">1</button></div><span lang="pt" class="col-start-2 row-start-1 min-w-0 break-words text-right text-xs text-muted-foreground @min-[384px]:w-24 @min-[384px]:text-left">Muito confiante</span></div></div></div></div></div>"`);
  });

  it("draws the note of an item under its buttons, after the high end label", () => {
    form({ itemNote: (n) => (n === 2 ? <p>Counts as 1</p> : null) });

    const note = screen.getByText("Counts as 1");
    const content = note.closest('[data-slot="card-content"]')!;
    expect(content.textContent).toContain("O bilhete é válido.");
    expect(content.lastElementChild).toBe(note);
    expect(note.previousElementSibling!.querySelectorAll("button")).toHaveLength(11);
  });

  it("takes another level for its heading, and has the second without it", () => {
    form();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Confiança na bilhética");
    cleanup();
    form({ headingAs: "h4" });
    expect(screen.getByRole("heading", { level: 4 }).textContent).toBe("Confiança na bilhética");
  });
});
