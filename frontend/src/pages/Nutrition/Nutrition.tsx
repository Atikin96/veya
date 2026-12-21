import { useEffect, useMemo, useRef, useState } from "react";
import "./Nutrition.css";
import { Link, useSearchParams } from "react-router-dom";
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
  Pencil,
  Trash2,
  History as HistoryIcon,
  Bookmark,
} from "lucide-react";
import { nutritionApi } from "../../api/nutrition.api";
import { planApi } from "../../api/plan.api";
import { errorMessage, toApiError } from "../../api/errors";
import {
  MEAL_SLOTS,
  SLOT_LABELS,
  type FoodEntry,
  type FoodEntryRequest,
  type FoodItem,
  type FoodSearchResult,
  type MealSlot,
  type NutritionSummary,
  type Plan,
  type SavedMeal,
} from "../../api/types";
import { addDays, formatLongDate, shortTime, todayIso } from "../../utils/date";

const mealIcons = {
  BREAKFAST: Sunrise,
  LUNCH: Sun,
  SNACK: Apple,
  DINNER: Moon,
};

const formatNumber = (value: number) => Math.round(value).toLocaleString("en-US");

/** Provider answers of this browser session (memory only), so a repeated search does not ask the provider again. */
const externalResults = new Map<string, FoodSearchResult>();
const EXTERNAL_CACHE_SIZE = 50;

function rememberExternal(key: string, result: FoodSearchResult) {
  externalResults.delete(key);
  externalResults.set(key, result);
  if (externalResults.size > EXTERNAL_CACHE_SIZE) {
    externalResults.delete(externalResults.keys().next().value!);
  }
}

function providerMessage(status: FoodSearchResult["providerStatus"]): string {
  switch (status) {
    case "OK":
      return "Includes packaged products from Open Food Facts (ODbL).";
    case "UNAVAILABLE":
      return "Open Food Facts is unavailable right now; showing local results only. You can also enter the food manually.";
    case "DISABLED":
      return "Packaged-product search is not enabled; showing the local catalogue.";
    default:
      return "";
  }
}

function searchErrorMessage(e: unknown): string {
  const apiError = toApiError(e);
  return apiError.code === "PROVIDER_TIMEOUT" || apiError.code === "PROVIDER_UNAVAILABLE"
    ? "Food search is unavailable right now. You can enter the food manually."
    : apiError.message;
}
const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * US-05 to US-08: food search (local catalogue + provider), manual entry, diary entries that can be corrected or
 * removed, recent foods, saved meals and the day's totals against the user's own target (from the server). Entries
 * can be linked to a planned meal; confirming that meal on the plan page evaluates the 200 kcal rule (US-15).
 */
function Nutrition() {
  const [params, setParams] = useSearchParams();
  const date = params.get("date") ?? todayIso();
  const linkKeyParam = params.get("itemKey");

  const [tab, setTab] = useState<"search" | "manual">("search");
  const [searchQuery, setSearchQuery] = useState("");
  const [foods, setFoods] = useState<FoodItem[]>([]);
  const [providerNote, setProviderNote] = useState("");
  /** providerStatus of the last search; NOT_REQUESTED offers the explicit provider search. */
  const [providerStatus, setProviderStatus] = useState<FoodSearchResult["providerStatus"] | null>(null);
  const [externalBusy, setExternalBusy] = useState(false);
  const searchQueryRef = useRef("");
  const [selectedFood, setSelectedFood] = useState<FoodItem | null>(null);
  const [entries, setEntries] = useState<FoodEntry[]>([]);
  const [summary, setSummary] = useState<NutritionSummary | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [recent, setRecent] = useState<FoodEntry[]>([]);
  const [savedMeals, setSavedMeals] = useState<SavedMeal[]>([]);
  const [amount, setAmount] = useState("150");
  const [mealSlot, setMealSlot] = useState<MealSlot>("BREAKFAST");
  const [linkKey, setLinkKey] = useState<string>("");
  const [manualName, setManualName] = useState("");
  const [manualKcal, setManualKcal] = useState("");
  const [manualProtein, setManualProtein] = useState("0");
  const [manualFat, setManualFat] = useState("0");
  const [manualCarbs, setManualCarbs] = useState("0");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [recoveryRequired, setRecoveryRequired] = useState(false);
  const [editing, setEditing] = useState<{ entryId: string; portion: string } | null>(null);
  const [saveAs, setSaveAs] = useState<{ slot: MealSlot; name: string } | null>(null);
  const [reloads, setReloads] = useState(0);
  /** The date whose diary has been answered by the server (success or error); a different date means "loading". */
  const [loadedDate, setLoadedDate] = useState<string | null>(null);
  /** The text whose local search has been answered; a different text means "searching". */
  const [searchedQuery, setSearchedQuery] = useState("");

  // Diary, totals and the plan of the day.
  useEffect(() => {
    let active = true;
    Promise.all([
      nutritionApi.getFoodEntries(date),
      nutritionApi.getNutritionSummary(date),
      planApi.getPlanByDate(date).catch((e: unknown) => {
        if (toApiError(e).code === "PLAN_NOT_FOUND") return null;
        throw e;
      }),
    ])
      .then(([entryList, totals, dayPlan]) => {
        if (!active) return;
        setEntries(entryList);
        setSummary(totals);
        setPlan(dayPlan);
        setRecoveryRequired(Boolean(dayPlan?.recoveryRequired));
        setLoadedDate(date);
        if (linkKeyParam && dayPlan) {
          const item = dayPlan.items.find((i) => i.itemKey === linkKeyParam);
          if (item?.mealSlot) {
            setMealSlot(item.mealSlot);
            setLinkKey(item.itemKey);
          }
        }
      })
      .catch((e: unknown) => {
        if (!active) return;
        setError(errorMessage(e));
        setLoadedDate(date);
      });
    return () => {
      active = false;
    };
  }, [date, reloads, linkKeyParam]);

  // Recent foods and saved meals (US-07, US-08).
  useEffect(() => {
    let active = true;
    Promise.all([nutritionApi.getRecentFoods(8), nutritionApi.getSavedMeals()])
      .then(([recentList, saved]) => {
        if (!active) return;
        setRecent(recentList);
        setSavedMeals(saved);
      })
      .catch(() => {
        // optional helpers; the diary works without them
      });
    return () => {
      active = false;
    };
  }, [reloads]);

  useEffect(() => {
    searchQueryRef.current = searchQuery;
  }, [searchQuery]);

  // Food search, debounced; at least 2 characters (US-05).
  const query = searchQuery.trim();
  useEffect(() => {
    if (query.length < 2) return;
    let active = true;
    const timer = setTimeout(() => {
      // local catalogue only while typing; the provider is asked on an explicit action (searchExternal)
      nutritionApi
        .searchFoods(query, 10)
        .then((result) => {
          if (!active) return;
          setFoods(result.items);
          setProviderStatus(result.providerStatus);
          setProviderNote(providerMessage(result.providerStatus));
          setSearchedQuery(query);
        })
        .catch((e: unknown) => {
          if (!active) return;
          setFoods([]);
          setProviderStatus(null);
          setProviderNote(searchErrorMessage(e));
          setSearchedQuery(query);
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const visibleFoods = query.length >= 2 ? foods : [];
  const searching = query.length >= 2 && searchedQuery !== query;
  const dayLoading = loadedDate !== date;

  /** US-05: packaged products from Open Food Facts for the current text, cached for this session. */
  const searchExternal = async () => {
    const asked = query;
    setExternalBusy(true);
    try {
      const key = asked.toLowerCase();
      let result = externalResults.get(key);
      if (!result) {
        result = await nutritionApi.searchFoods(asked, 10, true);
        if (result.providerStatus === "OK") rememberExternal(key, result);
      }
      if (searchQueryRef.current.trim() !== asked) return; // the text changed meanwhile
      setFoods(result.items);
      setProviderStatus(result.providerStatus);
      setProviderNote(providerMessage(result.providerStatus));
    } catch (e) {
      if (searchQueryRef.current.trim() !== asked) return;
      setProviderStatus("UNAVAILABLE");
      setProviderNote(searchErrorMessage(e));
    } finally {
      setExternalBusy(false);
    }
  };

  const draft = useMemo(() => {
    const factor = Math.max(0, Number(amount) || 0) / 100;
    if (tab === "manual") {
      return {
        kcal: (Number(manualKcal) || 0) * factor,
        proteinG: (Number(manualProtein) || 0) * factor,
        fatG: (Number(manualFat) || 0) * factor,
        carbsG: (Number(manualCarbs) || 0) * factor,
      };
    }
    if (!selectedFood) return { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 };
    return {
      kcal: selectedFood.kcalPer100g * factor,
      proteinG: selectedFood.proteinPer100g * factor,
      fatG: selectedFood.fatPer100g * factor,
      carbsG: selectedFood.carbsPer100g * factor,
    };
  }, [amount, tab, selectedFood, manualKcal, manualProtein, manualFat, manualCarbs]);

  const plannedMeals = (plan?.items ?? []).filter((i) => i.itemType === "MEAL");
  // Q14: a meal already confirmed as eaten can still receive its diary entries (nutrition recorded later).
  const canLink = (i: { status: string }) => i.status === "PLANNED" || i.status === "COMPLETED";
  const linkable = plannedMeals.filter((i) => canLink(i) && i.mealSlot === mealSlot);
  const effectiveLink = linkable.some((i) => i.itemKey === linkKey) ? linkKey : "";

  const afterChange = (result: { recoveryRequired: boolean | null }, message: string) => {
    setRecoveryRequired(Boolean(result.recoveryRequired));
    setNotice(message);
    setReloads((n) => n + 1);
  };

  const submitEntry = async (body: FoodEntryRequest, message: string) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await nutritionApi.createFoodEntry(body);
      afterChange(result, message);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleAddFood = async () => {
    setError("");
    const grams = Number(amount);
    if (!Number.isFinite(grams) || grams <= 0 || grams > 5000) {
      setError("Enter a portion between 1 and 5000 g.");
      return;
    }
    const foodName = tab === "manual" ? manualName.trim() : (selectedFood?.name ?? "");
    if (!foodName) {
      setError(tab === "manual" ? "Enter the food name." : "Select a food from the search results.");
      return;
    }
    if (tab === "manual" && (manualKcal === "" || Number(manualKcal) < 0 || Number(manualKcal) > 900)) {
      setError("Enter calories per 100 g between 0 and 900.");
      return;
    }
    const ok = await submitEntry(
      {
        date,
        mealSlot,
        inputSource: tab === "manual" ? "MANUAL" : "CATALOG",
        foodId: tab === "search" ? (selectedFood?.foodId ?? null) : null,
        planItemKey: effectiveLink || null,
        foodName,
        portionG: grams,
        kcal: round1(draft.kcal),
        proteinG: round1(draft.proteinG),
        fatG: round1(draft.fatG),
        carbsG: round1(draft.carbsG),
      },
      `${foodName} was added to your diary.`,
    );
    if (ok) {
      setSelectedFood(null);
      setSearchQuery("");
      setAmount("150");
      setManualName("");
    }
  };

  const logRecent = (entry: FoodEntry) =>
    submitEntry(
      {
        date,
        mealSlot,
        inputSource: entry.foodId ? "CATALOG" : "MANUAL",
        foodId: entry.foodId,
        planItemKey: effectiveLink || null,
        foodName: entry.foodName,
        portionG: entry.portionG,
        kcal: entry.kcal,
        proteinG: entry.proteinG,
        fatG: entry.fatG,
        carbsG: entry.carbsG,
      },
      `${entry.foodName} was added to your diary.`,
    );

  const logSaved = async (meal: SavedMeal) => {
    setSaving(true);
    setError("");
    try {
      await nutritionApi.logSavedMeal(meal.savedMealId, {
        date,
        mealSlot,
        planItemKey: effectiveLink || null,
      });
      setNotice(`${meal.name} was added to ${SLOT_LABELS[mealSlot].toLowerCase()}.`);
      setReloads((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const saveSlotAsMeal = async () => {
    if (!saveAs) return;
    const name = saveAs.name.trim();
    const lines = entries.filter((e) => e.mealSlot === saveAs.slot);
    if (!name || lines.length === 0) {
      setError("Enter a name for the saved meal.");
      return;
    }
    setError("");
    try {
      await nutritionApi.createSavedMeal({
        name,
        items: lines.map((e) => ({
          foodId: e.foodId,
          foodName: e.foodName,
          portionG: e.portionG,
          kcal: e.kcal,
          proteinG: e.proteinG,
          fatG: e.fatG,
          carbsG: e.carbsG,
        })),
      });
      setSaveAs(null);
      setNotice(`Saved "${name}" for quick logging.`);
      setReloads((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const saveEdit = async (entry: FoodEntry) => {
    if (!editing) return;
    const portion = Number(editing.portion);
    if (!Number.isFinite(portion) || portion <= 0 || portion > 5000) {
      setError("Enter a portion between 1 and 5000 g.");
      return;
    }
    const factor = portion / entry.portionG;
    setError("");
    try {
      const result = await nutritionApi.updateFoodEntry(entry.entryId, {
        portionG: portion,
        kcal: round1(entry.kcal * factor),
        proteinG: round1(entry.proteinG * factor),
        fatG: round1(entry.fatG * factor),
        carbsG: round1(entry.carbsG * factor),
      });
      setEditing(null);
      afterChange(result, `${entry.foodName} was corrected.`);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const removeEntry = async (entry: FoodEntry) => {
    setError("");
    try {
      await nutritionApi.deleteFoodEntry(entry.entryId);
      setNotice(`${entry.foodName} was removed from your diary.`);
      setReloads((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const goToDate = (value: string) => setParams({ date: value }, { replace: true });

  const renderMeal = (slot: MealSlot) => {
    const Icon = mealIcons[slot];
    const planned = plannedMeals.find((item) => item.mealSlot === slot);
    const slotEntries = entries.filter((entry) => entry.mealSlot === slot);
    const loggedKcal = slotEntries.reduce((sum, item) => sum + item.kcal, 0);
    const isLogged = slotEntries.length > 0;

    if (!planned && !isLogged) return null;

    return (
      <div className="nt-meal" key={slot}>
        <div className="nt-meal-top">
          <div className="nt-meal-icon">
            <Icon size={18} />
          </div>
          <div>
            <h3>{SLOT_LABELS[slot]}</h3>
            <span>{planned?.plannedTime ? shortTime(planned.plannedTime) : "No scheduled time"}</span>
          </div>
          <div className="nt-meal-side">
            <strong>{formatNumber(loggedKcal)} kcal</strong>
            <span className={`nt-pill ${isLogged ? "logged" : "planned"}`}>
              {isLogged ? "Logged" : "Not logged"}
            </span>
          </div>
        </div>

        {planned && (
          <p>
            Planned: {planned.meal?.name} · {formatNumber(planned.plannedKcal ?? 0)} kcal ·{" "}
            {planned.status.toLowerCase()}
          </p>
        )}

        {slotEntries.map((entry) => (
          <div className="nt-entry" key={entry.entryId}>
            <div>
              <strong>{entry.foodName}</strong>
              <span>
                {entry.portionG} g · {formatNumber(entry.kcal)} kcal · P {round1(entry.proteinG)} · F{" "}
                {round1(entry.fatG)} · C {round1(entry.carbsG)}
                {entry.planItemKey ? " · linked to plan" : ""}
              </span>
            </div>
            {editing?.entryId === entry.entryId ? (
              <div className="nt-entry-actions">
                <input
                  type="number"
                  aria-label={`Portion of ${entry.foodName}, g`}
                  value={editing.portion}
                  onChange={(e) => setEditing({ entryId: entry.entryId, portion: e.target.value })}
                />
                <button type="button" className="nt-link" onClick={() => saveEdit(entry)}>
                  Save
                </button>
                <button type="button" className="nt-link" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </div>
            ) : (
              <div className="nt-entry-actions">
                <button
                  type="button"
                  className="nt-icon-button"
                  aria-label={`Correct ${entry.foodName}`}
                  onClick={() => setEditing({ entryId: entry.entryId, portion: String(entry.portionG) })}
                >
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  className="nt-icon-button"
                  aria-label={`Remove ${entry.foodName}`}
                  onClick={() => removeEntry(entry)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )}
          </div>
        ))}

        <div className="nt-meal-bottom">
          <span>{isLogged ? `${formatNumber(loggedKcal)} kcal recorded` : "Not logged yet"}</span>
          <div className="nt-entry-actions">
            {isLogged && (
              <button
                className="nt-link"
                type="button"
                onClick={() => setSaveAs({ slot, name: "" })}
              >
                Save as meal
              </button>
            )}
            <button
              className="nt-link"
              onClick={() => {
                setMealSlot(slot);
                if (planned && canLink(planned)) setLinkKey(planned.itemKey);
                setTab("search");
                // bring the user to the search field of the Add food panel for this meal
                setTimeout(() => {
                  const field = document.getElementById("nt-search");
                  field?.scrollIntoView?.({ behavior: "smooth", block: "center" });
                  field?.focus();
                }, 0);
              }}
              type="button"
            >
              Add food
            </button>
          </div>
        </div>

        {saveAs?.slot === slot && (
          <div className="nt-saveas">
            <input
              aria-label="Saved meal name"
              placeholder="Meal name"
              value={saveAs.name}
              maxLength={100}
              onChange={(e) => setSaveAs({ slot, name: e.target.value })}
            />
            <button type="button" className="nt-link" onClick={saveSlotAsMeal}>
              Save
            </button>
            <button type="button" className="nt-link" onClick={() => setSaveAs(null)}>
              Cancel
            </button>
          </div>
        )}
      </div>
    );
  };

  const stat = (label: string, value: number, target: number | null | undefined, unit: string) => (
    <div className="nt-stat" key={label}>
      <span>{label}</span>
      <strong>
        {formatNumber(value)}
        {target != null ? ` / ${formatNumber(target)}` : ""} {unit}
      </strong>
      <div className="nt-bar">
        <div
          className="nt-bar-fill"
          style={{
            width: `${target ? Math.min(100, Math.max(0, (value / target) * 100)) : 0}%`,
          }}
        />
      </div>
    </div>
  );

  const consumed = summary?.consumed ?? { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 };
  const target = summary?.target;
  const remainingKcal = summary?.remaining.kcal;

  return (
    <div className="nutrition">
      <div className="nt-heading">
        <div>
          <h1>Nutrition</h1>
          <p>{formatLongDate(date)} · Logged and planned meals kept separate.</p>
        </div>
        <div className="nt-today">
          <CalendarDays size={14} />
          <button type="button" onClick={() => goToDate(todayIso())}>
            Today
          </button>
          <button type="button" aria-label="Previous day" onClick={() => goToDate(addDays(date, -1))}>
            <ChevronLeft size={14} />
          </button>
          <button type="button" aria-label="Next day" onClick={() => goToDate(addDays(date, 1))}>
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      <div className="nt-stats">
        {stat("Eaten", consumed.kcal, target?.kcal, "kcal")}
        {stat("Protein", consumed.proteinG, target?.proteinG, "g")}
        {stat("Fat", consumed.fatG, target?.fatG, "g")}
        {stat("Carbs", consumed.carbsG, target?.carbsG, "g")}
      </div>

      <div className="nt-layout">
        <section>
          <div className="nt-section-head">
            <h2>Diary and plan</h2>
            <Link className="nt-link" to={`/plan?date=${date}`}>
              Daily plan
            </Link>
          </div>

          {dayLoading && !error && (
            <p className="nt-hint" role="status" aria-busy="true">
              Loading your diary...
            </p>
          )}

          {!dayLoading && MEAL_SLOTS.map(renderMeal)}

          {!dayLoading && plannedMeals.length === 0 && entries.length === 0 && (
            <div className="nt-note">
              <Sparkles size={18} />
              <div>
                <strong>Your food diary is empty</strong>
                <p>Search for a food or add a meal manually to start tracking your nutrition.</p>
              </div>
            </div>
          )}

          <div className="nt-note">
            <Sparkles size={18} />
            <div>
              <strong>
                {remainingKcal == null
                  ? "Set a daily energy target in Settings to see what is left."
                  : remainingKcal >= 0
                    ? `${formatNumber(remainingKcal)} kcal left to reach your target`
                    : `${formatNumber(-remainingKcal)} kcal above your target`}
              </strong>
              <p>
                {recoveryRequired
                  ? "Your day has changed significantly. Review the recovery proposal for the rest of your plan."
                  : "Your logged meals are saved separately from the remaining planned meals."}
              </p>
              {recoveryRequired && plan && (
                <Link to={`/recovery/${plan.planId}`} className="nt-link">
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
                <label htmlFor="nt-search">Name or brand</label>
                <div className="nt-input-wrap">
                  <input
                    id="nt-search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search foods..."
                    maxLength={100}
                  />
                  <Search size={13} />
                </div>

                <p className="nt-hint">
                  {query.length < 2 ? "Type at least 2 characters · values per 100 g" : "Results · per 100 g"}
                </p>
                {searching && (
                  <p className="nt-hint" role="status" aria-busy="true">
                    Searching...
                  </p>
                )}
                {providerNote && query.length >= 2 && !searching && (
                  <p className="nt-hint" role="status">
                    {providerNote}
                  </p>
                )}
                {providerStatus === "NOT_REQUESTED" && query.length >= 2 && (
                  <button className="nt-link" type="button" disabled={externalBusy} onClick={searchExternal}>
                    {externalBusy ? "Searching Open Food Facts..." : "Search packaged products (Open Food Facts)"}
                  </button>
                )}

                {visibleFoods.map((food) => (
                  <button
                    className={`nt-result ${selectedFood?.foodId === food.foodId ? "active" : ""}`}
                    key={food.foodId}
                    onClick={() => setSelectedFood(food)}
                    type="button"
                  >
                    <div>
                      <strong>{food.name}</strong>
                      <span>
                        {food.kcalPer100g} kcal · P {food.proteinPer100g} · F {food.fatPer100g} · C{" "}
                        {food.carbsPer100g}
                        {food.attribution ? ` · ${food.attribution}` : ""}
                      </span>
                    </div>
                    {selectedFood?.foodId === food.foodId ? <CircleCheck size={16} /> : <Plus size={14} />}
                  </button>
                ))}

                {query.length >= 2 && !searching && visibleFoods.length === 0 && !providerNote && (
                  <p className="nt-hint">No matching foods found.</p>
                )}
              </div>
            ) : (
              <div>
                <label htmlFor="nt-manual-name">Food or meal name</label>
                <input
                  id="nt-manual-name"
                  value={manualName}
                  maxLength={200}
                  onChange={(event) => setManualName(event.target.value)}
                  placeholder="For example, homemade soup"
                />
                <label htmlFor="nt-manual-kcal">Calories per 100 g</label>
                <input
                  id="nt-manual-kcal"
                  type="number"
                  min="0"
                  value={manualKcal}
                  onChange={(event) => setManualKcal(event.target.value)}
                  placeholder="kcal"
                />
                <label htmlFor="nt-manual-protein">Protein per 100 g</label>
                <input
                  id="nt-manual-protein"
                  type="number"
                  min="0"
                  value={manualProtein}
                  onChange={(event) => setManualProtein(event.target.value)}
                />
                <label htmlFor="nt-manual-fat">Fat per 100 g</label>
                <input
                  id="nt-manual-fat"
                  type="number"
                  min="0"
                  value={manualFat}
                  onChange={(event) => setManualFat(event.target.value)}
                />
                <label htmlFor="nt-manual-carbs">Carbs per 100 g</label>
                <input
                  id="nt-manual-carbs"
                  type="number"
                  min="0"
                  value={manualCarbs}
                  onChange={(event) => setManualCarbs(event.target.value)}
                />
              </div>
            )}

            <div className="nt-row">
              <div>
                <label htmlFor="nt-amount">Amount (g)</label>
                <input
                  id="nt-amount"
                  type="number"
                  min="1"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </div>
              <div>
                <label htmlFor="nt-slot">Meal</label>
                <select
                  id="nt-slot"
                  value={mealSlot}
                  onChange={(event) => setMealSlot(event.target.value as MealSlot)}
                >
                  {MEAL_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      {SLOT_LABELS[slot]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {linkable.length > 0 && (
              <>
                <label htmlFor="nt-link">Planned meal</label>
                <select id="nt-link" value={effectiveLink} onChange={(e) => setLinkKey(e.target.value)}>
                  <option value="">Not linked to the plan</option>
                  {linkable.map((i) => (
                    <option key={i.itemKey} value={i.itemKey}>
                      {i.meal?.name} ({formatNumber(i.plannedKcal ?? 0)} kcal)
                      {i.status === "COMPLETED" ? " · eaten" : ""}
                    </option>
                  ))}
                </select>
              </>
            )}

            <div className="nt-draft">
              <span>Draft · not logged</span>
              <strong>{formatNumber(draft.kcal)} kcal</strong>
            </div>

            {error && (
              <p className="nt-text" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <p className="nt-hint" role="status">
                {notice}
              </p>
            )}

            <button className="nt-primary" onClick={handleAddFood} disabled={saving} type="button">
              <Plus size={14} />
              {saving ? "Saving..." : "Add to diary"}
            </button>
          </div>

          {recent.length > 0 && (
            <div className="nt-panel">
              <h2 className="nt-small-title">
                <HistoryIcon size={14} /> Recent foods
              </h2>
              {recent.map((entry) => (
                <button
                  key={entry.entryId}
                  type="button"
                  className="nt-result"
                  disabled={saving}
                  onClick={() => logRecent(entry)}
                >
                  {/* WCAG 2.5.3: the accessible name starts with the action and contains the visible text */}
                  <span className="visually-hidden">Log again: </span>
                  <div>
                    <strong>{entry.foodName}</strong>
                    <span>
                      {entry.portionG} g · {formatNumber(entry.kcal)} kcal
                    </span>
                  </div>
                  <Plus size={14} />
                </button>
              ))}
            </div>
          )}

          <div className="nt-panel">
            <h2 className="nt-small-title">
              <Bookmark size={14} /> Saved meals
            </h2>
            {savedMeals.length === 0 ? (
              <p className="nt-text">
                Log a meal, then use "Save as meal" to add it again with one click.
              </p>
            ) : (
              savedMeals.map((meal) => (
                <button
                  key={meal.savedMealId}
                  type="button"
                  className="nt-result"
                  disabled={saving}
                  onClick={() => logSaved(meal)}
                >
                  <span className="visually-hidden">Log saved meal: </span>
                  <div>
                    <strong>{meal.name}</strong>
                    <span>
                      {meal.items.length} items · {formatNumber(meal.totals.kcal)} kcal
                    </span>
                  </div>
                  <Plus size={14} />
                </button>
              ))
            )}
            <p className="nt-hint">Recent foods and saved meals are added to the meal selected above.</p>
          </div>

          <p className="nt-disclaimer">
            Nutrition values are estimates. Manual entries use the values you provide per 100 g.
          </p>
        </aside>
      </div>

      <p className="nt-footer">VEYA · Reach your goals at your own pace</p>
    </div>
  );
}

export default Nutrition;