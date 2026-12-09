import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Clock, Dumbbell, Plus, Trash2, Utensils } from "lucide-react";
import { planApi } from "../../api/plan.api";
import { nutritionApi } from "../../api/nutrition.api";
import { workoutsApi } from "../../api/workouts.api";
import { toApiError, errorMessage, type BlockingConstraint } from "../../api/errors";
import {
  MEAL_SLOTS,
  SLOT_LABELS,
  type Exercise,
  type MealCandidate,
  type MealPlanSuggestion,
  type MealSlot,
  type PlanItemInput,
} from "../../api/types";
import BlockingConstraints from "../../components/BlockingConstraints";
import { formatLongDate, todayIso } from "../../utils/date";
import { useAuth } from "../../auth/AuthContext";
import "./PlanCreate.css";

interface MealChoice {
  mealId: number | "";
  plannedTime: string;
}

interface WorkoutChoice {
  id: number;
  exerciseId: number | "";
  durationMin: string;
  plannedTime: string;
}

const DEFAULT_SLOTS: MealSlot[] = ["BREAKFAST", "LUNCH", "DINNER"];

/**
 * US-09: a daily meal plan from POST /meal-plan-suggestions that the user can change slot by slot (GET /meals), and
 * US-12: workouts chosen from GET /exercises with a duration. Nothing is saved until "Save my plan" (POST /plans).
 */
function PlanCreate() {
  const navigate = useNavigate();
  const { account } = useAuth();
  const [params, setParams] = useSearchParams();
  const date = params.get("date") ?? todayIso();

  const [suggestion, setSuggestion] = useState<MealPlanSuggestion | null>(null);
  const [suggestBlocked, setSuggestBlocked] = useState<BlockingConstraint[]>([]);
  const [mealsBySlot, setMealsBySlot] = useState<Partial<Record<MealSlot, MealCandidate[]>>>({});
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [choices, setChoices] = useState<Partial<Record<MealSlot, MealChoice>>>({});
  const [workouts, setWorkouts] = useState<WorkoutChoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [existingPlan, setExistingPlan] = useState(false);
  const [saveBlocked, setSaveBlocked] = useState<BlockingConstraint[]>([]);

  // Catalogue data for the manual choice: meals per slot and the exercise list.
  useEffect(() => {
    let active = true;
    Promise.all([
      Promise.all(MEAL_SLOTS.map((slot) => nutritionApi.listMeals({ mealSlot: slot }))),
      workoutsApi.getExercises(),
    ])
      .then(([meals, exerciseList]) => {
        if (!active) return;
        setMealsBySlot(Object.fromEntries(MEAL_SLOTS.map((slot, i) => [slot, meals[i]])));
        setExercises(exerciseList);
      })
      .catch((e: unknown) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, []);

  // The suggestion for the selected date (US-09); a 422 still leaves manual planning available.
  useEffect(() => {
    let active = true;
    planApi
      .suggestMealPlan({ date, mealSlots: DEFAULT_SLOTS })
      .then((result) => {
        if (!active) return;
        setSuggestion(result);
        setSuggestBlocked([]);
        setChoices(
          Object.fromEntries(
            result.items.map((item) => [
              item.mealSlot,
              { mealId: item.mealId, plannedTime: item.plannedTime ?? "" },
            ]),
          ),
        );
      })
      .catch((e: unknown) => {
        if (!active) return;
        const apiError = toApiError(e);
        setSuggestion(null);
        setChoices(Object.fromEntries(DEFAULT_SLOTS.map((s) => [s, { mealId: "", plannedTime: "" }])));
        if (apiError.code === "NO_FEASIBLE_MEAL_PLAN") {
          setSuggestBlocked(apiError.blockingConstraints);
        } else {
          setError(apiError.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [date]);

  const mealById = useMemo(() => {
    const map = new Map<number, MealCandidate>();
    Object.values(mealsBySlot).forEach((list) => list?.forEach((m) => map.set(m.mealId, m)));
    suggestion?.items.forEach((i) => {
      if (!map.has(i.mealId)) {
        map.set(i.mealId, {
          mealId: i.mealId,
          name: i.mealName,
          mealSlot: i.mealSlot,
          prepTimeMin: 0,
          kcal: i.kcal,
          proteinG: i.proteinG,
          fatG: i.fatG,
          carbsG: i.carbsG,
          ingredientCodes: [],
        });
      }
    });
    return map;
  }, [mealsBySlot, suggestion]);

  const activeSlots = MEAL_SLOTS.filter((slot) => choices[slot] !== undefined);

  const totals = useMemo(
    () =>
      activeSlots.reduce(
        (sum, slot) => {
          const id = choices[slot]?.mealId;
          const meal = id ? mealById.get(id) : undefined;
          if (!meal) return sum;
          return {
            kcal: sum.kcal + meal.kcal,
            proteinG: sum.proteinG + meal.proteinG,
            fatG: sum.fatG + meal.fatG,
            carbsG: sum.carbsG + meal.carbsG,
          };
        },
        { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 },
      ),
    [activeSlots, choices, mealById],
  );

  const setChoice = (slot: MealSlot, patch: Partial<MealChoice>) =>
    setChoices((c) => ({ ...c, [slot]: { ...(c[slot] ?? { mealId: "", plannedTime: "" }), ...patch } }));

  const toggleSlot = (slot: MealSlot, on: boolean) =>
    setChoices((c) => {
      const next = { ...c };
      if (on) next[slot] = { mealId: "", plannedTime: "" };
      else delete next[slot];
      return next;
    });

  const updateWorkout = (id: number, patch: Partial<WorkoutChoice>) =>
    setWorkouts((list) => list.map((w) => (w.id === id ? { ...w, ...patch } : w)));

  const addWorkout = () =>
    setWorkouts((list) => [
      ...list,
      { id: Date.now() + list.length, exerciseId: "", durationMin: "30", plannedTime: "" },
    ]);

  const handleSave = async () => {
    setError("");
    setSaveBlocked([]);
    setExistingPlan(false);

    const items: PlanItemInput[] = [];
    for (const slot of activeSlots) {
      const choice = choices[slot]!;
      if (choice.mealId === "") {
        setError(`Choose a meal for ${SLOT_LABELS[slot].toLowerCase()} or remove the slot.`);
        return;
      }
      items.push({
        itemType: "MEAL",
        mealSlot: slot,
        mealId: choice.mealId,
        ...(choice.plannedTime ? { plannedTime: choice.plannedTime } : {}),
      });
    }
    for (const w of workouts) {
      const minutes = Number(w.durationMin);
      if (w.exerciseId === "" || !Number.isInteger(minutes) || minutes < 1 || minutes > 600) {
        setError("Each workout needs an exercise and a duration between 1 and 600 minutes.");
        return;
      }
      items.push({
        itemType: "WORKOUT",
        exerciseId: w.exerciseId,
        durationMin: minutes,
        ...(w.plannedTime ? { plannedTime: w.plannedTime } : {}),
      });
    }
    if (items.length === 0) {
      setError("Add at least one meal or workout.");
      return;
    }

    setSaving(true);
    try {
      await planApi.createPlan({ date, items });
      navigate(`/plan?date=${date}`, { replace: true });
    } catch (e) {
      const apiError = toApiError(e);
      if (apiError.code === "PLAN_ALREADY_EXISTS") setExistingPlan(true);
      else if (apiError.status === 422) setSaveBlocked(apiError.blockingConstraints);
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const target = suggestion?.target;

  return (
    <main className="plan-create">
      <Link to="/" className="pc-back">
        <ArrowLeft size={16} /> Back to dashboard
      </Link>

      <header className="pc-heading">
        <div>
          <span className="pc-eyebrow">YOUR DAILY ROUTINE</span>
          <h1>Create your plan</h1>
          <p>Start with a suggested menu, change what does not suit you, and add workouts.</p>
        </div>
        <label className="pc-date">
          <Clock size={15} />
          <span className="visually-hidden">Plan date</span>
          <input
            type="date"
            aria-label="Plan date"
            value={date}
            onChange={(e) => {
              if (!e.target.value) return;
              setLoading(true);
              setParams({ date: e.target.value }, { replace: true });
            }}
          />
        </label>
      </header>

      <section className="pc-intro">
        <div className="pc-intro-icon">
          <Utensils size={23} />
        </div>
        <div>
          <h2>{formatLongDate(date)}</h2>
          <p>
            Suggestions respect your exclusions and the constraints saved for this day. Your plan
            can be adjusted later when your day does not go as expected.
          </p>
        </div>
      </section>

      {loading ? (
        <p className="pc-message" aria-busy="true">
          Preparing your meal suggestions...
        </p>
      ) : (
        <div className="pc-layout">
          <section className="pc-meals">
            {account && !account.hasProfile && (
              <p className="pc-error">
                Suggestions use your daily targets.{" "}
                <Link to="/settings?tab=profile">Set up your profile first.</Link>
              </p>
            )}
            {suggestBlocked.length > 0 && (
              <BlockingConstraints
                title="No complete meal plan fits your constraints. You can still choose meals yourself."
                constraints={suggestBlocked}
              />
            )}

            <div className="pc-section-heading">
              <div>
                <h2>Meals</h2>
                <p>Change any dish using the dropdown.</p>
              </div>
              <span>{activeSlots.length} meals</span>
            </div>

            <div className="pc-slot-toggles" role="group" aria-label="Meal slots">
              {MEAL_SLOTS.map((slot) => (
                <label key={slot}>
                  <input
                    type="checkbox"
                    checked={choices[slot] !== undefined}
                    onChange={(e) => toggleSlot(slot, e.target.checked)}
                  />
                  {SLOT_LABELS[slot]}
                </label>
              ))}
            </div>

            {activeSlots.map((slot) => {
              const choice = choices[slot]!;
              const meal = choice.mealId ? mealById.get(choice.mealId) : undefined;
              const options = mealsBySlot[slot] ?? [];
              return (
                <article className="pc-meal-card" key={slot}>
                  <div className="pc-meal-top">
                    <div className="pc-meal-icon">
                      <Utensils size={17} />
                    </div>
                    <div className="pc-meal-title">
                      <span>{SLOT_LABELS[slot]}</span>
                      <h3>{meal?.name ?? "No meal chosen"}</h3>
                    </div>
                    <input
                      className="pc-time"
                      type="time"
                      aria-label={`${SLOT_LABELS[slot]} time`}
                      value={choice.plannedTime}
                      onChange={(e) => setChoice(slot, { plannedTime: e.target.value })}
                    />
                  </div>

                  {meal && (
                    <div className="pc-meal-details">
                      <strong>{Math.round(meal.kcal)} kcal</strong>
                      <span>Protein {Math.round(meal.proteinG)} g</span>
                      <span>Fat {Math.round(meal.fatG)} g</span>
                      <span>Carbs {Math.round(meal.carbsG)} g</span>
                    </div>
                  )}

                  <label className="pc-select-label" htmlFor={`meal-${slot}`}>
                    Choose a meal for {SLOT_LABELS[slot].toLowerCase()}
                  </label>
                  <select
                    id={`meal-${slot}`}
                    value={choice.mealId}
                    onChange={(e) =>
                      setChoice(slot, { mealId: e.target.value ? Number(e.target.value) : "" })
                    }
                  >
                    <option value="">Choose...</option>
                    {meal && !options.some((o) => o.mealId === meal.mealId) && (
                      <option value={meal.mealId}>
                        {meal.name} · {Math.round(meal.kcal)} kcal
                      </option>
                    )}
                    {options.map((m) => (
                      <option key={m.mealId} value={m.mealId}>
                        {m.name} · {Math.round(m.kcal)} kcal · {m.prepTimeMin} min
                      </option>
                    ))}
                  </select>
                </article>
              );
            })}

            <div className="pc-section-heading">
              <div>
                <h2>Workouts</h2>
                <p>Choose an exercise and how long you plan to do it.</p>
              </div>
              <button type="button" className="pc-add-button" onClick={addWorkout}>
                <Plus size={14} /> Add workout
              </button>
            </div>

            {workouts.map((w, index) => {
              const exercise = exercises.find((x) => x.exerciseId === w.exerciseId);
              return (
                <article className="pc-meal-card" key={w.id}>
                  <div className="pc-meal-top">
                    <div className="pc-meal-icon">
                      <Dumbbell size={17} />
                    </div>
                    <div className="pc-meal-title">
                      <span>Workout {index + 1}</span>
                      <h3>{exercise?.name ?? "No exercise chosen"}</h3>
                    </div>
                    <button
                      type="button"
                      className="pc-remove-button"
                      aria-label={`Remove workout ${index + 1}`}
                      onClick={() => setWorkouts((list) => list.filter((x) => x.id !== w.id))}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  {exercise && exercise.requiredEquipment.length > 0 && (
                    <p className="pc-meal-details">
                      Needs: {exercise.requiredEquipment.join(", ").toLowerCase().replace(/_/g, " ")}
                    </p>
                  )}
                  <div className="pc-workout-fields">
                    <label>
                      Exercise
                      <select
                        value={w.exerciseId}
                        onChange={(e) =>
                          updateWorkout(w.id, {
                            exerciseId: e.target.value ? Number(e.target.value) : "",
                          })
                        }
                      >
                        <option value="">Choose...</option>
                        {exercises.map((x) => (
                          <option key={x.exerciseId} value={x.exerciseId}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Duration, min
                      <input
                        type="number"
                        min={1}
                        max={600}
                        value={w.durationMin}
                        onChange={(e) => updateWorkout(w.id, { durationMin: e.target.value })}
                      />
                    </label>
                    <label>
                      Time
                      <input
                        type="time"
                        value={w.plannedTime}
                        onChange={(e) => updateWorkout(w.id, { plannedTime: e.target.value })}
                      />
                    </label>
                  </div>
                </article>
              );
            })}
          </section>

          <aside className="pc-summary">
            <h2>Daily plan summary</h2>
            <p className="pc-summary-caption">Your selected meals</p>

            <div className="pc-calories">
              <strong>{Math.round(totals.kcal).toLocaleString("en-US")}</strong>
              <span>
                kcal planned
                {target?.kcal != null && ` of ${Math.round(target.kcal).toLocaleString("en-US")} target`}
              </span>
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
                Saving creates version 1 of this day's plan. Your food diary is not changed when the
                plan is saved.
              </p>
            </div>

            <BlockingConstraints constraints={saveBlocked} />
            {error && (
              <p className="pc-error" role="alert">
                {error}
              </p>
            )}
            {existingPlan && (
              <p>
                <Link to={`/plan?date=${date}`}>Open the existing plan for this day</Link>
              </p>
            )}

            <button
              className="pc-save-button"
              type="button"
              onClick={handleSave}
              disabled={saving}
            >
              {saving ? "Saving your plan..." : "Save my plan"}
            </button>

            <p className="pc-disclaimer">
              This is a planning estimate, not a medical or dietary prescription.
            </p>
          </aside>
        </div>
      )}
    </main>
  );
}

export default PlanCreate;
