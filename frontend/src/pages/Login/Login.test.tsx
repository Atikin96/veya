import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Login from "./Login";
import { ApiError } from "../../api/errors";
import { useAuth } from "../../auth/AuthContext";
import { authState } from "../../test/auth-mock";

vi.mock("../../auth/AuthContext", () => ({ useAuth: vi.fn() }));

function renderPage(from?: string) {
  render(
    <MemoryRouter initialEntries={[{ pathname: "/login", state: from ? { from } : null }]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<p>Dashboard page</p>} />
        <Route path="/nutrition" element={<p>Nutrition page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Login (US-01)", () => {
  let state: ReturnType<typeof authState>;

  beforeEach(() => {
    state = authState({ status: "anonymous", account: null });
    vi.mocked(useAuth).mockReturnValue(state);
  });

  it("renders the login form", () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create an account/i })).toHaveAttribute("href", "/register");
  });

  it("shows errors when submitting an empty form", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(screen.getByText("Please enter your email.")).toBeInTheDocument();
    expect(screen.getByText("Please enter your password.")).toBeInTheDocument();
    expect(state.login).not.toHaveBeenCalled();
  });

  it("shows an error for an invalid email", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText("Email"), "invalid-email");
    await user.type(screen.getByLabelText("Password"), "secret123");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(screen.getByText("Please enter a valid email address.")).toBeInTheDocument();
  });

  it("shows one generic message for wrong credentials", async () => {
    const user = userEvent.setup();
    state.login.mockRejectedValue(new ApiError(401, "INVALID_CREDENTIALS", "Invalid credentials"));
    renderPage();

    await user.type(screen.getByLabelText("Email"), "user@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong-pass1");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect email or password.");
  });

  it("signs in and returns to the page the user wanted", async () => {
    const user = userEvent.setup();
    renderPage("/nutrition");

    await user.type(screen.getByLabelText("Email"), " user@example.com ");
    await user.type(screen.getByLabelText("Password"), "secret123");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(state.login).toHaveBeenCalledWith("user@example.com", "secret123");
    expect(await screen.findByText("Nutrition page")).toBeInTheDocument();
  });
});
