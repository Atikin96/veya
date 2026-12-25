import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import "./History.css";
import { planApi } from "../../api/plan.api";
import { nutritionApi } from "../../api/nutrition.api";
import { workoutsApi } from "../../api/workouts.api";
import { toApiError } from "../../api/errors";
import { SLOT_LABELS, type ActivityEntry, type DaySummary, type FoodEntry } from "../../api/types";
import { addDays, formatLongDate, shortTime, todayIso } from "../../utils/date";
import { CHANGE_REASONS, STATUS_LABELS, byTime } from "../../utils/plan-labels";

const ACTIVITY_LABELS: Record<ActivityEntry["status"], string> = {
  COMPLETED: "Completed",
  SKIPPED: "Skipped",
  CHANGED: "Changed",
};

interface DayRecords {
  summary: DaySummary;
  foods: FoodEntry[];
  activities: ActivityEntry[];
}

function kcal(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function loggedAt(instant: string): string {
  return new Date(instant).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Review of one selected day (US-20): the active plan version with item statuses next to what was actually logged
 * (diary US-06, activity records US-13). Confirmed records stay distinct from planned items. Browsing past plan
 * versions and recovery decisions across dates is US-21 (Should, post-MVP) and is not offered here.
 */
function History() {
  const [params, setParams] = useSearchParams();
  const date = params.get("date") ?? todayIso();
  return <DayReview key={date} date={date} onDate={(d) => setParams({ date: d })} />;
}

function DayReview({ date, onDate }: { date: string; onDate: (date: string) => void }) {
  const [records, setRecords] = useState<DayRecords | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([planApi.getDaySummary(date), nutritionApi.getFoodEntries(date), workoutsApi.getActivityEntries(date)])
      .then(([summary, foods, activities]) => active && setRecords({ summary, foods, activities }))
      .catch((e: unknown) => active && setError(toApiError(e).message));
    return () => {
      active = false;
    };
  }, [date]);

  const today = todayIso();

  return (
    <div className="history">
      <div className="hs-heading">
        <div>
          <h1>Day review</h1>
          <p>What you planned and what you actually logged, for the day you choose.</p>
        </div>
      </div>

      <div className="hs-toolbar">
        <div className="hs-tabs">
          <button type="button" aria-label="Previous day" onClick={() => onDate(addDays(date, -1))}>
            <ChevronLeft size={14} />
          </button>
          <button type="button" className="active" aria-current="date">
            {date === today ? "Today" : formatLongDate(date)}
          </button>
          <button
            type="button"
            aria-label="Next day"
            disabled={date >= today}
            onClick={() => onDate(addDays(date, 1))}
          >
            <ChevronRight size={14} />
          </button>
        </div>
        <label className="hs-period">
          <CalendarDays size={14} />
          <input
            type="date"
            aria-label="Review date"
            value={date}
            max={today}
            onChange={(e) => e.target.value && onDate(e.target.value)}
          />
        </label>
      </div>

      {error && (
        <p className="app-error" role="alert">
          {error}
        </p>
      )}
      {!error && !records && <p aria-busy="true">Loading the day...</p>}
      {records && <DayContent date={date} records={records} />}

      <p className="hs-footer">VEYA · Reach your goals at your own pace</p>
    </div>
  );
}

function DayContent({ date, records }: { date: string; records: DayRecords }) {
  const { summary, foods, activities } = records;
  const { plan, nutrition, activity } = summary;
  const items = [...(plan?.items ?? [])].sort(byTime);
  const sortedFoods = [...foods].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const sortedActivities = [...activities].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  /** Food and activity records of the day in the order they were logged. */
  const logged = [
    ...sortedFoods.map((entry) => ({ kind: "food" as const, entry })),
    ...sortedActivities.map((entry) => ({ kind: "activity" as const, entry })),
  ].sort((a, b) => a.entry.createdAt.localeCompare(b.entry.createdAt));

  return (
    <>
      <div className="hs-top">
        <div className="hs-card">
          <h2>Nutrition</h2>
          <div className="hs-weights">
            <div>
              <strong className="hs-big">{kcal(nutrition.consumedKcal)}</strong>
              <span>kcal logged</span>
            </div>
            <div>
              <strong>{kcal(nutrition.plannedKcal)}</strong>
              <span>kcal planned</span>
            </div>
            <div>
              <strong>{nutrition.targetKcal != null ? kcal(nutrition.targetKcal) : "—"}</strong>
              <span>kcal goal</span>
            </div>
          </div>
          <p className="hs-small">
            Protein {Math.round(nutrition.consumedProteinG)} g · fat {Math.round(nutrition.consumedFatG)} g · carbs{" "}
            {Math.round(nutrition.consumedCarbsG)} g
            {nutrition.remainingKcal != null && ` · ${kcal(nutrition.remainingKcal)} kcal remaining`}
          </p>
        </div>

        <div className="hs-card">
          <h2>Activity and plan</h2>
          <div className="hs-weights">
            <div>
              <strong className="hs-big">{activity.completedWorkoutMin}</strong>
              <span>min done</span>
            </div>
            <div>
              <strong>{activity.plannedWorkoutMin}</strong>
              <span>min planned</span>
            </div>
            <div>
              <strong>{plan ? `v${plan.activeVersion}` : "—"}</strong>
              <span>plan version</span>
            </div>
          </div>
          <p className="hs-small">
            {plan
              ? `Active version: ${CHANGE_REASONS[plan.changeReason]}. ${summary.openItems} ${summary.openItems === 1 ? "item" : "items"} still open.`
              : "No plan was saved for this day."}
          </p>
        </div>
      </div>

      <div className="hs-bottom">
        <section>
          <div className="hs-section-head">
            <h2>Planned</h2>
            {plan && (
              <Link className="hs-link" to={`/plan?date=${date}`}>
                Open the plan
              </Link>
            )}
          </div>
          <div className="hs-card hs-day">
            {items.length === 0 ? (
              <p>{plan ? "This plan has no items." : "Nothing was planned for this day."}</p>
            ) : (
              items.map((item) => (
                <div className="hs-entry" key={item.itemKey}>
                  <span className="hs-time">{shortTime(item.plannedTime) || "—"}</span>
                  <span className="hs-entry-name">
                    {item.itemType === "MEAL"
                      ? `${item.mealSlot ? SLOT_LABELS[item.mealSlot] : "Meal"} · ${item.meal?.name ?? "Meal"}`
                      : `${item.exercise?.name ?? "Workout"} · ${item.durationMin ?? "—"} min`}
                  </span>
                  <span className={`hs-pill ${item.status === "COMPLETED" ? "success" : item.status === "PLANNED" ? "gray" : "warning"}`}>
                    {STATUS_LABELS[item.status]}
                  </span>
                  <strong>{item.plannedKcal != null ? `${kcal(item.plannedKcal)} kcal` : ""}</strong>
                </div>
              ))
            )}
            {plan?.recoveryRequired && (
              <p className="hs-small">
                A significant deviation is open for this day.{" "}
                <Link to={`/recovery/${plan.planId}`}>Review a recovery proposal</Link>
              </p>
            )}
          </div>
        </section>

        <section>
          <div className="hs-section-head">
            <h2>Logged</h2>
            <Link className="hs-link" to={`/nutrition?date=${date}`}>
              Open the diary
            </Link>
          </div>
          <div className="hs-card hs-day">
            {sortedFoods.length === 0 && sortedActivities.length === 0 && <p>Nothing was logged for this day.</p>}
            {logged.map(({ kind, entry }) =>
              kind === "food" ? (
                <div className="hs-entry" key={entry.entryId}>
                  <span className="hs-time">{loggedAt(entry.createdAt)}</span>
                  <span className="hs-entry-name">
                    {SLOT_LABELS[entry.mealSlot]} · {entry.foodName} · {Math.round(entry.portionG)} g
                  </span>
                  <strong>{kcal(entry.kcal)} kcal</strong>
                </div>
              ) : (
                <div className="hs-entry" key={entry.entryId}>
                  <span className="hs-time">{loggedAt(entry.createdAt)}</span>
                  <span className="hs-entry-name">
                    {entry.exerciseName} · {ACTIVITY_LABELS[entry.status]}
                  </span>
                  <strong>{entry.durationMin != null ? `${entry.durationMin} min` : "—"}</strong>
                </div>
              ),
            )}
            <div className="hs-day-footer">
              <span>
                {sortedFoods.length} food {sortedFoods.length === 1 ? "entry" : "entries"}
              </span>
              <span>
                {sortedActivities.length} activity {sortedActivities.length === 1 ? "record" : "records"}
              </span>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

export default History;
