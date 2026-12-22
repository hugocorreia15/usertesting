import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  navigate: vi.fn(),
  pending: false,
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/hooks/use-templates", () => ({
  useCreateTemplate: () => ({ mutateAsync: h.mutateAsync, isPending: h.pending }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
  useNavigate: () => h.navigate,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: h.success, error: h.error }) }));

import { CopyExampleButton } from "../copy-example-button";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.pending = false;
});

describe("CopyExampleButton", () => {
  it("copies the example as the user's own template", () => {
    h.mutateAsync.mockReturnValue(new Promise(() => {}));
    render(<CopyExampleButton />);
    fireEvent.click(screen.getByRole("button", { name: "Copy the example" }));
    expect(h.mutateAsync.mock.calls[0][0]).toMatchObject({ name: "Example: a recipe app", is_public: false });
  });

  it("cannot be pressed again while the copy is being made", () => {
    h.pending = true;
    render(<CopyExampleButton />);
    expect(screen.getByRole("button", { name: "Copy the example" })).toHaveProperty("disabled", true);
  });

  it("opens the copy's Edit tab and says it is the user's", async () => {
    h.mutateAsync.mockResolvedValue({ id: "t9" });
    render(<CopyExampleButton />);
    fireEvent.click(screen.getByRole("button", { name: "Copy the example" }));
    await waitFor(() => expect(h.navigate).toHaveBeenCalledTimes(1));
    expect(h.navigate).toHaveBeenCalledWith({
      to: "/templates/$templateId",
      params: { templateId: "t9" },
      search: { tab: "edit" },
    });
    expect(h.success).toHaveBeenCalledWith("Example copied. It is yours to change.");
    expect(h.error).not.toHaveBeenCalled();
  });

  it("says when the copy failed, and stays where it is", async () => {
    h.mutateAsync.mockRejectedValue(new Error("offline"));
    render(<CopyExampleButton />);
    fireEvent.click(screen.getByRole("button", { name: "Copy the example" }));
    await waitFor(() =>
      expect(h.error).toHaveBeenCalledWith("The example could not be copied. Check the connection and try again."),
    );
    expect(h.navigate).not.toHaveBeenCalled();
    expect(h.success).not.toHaveBeenCalled();
  });
});
