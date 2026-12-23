import { vi } from "vitest";

/**
 * The real jsPDF, which keeps what it is told to write in place of saving it.
 * Mock "jspdf" with it: `vi.mock("jspdf", async (original) => recording(await original()))`.
 */
export interface Written {
  page: number;
  /** Where the anchor is, in mm. */
  x: number;
  y: number;
  text: string;
  font: string;
  size: number;
  align: string;
  /** The left and right ends on the page, for text that is not turned. */
  left: number;
  right: number;
}

export const written: Written[] = [];
/** Every colour something was filled with, and on which page. */
export const fills: { page: number; rgb: string }[] = [];
export const saved: { name: string; pages: number; bytes: ArrayBuffer }[] = [];

export function resetRecorder() {
  written.length = 0;
  fills.length = 0;
  saved.length = 0;
}

export function recording(real: typeof import("jspdf")): typeof import("jspdf") {
  class Recorder extends real.jsPDF {
    constructor(options: object) {
      super(options);
      // jsPDF puts its methods on the object, so ones on the class would lose.
      const write = this.text.bind(this);
      this.text = ((text: string | string[], x: number, y: number, options?: { align?: string; angle?: number }) => {
        const lineHeight = (this.getFontSize() * this.getLineHeightFactor()) / this.internal.scaleFactor;
        (Array.isArray(text) ? text : [text]).forEach((line, i) => {
          const width = options?.angle ? 0 : this.getTextWidth(line);
          const left = options?.align === "right" ? x - width : options?.align === "center" ? x - width / 2 : x;
          written.push({
            page: this.getCurrentPageInfo().pageNumber,
            x, y: y + i * lineHeight, text: line,
            font: this.getFont().fontName, size: this.getFontSize(), align: options?.align ?? "left",
            left, right: left + width,
          });
        });
        return write(text, x, y, options as never);
      }) as never;
      const fill = this.setFillColor.bind(this) as (...rgb: number[]) => unknown;
      this.setFillColor = ((...rgb: number[]) => {
        fills.push({ page: this.getCurrentPageInfo().pageNumber, rgb: rgb.join() });
        return fill(...rgb);
      }) as never;
      this.save = ((name: string) => {
        saved.push({ name, pages: this.getNumberOfPages(), bytes: this.output("arraybuffer") });
        return this;
      }) as never;
    }
  }
  return { ...real, jsPDF: Recorder as never };
}

/** Dates as the same text on every machine: the exports write them in the reader's own way. */
export function fixDates() {
  vi.useFakeTimers({ now: new Date("2026-10-01T12:00:00Z"), toFake: ["Date"] });
  vi.spyOn(Date.prototype, "toLocaleString").mockImplementation(function (this: Date) {
    return this.toISOString().slice(0, 16).replace("T", " ");
  });
  vi.spyOn(Date.prototype, "toLocaleDateString").mockImplementation(function (this: Date) {
    return this.toISOString().slice(0, 10);
  });
}

/** Answers the exports' request for the site's font with the files, as the host does. */
export function serveFonts() {
  const fetchFile = vi.fn(async (url: string) => {
    const { readFile } = await import("node:fs/promises");
    return new Response(await readFile(`.${new URL(url, "http://localhost").pathname}`));
  });
  vi.stubGlobal("fetch", fetchFile);
  return fetchFile;
}
