import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { ComponentType } from "react";
import type { CustomInstrument } from "@/types";
import { answersTo, confidence, earlierConfidence } from "@/components/sessions/__tests__/own-questionnaire";

/**
 * The cockpit after the last task: it leaves once the participant has answered
 * everything, and waits until then. The session on the server is `world.session`,
 * which the page reads as the real hook does, so its polling is real.
 */
const world = vi.hoisted(() => ({
  session: null as unknown as Record<string, unknown>,
  /** What useTemplate gives: the protocol in force, without earlier versions. */
  template: null as unknown,
  navigate: (() => {}) as (to: unknown) => void,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useParams: () => ({ sessionId: "s1" }) }),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => (to: unknown) => world.navigate(to),
}));
vi.mock("@/hooks/use-sessions", () => {
  const mutation = () => ({ mutate: () => {}, mutateAsync: async () => {}, isPending: false });
  return {
    useSession: (id: string) =>
      useQuery({ queryKey: ["sessions", id], queryFn: async () => structuredClone(world.session) }),
    useDuringTaskAnswers: () => ({ data: [], isError: false }),
    useUpdateTaskResult: mutation,
    useCreateErrorLog: mutation,
    useCreateHesitationLog: mutation,
    useDeleteErrorLog: mutation,
    useDeleteHesitationLog: mutation,
    useUpdateSession: mutation,
    useUpsertTaskQuestionAnswer: mutation,
    useResetTaskResult: mutation,
  };
});
vi.mock("@/hooks/use-templates", () => ({ useTemplate: () => ({ data: world.template }) }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u" } }) }));
vi.mock("@/hooks/use-moderation-events", () => ({
  useModerationLog: () => () => {},
  useModerationLoggingStarted: () => {},
}));
vi.mock("@/lib/monitoring", () => ({ setSessionContext: () => {} }));
vi.mock("@/components/live/auto-events-panel", () => ({ AutoEventsPanel: () => null }));
vi.mock("@/components/live/media-capture", () => ({ MediaCapture: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { Route } from "@/routes/sessions/$sessionId/live";

const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;

/** A study with these versions of its questionnaire. */
const give = (versions: CustomInstrument[] | undefined, answers: unknown[] = [], instruments: string[] = []) => {
  const template = { id: "t1", name: "Ticket app", instruments, template_questions: [], template_error_types: [] };
  world.template = {
    ...template,
    ...(versions && { custom_instruments: versions.filter((v) => !v.archived_at) }),
  };
  world.session = {
    id: "s1", template_id: "t1", user_id: "u", evaluator_name: "Gil", join_code: "abc",
    status: "in_progress", current_task_index: 0, completed_at: null,
    templates: { ...template, ...(versions && { custom_instruments: versions }) },
    interview_answers: [], sus_answers: [], instrument_answers: answers,
    task_results: [
      {
        id: "tr1", session_id: "s1", task_id: "k1", sort_order: 0, completion_status: null, time_seconds: null,
        action_count: 0, error_logs: [], hesitation_logs: [], task_question_answers: [], during_question_ids: null,
        template_tasks: { id: "k1", name: "Pay for a ticket", description: null, optimal_actions: null, optimal_time_seconds: null, is_practice: false, task_questions: [] },
      },
    ],
  };
};

let client: QueryClient;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const finishLastTask = async () => {
  render(<QueryClientProvider client={client}><Page /></QueryClientProvider>);
  await pass(50);
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  await pass(50);
};
const waiting = () => screen.queryByText("Waiting for the participant to complete the questionnaires...") !== null;
const navigate = vi.fn();
const toSession = { to: "/sessions/$sessionId", params: { sessionId: "s1" } };

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  navigate.mockClear();
  world.navigate = navigate;
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
});

describe("the cockpit after the last task", () => {
  it("waits for an own questionnaire, and leaves once it is answered", async () => {
    give([confidence]);
    await finishLastTask();
    expect(waiting()).toBe(true);
    await pass(6_000);
    expect(navigate).not.toHaveBeenCalled();
    world.session.instrument_answers = answersTo(confidence, [5, 1, 4, 2]);
    await pass(3_100);
    expect(navigate).toHaveBeenCalledWith(toSession);
  });

  it("does not wait for a new version when the session answered the earlier one", async () => {
    give([confidence, earlierConfidence], answersTo(earlierConfidence, [4, 2, 4, 3]));
    await finishLastTask();
    expect(waiting()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(toSession);
  });

  it("waits for a questionnaire added during the session, and Skip waiting leaves", async () => {
    give(undefined, [], ["sus"]);
    await finishLastTask();
    expect(waiting()).toBe(true);
    // Written while the participant, who is never asked it, answers SUS.
    (world.session.templates as Record<string, unknown>).custom_instruments = [confidence];
    world.session.sus_answers = Array.from({ length: 10 }, (_, i) => ({ question_number: i + 1, score: 4 }));
    await pass(10_000);
    expect(waiting()).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Skip waiting" }));
    expect(navigate).toHaveBeenCalledWith(toSession);
  });

  it("does not wait in a study without questionnaires", async () => {
    give(undefined);
    await finishLastTask();
    expect(waiting()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(toSession);
  });
});
