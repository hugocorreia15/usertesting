import { jsPDF } from "jspdf";
import autoTable, { type UserOptions } from "jspdf-autotable";
import regularUrl from "@/assets/fonts/AtkinsonHyperlegibleNext-Regular.ttf";
import boldUrl from "@/assets/fonts/AtkinsonHyperlegibleNext-Bold.ttf";
import italicUrl from "@/assets/fonts/AtkinsonHyperlegibleNext-Italic.ttf";
import { pdfText } from "@/lib/pdf-text";

// The look of the PDFs: what the site has in index.css, logo.tsx and
// shape-icon.tsx, for paper. The two exports take every colour, font, heading,
// table, header and footer from here.

// ── Colours ───────────────────────────────────────────────────

export type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
/** `share` of a colour on a ground, as the browser lays a see-through shape. */
const on = (ground: RGB, colour: RGB, share: number): RGB =>
  ground.map((g, i) => Math.round(g + (colour[i] - g) * share)) as RGB;

/** The light colours of index.css, by the names they have there. */
export const TOKENS = {
  background: "#f7f7fc",
  card: "#ffffff",
  foreground: "#1b1a3a",
  "muted-foreground": "#5b5f7a",
  border: "#e3e3f0",
  templates: "#4f46e5",
  "templates-soft": "#e9e8fd",
  participants: "#0d9488",
  "participants-soft": "#ddf3f0",
  sessions: "#c2410c",
  "sessions-soft": "#fce9df",
  analytics: "#7c3aed",
  "analytics-soft": "#efe6fd",
  "mark-error": "#c2410c",
  "mark-hesitation": "#0d9488",
  "outcome-success": "#16a34a",
  "outcome-partial": "#f59e0b",
  "outcome-failure": "#dc2626",
  "outcome-skipped": "#94a3b8",
  "outcome-pending": "#64748b",
  "series-1": "#4f46e5",
  "series-2": "#0d9488",
  "series-3": "#c2410c",
  "series-4": "#7c3aed",
} as const;

export const colour = (name: keyof typeof TOKENS): RGB => hex(TOKENS[name]);
export const WHITE = colour("card");
export const INK = colour("foreground");
export const MUTED = colour("muted-foreground");
export const HAIRLINE = colour("border");
/** Boxes and lines to write in: strong enough for a pale printer. */
const WRITING = hex("#8b8ea6");

/** The kinds of thing the site gives a colour and a shape. */
export type Kind = "templates" | "participants" | "sessions" | "analytics";
const SHAPE: Record<Kind, ShapeName> = {
  templates: "hexagon",
  participants: "circle",
  sessions: "dots",
  analytics: "blob",
};

// ── Measures ──────────────────────────────────────────────────

/** A4 in mm. What is written stays between `top` and `bottom`. */
export const PAGE = { width: 210, height: 297, margin: 14, top: 17.5, bottom: 283.5 };
export const CONTENT_WIDTH = PAGE.width - PAGE.margin * 2;
const RIGHT = PAGE.width - PAGE.margin;

const MM_PER_POINT = 25.4 / 72;
/** From one line of running text to the next. */
const lineHeight = (size: number) => size * MM_PER_POINT * 1.32;
/** The height of a capital letter, which is what the eye centres. */
const capHeight = (size: number) => size * MM_PER_POINT * 0.67;

// ── Shapes ────────────────────────────────────────────────────

type ShapeName = "circle" | "hexagon" | "dots" | "blob";
type Step = number[];

// shape-icon.tsx in the relative steps that jsPDF draws, in its box of 24 by 24.
const HEXAGON: Step[] = [[9.8, 5.6], [0, 11.2], [-9.8, 5.6], [-9.8, -5.6], [0, -11.2]];
const BLOB: Step[] = [
  [5.5, 0, 9.5, 3.4, 9.2, 8.8],
  [-0.3, 4.6, -3.2, 5.4, -4.6, 8.2],
  [-1.2, 2.5, -3.6, 4, -7, 3.6],
  [-5.8, -0.7, -9.1, -4.9, -8.6, -10.1],
  [0.5, -5.5, 5.3, -10.5, 11, -10.5],
];
const DOTS = [[10, 13, 9], [20.6, 5.5, 2.8], [21.3, 13, 1.7], [14, 2.2, 1.5]];

function drawShape(doc: jsPDF, name: ShapeName, x: number, y: number, size: number, fill: RGB) {
  const s = size / 24;
  doc.setFillColor(...fill);
  if (name === "circle") doc.circle(x + 12 * s, y + 12 * s, 11 * s, "F");
  else if (name === "dots") for (const [cx, cy, r] of DOTS) doc.circle(x + cx * s, y + cy * s, r * s, "F");
  else if (name === "hexagon") doc.lines(HEXAGON, x + 12 * s, y + 0.8 * s, [s, s], "F", true);
  else doc.lines(BLOB, x + 13 * s, y + 1.8 * s, [s, s], "F", true);
}

/** The shape of a kind of thing with its drawing cut out, as in the sidebar. */
function drawIcon(doc: jsPDF, kind: Kind, x: number, y: number, size: number) {
  const s = size / 24;
  const at = (px: number, py: number) => [x + px * s, y + py * s] as const;
  drawShape(doc, SHAPE[kind], x, y, size, colour(kind));
  doc.setFillColor(...WHITE);
  doc.setDrawColor(...WHITE);
  doc.setLineCap("round");
  doc.setLineJoin("round");
  doc.setLineWidth(2 * s);
  const line = (x1: number, y1: number, x2: number, y2: number) => doc.line(...at(x1, y1), ...at(x2, y2));
  if (kind === "templates") {
    line(8, 9, 16, 9);
    line(8, 12.5, 16, 12.5);
    line(8, 16, 12.5, 16);
  } else if (kind === "analytics") {
    line(8, 16, 8, 12.5);
    line(12, 16, 12, 8);
    line(16, 16, 16, 10);
  } else if (kind === "participants") {
    doc.circle(...at(12, 9), 3 * s, "F");
    doc.lines(
      [[0.6, -3.2, 3, -4.8, 6, -4.8], [3, 0, 5.4, 1.6, 6, 4.8], [-1.6, 1.4, -3.7, 2.2, -6, 2.2], [-2.3, 0, -4.4, -0.8, -6, -2.2]],
      ...at(6, 18), [s, s], "F", true,
    );
  } else {
    doc.lines([[0, 7.6], [6.2, -3.8]], ...at(7.6, 9.2), [s, s], "F", true);
  }
  doc.setLineCap("butt");
  doc.setLineJoin("miter");
}

/** The mark of logo.tsx. The A is drawn in the ground it is cut out to. */
function drawMark(doc: jsPDF, x: number, y: number, size: number, ground: RGB) {
  const s = size / 64;
  doc.setLineCap("round");
  doc.setLineJoin("round");
  doc.setFillColor(...colour("participants"));
  doc.circle(x + 32 * s, y + 19 * s, 17 * s, "F");
  doc.setFillColor(...colour("templates"));
  doc.setDrawColor(...colour("templates"));
  doc.setLineWidth(4 * s);
  doc.lines([[14, 8], [0, 18], [-14, 8], [-14, -8], [0, -18]], x + 17 * s, y + 26 * s, [s, s], "FD", true);
  doc.setFillColor(...colour("sessions"));
  doc.circle(x + 46 * s, y + 44 * s, 17 * s, "F");
  doc.setDrawColor(...ground);
  doc.setLineWidth(7 * s);
  doc.lines([[13, -31], [13, 31]], x + 19 * s, y + 49 * s, [s, s], "S");
  doc.line(x + 24 * s, y + 39 * s, x + 40 * s, y + 39 * s);
  doc.setLineCap("butt");
  doc.setLineJoin("miter");
}

// ── Fonts ─────────────────────────────────────────────────────

type FontStyle = "normal" | "bold" | "italic";
const FAMILY = "Atkinson Hyperlegible Next";
const FILES: [FontStyle, string][] = [["normal", regularUrl], ["bold", boldUrl], ["italic", italicUrl]];

async function readFont(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const bytes = new Uint8Array(await response.arrayBuffer());
  // The host answers a file it does not have with the page of the app.
  if (!response.ok || new DataView(bytes.buffer).getUint32(0) !== 0x00010000) throw new Error(`Not a font: ${url}`);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return binary;
}

let fonts: Promise<string[]> | null = null;
/** The font files, asked for by the first export and kept for the next. */
function loadFonts(): Promise<string[]> {
  fonts ??= Promise.all(FILES.map(([, url]) => readFont(url))).catch((error) => {
    fonts = null;
    throw error;
  });
  return fonts;
}

/** What follows `start` in `text`, which was broken into lines in between. */
function after(text: string, start: string): string {
  let left = start.replace(/\s/g, "").length;
  let i = 0;
  for (; left > 0; i++) if (/\S/.test(text[i])) left--;
  return text.slice(i).trimStart();
}

// ── The document ──────────────────────────────────────────────

export interface Type {
  size?: number;
  style?: FontStyle;
  colour?: RGB;
}

export interface TableOptions {
  kind: Kind;
  head: string[][];
  body: string[][];
  /** Width of each column in mm; the ones left out share the rest. */
  widths?: Record<number, number>;
  /** Columns of numbers. */
  right?: number[];
  centre?: number[];
  bold?: (row: number, column: number) => boolean;
  size?: number;
  /** Space above and below the text of a cell. */
  padding?: number;
  minRow?: number;
  /** A form: every cell a box to write in, and nothing coloured in them. */
  boxes?: boolean;
  /** The first row is cut where the page ends, in place of going whole to the next. */
  cutFirst?: boolean;
}

const CELL_SIDE = 2;

/** An A4 document with the look of the site, written from top to bottom. */
export class Pdf {
  readonly doc: jsPDF;
  /** The top of the space still free on this page. */
  y = PAGE.top;
  private family = "helvetica";
  /** Whether page 1 has a heading of its own in place of the slim one. */
  private ownFirstPage = false;
  /** A form is set closer, to take as few sheets of paper as it can. */
  private form = false;
  /** The first page that begins with each part of the document. */
  private parts: { page: number; kind: Kind }[] = [];
  private inFont: ((c: string) => boolean) | undefined;

  private constructor(private title: string) {
    this.doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true, putOnlyUsedFonts: true });
  }

  static async create(name: string, what: string): Promise<Pdf> {
    const pdf = new Pdf(name);
    const { doc } = pdf;
    doc.setProperties({ title: `${name}: ${what}`, subject: what, creator: "Avalux" });
    doc.setLanguage("en");
    doc.viewerPreferences({ DisplayDocTitle: true });
    try {
      const files = await loadFonts();
      FILES.forEach(([style], i) => {
        doc.addFileToVFS(`${FAMILY}-${style}.ttf`, files[i]);
        doc.addFont(`${FAMILY}-${style}.ttf`, FAMILY, style);
      });
      doc.setFont(FAMILY, "normal");
      const { metadata } = doc.getFont() as unknown as { metadata: { characterToGlyph(code: number): number } };
      pdf.inFont = (c) => metadata.characterToGlyph(c.codePointAt(0)!) > 0;
      pdf.family = FAMILY;
    } catch {
      // Offline: the same PDF, in the font every reader has.
    }
    return pdf;
  }

  // ── text ──

  private type({ size = 9, style = "normal", colour: c = INK }: Type) {
    this.doc.setFont(this.family, style);
    this.doc.setFontSize(size);
    this.doc.setTextColor(...c);
  }

  /** Somebody's words in characters the font has. */
  clean(text: string): string {
    return pdfText(text, this.inFont);
  }

  /** One line, `y` its baseline. */
  text(text: string, x: number, y: number, type: Type & { align?: "left" | "right" | "center" } = {}) {
    this.type(type);
    this.doc.text(this.clean(text), x, y, { align: type.align ?? "left" });
  }

  width(text: string, type: Type): number {
    this.type(type);
    return this.doc.getTextWidth(this.clean(text));
  }

  wrap(text: string, width: number, type: Type): string[] {
    this.type(type);
    return this.doc.splitTextToSize(this.clean(text), width) as string[];
  }

  /** The text in at most `lines` lines, with … where it is cut. */
  clip(text: string, width: number, type: Type, lines = 1): string[] {
    const all = this.wrap(text.replace(/\s+/g, " "), width, type);
    if (all.length <= lines) return all;
    let last = `${all[lines - 1]} ${all[lines]}`;
    while (last && this.width(`${last}…`, type) > width) last = last.slice(0, -1).trimEnd();
    return [...all.slice(0, lines - 1), `${last}…`];
  }

  /** Lines one under the other from `top`. Returns where they end. */
  lines(lines: string[], x: number, top: number, type: Type & { align?: "left" | "right" | "center" }): number {
    const { size = 9 } = type;
    const step = lineHeight(size);
    lines.forEach((line, i) => this.text(line, x, top + i * step + (step + capHeight(size)) / 2, type));
    return top + lines.length * step;
  }

  // ── the page ──

  newPage() {
    this.doc.addPage();
    this.y = PAGE.top;
  }

  /** Goes to a new page when `height` does not fit on this one. */
  room(height: number) {
    if (this.y + height > PAGE.bottom && this.y > PAGE.top) this.newPage();
  }

  /** Space between two things, which the top of a page does not need. */
  gap(height: number) {
    if (this.y > PAGE.top) this.y += height;
  }

  /** How much a heading takes at the top of a page. */
  headingHeight(text: string): number {
    return this.wrap(text, CONTENT_WIDTH - 7, { size: 11.5, style: "bold" }).length * lineHeight(11.5) + 1;
  }

  /**
   * A heading with the shape of what it is about. `keep` is the height of what
   * must stand under it on the same page. Level 1 begins a part of the document.
   */
  heading(text: string, kind: Kind, { level = 2, keep = 20 }: { level?: 1 | 2; keep?: number } = {}) {
    const size = level === 1 ? 16 : 11.5;
    const icon = level === 1 ? 7.5 : 5;
    const x = PAGE.margin + icon + 2;
    const lines = this.wrap(text, RIGHT - x, { size, style: "bold" });
    const height = lines.length * lineHeight(size);
    this.gap(this.form ? 3.4 : level === 1 ? 8 : 6);
    this.room(height + 1 + keep);
    if (level === 1) {
      // A page has the colour of what it begins with: a part that begins
      // further down gives its own to the pages after it.
      const page = this.doc.getCurrentPageInfo()?.pageNumber ?? 1;
      this.parts.push({ page: this.y > PAGE.top ? page + 1 : page, kind });
    }
    drawIcon(this.doc, kind, PAGE.margin, this.y + (lineHeight(size) - icon) / 2, icon);
    this.y = this.lines(lines, x, this.y, { size, style: "bold" }) + 1;
  }

  /**
   * Text that goes on over as many pages as it needs. With `tail`, the height
   * of what closes it, its last lines go to the page where that fits; its
   * first three are left where they are.
   */
  paragraph(text: string, type: Type = {}, tail = 0) {
    const step = lineHeight(type.size ?? 9);
    const lines = this.wrap(text, CONTENT_WIDTH, type);
    const last = tail ? Math.max(3, lines.length - 3) : -1;
    lines.forEach((line, i) => {
      this.room(i === last ? (lines.length - i) * step + tail : step);
      this.y = this.lines([line], PAGE.margin, this.y, type);
    });
  }

  textHeight(lines: number, size: number): number {
    return lines * lineHeight(size);
  }

  // ── tables ──

  /**
   * A table under its heading, which stay on one page with the head and the
   * first row, as high as that row is. `keep` asks for more of the table, and
   * `intro` writes what stands between, `introHeight` high.
   */
  titledTable(
    title: string,
    options: TableOptions,
    { keep = 0, introHeight = 0, intro }: { keep?: number; introHeight?: number; intro?: () => void } = {},
  ) {
    const start = this.startHeight(options);
    const free = PAGE.bottom - PAGE.top - this.headingHeight(title) - introHeight;
    // A first row that no page could hold under its heading is cut instead.
    const cutFirst = start > free;
    this.heading(title, options.kind, { keep: introHeight + (cutFirst ? 40 : Math.max(start, Math.min(keep, free))) });
    intro?.();
    this.table({ ...options, cutFirst });
  }

  /** The height of a table's head and first row. */
  private startHeight({ head, body, widths = {}, centre = [], bold, size, padding, minRow = 0 }: TableOptions): number {
    const columns = (body[0] ?? head[0]).length;
    const set = Object.values(widths);
    const rest = (CONTENT_WIDTH - set.reduce((sum, w) => sum + w, 0)) / Math.max(1, columns - set.length);
    // A centred cell has less at its sides.
    const width = (i: number) => (widths[i] ?? rest) + (centre.includes(i) ? CELL_SIDE * 2 - 1 : 0);
    const cells = (row: string[], style: (i: number) => FontStyle) =>
      Math.max(0, ...row.map((cell, i) => this.rowHeight([cell], [width(i)], { size, padding, style: style(i) })));
    return (
      head.reduce((sum, row) => sum + cells(row, () => "bold"), 0) +
      Math.max(minRow, cells(body[0] ?? [], (i) => (bold?.(0, i) ? "bold" : "normal"))) +
      0.1
    );
  }

  /** How high autotable makes a row, to know what fits before it is drawn. */
  rowHeight(cells: string[], widths: number[], { size = 8, padding = 1.7, style }: { size?: number; padding?: number; style?: FontStyle } = {}): number {
    const lines = cells.map((cell, i) => this.wrap(cell, widths[i] - CELL_SIDE * 2, { size, style }).length);
    return Math.max(1, ...lines) * size * MM_PER_POINT * 1.15 + padding * 2;
  }

  /**
   * A table from here on. Its head is repeated on every page and a row is cut
   * only when no page could hold it.
   */
  table({ kind, head, body, widths = {}, right = [], centre = [], bold, size = 8, padding = 1.7, minRow = 0, boxes, cutFirst }: TableOptions) {
    const soft = colour(`${kind}-soft`);
    const align = (column: number) => (right.includes(column) ? "right" : centre.includes(column) ? "center" : "left");
    const options: UserOptions = {
      startY: this.y,
      head: head.map((row) => row.map((cell) => this.clean(cell))),
      body: body.map((row) => row.map((cell) => this.clean(cell))),
      theme: "plain",
      margin: { left: PAGE.margin, right: PAGE.margin, top: PAGE.top, bottom: PAGE.height - PAGE.bottom },
      tableWidth: CONTENT_WIDTH,
      rowPageBreak: cutFirst ? "auto" : "avoid",
      styles: {
        font: this.family,
        fontSize: size,
        cellPadding: { vertical: padding, horizontal: CELL_SIDE },
        textColor: INK,
        lineColor: boxes ? WRITING : HAIRLINE,
        lineWidth: boxes ? 0.2 : { bottom: 0.2 },
      },
      headStyles: {
        fontStyle: "bold",
        valign: "middle",
        ...(boxes ? { fillColor: soft } : { lineWidth: 0 }),
      },
      bodyStyles: { minCellHeight: minRow, valign: boxes ? "middle" : "top" },
      columnStyles: Object.fromEntries(Object.entries(widths).map(([i, cellWidth]) => [i, { cellWidth }])),
      didParseCell: ({ cell, column, row, section }) => {
        cell.styles.halign = align(column.index);
        // A narrow box needs its middle, not a margin.
        if (align(column.index) === "center") cell.styles.cellPadding = { vertical: padding, horizontal: 0.5 };
        if (section === "body" && bold?.(row.index, column.index)) cell.styles.fontStyle = "bold";
      },
      willDrawCell: ({ cell, column, section, doc }) => {
        // One rounded ground under the whole head, in place of a box per cell.
        if (boxes || section !== "head" || column.index !== 0) return;
        (doc as jsPDF).setFillColor(...soft);
        (doc as jsPDF).roundedRect(PAGE.margin, cell.y, CONTENT_WIDTH, cell.height, 1.4, 1.4, "F");
      },
      didDrawCell: ({ section, table }) => {
        if (section === "body") table.settings.rowPageBreak = "avoid";
      },
    };
    autoTable(this.doc, options);
    this.y = (this.doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  }

  // ── cards ──

  /** The rounded card of the site. */
  card(x: number, y: number, width: number, height: number) {
    this.doc.setFillColor(...WHITE);
    this.doc.setDrawColor(...HAIRLINE);
    this.doc.setLineWidth(0.25);
    this.doc.roundedRect(x, y, width, height, 2.2, 2.2, "FD");
  }

  /** The headline numbers, side by side. */
  tiles(tiles: { label: string; value: string; kind: Kind }[]) {
    const gap = 4;
    const height = 19;
    const width = (CONTENT_WIDTH - gap * (tiles.length - 1)) / tiles.length;
    this.room(height);
    tiles.forEach(({ label, value, kind }, i) => {
      const x = PAGE.margin + i * (width + gap);
      this.card(x, this.y, width, height);
      drawShape(this.doc, SHAPE[kind], x + width - 9, this.y + 3.6, 5, colour(kind));
      this.text(label, x + 4, this.y + 6.8, { size: 8, colour: MUTED });
      this.text(value, x + 4, this.y + 15, { size: 18, style: "bold" });
    });
    this.y += height;
  }

  /** Short facts, `columns` to a line, each under its name. */
  facts(facts: [label: string, value: string][], columns: number, wide: [label: string, value: string]) {
    const pad = 4;
    const labelType = { size: 7, colour: MUTED };
    const valueType = { size: 9 };
    const rows = Array.from({ length: Math.ceil(facts.length / columns) }, (_, r) => facts.slice(r * columns, (r + 1) * columns));
    const cell = (CONTENT_WIDTH - pad * 2) / columns;
    const laid = [...rows.map((row) => ({ row, width: cell - 3 })), { row: [wide], width: CONTENT_WIDTH - pad * 2 }].map(
      ({ row, width }) => {
        const cells = row.map(([label, value]) => ({ label, lines: this.wrap(value, width, valueType) }));
        const most = Math.max(...cells.map((c) => c.lines.length));
        return { cells, height: lineHeight(7) + most * lineHeight(9) + 1.8 };
      },
    );
    const height = laid.reduce((sum, r) => sum + r.height, 0) + 4.2;
    this.room(height);
    this.card(PAGE.margin, this.y, CONTENT_WIDTH, height);
    let y = this.y + 3;
    for (const { cells, height: h } of laid) {
      cells.forEach(({ label, lines }, i) => {
        const x = PAGE.margin + pad + i * cell;
        this.lines(lines, x, this.lines([label], x, y, labelType), valueType);
      });
      y += h;
    }
    this.y += height;
  }

  // ── what every document has ──

  /** The band at the top of a report: whose it is, about what, and when. */
  cover(name: string, what: string, date: string, description: string | null) {
    this.ownFirstPage = true;
    const { doc } = this;
    const width = 136;
    // A long name in a smaller type, so that the band stays a band.
    const size = [26, 20, 15].find((s) => this.wrap(name, width, { size: s, style: "bold" }).length <= 2) ?? 13;
    const title = this.wrap(name, width, { size, style: "bold" });
    // Six lines of a description stand in the band, and the rest goes on under it.
    const words = this.clean(description ?? "");
    const wrapped = words ? this.wrap(words, width, { size: 9.5 }) : [];
    const about = wrapped.slice(0, 6);
    const rest = wrapped.length > about.length ? after(words, about.join("")) : "";
    const nameTop = 29;
    const height = nameTop + title.length * lineHeight(size) + 14 + (about.length ? about.length * lineHeight(9.5) + 2 : 0) + 5;

    const ground = colour("templates-soft");
    doc.setFillColor(...ground);
    doc.rect(0, 0, PAGE.width, height, "F");
    drawShape(doc, "blob", 163, -24, 74, on(ground, colour("templates"), 0.16));
    drawShape(doc, "circle", 187, height - 25, 34, on(ground, colour("sessions"), 0.18));
    drawShape(doc, "hexagon", 153, height - 19, 32, on(ground, colour("participants"), 0.24));
    // The shapes are cut where the band ends.
    doc.setFillColor(...WHITE);
    doc.rect(0, height, PAGE.width + 1, 60, "F");

    drawMark(doc, PAGE.margin, 11, 12, ground);
    this.text("Avalux", PAGE.margin + 14.5, 19.2, { size: 15, style: "bold" });
    let y = this.lines(title, PAGE.margin, nameTop, { size, style: "bold" }) + 1;
    y = this.lines([what], PAGE.margin, y, { size: 12, colour: colour("templates") });
    y = this.lines([date], PAGE.margin, y, { size: 9, colour: MUTED });
    if (about.length) this.lines(about, PAGE.margin, y + 2, { size: 9.5 });
    this.y = height + 1;
    if (rest) {
      this.y += 3;
      this.paragraph(rest, { size: 9.5 });
    }
  }

  /** The top of a form: the same words with nothing behind them. */
  formTitle(name: string, description: string | null) {
    this.ownFirstPage = true;
    this.form = true;
    const wordmark = { size: 13, style: "bold" } as const;
    drawMark(this.doc, RIGHT - this.width("Avalux", wordmark) - 11, 8, 9, WHITE);
    this.text("Avalux", RIGHT, 14.2, { ...wordmark, align: "right" });
    const width = CONTENT_WIDTH - 36;
    const size = [18, 14].find((s) => this.wrap(name, width, { size: s, style: "bold" }).length <= 1) ?? 12;
    this.y = this.lines(this.wrap(name, width, { size, style: "bold" }), PAGE.margin, 8.5, { size, style: "bold" });
    if (description) this.paragraph(description, { colour: MUTED });
    this.y = Math.max(this.y, 18) + 1;
  }

  /** Lines to write on, all on one page with what is asked. */
  writingLines(count: number, step: number) {
    this.doc.setDrawColor(...WRITING);
    this.doc.setLineWidth(0.2);
    for (let i = 0; i < count; i++) {
      this.y += step;
      this.doc.line(PAGE.margin, this.y, RIGHT, this.y);
    }
  }

  /** Header and footer on every page, once their number is known, and the file. */
  save(filename: string) {
    const { doc } = this;
    const pages = doc.getNumberOfPages();
    const date = new Date().toLocaleDateString();
    const small = { size: 8, colour: MUTED };
    for (let page = 1; page <= pages; page++) {
      doc.setPage(page);
      doc.setDrawColor(...HAIRLINE);
      doc.setLineWidth(0.25);
      doc.line(PAGE.margin, 286.5, RIGHT, 286.5);
      this.text("avalux.pt", PAGE.margin, 291, small);
      this.text(date, PAGE.width / 2, 291, { ...small, align: "center" });
      this.text(`Page ${page} of ${pages}`, RIGHT, 291, { ...small, align: "right" });
      if (page === 1 && this.ownFirstPage) continue;
      const kind = this.parts.filter((k) => k.page <= page).pop()?.kind ?? "templates";
      if (!this.form) drawShape(doc, SHAPE[kind], PAGE.width - 13, -11, 24, on(WHITE, colour(kind), 0.13));
      doc.setDrawColor(...HAIRLINE);
      doc.setLineWidth(0.25);
      doc.line(PAGE.margin, 13.6, RIGHT, 13.6);
      drawMark(doc, PAGE.margin, 6.3, 5.6, WHITE);
      this.text(this.clip(this.title, CONTENT_WIDTH - 8, small)[0], PAGE.margin + 7.6, 10.2, small);
    }
    doc.save(filename);
  }
}
