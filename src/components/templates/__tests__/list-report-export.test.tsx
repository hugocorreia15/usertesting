import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";

/**
 * "Export Report" in the two template lists loaded the sessions without the
 * questions and the answers, so the PDF had none and said nothing about it.
 */
const seen = vi.hoisted(() => ({
  requests: [] as { table: string; columns: string; order: unknown[] }[],
  report: vi.fn(),
  sheet: vi.fn(),
  toastError: vi.fn(),
  /** Set to make the read of one template fail. */
  readFails: false,
}));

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
vi.mock("@/lib/export-template-pdf", () => ({ exportTemplatePdf: seen.sheet }));
vi.mock("@/lib/export-report-pdf", () => ({ exportReportPdf: seen.report }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u" } } }) },
    from: (table: string) => {
      const request = { table, columns: "", order: [] as unknown[] };
      const template = {
        id: "t", name: "Meters example", description: null, created_at: "2026-01-01T00:00:00Z", user_id: "u",
        task_groups: [], template_tasks: [], template_error_types: [], template_questions: [],
        template_participant_fields: [], test_sessions: [],
      };
      let single = false;
      const chain = {
        select: (columns: string) => {
          request.columns = columns.replace(/\s+/g, "");
          seen.requests.push(request);
          return chain;
        },
        eq: () => chain,
        is: () => chain,
        order: (...args: unknown[]) => (request.order.push(args), chain),
        range: () => chain,
        single: () => ((single = true), chain),
        then: (done: (r: unknown) => unknown) => {
          const rows = table === "templates" ? [template] : [{ id: "s" }];
          if (single && seen.readFails) {
            return Promise.resolve({ data: null, error: new Error("offline") }).then(done);
          }
          return Promise.resolve({ data: single ? rows[0] : rows, error: null }).then(done);
        },
      };
      return chain;
    },
  },
}));

import { useSessionsByTemplateWithRelations } from "@/hooks/use-sessions";
import { Route as AllTemplates } from "@/routes/templates/index";
import { Route as MyTemplates } from "@/routes/my-templates/index";

afterEach(() => {
  cleanup();
  seen.requests.length = 0;
  seen.report.mockReset();
  seen.sheet.mockReset();
  seen.toastError.mockReset();
  seen.readFails = false;
});

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);
const sessionRequest = () => seen.requests.filter((r) => r.table === "test_sessions").slice(-1)[0];

describe.each([
  ["All Templates", AllTemplates],
  ["My Templates", MyTemplates],
])("Export Report in %s", (_name, route) => {
  it("loads the same sessions as the template page, questions and answers included", async () => {
    const page = renderHook(() => useSessionsByTemplateWithRelations("t"), { wrapper });
    await waitFor(() => expect(page.result.current.data).toBeTruthy());
    const reference = sessionRequest();

    const Page = (route as unknown as { options: { component: ComponentType } }).options.component;
    render(<Page />, { wrapper });
    fireEvent.click(await screen.findByText("Meters example"));
    fireEvent.click(await screen.findByRole("button", { name: /Export Report/ }));
    await waitFor(() => expect(seen.report).toHaveBeenCalledTimes(1));

    expect(sessionRequest()?.columns).toContain("task_questions(*)");
    expect(sessionRequest()?.columns).toContain("task_question_answers(*)");
    // The order too: the report numbers the sessions as they come.
    expect(sessionRequest()).toEqual(reference);
  });
});

describe.each([
  ["All Templates", AllTemplates],
  ["My Templates", MyTemplates],
])("Export PDF in %s", (_name, route) => {
  it("asks for the questionnaires the evaluator wrote", async () => {
    const Page = (route as unknown as { options: { component: ComponentType } }).options.component;
    render(<Page />, { wrapper });
    fireEvent.click(await screen.findByText("Meters example"));
    fireEvent.click(await screen.findByRole("button", { name: /Export PDF/ }));
    await waitFor(() => expect(seen.sheet).toHaveBeenCalledTimes(1));

    const read = seen.requests.filter((r) => r.table === "templates").slice(-1)[0];
    expect(read.columns).toContain("custom_instruments(*)");
  });

  it("says so when the read fails, and makes no sheet", async () => {
    const Page = (route as unknown as { options: { component: ComponentType } }).options.component;
    render(<Page />, { wrapper });
    fireEvent.click(await screen.findByText("Meters example"));
    seen.readFails = true;
    fireEvent.click(await screen.findByRole("button", { name: /Export PDF/ }));
    await waitFor(() => expect(seen.toastError).toHaveBeenCalledWith("Failed to export PDF"));
    expect(seen.sheet).not.toHaveBeenCalled();
  });
});
