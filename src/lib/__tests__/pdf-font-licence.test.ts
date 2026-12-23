import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The name table of a TrueType file: what it says about itself. */
function names(file: Buffer): Map<number, string> {
  const tables = file.readUInt16BE(4);
  const entry = Array.from({ length: tables }, (_, i) => 12 + i * 16).find((at) => file.toString("latin1", at, at + 4) === "name")!;
  const table = file.readUInt32BE(entry + 8);
  const strings = table + file.readUInt16BE(table + 4);
  return new Map(
    Array.from({ length: file.readUInt16BE(table + 2) }, (_, i) => {
      const at = table + 6 + i * 12;
      const from = strings + file.readUInt16BE(at + 10);
      return [file.readUInt16BE(at + 6), Buffer.from(file.subarray(from, from + file.readUInt16BE(at + 8))).swap16().toString("utf16le")];
    }),
  );
}

describe("the fonts of the PDFs", () => {
  it.each(["Regular", "Bold", "Italic"])("%s carries its copyright and its licence", (style) => {
    const said = names(readFileSync(`src/assets/fonts/AtkinsonHyperlegibleNext-${style}.ttf`));
    expect(said.get(0)).toContain("Atkinson Hyperlegible Next Project Authors");
    expect(said.get(13)).toContain("SIL Open Font License, Version 1.1");
    expect(said.get(14)).toBe("https://openfontlicense.org");
  });

  it("are published with the whole licence", () => {
    // What is in public/ is copied as it is into every build.
    expect(existsSync("public/fonts/OFL.txt")).toBe(true);
    expect(readFileSync("public/fonts/OFL.txt", "utf8")).toContain("SIL OPEN FONT LICENSE Version 1.1");
  });
});
