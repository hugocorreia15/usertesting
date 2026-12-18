import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TestSessionWithRelations } from "@/types";
import { TemplateSessionsTab } from "../template-sessions-tab";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));

const result = (id: string, completion_status: string | null) => ({
  id,
  completion_status,
  time_seconds: 12,
  action_count: 2,
  error_count: 0,
  hesitation_count: 0,
  seq_rating: 6,
  template_tasks: { is_practice: false, optimal_time_seconds: 10 },
  error_logs: [],
  hesitation_logs: [],
  task_question_answers: [],
});

const session = {
  id: "s1",
  status: "in_progress",
  evaluator_name: "Evaluator",
  created_at: "2026-09-08T09:00:00Z",
  participants: { name: "Participant" },
  task_results: [
    result("r1", "success"),
    result("r2", "success"),
    result("r3", "partial"),
    result("r4", null),
  ],
  sus_answers: [],
} as unknown as TestSessionWithRelations;

describe("the sessions of a template", () => {
  // The drawing is too small to hold the names: they were cut at its edge.
  it("writes each outcome and its count as text beside the drawing", () => {
    render(<TemplateSessionsTab sessions={[session]} />);
    const key = screen.getByRole("list", { name: "Completion" });
    expect([...key.children].map((li) => li.textContent)).toEqual(["Success 2", "Partial 1", "Pending 1"]);
  });
});
