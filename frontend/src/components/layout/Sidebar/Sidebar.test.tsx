import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import Sidebar from "./Sidebar";
import { authState } from "../../../test/auth-mock";
import { useAuth } from "../../../auth/AuthContext";

vi.mock("../../../auth/AuthContext", () => ({ useAuth: vi.fn() }));

describe("Sidebar component", () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authState());
  });

  it("shows the signed-in account instead of a hard-coded profile", () => {
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(screen.getByText("user@example.com")).toBeInTheDocument();
    expect(screen.queryByText("Anna K.")).toBeNull();
  });

  it("links the account card to the tab with export, consents and deletion", () => {
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    );

    // regression: "?tab=account" is not a Settings tab and fell back to the profile tab
    expect(screen.getByRole("link", { name: /my account/i })).toHaveAttribute(
      "href",
      "/settings?tab=privacy",
    );
  });

  it("renders all navigation links", () => {
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("link", { name: "Daily dashboard" }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("link", { name: "Nutrition" }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("link", { name: "Workouts" }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("link", { name: "Day review" }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("link", { name: "Settings" }),
    ).toBeInTheDocument();
  });

  it("has correct path for Nutrition link", () => {
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("link", { name: "Nutrition" }),
    ).toHaveAttribute("href", "/nutrition");
  });

  it("opens and closes the mobile menu", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("button", { name: "Open menu" }),
    ).toHaveAttribute("aria-expanded", "false");

    await user.click(
      screen.getByRole("button", { name: "Open menu" }),
    );

    expect(
      screen.getByRole("button", { name: "Close menu" }),
    ).toHaveAttribute("aria-expanded", "true");

    await user.click(
      screen.getByRole("button", { name: "Close menu" }),
    );

    expect(
      screen.getByRole("button", { name: "Open menu" }),
    ).toHaveAttribute("aria-expanded", "false");
  });
});
