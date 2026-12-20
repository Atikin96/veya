import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import Nutrition from "./Nutrition";
import { nutritionApi } from "../../api/nutrition.api";
import { planApi } from "../../api/plan.api";
import { ApiError } from "../../api/errors";
import { DINNER_KEY, PLAN_ID, mealItem, plan } from "../../test/fixtures";
import type { FoodEntry, NutritionSummary } from "../../api/types";

vi.mock("../../api/nutrition.api", () => ({
  nutritionApi: {
    getFoodEntries: vi.fn(),
    getNutritionSummary: vi.fn(),
    searchFoods: vi.fn(),
    createFoodEntry: vi.fn(),
    updateFoodEntry: vi.fn(),
    deleteFoodEntry: vi.fn(),
    getRecentFoods: vi.fn(),
    getSavedMeals: vi.fn(),
    createSavedMeal: vi.fn(),
    logSavedMeal: vi.fn(),
  },
}));
vi.mock("../../api/plan.api", () => ({ planApi: { getPlanByDate: vi.fn() } }));

const entry = (overrides: Partial<FoodEntry> = {}): FoodEntry => ({
  entryId: "e1",
  date: "2026-12-09",
  mealSlot: "DINNER",
  inputSource: "MANUAL",
  foodId: null,
  savedMealId: null,
  planItemKey: null,
  foodName: "Office pizza",
  portionG: 200,
  kcal: 500,
  proteinG: 20,
  fatG: 20,
  carbsG: 60,
  createdAt: "2026-12-09T12:00:00Z",
  updatedAt: "2026-12-09T12:00:00Z",
  ...overrides,
});

const summary = (consumedKcal: number, targetKcal: number | null): NutritionSummary => ({
  date: "2026-12-09",
  consumed: { kcal: consumedKcal, proteinG: 20, fatG: 20, carbsG: 60 },
  target: { kcal: targetKcal, proteinG: 100, fatG: 70, carbsG: 250 },
  remaining: { kcal: targetKcal === null ? null : targetKcal - consumedKcal, proteinG: 80, fatG: 50, carbsG: 190 },
  entryCount: 1,
});

function renderPage(url = "/nutrition?date=2026-12-09") {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Nutrition />
    </MemoryRouter>,
  );
}

describe("Nutrition (US-05 to US-08)", () => {
  beforeEach(() => {
    vi.mocked(nutritionApi.getFoodEntries).mockResolvedValue([]);
    vi.mocked(nutritionApi.getNutritionSummary).mockResolvedValue(summary(0, 2100));
    vi.mocked(nutritionApi.getRecentFoods).mockResolvedValue([]);
    vi.mocked(nutritionApi.getSavedMeals).mockResolvedValue([]);
    vi.mocked(planApi.getPlanByDate).mockRejectedValue(new ApiError(404, "PLAN_NOT_FOUND", "No plan"));
  });

  it("uses the target from the server, not a hard-coded value", async () => {
    vi.mocked(nutritionApi.getFoodEntries).mockResolvedValue([entry()]);
    vi.mocked(nutritionApi.getNutritionSummary).mockResolvedValue(summary(500, 2100));
    renderPage();

    expect(await screen.findByText("500 / 2,100 kcal")).toBeInTheDocument();
    expect(screen.getByText("1,600 kcal left to reach your target")).toBeInTheDocument();
    expect(screen.queryByText(/2,000/)).toBeNull();
  });

  it("asks for a target when the profile has none", async () => {
    vi.mocked(nutritionApi.getNutritionSummary).mockResolvedValue(summary(0, null));
    renderPage();

    expect(await screen.findByText(/set a daily energy target/i)).toBeInTheDocument();
  });

  it("shows a loading state for the diary until the server has answered, without a flash of the empty diary", async () => {
    let finish: (value: FoodEntry[]) => void = () => undefined;
    vi.mocked(nutritionApi.getFoodEntries).mockReturnValue(
      new Promise<FoodEntry[]>((resolve) => {
        finish = resolve;
      }),
    );
    renderPage();

    expect(screen.getByText(/loading your diary/i)).toBeInTheDocument();
    expect(screen.queryByText(/your food diary is empty/i)).not.toBeInTheDocument();

    finish([]);
    expect(await screen.findByText(/your food diary is empty/i)).toBeInTheDocument();
    expect(screen.queryByText(/loading your diary/i)).not.toBeInTheDocument();
  });

  it("shows a searching state while the catalogue search is pending", async () => {
    const user = userEvent.setup();
    let finish: (value: Awaited<ReturnType<typeof nutritionApi.searchFoods>>) => void = () => undefined;
    vi.mocked(nutritionApi.searchFoods).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderPage();
    await screen.findByText(/your food diary is empty/i);

    await user.type(screen.getByLabelText(/name or brand/i), "chicken");
    expect(await screen.findByText("Searching...")).toBeInTheDocument();

    finish({ providerStatus: "NOT_REQUESTED", items: [] });
    expect(await screen.findByText(/no matching foods found/i)).toBeInTheDocument();
    expect(screen.queryByText("Searching...")).not.toBeInTheDocument();
  });

  it("searches only from 2 characters and logs a catalogue food with scaled values", async () => {
    const user = userEvent.setup();
    vi.mocked(nutritionApi.searchFoods).mockResolvedValue({
      providerStatus: "OK",
      items: [
        {
          foodId: 4,
          name: "Chicken breast, cooked",
          source: "LOCAL",
          kcalPer100g: 165,
          proteinPer100g: 31,
          fatPer100g: 3.6,
          carbsPer100g: 0,
          attribution: null,
        },
      ],
    });
    vi.mocked(nutritionApi.createFoodEntry).mockResolvedValue({ entry: entry(), recoveryRequired: null });
    renderPage();
    await screen.findByText(/your food diary is empty/i);

    await user.type(screen.getByLabelText("Name or brand"), "c");
    expect(nutritionApi.searchFoods).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Name or brand"), "hi");
    await user.click(await screen.findByRole("button", { name: /chicken breast/i }));
    await user.clear(screen.getByLabelText("Amount (g)"));
    await user.type(screen.getByLabelText("Amount (g)"), "200");
    await user.selectOptions(screen.getByLabelText("Meal"), "LUNCH");
    await user.click(screen.getByRole("button", { name: "Add to diary" }));

    expect(nutritionApi.searchFoods).toHaveBeenCalledWith("chi", 10);
    expect(nutritionApi.createFoodEntry).toHaveBeenCalledWith({
      date: "2026-12-09",
      mealSlot: "LUNCH",
      inputSource: "CATALOG",
      foodId: 4,
      planItemKey: null,
      foodName: "Chicken breast, cooked",
      portionG: 200,
      kcal: 330,
      proteinG: 62,
      fatG: 7.2,
      carbsG: 0,
    });
  });

  const offProduct = {
    foodId: 901,
    name: "Muesli (Acme)",
    source: "PROVIDER" as const,
    kcalPer100g: 370,
    proteinPer100g: 10,
    fatPer100g: 6,
    carbsPer100g: 64,
    attribution: "Open Food Facts (openfoodfacts.org), ODbL",
  };

  it("US-05: typing searches the local catalogue only; packaged products are searched on request and cached", async () => {
    const user = userEvent.setup();
    vi.mocked(nutritionApi.searchFoods).mockImplementation(async (_q, _limit, external) =>
      external
        ? { providerStatus: "OK", items: [offProduct] }
        : { providerStatus: "NOT_REQUESTED", items: [] },
    );
    vi.mocked(nutritionApi.createFoodEntry).mockResolvedValue({ entry: entry(), recoveryRequired: null });
    renderPage();
    await screen.findByText(/your food diary is empty/i);

    await user.type(screen.getByLabelText("Name or brand"), "muesli");
    const offButton = await screen.findByRole("button", { name: /search packaged products/i });
    expect(nutritionApi.searchFoods).not.toHaveBeenCalledWith(expect.anything(), expect.anything(), true);

    await user.click(offButton);
    expect(nutritionApi.searchFoods).toHaveBeenCalledWith("muesli", 10, true);
    const product = await screen.findByRole("button", { name: /muesli \(acme\)/i });
    expect(product).toHaveTextContent("370 kcal · P 10 · F 6 · C 64 · Open Food Facts (openfoodfacts.org), ODbL");
    expect(screen.getByText(/includes packaged products from open food facts/i)).toBeInTheDocument();

    await user.click(product);
    await user.clear(screen.getByLabelText("Amount (g)"));
    await user.type(screen.getByLabelText("Amount (g)"), "50");
    await user.click(screen.getByRole("button", { name: "Add to diary" }));
    expect(nutritionApi.createFoodEntry).toHaveBeenCalledWith(
      expect.objectContaining({ inputSource: "CATALOG", foodId: 901, portionG: 50, kcal: 185 }),
    );

    // the same text again: answered from the session cache, no second provider request
    await user.clear(screen.getByLabelText("Name or brand"));
    await user.type(screen.getByLabelText("Name or brand"), "muesli");
    await user.click(await screen.findByRole("button", { name: /search packaged products/i }));
    expect(await screen.findByRole("button", { name: /muesli \(acme\)/i })).toBeInTheDocument();
    expect(
      vi.mocked(nutritionApi.searchFoods).mock.calls.filter(([, , external]) => external === true),
    ).toHaveLength(1);
  });

  it("offers manual entry when the food provider times out", async () => {
    const user = userEvent.setup();
    vi.mocked(nutritionApi.searchFoods).mockImplementation(async (_q, _limit, external) => {
      if (external) throw new ApiError(504, "PROVIDER_TIMEOUT", "Provider timed out");
      return { providerStatus: "NOT_REQUESTED", items: [] };
    });
    renderPage();
    await screen.findByText(/your food diary is empty/i);

    await user.type(screen.getByLabelText("Name or brand"), "quinoa");
    await user.click(await screen.findByRole("button", { name: /search packaged products/i }));

    expect(await screen.findByText(/you can enter the food manually/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Manual entry" })).toBeInTheDocument();
  });

  it("shows the unavailable state with local results, and no provider action when it is disabled", async () => {
    const user = userEvent.setup();
    vi.mocked(nutritionApi.searchFoods).mockImplementation(async (q, _limit, external) => {
      if (q === "rice") return { providerStatus: "DISABLED", items: [] };
      return external
        ? { providerStatus: "UNAVAILABLE", items: [] }
        : { providerStatus: "NOT_REQUESTED", items: [] };
    });
    renderPage();
    await screen.findByText(/your food diary is empty/i);

    await user.type(screen.getByLabelText("Name or brand"), "yogurt");
    await user.click(await screen.findByRole("button", { name: /search packaged products/i }));
    expect(await screen.findByText(/open food facts is unavailable right now/i)).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Name or brand"));
    await user.type(screen.getByLabelText("Name or brand"), "rice");
    expect(await screen.findByText(/packaged-product search is not enabled/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /search packaged products/i })).not.toBeInTheDocument();
  });

  it("links an entry to the planned meal given in the URL and shows the recovery link", async () => {
    const user = userEvent.setup();
    vi.mocked(planApi.getPlanByDate).mockResolvedValueOnce(plan()).mockResolvedValue(plan({ recoveryRequired: true }));
    vi.mocked(nutritionApi.createFoodEntry).mockResolvedValue({ entry: entry(), recoveryRequired: true });
    renderPage(`/nutrition?date=2026-12-09&itemKey=${DINNER_KEY}`);

    expect(await screen.findByLabelText("Planned meal")).toHaveValue(DINNER_KEY);
    expect(screen.getByLabelText("Meal")).toHaveValue("DINNER");

    await user.click(screen.getByRole("button", { name: "Manual entry" }));
    await user.type(screen.getByLabelText("Food or meal name"), "Office pizza");
    await user.type(screen.getByLabelText("Calories per 100 g"), "250");
    await user.click(screen.getByRole("button", { name: "Add to diary" }));

    expect(nutritionApi.createFoodEntry).toHaveBeenCalledWith(
      expect.objectContaining({ inputSource: "MANUAL", planItemKey: DINNER_KEY, kcal: 375 }),
    );
    expect(await screen.findByRole("link", { name: /review plan adjustment/i })).toHaveAttribute(
      "href",
      `/recovery/${PLAN_ID}`,
    );
  });

  it("Q14: logs food for a meal already confirmed as eaten (nutrition recorded later)", async () => {
    const user = userEvent.setup();
    const eaten = plan({ items: [mealItem({ status: "COMPLETED" })] });
    vi.mocked(planApi.getPlanByDate).mockResolvedValue(eaten);
    vi.mocked(nutritionApi.createFoodEntry).mockResolvedValue({
      entry: entry({ planItemKey: DINNER_KEY }),
      recoveryRequired: false,
    });
    renderPage(`/nutrition?date=2026-12-09&itemKey=${DINNER_KEY}`);

    const link = await screen.findByLabelText("Planned meal");
    expect(link).toHaveValue(DINNER_KEY);
    expect(screen.getByRole("option", { name: /Pork with potatoes .* · eaten/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Manual entry" }));
    await user.type(screen.getByLabelText("Food or meal name"), "Pork with potatoes");
    await user.type(screen.getByLabelText("Calories per 100 g"), "150");
    await user.click(screen.getByRole("button", { name: "Add to diary" }));

    expect(nutritionApi.createFoodEntry).toHaveBeenCalledWith(
      expect.objectContaining({ planItemKey: DINNER_KEY }),
    );
  });

  it("corrects the portion of an entry and removes an entry", async () => {
    const user = userEvent.setup();
    vi.mocked(nutritionApi.getFoodEntries).mockResolvedValue([entry()]);
    vi.mocked(nutritionApi.updateFoodEntry).mockResolvedValue({ entry: entry(), recoveryRequired: null });
    vi.mocked(nutritionApi.deleteFoodEntry).mockResolvedValue(undefined);
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Correct Office pizza" }));
    const portion = screen.getByLabelText("Portion of Office pizza, g");
    await user.clear(portion);
    await user.type(portion, "300");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(nutritionApi.updateFoodEntry).toHaveBeenCalledWith("e1", {
      portionG: 300,
      kcal: 750,
      proteinG: 30,
      fatG: 30,
      carbsG: 90,
    });

    await user.click(screen.getByRole("button", { name: "Remove Office pizza" }));
    expect(nutritionApi.deleteFoodEntry).toHaveBeenCalledWith("e1");
  });

  it("logs a saved meal into the selected slot (US-08)", async () => {
    const user = userEvent.setup();
    vi.mocked(nutritionApi.getSavedMeals).mockResolvedValue([
      {
        savedMealId: "s1",
        name: "Usual breakfast",
        createdAt: "2026-12-01T08:00:00Z",
        items: [
          { lineNo: 1, foodId: 12, foodName: "Eggs", portionG: 120, kcal: 172, proteinG: 15, fatG: 11, carbsG: 1 },
        ],
        totals: { kcal: 172, proteinG: 15, fatG: 11, carbsG: 1 },
      },
    ]);
    vi.mocked(nutritionApi.logSavedMeal).mockResolvedValue([entry({ inputSource: "SAVED_MEAL" })]);
    renderPage();

    await user.click(await screen.findByRole("button", { name: /^Log saved meal: Usual breakfast/ }));

    expect(nutritionApi.logSavedMeal).toHaveBeenCalledWith("s1", {
      date: "2026-12-09",
      mealSlot: "BREAKFAST",
      planItemKey: null,
    });
  });
});