import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Dashboard from "./Dashboard";
import { useAuth } from "../../auth/AuthContext";
import { planApi } from "../../api/plan.api";
import { ApiError } from "../../api/errors";
import type { DaySummary } from "../../api/types";
import { authState } from "../../test/auth-mock";
import { PLAN_ID, plan } from "../../test/fixtures";
import { todayIso } from "../../utils/date";

vi.mock("../../auth/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../../api/plan.api", () => ({ planApi: { getDaySummary: vi.fn() } }));

const DAY = "2026-12-09";

function summary(overrides: Partial<DaySummary> = {}): DaySummary {
  return {
    date: DAY,
    plan: plan({ activeVersion: 2, changeReason: "RECOVERY_EDITED" }),
    nutrition: {
      plannedKcal: 1850,
      consumedKcal: 1240,
      consumedProteinG: 70,
      consumedFatG: 40,
      consumedCarbsG: 150,
      targetKcal: 2000,
      remainingKcal: 760,
    },
    activity: { plannedWorkoutMin: 30, completedWorkoutMin: 15 },
    openItems: 2,
    ...overrides,
  };
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Dashboard (US-20)", () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authState());
  });

  it("shows planned and actual nutrition, remaining totals, activity and the active plan version", async () => {
    vi.mocked(planApi.getDaySummary).mockResolvedValue(summary());
    renderAt(`/?date=${DAY}`);

    expect(await screen.findByText("1,240")).toBeInTheDocument();
    expect(planApi.getDaySummary).toHaveBeenCalledWith(DAY);
    expect(screen.getByText("760")).toBeInTheDocument();
    expect(screen.getByText("of 2,000 kcal goal")).toBeInTheDocument();
    expect(screen.getByText("1,850 kcal")).toBeInTheDocument();
    expect(screen.getByText("15 of 30 planned minutes done")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Plan version 2" })).toBeInTheDocument();
    expect(screen.getByText(/recovery proposal accepted with your edits/)).toBeInTheDocument();
    expect(screen.getAllByText("Pork with potatoes").length).toBeGreaterThan(0);
    expect(screen.getByText("Brisk walking")).toBeInTheDocument();
    expect(screen.getByText("2 items still open")).toBeInTheDocument();
  });

  it("links to the recovery review only when the server requires recovery", async () => {
    vi.mocked(planApi.getDaySummary).mockResolvedValue(
      summary({ plan: plan({ recoveryRequired: true }) }),
    );
    renderAt(`/?date=${DAY}`);

    expect(await screen.findByRole("link", { name: /review the rest of the day/i })).toHaveAttribute(
      "href",
      `/recovery/${PLAN_ID}`,
    );
  });

  it("selecting another day of the week loads that day's summary", async () => {
    const user = userEvent.setup();
    vi.mocked(planApi.getDaySummary).mockResolvedValue(summary());
    renderAt(`/?date=${DAY}`);

    await screen.findByText("1,240");
    await user.click(screen.getByRole("button", { name: "Thu 10" }));

    await waitFor(() => expect(planApi.getDaySummary).toHaveBeenLastCalledWith("2026-12-10"));
  });

  it("a day chosen while the summary is still loading is not lost, and a late answer for the old day is ignored", async () => {
    // regression (P1 limitation): the date strip was re-created when loading finished, so such clicks were lost
    const user = userEvent.setup();
    let resolveFirst: (s: DaySummary) => void = () => {};
    vi.mocked(planApi.getDaySummary)
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
      .mockResolvedValueOnce(
        summary({ date: "2026-12-10", nutrition: { ...summary().nutrition, consumedKcal: 905 } }),
      );
    renderAt(`/?date=${DAY}`);

    expect(screen.getByText("Loading your day...")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Thu 10" }));
    expect(await screen.findByText("905")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thu 10" })).toHaveAttribute("aria-pressed", "true");

    resolveFirst(summary()); // the answer for 9 December arrives too late
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("1,240")).toBeNull();
    expect(screen.getByText("905")).toBeInTheDocument();
  });

  it("offers to create a plan for a day without one and asks for a goal when none is set", async () => {
    vi.mocked(planApi.getDaySummary).mockResolvedValue(
      summary({
        plan: null,
        nutrition: { ...summary().nutrition, plannedKcal: 0, targetKcal: null, remainingKcal: null },
        activity: { plannedWorkoutMin: 0, completedWorkoutMin: 0 },
        openItems: 0,
      }),
    );
    renderAt(`/?date=${DAY}`);

    expect(await screen.findByRole("link", { name: "Create a plan" })).toHaveAttribute(
      "href",
      `/plan/create?date=${DAY}`,
    );
    expect(screen.getByRole("link", { name: /set your energy goal/i })).toBeInTheDocument();
  });

  it("renders the welcome screen for an empty today", async () => {
    vi.mocked(planApi.getDaySummary).mockResolvedValue(
      summary({
        date: todayIso(),
        plan: null,
        nutrition: { ...summary().nutrition, plannedKcal: 0, consumedKcal: 0 },
        activity: { plannedWorkoutMin: 0, completedWorkoutMin: 0 },
        openItems: 0,
      }),
    );
    renderAt("/");

    expect(await screen.findByRole("heading", { name: /welcome to veya/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open nutrition diary/i })).toHaveAttribute("href", "/nutrition");
    expect(screen.getByRole("link", { name: /create your daily plan/i })).toHaveAttribute(
      "href",
      `/plan/create?date=${todayIso()}`,
    );
  });

  it("shows the server error", async () => {
    vi.mocked(planApi.getDaySummary).mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "The VEYA server cannot be reached."),
    );
    renderAt(`/?date=${DAY}`);

    expect(await screen.findByRole("alert")).toHaveTextContent("The VEYA server cannot be reached.");
  });
});