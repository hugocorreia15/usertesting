import { afterEach, describe, expect, it } from "vitest";
import { resolveColors } from "../chart-export";

const root = document.documentElement;
afterEach(() => {
  root.removeAttribute("style");
  root.className = "";
});

describe("resolveColors", () => {
  it("writes the colours out, because the file will not know their names", () => {
    root.style.setProperty("--color-series-1", " #4f46e5");
    expect(resolveColors('<rect fill="var(--color-series-1)" stroke="#fff"/>')).toBe(
      '<rect fill="#4f46e5" stroke="#fff"/>',
    );
  });

  it("leaves a name nobody defined as it was", () => {
    expect(resolveColors('<rect fill="var(--nothing)"/>')).toBe('<rect fill="var(--nothing)"/>');
  });

  it("gives the page back its dark mode", () => {
    root.className = "dark";
    resolveColors("<svg/>");
    expect(root.className).toBe("dark");
  });
});
