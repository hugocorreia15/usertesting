import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pageThing } from "../constants";

describe("pageThing", () => {
  it.each([
    ["/sessions", "sessions"],
    ["/sessions/new", "sessions"],
    ["/sessions/abc/live", "sessions"],
    ["/my-sessions/abc", "sessions"],
    ["/templates/abc", "templates"],
    ["/inspections/abc", "templates"],
    ["/participants", "participants"],
    ["/analytics", "analytics"],
    ["/analytics/compare", "analytics"],
    ["/", "dashboard"],
  ])("%s is about %s", (path, thing) => {
    expect(pageThing(path)).toBe(thing);
  });

  // The person being observed sees the same screen whatever the evaluator's is.
  it.each(["/join/abc", "/login", "/profile", "/legal/terms"])("%s has no colour of its own", (path) => {
    expect(pageThing(path)).toBeUndefined();
  });
});

const css = readFileSync("src/index.css", "utf8");

/** The colour tokens written in the first block that starts with `opening`. */
function tokens(opening: string): Record<string, string> {
  const from = css.indexOf(`\n${opening} {`);
  if (from < 0) throw new Error(`no block for ${opening}`);
  const block = css.slice(from, css.indexOf("\n}", from));
  return Object.fromEntries([...block.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("the colours of a page", () => {
  const light = tokens("@theme static");
  const dark = { ...light, ...tokens(".dark") };

  describe.each(["sessions", "participants", "analytics"])("%s", (thing) => {
    const own = { light: tokens(`[data-page="${thing}"]`), dark: tokens(`.dark[data-page="${thing}"]`) };

    // What the light block sets and the dark one leaves out would show in both.
    it("sets the same colours in light and dark", () => {
      expect(Object.keys(own.dark).sort()).toEqual(Object.keys(own.light).sort());
    });

    it.each(["light", "dark"] as const)("can be read in %s", (mode) => {
      const c = { ...(mode === "light" ? light : dark), ...own[mode] };
      const pairs = [
        ["primary-foreground", "primary"],
        ["primary", "card"],
        ["primary", "background"],
        ["primary", "secondary"],
        ["secondary-foreground", "secondary"],
        ["accent-foreground", "accent"],
        ["muted-foreground", "accent"],
      ];
      const poor = pairs.filter(([a, b]) => contrast(c[a], c[b]) < 4.5);
      expect(poor.map(([a, b]) => `${a} on ${b}: ${contrast(c[a], c[b]).toFixed(2)}`)).toEqual([]);
    });
  });
});
