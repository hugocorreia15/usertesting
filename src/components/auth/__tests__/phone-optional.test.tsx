import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComponentType } from "react";

const h = vi.hoisted(() => ({
  signUp: vi.fn(async () => {}),
  updateProfile: vi.fn(async () => {}),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useSearch: () => ({ mode: "signup" }) }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  redirect: vi.fn(),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ ...h, user: { user_metadata: { full_name: "Ana Silva" } } }),
}));

import { Route as Login } from "@/routes/login";
import { Route as CompleteProfile } from "@/routes/complete-profile";

const page = (route: unknown) => (route as { options: { component: ComponentType } }).options.component;
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

afterEach(cleanup);

describe("an account without a phone number", () => {
  it("can be created with an email", async () => {
    const Page = page(Login);
    render(<Page />);
    type("First Name", "Ana");
    type("Last Name", "Silva");
    type("Email", "ana@example.org");
    type("Password", "secret-1");
    type("Confirm Password", "secret-1");
    fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
    await waitFor(() =>
      expect(h.signUp).toHaveBeenCalledWith("ana@example.org", "secret-1", {
        first_name: "Ana",
        last_name: "Silva",
        phone: "",
      }),
    );
  });

  it("can be completed after Google or GitHub", async () => {
    const Page = page(CompleteProfile);
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(h.updateProfile).toHaveBeenCalledWith(
        expect.objectContaining({ first_name: "Ana", last_name: "Silva", phone: "" }),
      ),
    );
  });
});
