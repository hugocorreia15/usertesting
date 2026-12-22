import { cloneElement, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type {
  ComparisonRow,
  TaskMeasure,
  TaskPair,
} from "@/lib/compare-versions";
import {
  DumbbellTooltip,
  dumbbellData,
  dumbbellDomain,
  VersionDumbbell,
} from "../version-dumbbell";
import { downloadChartSvg, findChartSvg } from "@/lib/chart-export";

// jsdom lays nothing out, so a ResponsiveContainer would measure 0 and draw
// nothing. A fixed width lets the chart be drawn and read.
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({
      children,
      height,
    }: {
      children: ReactElement<{ width?: number; height?: number }>;
      height: number;
    }) => cloneElement(children, { width: 600, height }),
  };
});

afterEach(cleanup);

const M = "\u2212";
/** Px after the end of the value axis: half of its widest last label, measured in a browser. */
const RIGHT_ROOM = 24;

// Invented transit ticket app, v1 (Before) and v2 (After).
function pair(
  beforeId: string,
  beforeName: string,
  afterId: string,
  afterName = beforeName,
): TaskPair {
  return {
    before: { id: beforeId, name: beforeName, sort_order: 1, is_practice: false },
    after: { id: afterId, name: afterName, sort_order: 1, is_practice: false },
    by: beforeName === afterName ? "name" : "hand",
  };
}

function row(
  p: TaskPair | undefined,
  before: number | null,
  after: number | null,
  more: Partial<ComparisonRow> = {},
): ComparisonRow {
  return {
    measure: "completion",
    pair: p,
    nBefore: 5,
    nAfter: 5,
    before,
    after,
    change: before != null && after != null ? after - before : null,
    low: -10,
    high: 50,
    reading: "unclear",
    ...more,
  };
}

const TIMETABLE = pair("b2", "Check the timetable", "a2");
const SINGLE = pair("b1", "Buy a single ticket", "a1", "Buy one ticket");
const TOP_UP = pair("b3", "Top up a travel card", "a3");

describe("dumbbellData", () => {
  it("keeps the order of the rows and names each by its Before task", () => {
    expect(
      dumbbellData([row(TIMETABLE, 40, 80), row(SINGLE, 60, 100)]),
    ).toEqual([
      { key: "b2", taskName: "Check the timetable", before: 40, after: 80 },
      { key: "b1", taskName: "Buy a single ticket", before: 60, after: 100 },
    ]);
  });

  it("leaves out a row with no value on a side", () => {
    const data = dumbbellData([
      row(TIMETABLE, null, 80),
      row(SINGLE, 60, 100),
      row(TOP_UP, 20, null),
      row(pair("b4", "Find the nearest stop", "a4"), null, null),
    ]);
    expect(data.map((d) => d.key)).toEqual(["b1"]);
  });

  it("keeps a value of 0, which is a value", () => {
    expect(dumbbellData([row(TIMETABLE, 0, 0)])).toEqual([
      { key: "b2", taskName: "Check the timetable", before: 0, after: 0 },
    ]);
  });

  it("leaves out a row that is not about a task", () => {
    expect(
      dumbbellData([row(undefined, 68, 81, { measure: "sus" })]),
    ).toEqual([]);
  });

  it("keeps two tasks of the same name apart", () => {
    const data = dumbbellData([
      row(pair("b5", "Pay", "a5"), 40, 60),
      row(pair("b6", "Pay", "a6"), 80, 100),
    ]);
    expect(data).toHaveLength(2);
    expect(data[0].key).not.toBe(data[1].key);
    expect(data.map((d) => d.taskName)).toEqual(["Pay", "Pay"]);
  });
});

describe("dumbbellDomain", () => {
  it.each<[TaskMeasure, [number | "auto", number | "auto"]]>([
    ["completion", [0, 100]],
    ["seq", [1, 7]],
    ["time", [0, "auto"]],
    ["errors", [0, "auto"]],
    ["actions", [0, "auto"]],
  ])("%s runs over %j", (measure, domain) => {
    expect(dumbbellDomain(measure)).toEqual(domain);
  });
});

describe("DumbbellTooltip", () => {
  it("writes the values rounded as the page does, then the change", () => {
    // 3 of 5 against 4 of 5, as floats come out of a division.
    const r = row(TIMETABLE, 59.999999999999986, 80, {
      change: 20.000000000000014,
      low: -21.3,
      high: 55.8,
    });
    const { container } = render(<DumbbellTooltip row={r} />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/59\.9|20\.0000/);
    expect(screen.getByText("Check the timetable")).toBeTruthy();
    const lines = [...container.querySelectorAll("li")].map((li) =>
      li.textContent?.trim(),
    );
    expect(lines).toEqual(["60%Before", "80%After", "+20 ptsChange"]);
  });

  it("writes time in seconds and its change in percent", () => {
    const r = row(SINGLE, 45.23456, 28.6, {
      measure: "time",
      change: -36.77,
      low: -61.1,
      high: -2.6,
      reading: "better",
    });
    const { container } = render(<DumbbellTooltip row={r} />);
    const lines = [...container.querySelectorAll("li")].map(
      (li) => li.textContent,
    );
    expect(lines).toEqual(["45.2sBefore", "28.6sAfter", `${M}37%Change`]);
  });

  it("leaves the change out when there are too few values to tell", () => {
    // Errors 1, 1 against 0, 0: two values, but no spread to rest a change on.
    const r = row(TOP_UP, 1, 0, {
      measure: "errors",
      change: -1,
      low: null,
      high: null,
      reading: "too_few",
    });
    const { container } = render(<DumbbellTooltip row={r} />);
    const lines = [...container.querySelectorAll("li")].map(
      (li) => li.textContent,
    );
    expect(lines).toEqual(["1.0Before", "0.0After"]);
  });

  it("keys Before and After with their colours", () => {
    const { container } = render(
      <DumbbellTooltip row={row(TIMETABLE, 40, 80)} />,
    );
    const keys = [...container.querySelectorAll("li [data-key]")].map(
      (k) => (k as HTMLElement).style.backgroundColor,
    );
    expect(keys).toEqual([
      "var(--color-version-before)",
      "var(--color-version-after)",
    ]);
  });
});

describe("VersionDumbbell", () => {
  const LONG = pair(
    "b4",
    "Find the nearest stop with step-free access",
    "a4",
  );
  const rows = [
    row(TIMETABLE, 40, 80),
    row(SINGLE, 60, 100),
    row(TOP_UP, null, 100),
    row(LONG, 20, 60),
  ];

  function chart(r = rows, measure: TaskMeasure = "completion") {
    return render(<VersionDumbbell rows={r} measure={measure} />);
  }

  /** The chart itself, not the small drawings of its legend. */
  const surface = (container: HTMLElement) =>
    container.querySelector(".recharts-wrapper > svg.recharts-surface");

  const num = (el: Element, attribute: string) =>
    Number(el.getAttribute(attribute));

  it("is as tall as its rows: 44 px a task and 84 for the key, the axis and its name", () => {
    const { container } = chart();
    // Three rows have values on both sides.
    expect(surface(container)?.getAttribute("height")).toBe(
      String(3 * 44 + 84),
    );
  });

  it("puts 0% and 100% at the ends of the value axis", () => {
    const { container } = chart([row(TIMETABLE, 0, 100)]);
    const axis = container.querySelector(
      ".recharts-xAxis line.recharts-cartesian-axis-line",
    )!;
    const before = container.querySelector(
      '.recharts-scatter-symbol circle[r="5"][fill="var(--color-version-before)"]',
    )!;
    const after = container.querySelector(
      '.recharts-scatter-symbol circle[r="5"][fill="var(--color-version-after)"]',
    )!;
    expect(num(before, "cx")).toBeCloseTo(num(axis, "x1"));
    expect(num(after, "cx")).toBeCloseTo(num(axis, "x2"));
  });

  it("names each task down the left, in the order of the rows", () => {
    const { container } = chart();
    const ticks = [...container.querySelectorAll("text[data-task]")];
    expect(ticks.map((t) => t.querySelector("title")?.textContent)).toEqual([
      "Check the timetable",
      "Buy a single ticket",
      "Find the nearest stop with step-free access",
    ]);
    const ys = ticks.map((t) => Number(t.getAttribute("y")));
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
  });

  it("shortens a long name and keeps it whole in a title", () => {
    const { container } = chart();
    const long = [...container.querySelectorAll("text[data-task]")][2];
    expect(long.querySelector("title")?.textContent).toBe(
      "Find the nearest stop with step-free access",
    );
    const shown = long.textContent!.replace(
      "Find the nearest stop with step-free access",
      "",
    );
    expect(shown.endsWith("…")).toBe(true);
    expect(shown.length).toBeLessThan(20);
  });

  it("draws a Before and an After dot for each row, in their colours", () => {
    const { container } = chart();
    const dots = (colour: string) =>
      container.querySelectorAll(`.recharts-scatter-symbol circle[r="5"][fill="${colour}"]`);
    expect(dots("var(--color-version-before)")).toHaveLength(3);
    expect(dots("var(--color-version-after)")).toHaveLength(3);
  });

  it("joins the two dots of each row with a line from Before to After", () => {
    const { container } = chart();
    const lines = [
      ...container.querySelectorAll(".recharts-reference-line line"),
    ];
    const dots = (colour: string) => [
      ...container.querySelectorAll(`.recharts-scatter-symbol circle[r="5"][fill="${colour}"]`),
    ];
    const before = dots("var(--color-version-before)");
    const after = dots("var(--color-version-after)");
    expect(lines).toHaveLength(3);
    lines.forEach((line, i) => {
      expect(line.getAttribute("stroke")).toBe("var(--color-input)");
      expect(line.getAttribute("stroke-width")).toBe("2");
      expect(num(line, "x1")).toBeCloseTo(num(before[i], "cx"));
      expect(num(line, "x2")).toBeCloseTo(num(after[i], "cx"));
      expect(num(line, "y1")).toBeCloseTo(num(before[i], "cy"));
      expect(num(line, "y2")).toBeCloseTo(num(after[i], "cy"));
    });
  });

  /** The words a reader sees in an svg: every text but the titles shown on hover. */
  const words = (svg: Element) =>
    [...svg.querySelectorAll("text")].map((t) =>
      [...t.childNodes]
        .filter((n) => n.nodeName !== "title")
        .map((n) => n.textContent)
        .join("")
        .trim(),
    );

  it("keys Before and After inside the chart, each beside a dot in its colour, Before first", () => {
    const { container } = chart();
    const key = surface(container)!.querySelector("[data-chart-key]")!;
    expect(key).toBeTruthy();
    expect(words(key)).toEqual(["Before", "After"]);
    expect(
      [...key.querySelectorAll("circle")].map((c) => c.getAttribute("fill")),
    ).toEqual(["var(--color-version-before)", "var(--color-version-after)"]);
    // Each word sits on its own side, next to its own dot.
    const [beforeText, afterText] = [...key.querySelectorAll("text")];
    const [beforeDot, afterDot] = [...key.querySelectorAll("circle")];
    expect(beforeText.getAttribute("text-anchor")).toBe("end");
    expect(afterText.getAttribute("text-anchor")).toBe("start");
    expect(num(beforeText, "x")).toBeLessThan(num(beforeDot, "cx"));
    expect(num(beforeDot, "cx")).toBeLessThan(num(afterDot, "cx"));
    expect(num(afterDot, "cx")).toBeLessThan(num(afterText, "x"));
    // Above the rows, not over them.
    const firstRow = container.querySelector('.recharts-scatter-symbol circle[r="5"]');
    expect(num(beforeDot, "cy")).toBeLessThan(num(firstRow!, "cy") - 22);
  });

  it("has one key only, so the page does not show a second one in HTML", () => {
    const { container } = chart();
    expect(container.querySelector(".recharts-legend-wrapper")).toBeNull();
  });

  it.each<[TaskMeasure, string]>([
    ["completion", "Completion"],
    ["time", "Typical time (geometric mean)"],
    ["errors", "Errors per participant"],
    ["actions", "Actions per participant"],
    ["seq", "Ease (SEQ, 1 to 7)"],
  ])("names %s under its value axis", (measure, name) => {
    const { container } = chart(rows, measure);
    const label = surface(container)!.querySelector("text.recharts-label")!;
    expect(label.textContent).toBe(name);
    // Below the axis's own numbers.
    const ticks = [...surface(container)!.querySelectorAll("text.recharts-cartesian-axis-tick-value")];
    expect(ticks.length).toBeGreaterThan(1);
    for (const tick of ticks) expect(num(label, "y")).toBeGreaterThan(num(tick, "y") + 16);
  });

  it("writes the key and the measure's name into the downloaded SVG", async () => {
    const { container } = chart(rows, "errors");
    const blobs: Blob[] = [];
    const saved = {
      createObjectURL: Object.getOwnPropertyDescriptor(URL, "createObjectURL"),
      revokeObjectURL: Object.getOwnPropertyDescriptor(URL, "revokeObjectURL"),
    };
    // The file is caught on its way to an object URL, and no link is followed.
    Object.assign(URL, {
      createObjectURL: (blob: Blob) => {
        blobs.push(blob);
        return "blob:chart";
      },
      revokeObjectURL: () => {},
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    try {
      downloadChartSvg(container, "compare-errors");
      expect(click).toHaveBeenCalledTimes(1);
      expect(blobs).toHaveLength(1);
      // jsdom's serializer writes xmlns twice, which an XML parser refuses;
      // the HTML parser reads the svg as a page that shows it would.
      const file = new DOMParser().parseFromString(
        await blobs[0].text(),
        "text/html",
      );
      const svg = file.querySelector("svg")!;
      expect(svg.getAttribute("class")).toBe("recharts-surface");
      const seen = words(svg);
      expect(seen).toContain("Before");
      expect(seen).toContain("After");
      expect(seen).toContain("Errors per participant");
      // The download is the chart's own svg, the one that holds the key.
      expect(findChartSvg(container)!.querySelector("[data-chart-key]")).toBeTruthy();
    } finally {
      click.mockRestore();
      for (const [name, descriptor] of Object.entries(saved)) {
        if (descriptor) Object.defineProperty(URL, name, descriptor);
        else Reflect.deleteProperty(URL, name);
      }
    }
  });

  it("offers the chart for download, named after the measure", () => {
    chart(rows, "time");
    expect(
      screen.getByRole("button", { name: "Download compare-time chart" }),
    ).toBeTruthy();
  });

  it("shows the task, its values and its change on hover", () => {
    const { container } = chart([
      row(TIMETABLE, 59.999999999999986, 80, { change: 20.000000000000014 }),
    ]);
    const symbol = container.querySelector(".recharts-scatter-symbol");
    expect(symbol).toBeTruthy();
    fireEvent.mouseEnter(symbol!);
    const tooltip = container.querySelector(".recharts-tooltip-wrapper");
    expect(tooltip?.textContent).toContain("Check the timetable");
    expect(tooltip?.textContent).toContain("60%");
    expect(tooltip?.textContent).toContain("+20 pts");
    expect(tooltip?.textContent).not.toMatch(/59\.9/);
  });

  it("draws no cursor across the other rows on hover", () => {
    const { container } = chart();
    fireEvent.mouseEnter(container.querySelector(".recharts-scatter-symbol")!);
    // The tooltip opens, and nothing is drawn through the rest of the plot.
    expect(container.querySelector(".recharts-tooltip-wrapper")?.textContent).toContain("Check the timetable");
    expect(container.querySelector(".recharts-tooltip-cursor")).toBeNull();
  });

  it("leaves room on the right for the last value of its axis", () => {
    const { container } = chart();
    // The chart is 600 px wide here; the last tick label is centred on the
    // end of the axis, and half of a label such as "140s" must fit after it.
    const axis = container.querySelector(".recharts-xAxis line.recharts-cartesian-axis-line")!;
    expect(600 - num(axis, "x2")).toBeGreaterThanOrEqual(RIGHT_ROOM);
  });

  it("says so, with no chart, when no task has a value on both sides", () => {
    const { container } = chart([row(TOP_UP, null, 100)]);
    expect(container.querySelector("svg.recharts-surface")).toBeNull();
    expect(
      screen.getByText("No task has a value in both versions for this measure."),
    ).toBeTruthy();
  });
});
