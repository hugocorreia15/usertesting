import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { CustomInstrumentResult } from "@/components/sessions/detail/custom-instrument-result";
import type { CustomInstrument, InstrumentAnswer } from "@/types";
import { answersTo, confidence, earlierConfidence } from "./own-questionnaire";

/** What a session answered to a questionnaire the evaluator wrote. */
const show = (definition: CustomInstrument | undefined, rows: InstrumentAnswer[]) =>
  render(<CustomInstrumentResult definition={definition} rows={rows} />);
const items = () => screen.getAllByRole("listitem").map((li) => li.textContent);

afterEach(cleanup);

describe("CustomInstrumentResult", () => {
  it("shows the score and subscales of fixture A", () => {
    show(confidence, answersTo(confidence, [5, 1, 4, 2]));
    expect(screen.getByText("Confidence with the ticket app")).toBeTruthy();
    expect(screen.getByText("Your own questionnaire")).toBeTruthy();
    expect(screen.getByText("4.50")).toBeTruthy();
    expect(screen.getByText("average, scale 1 to 5")).toBeTruthy();
    expect(screen.getByText("Finding").parentElement!.textContent).toBe("Finding5.00");
    expect(screen.getByText("Trust").parentElement!.textContent).toBe("Trust4.00");
    expect(screen.queryByText("Earlier version")).toBeNull();
    expect(screen.queryByText(/^Source/)).toBeNull();
  });

  it("marks a reversed item with its scored value", () => {
    show(confidence, answersTo(confidence, [5, 1, 4, 2]));
    expect(items()).toEqual([
      "1. I could find the ticket I needed.5/5",
      "2. Getting to the right ticket took too many steps.1/5Counts as 5",
      "3. I knew how much I would pay before paying.4/5",
      "4. I was unsure whether my ticket was valid.2/5Counts as 4",
    ]);
  });

  it("marks an archived version", () => {
    show(earlierConfidence, answersTo(earlierConfidence, [4, 2, 4, 3]));
    expect(screen.getByText("Earlier version")).toBeTruthy();
    expect(screen.getByText("Finding the ticket was slow.")).toBeTruthy();
    expect(screen.getByText("3.75")).toBeTruthy();
  });

  it("lists raw answers when the definition is missing", () => {
    show(undefined, answersTo(confidence, [5, 1, 4, 2]).reverse());
    expect(
      screen.getByText("This questionnaire's wording could not be read. Its answers are listed by item number."),
    ).toBeTruthy();
    expect(items()).toEqual(["Item 15", "Item 21", "Item 34", "Item 42"]);
    expect(screen.queryByText("4.50")).toBeNull();
  });

  it("shows no score for an incomplete questionnaire, and still lists its answers", () => {
    show(confidence, answersTo(confidence, [5, 1]));
    expect(screen.queryByText("average, scale 1 to 5")).toBeNull();
    expect(screen.queryByText("Finding")).toBeNull();
    expect(screen.getByText("No score: not every item has an answer.")).toBeTruthy();
    expect(items()).toEqual([
      "1. I could find the ticket I needed.5/5",
      "2. Getting to the right ticket took too many steps.1/5Counts as 5",
      "3. I knew how much I would pay before paying.No answer",
      "4. I was unsure whether my ticket was valid.No answer",
    ]);
  });

  it("shows a total with the range of each part, on a scale that starts at 0", () => {
    const total: CustomInstrument = { ...confidence, scale_min: 0, scale_max: 10, scoring: "sum" };
    show(total, answersTo(total, [8, 3, 9, 0]));
    expect(screen.getByText("34")).toBeTruthy();
    expect(screen.getByText("total, 0 to 40")).toBeTruthy();
    expect(screen.getByText("Finding").parentElement!.textContent).toBe("Finding15 (0 to 20)");
    expect(items()[3]).toBe("4. I was unsure whether my ticket was valid.0/10Counts as 10");
  });

  it("gives the evaluator's text its language, and names an item without text by its end labels", () => {
    const pt: CustomInstrument = {
      ...confidence,
      name: "Confiança ao pagar",
      language: "pt",
      source: "Adaptado do guia da disciplina",
      items: [
        { ...confidence.items[0], text: "Sabia quanto ia pagar.", subscale: "Preço" },
        { ...confidence.items[1], text: "", low_anchor: "lento", high_anchor: "rápido" },
      ],
    };
    show(pt, answersTo(pt, [5, 1]));
    for (const text of ["Confiança ao pagar", "Adaptado do guia da disciplina", "Sabia quanto ia pagar.", "Preço", "lento / rápido"]) {
      expect(screen.getByText(text).getAttribute("lang")).toBe("pt");
    }
    expect(within(screen.getAllByRole("listitem")[1]).getByText("Counts as 5").closest("[lang]")).toBeNull();
  });
});
