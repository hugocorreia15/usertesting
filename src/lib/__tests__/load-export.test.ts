import { describe, expect, it } from "vitest";
import { exportFailure, loadExport } from "@/lib/load-export";

describe("what a failed export says", () => {
  it("asks for a reload when the code did not load", async () => {
    const error = await loadExport(() => Promise.reject(new TypeError("gone"))).catch((e) => e);
    expect(exportFailure(error, "Failed to export PDF")).toMatch(/reload the page/i);
  });

  it("keeps the usual words when the export itself failed", () => {
    expect(exportFailure(new Error("no such study"), "Failed to export PDF")).toBe("Failed to export PDF");
  });

  it("hands over what it loaded", async () => {
    expect(await loadExport(async () => ({ a: 1 }))).toEqual({ a: 1 });
  });
});
