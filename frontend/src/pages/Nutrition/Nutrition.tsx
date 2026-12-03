
import { useEffect, useMemo, useState } from "react";
import "./Nutrition.css";
import { Link } from "react-router-dom";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Sunrise,
  Sun,
  Apple,
  Moon,
  Search,
  CircleCheck,
  Plus,
  Sparkles,
} from "lucide-react";
import { nutritionApi } from "../../api/nutrition.api";
import { readMockDatabase } from "../../api/mock/mock-storage";
import type { components } from "../../types/api/veya-api";

type FoodItem = components["schemas"]["FoodItem"];
type FoodEntry = components["schemas"]["FoodEntry"];
type MealSlot = components["schemas"]["MealSlot"];

const today = () => {
  const date = new Date();
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
};

const mealLabels: Record<MealSlot, string> = {
  BREAKFAST: "Breakfast",
  LUNCH: "Lunch",
  SNACK: "Snack",
  DINNER: "Dinner",
};

const mealIcons = {
  BREAKFAST: Sunrise,
  LUNCH: Sun,
  SNACK: Apple,
  DINNER: Moon,
};

const formatNumber = (value: number) =>
  Math.round(value).toLocaleString("en-US");

function Nutrition() {
  const [tab, setTab] = useState<"search" | "manual">("search");
  const [date] = useState(today);
  const [searchQuery, setSearchQuery] = useState("");
  const [foods, setFoods] = useState<FoodItem[]>([]);
  const [selectedFood, setSelectedFood] = useState<FoodItem | null>(null);
  const [entries, setEntries] = useState<FoodEntry[]>([]);
  const [amount, setAmount] = useState("150");
  const [mealSlot, setMealSlot] = useState<MealSlot>("DINNER");
  const [manualName, setManualName] = useState("");
  const [manualKcal, setManualKcal] = useState("");
  const [manualProtein, setManualProtein] = useState("0");
  const [manualFat, setManualFat] = useState("0");
  const [manualCarbs, setManualCarbs] = useState("0");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [recoveryRequired, setRecoveryRequired] = useState(false);

  const database = readMockDatabase();
  const plan = database.plan;

  useEffect(() => {
    let active = true;

    const loadEntries = async () => {
      try {
        const result = await nutritionApi.getFoodEntries(date);

        if (active) {
          setEntries(result);
        }
      } catch {
        if (active) {
          setError("Could not load your food diary.");
        }
      }
    };

    void loadEntries();

    return () => {
      active = false;
    };
  }, [date]);

  useEffect(() => {
    let active = true;

    const search = async () => {
      try {
        const result = await nutritionApi.searchFoods({
          q: searchQuery,
          limit: 10,
        });

        if (active) {
          setFoods(result.items);
        }
      } catch {
        if (active) {
          setFoods([]);
          setError("Food search is temporarily unavailable.");
        }
      }
    };

    void search();

    return () => {
      active = false;
    };
  }, [searchQuery]);

  const summary = useMemo(
    () =>
      entries.reduce(
        (total, entry) => ({
          kcal: total.kcal + entry.kcal,
          proteinG: total.proteinG + entry.proteinG,
          fatG: total.fatG + entry.fatG,
          carbsG: total.carbsG + entry.carbsG,
        }),
        { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 },
      ),
    [entries],
  );

  const targets = {
    kcal: 2000,
    proteinG: 120,
    fatG: 65,
    carbsG: 230,
  };

  const draft = useMemo(() => {
    const grams = Math.max(0, Number(amount) || 0);

    if (tab === "manual") {
      const factor = grams / 100;

      return {
        kcal: (Number(manualKcal) || 0) * factor,
        proteinG: (Number(manualProtein) || 0) * factor,
        fatG: (Number(manualFat) || 0) * factor,
        carbsG: (Number(manualCarbs) || 0) * factor,
      };
    }

    if (!selectedFood) {
      return { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 };
    }

    const factor = grams / 100;

    return {
      kcal: selectedFood.kcalPer100g * factor,
      proteinG: selectedFood.proteinPer100g * factor,
      fatG: selectedFood.fatPer100g * factor,
      carbsG: selectedFood.carbsPer100g * factor,
    };
  }, [
    amount,
    tab,
    selectedFood,
    manualKcal,
    manualProtein,
    manualFat,
    manualCarbs,
  ]);

  const planMeals = plan.items.filter((item) => item.itemType === "MEAL");

  const handleAddFood = async () => {
    setError("");
    setNotice("");

    const grams = Number(amount);

    if (!Number.isFinite(grams) || grams <= 0) {
      setError("Enter a valid portion greater than zero.");
      return;
    }

    const foodName =
      tab === "manual" ? manualName.trim() : (selectedFood?.name ?? "");

    if (!foodName) {
      setError(
        tab === "manual"
          ? "Enter the food name."
          : "Select a food from the search results.",
      );
      return;
    }

    if (tab === "manual" && (!manualKcal || Number(manualKcal) < 0)) {
      setError("Enter valid calories per 100 g.");
      return;
    }

    const matchingPlanItem = plan.items.find(
      (item) =>
        item.itemType === "MEAL" &&
        item.mealSlot === mealSlot &&
        item.status === "PLANNED",
    );

    setSaving(true);

    try {
      const result = await nutritionApi.createFoodEntry({
        date,
        mealSlot,
        inputSource: tab === "manual" ? "MANUAL" : "CATALOG",
        foodId: tab === "search" ? selectedFood?.foodId : null,
        planItemKey: matchingPlanItem?.itemKey ?? null,
        foodName,
        portionG: grams,
        kcal: draft.kcal,
        proteinG: draft.proteinG,
        fatG: draft.fatG,
        carbsG: draft.carbsG,
      });

      setEntries((current) => [...current, result.entry]);
      setRecoveryRequired(Boolean(result.recoveryRequired));
      setNotice(`${foodName} was added to your diary.`);
      setSelectedFood(null);
      setSearchQuery("");
      setAmount("150");
      setManualName("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save this food entry.",
      );
    } finally {
      setSaving(false);
    }
  };

  const groupedEntries = (slot: MealSlot) =>
    entries.filter((entry) => entry.mealSlot === slot);

  const renderMeal = (slot: MealSlot) => {
    const Icon = mealIcons[slot];
    const mealPlan = planMeals.find((item) => item.mealSlot === slot);
    const mealEntries = groupedEntries(slot);
    const loggedKcal = mealEntries.reduce((sum, item) => sum + item.kcal, 0);
    const isLogged = mealEntries.length > 0;
    const plannedName = mealPlan?.meal?.name ?? mealLabels[slot];

    // Do not display empty meal slots when the user has no plan.
    if (!mealPlan && !isLogged) {
      return null;
    }

    return (
      <div className="nt-meal" key={slot}>
        <div className="nt-meal-top">
          <div className="nt-meal-icon">
            <Icon size={18} />
          </div>
          <div>
            <h3>{mealLabels[slot]}</h3>
            <span>{mealPlan?.plannedTime ?? "No scheduled time"}</span>
          </div>
          <div className="nt-meal-side">
            <strong>
              {formatNumber(
                isLogged ? loggedKcal : (mealPlan?.plannedKcal ?? 0),
              )}{" "}
              kcal
            </strong>
            <span className={`nt-pill ${isLogged ? "logged" : "planned"}`}>
              {isLogged ? "Logged" : "Planned"}
            </span>
          </div>
        </div>

        <h4>
          {isLogged
            ? mealEntries.map((entry) => entry.foodName).join(", ")
            : plannedName}
        </h4>

        <p>
          {isLogged
            ? mealEntries
                .map((entry) => `${entry.foodName} ${entry.portionG} g`)
                .join(" · ")
            : "Not logged yet"}
        </p>

        <div className="nt-meal-bottom">
          <span>
            {isLogged
              ? `${formatNumber(loggedKcal)} kcal recorded`
              : "Planned meal · can be changed"}
          </span>
          {!isLogged && (
            <button
              className="nt-link"
              onClick={() => setMealSlot(slot)}
              type="button"
            >
              Add food
            </button>
          )}
        </div>
      </div>
    );
  };

  const stat = (label: string, value: number, target: number, unit: string) => (
    <div className="nt-stat" key={label}>
      <span>{label}</span>
      <strong>
        {formatNumber(value)} / {formatNumber(target)} {unit}
      </strong>
      <div className="nt-bar">
        <div
          className="nt-bar-fill"
          style={{
            width: `${Math.min(100, Math.max(0, (value / target) * 100))}%`,
          }}
        />
      </div>
    </div>
  );

  return (
    <div className="nutrition">
      <div className="nt-heading">
        <div>
          <h1>Nutrition</h1>
          <p>
            {new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
              weekday: "long",
            })}{" "}
            · Logged and planned meals kept separate.
          </p>
        </div>
        <button className="nt-today" type="button">
          <CalendarDays size={14} />
          Today
          <ChevronLeft size={14} />
          <ChevronRight size={14} />
        </button>
      </div>

      <div className="nt-stats">
        {stat("Eaten", summary.kcal, targets.kcal, "kcal")}
        {stat("Protein", summary.proteinG, targets.proteinG, "g")}
        {stat("Fat", summary.fatG, targets.fatG, "g")}
        {stat("Carbs", summary.carbsG, targets.carbsG, "g")}
      </div>

      <div className="nt-layout">
        <section>
          <div className="nt-section-head">
            <h2>Diary and plan</h2>
            <span className="nt-link">Daily plan</span>
          </div>

          {(["BREAKFAST", "LUNCH", "SNACK", "DINNER"] as MealSlot[]).map(
            renderMeal,
          )}

          {planMeals.length === 0 && entries.length === 0 && (
            <div className="nt-note">
              <Sparkles size={18} />
              <div>
                <strong>Your food diary is empty</strong>
                <p>
                  Search for a food or add a meal manually to start tracking
                  your nutrition.
                </p>
              </div>
            </div>
          )}

          <div className="nt-note">
            <Sparkles size={18} />
            <div>
              <strong>
                {formatNumber(targets.kcal - summary.kcal)} kcal left to reach
                your target
              </strong>
              <p>
                {recoveryRequired
                  ? "Your logged food requires a plan adjustment. Review the recovery proposal."
                  : "Your logged meals are saved separately from the remaining planned meals."}
              </p>
              {recoveryRequired && (
                <Link to="/nutrition/plan-review" className="nt-link">
                  Review plan adjustment →
                </Link>
              )}
            </div>
          </div>
        </section>

        <aside>
          <div className="nt-panel">
            <h2>Add food</h2>

            <div className="nt-tabs">
              <button
                className={tab === "search" ? "active" : ""}
                onClick={() => setTab("search")}
                type="button"
              >
                Food search
              </button>
              <button
                className={tab === "manual" ? "active" : ""}
                onClick={() => setTab("manual")}
                type="button"
              >
                Manual entry
              </button>
            </div>

            {tab === "search" ? (
              <div>
                <label>Name or brand</label>
                <div className="nt-input-wrap">
                  <input
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search foods..."
                  />
                  <Search size={13} />
                </div>

                <p className="nt-hint">Results · per 100 g</p>

                {foods.map((food) => (
                  <button
                    className={`nt-result ${
                      selectedFood?.foodId === food.foodId ? "active" : ""
                    }`}
                    key={food.foodId}
                    onClick={() => setSelectedFood(food)}
                    type="button"
                  >
                    <div>
                      <strong>{food.name}</strong>
                      <span>
                        {food.kcalPer100g} kcal · P {food.proteinPer100g} · F{" "}
                        {food.fatPer100g} · C {food.carbsPer100g}
                      </span>
                    </div>
                    {selectedFood?.foodId === food.foodId ? (
                      <CircleCheck size={16} />
                    ) : (
                      <Plus size={14} />
                    )}
                  </button>
                ))}

                {foods.length === 0 && (
                  <p className="nt-hint">No matching foods found.</p>
                )}
              </div>
            ) : (
              <div>
                <label>Food or meal name</label>
                <input
                  value={manualName}
                  onChange={(event) => setManualName(event.target.value)}
                  placeholder="For example, homemade soup"
                />
                <label>Calories per 100 g</label>
                <input
                  type="number"
                  min="0"
                  value={manualKcal}
                  onChange={(event) => setManualKcal(event.target.value)}
                  placeholder="kcal"
                />
                <label>Protein per 100 g</label>
                <input
                  type="number"
                  min="0"
                  value={manualProtein}
                  onChange={(event) => setManualProtein(event.target.value)}
                />
                <label>Fat per 100 g</label>
                <input
                  type="number"
                  min="0"
                  value={manualFat}
                  onChange={(event) => setManualFat(event.target.value)}
                />
                <label>Carbs per 100 g</label>
                <input
                  type="number"
                  min="0"
                  value={manualCarbs}
                  onChange={(event) => setManualCarbs(event.target.value)}
                />
              </div>
            )}

            <div className="nt-row">
              <div>
                <label>Amount (g)</label>
                <input
                  type="number"
                  min="1"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </div>
              <div>
                <label>Meal</label>
                <select
                  value={mealSlot}
                  onChange={(event) =>
                    setMealSlot(event.target.value as MealSlot)
                  }
                >
                  <option value="BREAKFAST">Breakfast</option>
                  <option value="LUNCH">Lunch</option>
                  <option value="SNACK">Snack</option>
                  <option value="DINNER">Dinner</option>
                </select>
              </div>
            </div>

            <div className="nt-draft">
              <span>Draft · not logged</span>
              <strong>{formatNumber(draft.kcal)} kcal</strong>
            </div>

            {error && <p className="nt-text">{error}</p>}
            {notice && <p className="nt-hint">{notice}</p>}

            <button
              className="nt-primary"
              onClick={handleAddFood}
              disabled={saving}
              type="button"
            >
              <Plus size={14} />
              {saving ? "Saving..." : "Add to diary"}
            </button>
          </div>

          <div className="nt-panel">
            <h2 className="nt-small-title">Cannot find a food?</h2>
            <p className="nt-text">
              Enter the name, weight, calories and macros from the packaging or
              your own recipe.
            </p>
            <button
              className="nt-outline"
              onClick={() => setTab("manual")}
              type="button"
            >
              Open manual entry
            </button>
          </div>

          <p className="nt-disclaimer">
            Nutrition values are estimates. Manual entries use the values you
            provide per 100 g.
          </p>
        </aside>
      </div>

      <p className="nt-footer">VEYA · Reach your goals at your own pace</p>
    </div>
  );
}

export default Nutrition;
