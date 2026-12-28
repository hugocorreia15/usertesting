import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPublicPath, isShowcasePath } from "../public-pages";

describe("the pages that open without an account", () => {
  it.each(["/", "/help", "/help/", "/login", "/join/abc", "/legal/terms"])("%s does", (path) => {
    expect(isPublicPath(path)).toBe(true);
  });

  it.each([
    "/sessions",
    "/sessions/abc/live",
    "/templates/new",
    "/participants",
    "/analytics",
    "/organizations",
    "/profile",
    "/my-sessions",
    "/helpers",
  ])("%s asks to sign in", (path) => {
    expect(isPublicPath(path)).toBe(false);
  });

  it("keeps the sign-in page out of the visitors' frame", () => {
    expect(isShowcasePath("/login")).toBe(false);
  });
});

describe("the picture a link to the site shows", () => {
  const html = readFileSync("index.html", "utf8");
  const meta = (name: string) => html.match(new RegExp(`property="${name}" content="([^"]+)"`))?.[1];

  it("exists, in the size that is announced", () => {
    const png = readFileSync(`public${new URL(meta("og:image")!).pathname}`);
    expect([meta("og:image:width"), meta("og:image:height")]).toEqual([
      String(png.readUInt32BE(16)),
      String(png.readUInt32BE(20)),
    ]);
  });
});
