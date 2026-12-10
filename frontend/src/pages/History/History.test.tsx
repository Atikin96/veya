import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import History from "./History";
import { planApi } from "../../api/plan.api";
import { nutritionApi } from "../../api/nutrition.api";
import { workoutsApi } from "../../api/workouts.api";
import type { DaySummary } from "../../api/types";
import { mealItem, plan, workoutItem } from "../../test/fixtures";

vi.mock("../../api/plan.api", () => ({ planApi: { getDaySummary: vi.fn() } }));
vi.mock("../../api/nutrition.api", () => ({ nutritionApi: { getFoodEntries: vi.fn() } }));
vi.mock("../../api/workouts.api", () => ({ workoutsApi: { getActivityEntries: vi.fn() } }));

const DAY = "2026-12-01";

const summary: DaySummary = {
  date: DAY,
  plan: plan({
    date: DAY,
    items: [mealItem({ status: "COMPLETED" }), workoutItem({ status: "SKIPPED" })],
  }),
  nutrition: {
    plannedKcal: 580,
    consumedKcal: 830,
    consumedProteinG: 40,
    consumedFatG: 30,
    consumedCarbsG: 90,
    targetKcal: 2000,
    remainingKcal: 1170,
  },
  activity: { plannedWorkoutMin: 30, completedWorkoutMin: 0 },
  openItems: 0,
};

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <History />
    </MemoryRouter>,
  );
}

describe("History: selected-day review (US-20)", () => {
  beforeEach(() => {
    vi.mocked(planApi.getDaySummary).mockResolvedValue(summary);
    vi.mocked(nutritionApi.getFoodEntries).mockResolvedValue([
      {
        entryId: "e1",
        date: DAY,
        mealSlot: "DINNER",
        inputSource: "MANUAL",
        foodId: null,
        savedMealId: null,
        planItemKey: mealItem().itemKey,
        foodName: "Office pizza",
        portionG: 300,
        kcal: 830,
        proteinG: 40,
        fatG: 30,
        carbsG: 90,
        createdAt: "2026-12-01T19:10:00Z",
        updatedAt: "2026-12-01T19:10:00Z",
      },
    ]);
    vi.mocked(workoutsApi.getActivityEntries).mockResolvedValue([
      {
        entryId: "a1",
        date: DAY,
        exerciseId: 2,
        exerciseName: "Brisk walking",
        planItemKey: workoutItem().itemKey,
        status: "SKIPPED",
        durationMin: null,
        createdAt: "2026-12-01T18:30:00Z",
      },
    ]);
  });

  it("shows the planned items with statuses next to the logged records of the selected date", async () => {
    renderAt(`/history?date=${DAY}`);

    expect(await screen.findByText(/Office pizza/)).toBeInTheDocument();
    expect(planApi.getDaySummary).toHaveBeenCalledWith(DAY);
    expect(nutritionApi.getFoodEntries).toHaveBeenCalledWith(DAY);
    expect(workoutsApi.getActivityEntries).toHaveBeenCalledWith(DAY);
    expect(screen.getByText("Dinner · Pork with potatoes")).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("Brisk walking · Skipped")).toBeInTheDocument();
    expect(screen.getByText("830")).toBeInTheDocument();
    expect(screen.getByText("v1")).toBeInTheDocument();
  });

  it("moves to the previous day", async () => {
    const user = userEvent.setup();
    renderAt(`/history?date=${DAY}`);

    await user.click(await screen.findByRole("button", { name: "Previous day" }));

    expect(planApi.getDaySummary).toHaveBeenLastCalledWith("2026-11-30");
  });

  it("has no out-of-scope features (weight history, CSV export)", async () => {
    renderAt(`/history?date=${DAY}`);

    await screen.findByText(/Office pizza/);
    expect(screen.queryByText(/weight/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /export/i })).not.toBeInTheDocument();
  });
});
