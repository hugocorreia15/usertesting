import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";

/** After "Create Participant": the participant's page, or back to New session. */
const h = vi.hoisted(() => ({
  search: {} as { next?: "session"; templateId?: string },
  navigate: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useSearch: () => h.search }),
  useNavigate: () => h.navigate,
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/participants/participant-form", () => ({
  ParticipantForm: ({ onSubmit }: { onSubmit: (d: object) => void }) => (
    <button type="button" onClick={() => onSubmit({ name: "Sam Invented" })}>
      Create
    </button>
  ),
}));
vi.mock("@/hooks/use-participants", () => ({
  useCreateParticipant: () => ({ mutateAsync: async () => ({ id: "p9" }) }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { Route } from "@/routes/participants/new";

const options = (Route as unknown as {
  options: { component: ComponentType; validateSearch: (s: Record<string, unknown>) => object };
}).options;
const NewParticipant = options.component;

const create = async () => {
  render(<NewParticipant />);
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  await waitFor(() => expect(h.navigate).toHaveBeenCalledTimes(1));
};

beforeEach(() => {
  h.search = {};
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("New participant", () => {
  it("goes back to New session with the template and the new participant", async () => {
    h.search = { next: "session", templateId: "t1" };
    await create();
    expect(h.navigate).toHaveBeenCalledWith({
      to: "/sessions/new",
      search: { templateId: "t1", participantId: "p9" },
    });
  });

  it("opens the participant's page otherwise", async () => {
    await create();
    expect(h.navigate).toHaveBeenCalledWith({
      to: "/participants/$participantId",
      params: { participantId: "p9" },
    });
  });

  it("takes no other value for next", () => {
    expect(options.validateSearch({ next: "elsewhere" })).toEqual({ next: undefined, templateId: undefined });
    expect(options.validateSearch({ next: "session", templateId: "t1" })).toEqual({ next: "session", templateId: "t1" });
  });
});
