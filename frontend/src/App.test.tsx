import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PublicOnly } from "./App";
import { useAuth } from "./auth/AuthContext";
import { authState } from "./test/auth-mock";

vi.mock("./auth/AuthContext", () => ({ useAuth: vi.fn() }));

function renderLogin(state?: { from: string }) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/login", state }]}>
      <Routes>
        <Route
          path="/login"
          element={
            <PublicOnly>
              <p>login form</p>
            </PublicOnly>
          }
        />
        <Route path="/" element={<p>dashboard</p>} />
        <Route path="/history" element={<p>history</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("PublicOnly (US-01, US-30)", () => {
  it("sends a user who is already signed in to the requested page", () => {
    vi.mocked(useAuth).mockReturnValue(authState());
    renderLogin({ from: "/history" });
    expect(screen.getByText("history")).toBeInTheDocument();
  });

  it("sends a user who is already signed in to the dashboard when nothing was requested", () => {
    vi.mocked(useAuth).mockReturnValue(authState());
    renderLogin();
    expect(screen.getByText("dashboard")).toBeInTheDocument();
  });

  it("does not redirect when the sign-in completes on the page (the page navigates itself)", () => {
    // regression: the guard redirected to "/" and raced Login (requested page) and Registration (profile)
    vi.mocked(useAuth).mockReturnValue(authState({ status: "anonymous", account: null }));
    const { rerender } = renderLogin({ from: "/history" });
    expect(screen.getByText("login form")).toBeInTheDocument();

    vi.mocked(useAuth).mockReturnValue(authState());
    rerender(
      <MemoryRouter initialEntries={[{ pathname: "/login", state: { from: "/history" } }]}>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicOnly>
                <p>login form</p>
              </PublicOnly>
            }
          />
          <Route path="/" element={<p>dashboard</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("login form")).toBeInTheDocument();
    expect(screen.queryByText("dashboard")).toBeNull();
  });
});
