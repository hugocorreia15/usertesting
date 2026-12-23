// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QuestionnaireSummaryTable } from "../questionnaire-summary";
import type { QuestionnaireSummary } from "@/lib/questionnaires";

afterEach(cleanup);

const FOOTNOTE =
  "Questionnaires written for this study are not validated: compare their scores within this study only.";

const summary = (over: Partial<QuestionnaireSummary> = {}): QuestionnaireSummary => ({
  key: "nasa_tlx",
  name: "NASA-TLX",
  own: false,
  earlierVersion: false,
  noLongerAsked: false,
  scoring: "mean",
  n: 3,
  mean: 45.833,
  ci: { n: 3, mean: 45.833, sd: 4, margin: 9.9, low: 35.93, high: 55.77 },
  range: { low: 0, high: 100 },
  scoreLabel: "Raw TLX, 0 to 100",
  subscales: [{ name: "Mental demand", mean: 60 }],
  ...over,
});
const own = (over: Partial<QuestionnaireSummary> = {}) =>
  summary({
    key: "custom:a",
    name: "Confidence with the ticket app",
    own: true,
    mean: 4,
    ci: null,
    n: 1,
    range: { low: 1, high: 5 },
    scoreLabel: "average, scale 1 to 5",
    subscales: [],
    ...over,
  });

const cells = (name: string) =>
  within(screen.getByRole("row", { name: new RegExp(name) }))
    .getAllByRole("cell")
    .map((c) => c.textContent);

describe("QuestionnaireSummaryTable", () => {
  it("draws nothing without rows", () => {
    const { container } = render(<QuestionnaireSummaryTable rows={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("shows the sessions, the score, its interval and the subscales", () => {
    render(<QuestionnaireSummaryTable rows={[summary()]} />);
    expect(screen.getByText("Questionnaires")).toBeTruthy();
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Questionnaire",
      "Sessions",
      "Score",
      "95% CI",
      "Subscales",
    ]);
    expect(cells("NASA-TLX")).toEqual([
      "NASA-TLX",
      "3",
      "45.8Raw TLX, 0 to 100",
      "[35.9, 55.8]",
      "Mental demand 60.0",
    ]);
    expect(screen.queryByText(FOOTNOTE)).toBeNull();
    expect(screen.queryByText("Written for this study")).toBeNull();
  });

  it("marks an own one and says that it is not validated", () => {
    render(<QuestionnaireSummaryTable rows={[summary(), own()]} />);
    const row = screen.getByRole("row", { name: /Confidence/ });
    expect(within(row).getByText("Written for this study")).toBeTruthy();
    expect(within(row).getByText("4.00")).toBeTruthy();
    expect(screen.getByText(FOOTNOTE)).toBeTruthy();
  });

  it("shows the mean of a total with one decimal", () => {
    render(<QuestionnaireSummaryTable rows={[own({ scoring: "sum", mean: 15.25 })]} />);
    expect(screen.getByText("15.3")).toBeTruthy();
  });

  it("shows UEQ-S with two decimals, and no negative zero", () => {
    render(
      <QuestionnaireSummaryTable
        rows={[summary({ key: "ueq_s", name: "UEQ-S", mean: -0.001, range: { low: -3, high: 3 } })]}
      />,
    );
    expect(screen.getByText("0.00")).toBeTruthy();
  });

  it("labels an earlier version and one no longer asked", () => {
    render(
      <QuestionnaireSummaryTable
        rows={[
          own({ name: "Replaced", earlierVersion: true }),
          own({ key: "custom:b", name: "Removed", noLongerAsked: true }),
        ]}
      />,
    );
    const replaced = screen.getByRole("row", { name: /Replaced/ });
    expect(within(replaced).getByText("Earlier version")).toBeTruthy();
    expect(within(replaced).queryByText("No longer asked")).toBeNull();
    const removed = screen.getByRole("row", { name: /Removed/ });
    expect(within(removed).getByText("No longer asked")).toBeTruthy();
    expect(within(removed).queryByText("Earlier version")).toBeNull();
  });

  it("says that nobody has answered one", () => {
    render(<QuestionnaireSummaryTable rows={[own({ n: 0, mean: null })]} />);
    expect(cells("Confidence").slice(1)).toEqual(["0", "Not answeredaverage, scale 1 to 5", "", ""]);
  });
});
