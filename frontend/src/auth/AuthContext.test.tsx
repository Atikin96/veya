import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./AuthContext";
import RequireAuth from "./RequireAuth";
import { authApi } from "../api/auth.api";
import { ApiError } from "../api/errors";
import { session } from "../api/session";
import { testAccount } from "../test/auth-mock";

vi.mock("../api/auth.api", () => ({
  authApi: { getMe: vi.fn(), login: vi.fn(), logout: vi.fn() },
}));

function renderApp() {
  render(
    <MemoryRouter initialEntries={["/nutrition"]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<p>Login page</p>} />
          <Route
            path="/nutrition"
            element={
              <RequireAuth>
                <p>Protected page</p>
              </RequireAuth>
            }
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe("AuthProvider and RequireAuth (US-01, US-30)", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("sends an anonymous visitor to the sign-in page without calling the API", () => {
    renderApp();

    expect(screen.getByText("Login page")).toBeInTheDocument();
    expect(authApi.getMe).not.toHaveBeenCalled();
  });

  it("restores a stored session through GET /me", async () => {
    session.save("valid-token", 3600);
    vi.mocked(authApi.getMe).mockResolvedValue(testAccount);

    renderApp();

    expect(await screen.findByText("Protected page")).toBeInTheDocument();
  });

  it("clears a rejected token and shows the sign-in page", async () => {
    session.save("revoked-token", 3600);
    vi.mocked(authApi.getMe).mockRejectedValue(new ApiError(401, "AUTHENTICATION_REQUIRED", "Unauthorized"));

    renderApp();

    expect(await screen.findByText("Login page")).toBeInTheDocument();
    expect(session.token()).toBeNull();
  });

  it("keeps the token and offers a retry when the server is unreachable", async () => {
    session.save("valid-token", 3600);
    vi.mocked(authApi.getMe).mockRejectedValue(new ApiError(0, "NETWORK_ERROR", "Server unreachable"));

    renderApp();

    expect(await screen.findByRole("alert")).toHaveTextContent("Server unreachable");
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
    expect(session.token()).toBe("valid-token");
  });

  it("signs out everywhere when the session is cleared (logout, 401, deleted account)", async () => {
    session.save("valid-token", 3600);
    vi.mocked(authApi.getMe).mockResolvedValue(testAccount);
    renderApp();
    await screen.findByText("Protected page");

    act(() => session.clear());

    expect(await screen.findByText("Login page")).toBeInTheDocument();
  });
});
