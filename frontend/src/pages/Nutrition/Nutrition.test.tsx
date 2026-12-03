
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import Nutrition from "./Nutrition";

describe("Nutrition component", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("renders the nutrition heading", () => {
    render(
      <MemoryRouter>
        <Nutrition />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("heading", { name: "Nutrition" }),
    ).toBeInTheDocument();
  });

  it("shows an empty diary for a new account", () => {
    render(
      <MemoryRouter>
        <Nutrition />
      </MemoryRouter>,
    );

    expect(
      screen.getByText("Your food diary is empty"),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("heading", { name: "Breakfast" }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole("heading", { name: "Dinner" }),
    ).not.toBeInTheDocument();
  });

  it("switches to manual entry", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <Nutrition />
      </MemoryRouter>,
    );

    await user.click(
      screen.getByRole("button", { name: "Manual entry" }),
    );

    expect(
      screen.getByPlaceholderText("kcal"),
    ).toBeInTheDocument();
  });
});
