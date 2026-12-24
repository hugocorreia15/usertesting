import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";

/**
 * The exports are fetched on the click. After a new version is published a tab
 * left open asks for a file that is gone. Only a reload helps, so the message says it.
 */
const seen = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock("sonner", () => ({ toast: { error: seen.toastError, info: vi.fn(), success: vi.fn() } }));
vi.mock("@tanstack/react-router", () => ({
  useBlocker: () => ({ status: "idle" }),
  createFileRoute: () => (options: object) => ({ options }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useNavigate: () => () => {},
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/export-template-pdf", () => {
  throw new Error("Failed to fetch dynamically imported module");
});
vi.mock("@/lib/export-report-pdf", () => {
  throw new Error("Failed to fetch dynamically imported module");
});
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u" } } }) },
    from: (table: string) => {
      const template = {
        id: "t", name: "Meters example", description: null, created_at: "2026-01-01T00:00:00Z", user_id: "u",
        task_groups: [], template_tasks: [], template_error_types: [], template_questions: [],
        template_participant_fields: [], test_sessions: [],
      };
      const rows = table === "templates" ? [template] : [{ id: "s" }];
      let single = false;
      const chain: Record<string, unknown> = {
        single: () => ((single = true), chain),
        then: (done: (r: unknown) => unknown) =>
          Promise.resolve({ data: single ? rows[0] : rows, error: null }).then(done),
      };
      for (const step of ["select", "eq", "is", "order", "range"]) chain[step] = () => chain;
      return chain;
    },
  },
}));

import { Route as AllTemplates } from "@/routes/templates/index";
import { Route as MyTemplates } from "@/routes/my-templates/index";

afterEach(() => {
  cleanup();
  seen.toastError.mockReset();
});

describe.each([
  ["All Templates", AllTemplates],
  ["My Templates", MyTemplates],
])("an export whose code cannot be fetched, in %s", (_name, route) => {
  it.each([[/Export PDF/], [/Export Report/]])("%s says to reload the page", async (button) => {
    const Page = (route as unknown as { options: { component: ComponentType } }).options.component;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Page />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByText("Meters example"));
    fireEvent.click(await screen.findByRole("button", { name: button }));
    await waitFor(() => expect(seen.toastError).toHaveBeenCalledWith(expect.stringMatching(/reload the page/i)));
  });
});
