
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Clock, Utensils } from "lucide-react";
import type { components } from "../../types/api/veya-api";
import { planApi } from "../../api/plan.api";
import { readMockDatabase } from "../../api/mock/mock-storage";
import {
  getMockMealById,
  getMockMealsForSlot,
} from "../../api/mock/mock-meals";
import "./PlanCreate.css";

type MealSlot = components["schemas"]["MealSlot"];
type MealPlanSuggestion = components["schemas"]["MealPlanSuggestion"];

const slots: MealSlot[] = [
  "BREAKFAST",
  "LUNCH",
  "SNACK",
  "DINNER",
];

const slotLabels: Record<MealSlot, string> = {
  BREAKFAST: "Breakfast",
  LUNCH: "Lunch",
  SNACK: "Snack",
  DINNER: "Dinner",
};

function PlanCreate() {
  const navigate = useNavigate();

  const [date] = useState(() => readMockDatabase().plan.date);
  const [suggestion, setSuggestion] =
    useState<MealPlanSuggestion | null>(null);
  const [selectedMeals, setSelectedMeals] = useState<
    Partial<Record<MealSlot, number>>
  >({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadSuggestion() {
      try {
        setLoading(true);
        setError("");

        const result = await planApi.suggestMealPlan({
          date,
          mealSlots: slots,
        });

        if (!active) return;

        setSuggestion(result);
        setSelectedMeals(
          Object.fromEntries(
            result.items.map((item) => [item.mealSlot, item.mealId]),
          ),
        );
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not generate a meal plan.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadSuggestion();

    return () => {
      active = false;
    };
  }, [date]);

  const selectedItems = useMemo(() => {
    if (!suggestion) return [];

    return suggestion.items.map((item) => {
      const mealId = selectedMeals[item.mealSlot] ?? item.mealId;
      const meal = getMockMealById(mealId);

      return meal
        ? {
            ...item,
            mealId: meal.mealId,
            mealName: meal.name,
            kcal: meal.kcal,
            proteinG: meal.proteinG,
            fatG: meal.fatG,
            carbsG: meal.carbsG,
          }
        : item;
    });
  }, [suggestion, selectedMeals]);

  const totals = useMemo(
    () =>
      selectedItems.reduce(
        (sum, item) => ({
          kcal: sum.kcal + item.kcal,
          proteinG: sum.proteinG + item.proteinG,
          fatG: sum.fatG + item.fatG,
          carbsG: sum.carbsG + item.carbsG,
        }),
        { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 },
      ),
    [selectedItems],
  );

  const handleSave = async () => {
    if (!suggestion || selectedItems.length === 0) return;

    try {
      setSaving(true);
      setError("");

      await planApi.createPlan({
        date,
        items: selectedItems.map((item) => ({
          itemType: "MEAL",
          mealSlot: item.mealSlot,
          plannedTime: item.plannedTime,
          mealId: item.mealId,
        })),
      });

      navigate("/", { replace: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save your plan. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="plan-create">
        <p className="pc-message">Preparing your meal suggestions...</p>
      </main>
    );
  }

  if (!suggestion) {
    return (
      <main className="plan-create">
        <Link to="/" className="pc-back">
          <ArrowLeft size={16} /> Back to dashboard
        </Link>
        <div className="pc-error">{error || "No suggestions available."}</div>
      </main>
    );
  }

  return (
    <main className="plan-create">
      <Link to="/" className="pc-back">
        <ArrowLeft size={16} /> Back to dashboard
      </Link>

      <header className="pc-heading">
        <div>
          <span className="pc-eyebrow">YOUR DAILY ROUTINE</span>
          <h1>Create your meal plan</h1>
          <p>
            Start with a suggested menu, make it yours, and save your first
            daily plan.
          </p>
        </div>
        <span className="pc-date">
          <Clock size={15} />
          {new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </span>
      </header>

      <section className="pc-intro">
        <div className="pc-intro-icon">
          <Utensils size={23} />
        </div>
        <div>
          <h2>A flexible starting point</h2>
          <p>
            Choose the meals that work for you. Your plan can be adjusted later
            when your day doesn't go as expected.
          </p>
        </div>
      </section>

      <div className="pc-layout">
        <section className="pc-meals">
          <div className="pc-section-heading">
            <div>
              <h2>Your suggested meals</h2>
              <p>Change any dish using the dropdown.</p>
            </div>
            <span>{selectedItems.length} meals</span>
          </div>

          {selectedItems.map((item) => {
            const mealOptions = getMockMealsForSlot(item.mealSlot);

            return (
              <article className="pc-meal-card" key={item.mealSlot}>
                <div className="pc-meal-top">
                  <div className="pc-meal-icon">
                    <Utensils size={17} />
                  </div>
                  <div className="pc-meal-title">
                    <span>{slotLabels[item.mealSlot]}</span>
                    <h3>{item.mealName}</h3>
                  </div>
                  <span className="pc-time">{item.plannedTime}</span>
                </div>

                <div className="pc-meal-details">
                  <strong>{Math.round(item.kcal)} kcal</strong>
                  <span>Protein {Math.round(item.proteinG)} g</span>
                  <span>Fat {Math.round(item.fatG)} g</span>
                  <span>Carbs {Math.round(item.carbsG)} g</span>
                </div>

                <label className="pc-select-label" htmlFor={`meal-${item.mealSlot}`}>
                  Choose a meal
                </label>
                <select
                  id={`meal-${item.mealSlot}`}
                  value={selectedMeals[item.mealSlot] ?? item.mealId}
                  onChange={(event) =>
                    setSelectedMeals((current) => ({
                      ...current,
                      [item.mealSlot]: Number(event.target.value),
                    }))
                  }
                >
                  {mealOptions.map((meal) => (
                    <option key={meal.mealId} value={meal.mealId}>
                      {meal.name} · {meal.kcal} kcal
                    </option>
                  ))}
                </select>
              </article>
            );
          })}
        </section>

        <aside className="pc-summary">
          <h2>Daily plan summary</h2>
          <p className="pc-summary-caption">Your selected meals</p>

          <div className="pc-calories">
            <strong>{Math.round(totals.kcal).toLocaleString("en-US")}</strong>
            <span>kcal planned</span>
          </div>

          <div className="pc-macro-list">
            <div>
              <span>Protein</span>
              <strong>{Math.round(totals.proteinG)} g</strong>
            </div>
            <div>
              <span>Fat</span>
              <strong>{Math.round(totals.fatG)} g</strong>
            </div>
            <div>
              <span>Carbs</span>
              <strong>{Math.round(totals.carbsG)} g</strong>
            </div>
          </div>

          <div className="pc-summary-note">
            <CheckCircle2 size={17} />
            <p>
              You can log meals separately. Your actual food diary will not be
              changed when this plan is saved.
            </p>
          </div>

          {error && <p className="pc-error">{error}</p>}

          <button
            className="pc-save-button"
            type="button"
            onClick={handleSave}
            disabled={saving || selectedItems.length === 0}
          >
            {saving ? "Saving your plan..." : "Save my plan"}
          </button>

          <p className="pc-disclaimer">
            This is a planning estimate, not a medical or dietary prescription.
          </p>
        </aside>
      </div>
    </main>
  );
}

export default PlanCreate;
