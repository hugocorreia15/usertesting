// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useTemplateAnalytics } from "../use-analytics";

const selects = vi.hoisted(() => new Map<string, string>());

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      select: (columns: string) => {
        selects.set(table, columns);
        const reply = Promise.resolve({
          data:
            table === "templates"
              ? { template_tasks: [], template_error_types: [], template_questions: [] }
              : [],
          error: null,
        });
        const builder = {
          eq: () => builder,
          single: () => reply,
          then: reply.then.bind(reply),
        };
        return builder;
      },
    }),
  },
}));

afterEach(cleanup);

describe("useTemplateAnalytics", () => {
  // Without these two, every questionnaire would read as not answered.
  it("reads the own questionnaires and the answers with the sessions", async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useTemplateAnalytics("t"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(selects.get("templates")).toContain("custom_instruments(*)");
    expect(selects.get("test_sessions")).toContain("instrument_answers(*)");
  });
});
