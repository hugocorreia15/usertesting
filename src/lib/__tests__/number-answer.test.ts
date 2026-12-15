import { describe, expect, it } from "vitest";
import { numberValue, parseTypedNumber, planCorrection, pressKey } from "../number-answer";

// pressKey(text, key, fresh): fresh means the field was just selected
describe("pressKey", () => {
  it("starts a value with a digit", () => {
    expect(pressKey("", "3", true)).toBe("3");
    expect(pressKey("", "3", false)).toBe("3");
  });

  it("appends a digit to a value", () => {
    expect(pressKey("1", "5", false)).toBe("15");
  });

  it("replaces the whole value when the field was just selected", () => {
    expect(pressKey("1", "5", true)).toBe("5");
  });

  it("adds a fraction to the value", () => {
    expect(pressKey("1", "½", true)).toBe("1½");
    expect(pressKey("1", "½", false)).toBe("1½");
  });

  it("lets a fraction stand alone", () => {
    expect(pressKey("", "¼", false)).toBe("¼");
  });

  it("refuses a digit after a fraction", () => {
    expect(pressKey("1½", "5", false)).toBe("1½");
  });

  it("refuses a digit after a fraction alone", () => {
    expect(pressKey("¼", "5", false)).toBe("¼");
  });

  it("refuses a second fraction", () => {
    expect(pressKey("1½", "¼", false)).toBe("1½");
  });

  it("refuses a fifth digit", () => {
    expect(pressKey("1234", "5", false)).toBe("1234");
  });

  it("replaces a leading zero with the next digit", () => {
    expect(pressKey("0", "5", false)).toBe("5");
  });

  it("gives way to a fraction after a leading zero", () => {
    expect(pressKey("0", "½", false)).toBe("½");
    expect(pressKey("0", "¼", false)).toBe("¼");
    expect(pressKey("0", "¾", false)).toBe("¾");
  });

  it("gives way to a fraction after a leading zero when the field was just selected", () => {
    expect(pressKey("0", "½", true)).toBe("½");
    expect(pressKey("0", "¼", true)).toBe("¼");
    expect(pressKey("0", "¾", true)).toBe("¾");
  });

  it("keeps a lone zero when zero is pressed again", () => {
    expect(pressKey("0", "0", false)).toBe("0");
  });

  it("deletes the last character", () => {
    expect(pressKey("1½", "delete", false)).toBe("1");
    expect(pressKey("1½", "delete", true)).toBe("1");
  });

  it("deletes nothing from an empty value", () => {
    expect(pressKey("", "delete", false)).toBe("");
  });
});

describe("numberValue", () => {
  it("reads a whole number with a fraction", () => {
    expect(numberValue("1½")).toBe(1.5);
  });

  it("reads a fraction alone", () => {
    expect(numberValue("¾")).toBe(0.75);
  });

  it("reads zero as a value", () => {
    expect(numberValue("0")).toBe(0);
  });

  it("has no value for an empty field", () => {
    expect(numberValue("")).toBeNull();
  });
});

describe("parseTypedNumber", () => {
  it("accepts the keypad form", () => {
    expect(parseTypedNumber("1½")).toEqual({ text: "1½", value: 1.5 });
  });

  it("accepts a dot or a comma as the decimal mark", () => {
    for (const typed of ["1½", "1.5", "1,5"]) {
      expect(parseTypedNumber(typed)?.value).toBe(1.5);
    }
  });

  it("writes a decimal in the keypad form when it can be", () => {
    expect(parseTypedNumber("1.5")?.text).toBe("1½");
    expect(parseTypedNumber("1,5")?.text).toBe("1½");
  });

  it("accepts a lone fraction", () => {
    expect(parseTypedNumber("½")).toEqual({ text: "½", value: 0.5 });
  });

  it("writes a leading zero away", () => {
    expect(parseTypedNumber("0½")).toEqual({ text: "½", value: 0.5 });
    expect(parseTypedNumber("0.5")).toEqual({ text: "½", value: 0.5 });
  });

  it("writes a quarter in the keypad form", () => {
    expect(parseTypedNumber("1.25")).toEqual({ text: "1¼", value: 1.25 });
  });

  it("keeps the typed text with a dot when the keypad cannot write it", () => {
    expect(parseTypedNumber("1,3")).toEqual({ text: "1.3", value: 1.3 });
  });

  it("refuses a mark before exactly three digits, which may separate thousands", () => {
    for (const typed of ["1,234", "1.234", "12,500", "1.000", "1,250"]) {
      expect(parseTypedNumber(typed), typed).toBeNull();
    }
  });

  it("accepts three decimals when there is no whole part to be thousands", () => {
    expect(parseTypedNumber("0.125")).toEqual({ text: "0.125", value: 0.125 });
    expect(parseTypedNumber("0,125")).toEqual({ text: "0.125", value: 0.125 });
    expect(parseTypedNumber(".125")).toEqual({ text: "0.125", value: 0.125 });
  });

  it("accepts any other number of decimals", () => {
    expect(parseTypedNumber("1,2")).toEqual({ text: "1.2", value: 1.2 });
    expect(parseTypedNumber("1.23")).toEqual({ text: "1.23", value: 1.23 });
    expect(parseTypedNumber("1.2345")).toEqual({ text: "1.2345", value: 1.2345 });
  });

  it("trims surrounding space", () => {
    expect(parseTypedNumber("  1.5 ")?.text).toBe("1½");
  });

  it("rejects negatives", () => {
    expect(parseTypedNumber("-1")).toBeNull();
  });

  it("rejects more than four whole digits", () => {
    expect(parseTypedNumber("12345")).toBeNull();
    expect(parseTypedNumber("12345.5")).toBeNull();
  });

  it("rejects anything that is not a number", () => {
    expect(parseTypedNumber("three")).toBeNull();
    expect(parseTypedNumber("")).toBeNull();
    expect(parseTypedNumber("   ")).toBeNull();
  });
});

describe("planCorrection", () => {
  const stored = { answer_text: "1½", number_value: 1.5, not_understood: false };
  const saved = (answer_text: string | null, number_value: number | null) => ({
    answer_text,
    number_value,
    not_understood: false,
  });

  it("saves a different number as the keypad's form", () => {
    expect(planCorrection(stored, "2", false)).toEqual({ action: "save", columns: saved("2", 2) });
  });

  it("does not save the same value written another way", () => {
    expect(planCorrection(stored, "1.5", false)).toEqual({ action: "none" });
    expect(planCorrection(stored, "1,5", false)).toEqual({ action: "none" });
    expect(planCorrection(stored, " 1½ ", false)).toEqual({ action: "none" });
  });

  it("saves 0 over a stored value, and not over a stored 0", () => {
    expect(planCorrection(stored, "0", false)).toEqual({ action: "save", columns: saved("0", 0) });
    expect(planCorrection(saved("0", 0), "0", false)).toEqual({ action: "none" });
  });

  it("saves a cleared number as blank", () => {
    expect(planCorrection(stored, "", false)).toEqual({ action: "save", columns: saved(null, null) });
    expect(planCorrection(stored, "   ", false)).toEqual({ action: "save", columns: saved(null, null) });
  });

  it("does not save a blank over a blank, or over no row", () => {
    expect(planCorrection(saved(null, null), "", false)).toEqual({ action: "none" });
    expect(planCorrection(undefined, "", false)).toEqual({ action: "none" });
  });

  it("saves 'didn't catch it', clearing the number", () => {
    expect(planCorrection(stored, "", true)).toEqual({
      action: "save",
      columns: { answer_text: null, number_value: null, not_understood: true },
    });
    expect(planCorrection({ ...saved(null, null), not_understood: true }, "", true)).toEqual({ action: "none" });
  });

  it("saves a number over 'didn't catch it'", () => {
    expect(planCorrection({ ...saved(null, null), not_understood: true }, "3", false)).toEqual({
      action: "save",
      columns: saved("3", 3),
    });
  });

  it("refuses text that is not a number and saves nothing", () => {
    expect(planCorrection(stored, "abc", false)).toEqual({ action: "invalid" });
    expect(planCorrection(undefined, "1..5", false)).toEqual({ action: "invalid" });
  });

  it("ignores typed text while 'didn't catch it' is ticked", () => {
    expect(planCorrection(stored, "abc", true)).toEqual({
      action: "save",
      columns: { answer_text: null, number_value: null, not_understood: true },
    });
  });
});
