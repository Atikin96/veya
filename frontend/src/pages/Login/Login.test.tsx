
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Login from "./Login";
import { registerMockAccount } from "../../api/mock/mock-account.storage";

describe("Login component", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("renders the login form", () => {
    render(<Login onLogin={vi.fn()} onGoRegister={vi.fn()} />);

    expect(
      screen.getByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: /sign in/i }),
    ).toBeInTheDocument();
  });

  it("shows errors when submitting an empty form", async () => {
    const user = userEvent.setup();

    render(<Login onLogin={vi.fn()} onGoRegister={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(screen.getByText("Please enter your email.")).toBeInTheDocument();
    expect(
      screen.getByText("Please enter your password."),
    ).toBeInTheDocument();
  });

  it("shows an error for an invalid email", async () => {
    const user = userEvent.setup();

    render(<Login onLogin={vi.fn()} onGoRegister={vi.fn()} />);

    await user.type(screen.getByLabelText("Email"), "invalid-email");
    await user.type(screen.getByLabelText("Password"), "password123");

    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(
      screen.getByText("Please enter a valid email address."),
    ).toBeInTheDocument();
  });

  it("calls onLogin when valid account credentials are submitted", async () => {
    const user = userEvent.setup();
    const onLogin = vi.fn();

    await registerMockAccount({
      name: "Anna",
      email: "anna@example.com",
      password: "password123",
      healthConsent: false,
    });

    localStorage.removeItem("veya.current-account.v1");

    render(<Login onLogin={onLogin} onGoRegister={vi.fn()} />);

    await user.type(screen.getByLabelText("Email"), "anna@example.com");
    await user.type(screen.getByLabelText("Password"), "password123");

    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(onLogin).toHaveBeenCalledOnce();
  });
});
