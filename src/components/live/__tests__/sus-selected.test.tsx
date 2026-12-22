import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";

/**
 * A chosen score is the filled button, and says so to a screen reader. A ring
 * would look like keyboard focus, which has the same colour and shape.
 */
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useParams: () => ({ sessionId: "s1" }) }),
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/hooks/use-participant-sessions", () => ({
  useParticipantSession: () => ({
    data: { id: "s1", status: "completed", sus_answers: [{ question_number: 1, score: 4 }] },
    isLoading: false,
  }),
}));
vi.mock("@/hooks/use-sessions", () => ({
  useUpdateInterviewAnswer: () => ({}),
  useUpsertSusAnswer: () => ({ mutateAsync: async () => {} }),
}));

import { SusQuestionnaire } from "../sus-questionnaire";
import { Route } from "@/routes/my-sessions/$sessionId/index";

const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;

afterEach(cleanup);

/** Classes that draw a ring without waiting for the keyboard. */
const standingRing = (el: Element) => el.className.split(" ").filter((c) => c.startsWith("ring-"));

describe("A chosen SUS score", () => {
  it("has no ring of its own in the questionnaire", () => {
    render(<SusQuestionnaire onSubmit={() => {}} />);
    const chosen = screen.getAllByRole("button", { name: /^Rating 4 / })[0];
    fireEvent.click(chosen);

    expect(chosen.getAttribute("aria-pressed")).toBe("true");
    expect(chosen.dataset.variant).toBe("default");
    expect(standingRing(chosen)).toEqual([]);
  });

  it("has none on the participant's own session page either", () => {
    render(<Page />);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "SUS" }));
    const chosen = screen.getAllByRole("button", { name: "4" })[0];

    expect(chosen.getAttribute("aria-pressed")).toBe("true");
    expect(chosen.dataset.variant).toBe("default");
    expect(standingRing(chosen)).toEqual([]);
  });
});
