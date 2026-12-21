import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Bar, BarChart, Legend } from "recharts";
import { findChartSvg, resolveColors } from "../chart-export";

const root = document.documentElement;
afterEach(() => {
  cleanup();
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

describe("findChartSvg", () => {
  it("picks the chart's own svg when the chart has a legend", () => {
    const { container } = render(
      createElement(
        BarChart,
        // A fixed size, because jsdom lays nothing out.
        { width: 600, height: 300, data: [{ task: "Buy a ticket", before: 3, after: 4 }] },
        createElement(Legend, { verticalAlign: "top" }),
        createElement(Bar, { dataKey: "before", isAnimationActive: false }),
        createElement(Bar, { dataKey: "after", isAnimationActive: false }),
      ),
    );
    // Both the chart and its legend icons are there to choose from.
    expect(container.querySelector(".recharts-legend-wrapper svg.recharts-surface")).not.toBeNull();
    expect(container.querySelector(".recharts-wrapper > svg.recharts-surface")).not.toBeNull();

    const svg = findChartSvg(container);
    expect(svg?.closest(".recharts-legend-wrapper")).toBeNull();
    expect(svg?.parentElement?.classList.contains("recharts-wrapper")).toBe(true);
  });

  it("takes a chart surface that stands outside a wrapper", () => {
    const container = document.createElement("div");
    container.innerHTML = '<svg class="recharts-surface"></svg>';
    expect(findChartSvg(container)).toBe(container.firstElementChild);
  });
});
