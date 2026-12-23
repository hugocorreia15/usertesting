import { describe, expect, it } from "vitest";
import { questionnaireNames } from "../questionnaire-names";

describe("questionnaireNames", () => {
  it("names the chosen ones, then the evaluator's own", () => {
    expect(
      questionnaireNames(["sus", "nasa_tlx"], [{ name: "Confidence with the ticket app", archived_at: null }]),
    ).toBe("SUS, NASA-TLX, Confidence with the ticket app");
    expect(questionnaireNames(["ueq_s"], undefined)).toBe("UEQ-S");
  });

  it("leaves out archived ones", () => {
    expect(
      questionnaireNames([], [
        { name: "Old", archived_at: "2026-01-01T00:00:00Z" },
        { name: "Trust in paying" },
      ]),
    ).toBe("Trust in paying");
  });

  it("says None when nothing is asked", () => {
    expect(questionnaireNames([], [])).toBe("None");
    expect(questionnaireNames(null, undefined)).toBe("None");
    expect(questionnaireNames([], [{ name: "Old", archived_at: "2026-01-01T00:00:00Z" }])).toBe("None");
  });
});
