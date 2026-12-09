import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import PlanCreate from "./PlanCreate";
import { planApi } from "../../api/plan.api";
import { nutritionApi } from "../../api/nutrition.api";
import { workoutsApi } from "../../api/workouts.api";
import { ApiError } from "../../api/errors";
import { useAuth } from "../../auth/AuthContext";
import { authState } from "../../test/auth-mock";
import { plan } from "../../test/fixtures";
import type { MealCandidate } from "../../api/types";

vi.mock("../../auth/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../../api/plan.api", () => ({
  planApi: { suggestMealPlan: vi.fn(), createPlan: vi.fn() },
}));
vi.mock("../../api/nutrition.api", () => ({ nutritionApi: { listMeals: vi.fn() } }));
vi.mock("../../api/workouts.api", () => ({ workoutsApi: { getExercises: vi.fn() } }));

const meal = (mealId: number, name: string, kcal: number): MealCandidate => ({
  mealId,
  name,
  mealSlot: null,
  prepTimeMin: 15,
  kcal,
  proteinG: 30,
  fatG: 10,
  carbsG: 50,
  ingredientCodes: [],
});

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/plan/create?date=2026-12-09"]}>
      <Routes>
        <Route path="/plan/create" element={<PlanCreate />} />
        <Route path="/plan" element={<p>Plan page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("PlanCreate (US-09, US-12)", () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authState());
    vi.mocked(nutritionApi.listMeals).mockResolvedValue([
      meal(1, "Oatmeal", 400),
      meal(2, "Chicken rice bowl", 630),
      meal(3, "Salmon with potatoes", 560),
    ]);
    vi.mocked(workoutsApi.getExercises).mockResolvedValue([
      { exerciseId: 2, name: "Brisk walking", metValue: 4.3, requiredEquipment: [] },
    ]);
    vi.mocked(planApi.suggestMealPlan).mockResolvedValue({
      date: "2026-12-09",
      items: [
        { itemType: "MEAL", mealSlot: "BREAKFAST", mealId: 1, mealName: "Oatmeal", kcal: 400, proteinG: 30, fatG: 10, carbsG: 50 },
        { itemType: "MEAL", mealSlot: "LUNCH", mealId: 2, mealName: "Chicken rice bowl", kcal: 630, proteinG: 30, fatG: 10, carbsG: 50 },
        { itemType: "MEAL", mealSlot: "DINNER", mealId: 3, mealName: "Salmon with potatoes", kcal: 560, proteinG: 30, fatG: 10, carbsG: 50 },
      ],
      totals: { kcal: 1590, proteinG: 90, fatG: 30, carbsG: 150 },
      target: { kcal: 2000, proteinG: 100, fatG: 70, carbsG: 250 },
    });
  });

  it("shows the server suggestion with totals and the target", async () => {
    renderPage();

    expect(await screen.findByRole("heading", { name: "Oatmeal" })).toBeInTheDocument();
    expect(screen.getByText("1,590")).toBeInTheDocument();
    expect(screen.getByText(/of 2,000 target/)).toBeInTheDocument();
  });

  it("saves the chosen meals and a workout with real catalogue ids", async () => {
    const user = userEvent.setup();
    vi.mocked(planApi.createPlan).mockResolvedValue(plan());
    renderPage();
    await screen.findByRole("heading", { name: "Oatmeal" });

    await user.selectOptions(screen.getByLabelText("Choose a meal for dinner"), "1");
    await user.click(screen.getByRole("button", { name: /add workout/i }));
    await user.selectOptions(screen.getByLabelText("Exercise"), "2");
    await user.click(screen.getByRole("button", { name: "Save my plan" }));

    expect(planApi.createPlan).toHaveBeenCalledWith({
      date: "2026-12-09",
      items: [
        { itemType: "MEAL", mealSlot: "BREAKFAST", mealId: 1 },
        { itemType: "MEAL", mealSlot: "LUNCH", mealId: 2 },
        { itemType: "MEAL", mealSlot: "DINNER", mealId: 1 },
        { itemType: "WORKOUT", exerciseId: 2, durationMin: 30 },
      ],
    });
    expect(await screen.findByText("Plan page")).toBeInTheDocument();
  });

  it("links to the existing plan on 409 PLAN_ALREADY_EXISTS", async () => {
    const user = userEvent.setup();
    vi.mocked(planApi.createPlan).mockRejectedValue(
      new ApiError(409, "PLAN_ALREADY_EXISTS", "A plan for this date already exists."),
    );
    renderPage();
    await screen.findByRole("heading", { name: "Oatmeal" });

    await user.click(screen.getByRole("button", { name: "Save my plan" }));

    expect(await screen.findByRole("link", { name: /open the existing plan/i })).toHaveAttribute(
      "href",
      "/plan?date=2026-12-09",
    );
  });

  it("shows blocking constraints when no meal plan is feasible and keeps manual choice", async () => {
    vi.mocked(planApi.suggestMealPlan).mockRejectedValue(
      new ApiError(422, "NO_FEASIBLE_MEAL_PLAN", "No feasible meal plan", [], [
        { type: "TIME", message: "Only 5 minutes are available." },
      ]),
    );
    renderPage();

    expect(await screen.findByText(/only 5 minutes are available/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Choose a meal for dinner")).toHaveValue("");
  });

  it("requires a meal in every selected slot", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("heading", { name: "Oatmeal" });

    await user.selectOptions(screen.getByLabelText("Choose a meal for lunch"), "");
    await user.click(screen.getByRole("button", { name: "Save my plan" }));

    expect(screen.getByRole("alert")).toHaveTextContent(/choose a meal for lunch/i);
    expect(planApi.createPlan).not.toHaveBeenCalled();
  });
});
