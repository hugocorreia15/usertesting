import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { buttonVariants } from "../button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../tabs";

// jsdom does not run Tailwind, so this can only pin the classes. In v4
// `outline-none` sets the outline style to none, which also cancels
// `focus-visible:outline-2`: the ring has to be drawn some other way.
const RING = [
  "outline-hidden",
  "focus-visible:ring-2",
  "focus-visible:ring-ring",
  "focus-visible:ring-offset-2",
  "focus-visible:ring-offset-background",
];

const VARIANTS = ["default", "destructive", "outline", "secondary", "ghost", "link"] as const;

describe("Button keyboard focus", () => {
  it.each(VARIANTS)("gives the %s variant a focus ring", (variant) => {
    const classes = buttonVariants({ variant }).split(" ");
    expect(classes).toEqual(expect.arrayContaining(RING));
    // Half transparent, the ring is under 3:1 against the page.
    expect(classes).not.toContain("focus-visible:ring-ring/50");
    expect(classes).not.toContain("outline-none");
    expect(classes.filter((c) => c.startsWith("focus-visible:outline"))).toEqual([]);
  });

  it("keeps the outline variant's shadow", () => {
    expect(buttonVariants({ variant: "outline" }).split(" ")).toContain("shadow-sm");
  });
});

describe("Tab panel keyboard focus", () => {
  // Radix makes the panel a stop of its own, so it needs a mark of its own.
  it("draws a ring around the panel", () => {
    render(
      <Tabs defaultValue="a">
        <TabsContent value="a">Basics</TabsContent>
      </Tabs>,
    );
    const classes = screen.getByRole("tabpanel").className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(RING));
    expect(classes).not.toContain("outline-none");
  });
});

describe("Tab keyboard focus", () => {
  it("draws the same ring around a tab", () => {
    render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">Basics</TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const classes = screen.getByRole("tab").className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(RING));
    expect(classes).not.toContain("focus-visible:ring-ring/50");
  });
});
