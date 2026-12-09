import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import Header from "./Header";
import { authState } from "../../../test/auth-mock";
import { useAuth } from "../../../auth/AuthContext";

vi.mock("../../../auth/AuthContext", () => ({ useAuth: vi.fn() }));

describe("Header component", () => {
  it("renders the current page name and the signed-in email", () => {
    vi.mocked(useAuth).mockReturnValue(authState());
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Header />
      </MemoryRouter>,
    );

    expect(screen.getByText("Daily dashboard")).toBeInTheDocument();
    expect(screen.getByText("user@example.com")).toBeInTheDocument();
  });

  it("signs out through the auth context", async () => {
    const state = authState();
    vi.mocked(useAuth).mockReturnValue(state);
    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole("button", { name: /sign out/i }));
    expect(state.logout).toHaveBeenCalledOnce();
  });

  it("has no features outside the BA (notifications, language switch)", () => {
    vi.mocked(useAuth).mockReturnValue(authState());
    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("button", { name: "Notifications" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Select language" })).toBeNull();
  });
});
