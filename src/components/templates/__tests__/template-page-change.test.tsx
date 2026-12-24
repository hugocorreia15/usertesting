import { expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { Route } from "@/routes/templates/$templateId/index";

it("the page of one template is never reused for another, whose form it would hold", () => {
  const deps = (templateId: string) =>
    JSON.stringify(Route.options.remountDeps?.({ params: { templateId } } as never));
  expect(deps("copy")).not.toBe(deps("original"));
  expect(deps("copy")).toBe(deps("copy"));
});
