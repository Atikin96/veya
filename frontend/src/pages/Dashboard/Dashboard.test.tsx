
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Dashboard from "./Dashboard";

describe("Dashboard component", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("renders the welcome screen for a new account", () => {
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("heading", { name: /welcome to veya/i }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", { name: "Make your first day count." }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("link", { name: /add first meal/i }),
    ).toHaveAttribute("href", "/nutrition");
  });
});
