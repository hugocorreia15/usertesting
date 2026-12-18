import { readFileSync } from "node:fs";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Logo } from "../logo";

afterEach(cleanup);

/** What draws the shapes, without colours, classes or ids. */
const geometry = (root: ParentNode) =>
  [...root.querySelectorAll("path, circle")].map((el) =>
    ["d", "cx", "cy", "r"].map((name) => el.getAttribute(name)).filter(Boolean).join(" "),
  );

describe("Logo", () => {
  // The sidebar is drawn twice, and the copy for phones may be hidden. A mask
  // taken from a hidden copy would leave the other without its drawing.
  it("cuts each copy with its own mask", () => {
    const { container } = render(
      <>
        <Logo />
        <Logo />
      </>,
    );
    const masks = [...container.querySelectorAll("mask")].map((mask) => mask.id);
    const used = [...container.querySelectorAll("g[mask]")].map((g) => g.getAttribute("mask"));

    expect(new Set(masks).size).toBe(2);
    expect(used).toEqual(masks.map((id) => `url(#${id})`));
  });

  it("is the same drawing as the file", () => {
    const { container } = render(<Logo />);
    const file = new DOMParser().parseFromString(readFileSync("public/logo.svg", "utf8"), "image/svg+xml");

    expect(geometry(container)).toEqual(geometry(file));
  });

  it("stays out of the way of screen readers, as the name is beside it", () => {
    const { container } = render(<Logo />);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});
