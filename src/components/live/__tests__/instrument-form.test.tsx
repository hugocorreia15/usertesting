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
});
