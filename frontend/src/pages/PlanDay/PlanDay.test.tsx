import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import PlanDay from "./PlanDay";
import { planApi } from "../../api/plan.api";
import { nutritionApi } from "../../api/nutrition.api";
import type { FoodEntry } from "../../api/types";
import { ApiError } from "../../api/errors";
import { DINNER_KEY, PLAN_ID, mealItem, plan, workoutItem } from "../../test/fixtures";

vi.mock("../../api/plan.api", () => ({
  planApi: { getPlanByDate: vi.fn(), recordStatus: vi.fn() },
}));
vi.mock("../../api/nutrition.api", () => ({
  nutritionApi: { getFoodEntries: vi.fn().mockResolvedValue([]) },
}));

function entry(kcal: number, planItemKey: string | null = DINNER_KEY): FoodEntry {
  return {
    entryId: crypto.randomUUID(),
    date: "2026-12-09",
    mealSlot: "DINNER",
    inputSource: "MANUAL",
    foodId: null,
    savedMealId: null,
    planItemKey,
    foodName: "Logged food",
    portionG: 100,
    kcal,
    proteinG: 0,
    fatG: 0,
    carbsG: 0,
    createdAt: "2026-12-09T19:00:00Z",
    updatedAt: "2026-12-09T19:00:00Z",
  };
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/plan?date=2026-12-09"]}>
      <PlanDay />
    </MemoryRouter>,
  );
}

describe("PlanDay (US-09, US-10, US-13, US-14, US-15)", () => {
  it("offers to create a plan when the day has none", async () => {
    vi.mocked(planApi.getPlanByDate).mockRejectedValue(new ApiError(404, "PLAN_NOT_FOUND", "No plan"));
    renderPage();

    expect(await screen.findByRole("link", { name: "Create a plan" })).toHaveAttribute(
      "href",
      "/plan/create?date=2026-12-09",
    );
  });

  it("shows the active version and actions only for PLANNED items", async () => {
    vi.mocked(planApi.getPlanByDate).mockResolvedValue(
      plan({
        activeVersion: 2,
        changeReason: "MEAL_REPLACEMENT",
        items: [workoutItem({ status: "COMPLETED" }), mealItem()],
      }),
    );
    renderPage();

    expect(await screen.findByText(/version 2 · meal replaced/i)).toBeInTheDocument();
    const replaceLinks = screen.getAllByRole("link", { name: /replace/i });
    expect(replaceLinks).toHaveLength(1);
    expect(replaceLinks[0]).toHaveAttribute("href", `/plan/${PLAN_ID}/items/${DINNER_KEY}/replace`);
  });

  it("records a skipped meal and reloads the plan with the recovery entry point", async () => {
    const user = userEvent.setup();
    vi.mocked(planApi.getPlanByDate)
      .mockResolvedValueOnce(plan())
      .mockResolvedValueOnce(
        plan({ recoveryRequired: true, items: [workoutItem(), mealItem({ status: "SKIPPED" })] }),
      );
    vi.mocked(planApi.recordStatus).mockResolvedValue({
      planId: PLAN_ID,
      item: mealItem({ status: "SKIPPED" }),
      recoveryRequired: true,
      newDeviations: [],
    });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Skipped" }));

    expect(planApi.recordStatus).toHaveBeenCalledWith(PLAN_ID, DINNER_KEY, { status: "SKIPPED" });
    expect(await screen.findByRole("link", { name: "Review recovery" })).toHaveAttribute(
      "href",
      `/recovery/${PLAN_ID}`,
    );
  });
  it("Q14: a meal confirmed without diary entries shows 'nutrition not recorded' and a log link", async () => {
    vi.mocked(nutritionApi.getFoodEntries).mockResolvedValue([entry(300, null)]);
    vi.mocked(planApi.getPlanByDate).mockResolvedValue(plan({ items: [mealItem({ status: "COMPLETED" })] }));
    renderPage();

    expect(await screen.findByText("Nutrition not recorded")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log what I ate" })).toHaveAttribute(
      "href",
      `/nutrition?date=2026-12-09&itemKey=${DINNER_KEY}`,
    );
  });

  it("Q14: a confirmed meal with linked entries shows the recorded kcal, including a real 0 kcal", async () => {
    vi.mocked(nutritionApi.getFoodEntries).mockResolvedValue([entry(0), entry(0)]);
    vi.mocked(planApi.getPlanByDate).mockResolvedValue(plan({ items: [mealItem({ status: "COMPLETED" })] }));
    renderPage();

    expect(await screen.findByText("Logged: 0 kcal")).toBeInTheDocument();
    expect(screen.queryByText("Nutrition not recorded")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log more" })).toBeInTheDocument();
  });

  it("Q14: confirming a meal without entries explains that nutrition was not logged", async () => {
    const user = userEvent.setup();
    vi.mocked(nutritionApi.getFoodEntries).mockResolvedValue([]);
    vi.mocked(planApi.getPlanByDate)
      .mockResolvedValueOnce(plan({ items: [mealItem()] }))
      .mockResolvedValueOnce(plan({ items: [mealItem({ status: "COMPLETED" })] }));
    vi.mocked(planApi.recordStatus).mockResolvedValue({
      planId: PLAN_ID,
      item: mealItem({ status: "COMPLETED" }),
      recoveryRequired: false,
      newDeviations: [],
    });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Confirm eaten" }));

    expect(await screen.findByText(/Nutrition was not logged for this meal/)).toBeInTheDocument();
    expect(await screen.findByText("Nutrition not recorded")).toBeInTheDocument();
  });
});
