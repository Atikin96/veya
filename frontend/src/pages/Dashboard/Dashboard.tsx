import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  CircleCheck,
  Dumbbell,
  Info,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import "./Dashboard.css";
import dinner from "../../assets/images/dinner.png";
import { useAuth } from "../../auth/AuthContext";
import { planApi } from "../../api/plan.api";
import { toApiError } from "../../api/errors";
import { SLOT_LABELS, type DaySummary, type PlanItem } from "../../api/types";
import { addDays, formatLongDate, shortTime, todayIso } from "../../utils/date";
import { CHANGE_REASONS, STATUS_LABELS, byTime } from "../../utils/plan-labels";

/** Monday-to-Sunday week that contains the date. */
function weekOf(iso: string): string[] {
  const [y, m, d] = iso.split("-").map(Number);
  const offset = (new Date(y, m - 1, d).getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => addDays(iso, i - offset));
}

function dayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return `${date.toLocaleDateString("en-US", { weekday: "short" })} ${date.getDate()}`;
}

function kcal(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

type Loaded = { date: string; summary: DaySummary | null; error: string };

/**
 * US-20 day dashboard for the selected date: planned and actual nutrition, remaining totals, planned and completed
 * activity and the active plan version, all from GET /api/v1/days/{date}/summary. Recovery is offered only when the
 * server reports recoveryRequired (US-15).
 *
 * The heading and the date strip keep one position in the tree in every state (loading, error, empty, loaded), so a
 * date chosen while a summary is still loading is never lost; a late response for a previously selected date is
 * ignored because each result remembers the date it belongs to.
 */
function Dashboard() {
  const [params, setParams] = useSearchParams();
  const date = params.get("date") ?? todayIso();
  const { account } = useAuth();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let active = true;
    planApi
      .getDaySummary(date)
      .then((summary) => active && setLoaded({ date, summary, error: "" }))
      .catch(
        (e: unknown) =>
          active &&
          setLoaded({ date, summary: null, error: toApiError(e).message }),
      );
    return () => {
      active = false;
    };
  }, [date]);

  const current = loaded?.date === date ? loaded : null;
  const summary = current?.summary ?? null;
  const today = todayIso();
  const displayName = account?.email ?? "there";
  const welcome =
    summary !== null &&
    date === today &&
    summary.plan === null &&
    summary.nutrition.consumedKcal === 0 &&
    summary.activity.completedWorkoutMin === 0;

  return (
    <div className="dashboard">
      <div className="dashboard-heading">
        <div className="dashboard-heading-info">
          <h1>
            {welcome
              ? `Welcome to VEYA, ${displayName}!`
              : `Hello, ${displayName}`}
          </h1>
          <p>Your plan fits your life, not the other way around.</p>
        </div>
        {welcome ? (
          <div className="dashboard-actions">
            <Link to={`/plan/create?date=${date}`} className="add-entry-button">
              + Create my plan
            </Link>
            <Link to="/nutrition" className="add-entry-button">
              + Add first meal
            </Link>
          </div>
        ) : (
          <Link to={`/nutrition?date=${date}`} className="add-entry-button">
            + Add entry
          </Link>
        )}
      </div>

      <div className="dashboard-date">
        <div className="dashboard-date-info">
          <h2>{formatLongDate(date)}</h2>
          <p className="selected-date">
            {date === today
              ? "Today"
              : date < today
                ? "Past day"
                : "Upcoming day"}
          </p>
        </div>
        <div className="week-calendar">
          {weekOf(date).map((day) => (
            <button
              key={day}
              type="button"
              className={`day-item ${day === date ? "active" : ""}`}
              aria-pressed={day === date}
              onClick={() => setParams({ date: day })}
            >
              <span>{dayLabel(day)}</span>
            </button>
          ))}
          <input
            className="calendar-input"
            type="date"
            aria-label="Dashboard date"
            value={date}
            onChange={(e) =>
              e.target.value && setParams({ date: e.target.value })
            }
          />
        </div>
      </div>

      {current?.error ? (
        <p className="app-error" role="alert">
          {current.error}
        </p>
      ) : !summary ? (
        <p aria-busy="true">Loading your day...</p>
      ) : welcome ? (
        <WelcomeCard date={date} />
      ) : (
        <DayContent date={date} summary={summary} />
      )}
    </div>
  );
}

function WelcomeCard({ date }: { date: string }) {
  return (
    <>
      <section className="welcome-card">
        <div className="welcome-icon">
          <Dumbbell size={28} />
        </div>
        <span className="welcome-eyebrow">YOUR DAY STARTS HERE</span>
        <h2>Make your first day count.</h2>
        <p>
          Create a plan for today or add a meal to your food diary. VEYA
          compares what you planned with what you actually did and helps you
          adjust the rest of the day.
        </p>
        <Link to={`/plan/create?date=${date}`} className="welcome-button">
          Create your daily plan →
        </Link>
        <Link to="/nutrition" className="welcome-button">
          Open nutrition diary →
        </Link>
        <div className="welcome-features">
          <div>
            <CircleCheck size={17} />
            <span>Track your meals</span>
          </div>
          <div>
            <RefreshCw size={17} />
            <span>Adapt your daily plan</span>
          </div>
          <div>
            <SlidersHorizontal size={17} />
            <span>Stay flexible</span>
          </div>
        </div>
      </section>
      <footer className="dashboard-footer">
        <p>VEYA · Reach your goals at your own pace</p>
      </footer>
    </>
  );
}

function DayContent({ date, summary }: { date: string; summary: DaySummary }) {
  const { plan, nutrition, activity } = summary;
  const items = [...(plan?.items ?? [])].sort(byTime);
  const meals = items.filter((i) => i.itemType === "MEAL");
  const workouts = items.filter((i) => i.itemType === "WORKOUT");
  const nextMeal = meals.find((i) => i.status === "PLANNED");
  const target = nutrition.targetKcal;
  const ring = target
    ? Math.min(nutrition.consumedKcal / target, 1) * 301.6
    : 0;
  const activityShare =
    activity.plannedWorkoutMin > 0
      ? Math.min(activity.completedWorkoutMin / activity.plannedWorkoutMin, 1) *
        100
      : 0;

  return (
    <>
      {plan?.recoveryRequired && (
        <section className="recovery-card">
          <div className="recovery-card-content">
            <Info className="recovery-card-icon" size={20} />
            <div className="recovery-card-heading">
              <h2>Your daily plan needs an adjustment.</h2>
              <p>
                Your logged meals stay unchanged. Review a proposal for the
                remaining items of the day.
              </p>
            </div>
            <Link
              to={`/recovery/${plan.planId}`}
              className="recovery-review-button"
            >
              Review the rest of the day
            </Link>
          </div>
        </section>
      )}

      <section className="dashboard-summary">
        <div className="card nutrition-card">
          <h2 className="card-title">Daily nutrition</h2>
          <div className="calories-info">
            <div className="calories-chart">
              <svg
                viewBox="0 0 120 120"
                className="calories-circle"
                aria-hidden="true"
              >
                <circle className="calories-circle-bg" cx="60" cy="60" r="48" />
                <circle
                  className="calories-circle-progress"
                  cx="60"
                  cy="60"
                  r="48"
                  style={{ strokeDasharray: `${ring} 301.6` }}
                />
              </svg>
              <div className="calories-chart-center">
                <strong>{kcal(nutrition.consumedKcal)}</strong>
                <span>eaten, kcal</span>
              </div>
            </div>
            <div className="remaining-info">
              <span>Remaining</span>
              {target != null && nutrition.remainingKcal != null ? (
                <>
                  <strong>{kcal(nutrition.remainingKcal)}</strong>
                  <span>of {kcal(target)} kcal goal</span>
                </>
              ) : (
                <>
                  <strong>—</strong>
                  <Link to="/settings">Set your energy goal</Link>
                </>
              )}
            </div>
          </div>
          <div className="macros">
            <div className="macro-value">
              <span>Planned for the day</span>
              <span>{kcal(nutrition.plannedKcal)} kcal</span>
            </div>
            <div className="macro-value">
              <span>Protein</span>
              <span>{Math.round(nutrition.consumedProteinG)} g</span>
            </div>
            <div className="macro-value">
              <span>Fat</span>
              <span>{Math.round(nutrition.consumedFatG)} g</span>
            </div>
            <div className="macro-value">
              <span>Carbs</span>
              <span>{Math.round(nutrition.consumedCarbsG)} g</span>
            </div>
          </div>
        </div>

        <div className="card meals-card">
          <div className="meals-header">
            <h2 className="card-title">Planned meals</h2>
            <Link to={`/nutrition?date=${date}`} className="meals-link">
              Go to diary →
            </Link>
          </div>
          <div className="meals-list">
            {meals.length > 0 ? (
              meals.map((item) => <MealRow key={item.itemKey} item={item} />)
            ) : (
              <p className="meal-description">
                {plan ? "This plan has no meals." : "No plan for this day yet."}
              </p>
            )}
          </div>
          <p className="meals-footer">
            {plan
              ? `${summary.openItems} ${summary.openItems === 1 ? "item" : "items"} still open`
              : `${kcal(nutrition.consumedKcal)} kcal logged without a plan`}
          </p>
        </div>

        <div className="card movement-card">
          <h2 className="card-title">Movement</h2>
          {workouts.length > 0 ? (
            workouts.map((w) => (
              <div className="workout" key={w.itemKey}>
                <div className="workout-top">
                  <Dumbbell size={18} className="workout-icon" />
                  <span
                    className={`meal-status ${w.status === "PLANNED" ? "planned" : "logged"}`}
                  >
                    {STATUS_LABELS[w.status]}
                  </span>
                </div>
                <h3>{w.exercise?.name ?? "Workout"}</h3>
                <p>
                  {shortTime(w.plannedTime) || "Any time"} ·{" "}
                  {w.durationMin ?? "—"} min
                </p>
              </div>
            ))
          ) : (
            <p className="meal-description">No workout planned.</p>
          )}
          <div className="activity">
            <div className="activity-row">
              <CircleCheck size={18} className="activity-icon" />
              <div>
                <h4>Activity</h4>
                <p>
                  {activity.completedWorkoutMin} of {activity.plannedWorkoutMin}{" "}
                  planned minutes done
                </p>
              </div>
            </div>
            <div
              className="progress"
              role="progressbar"
              aria-label="Completed workout minutes"
              aria-valuemin={0}
              aria-valuemax={activity.plannedWorkoutMin}
              aria-valuenow={activity.completedWorkoutMin}
            >
              <div
                className="progress-fill protein-fill"
                style={{ width: `${activityShare}%` }}
              />
            </div>
            <Link to={`/workouts?date=${date}`} className="outline-button">
              Open activity log
            </Link>
          </div>
        </div>
      </section>

      <section className="dashboard-next">
        <div className="card next-meal-card">
          <img className="next-meal-image" src={dinner} alt="" />
          <div className="next-meal-info">
            {!plan ? (
              <>
                <span className="next-meal-badge">Your next step</span>
                <h2>No plan for this day</h2>
                <p>
                  Create a plan from a suggested menu and add your workouts.
                </p>
                <Link
                  to={`/plan/create?date=${date}`}
                  className="outline-button"
                >
                  Create a plan
                </Link>
              </>
            ) : nextMeal ? (
              <>
                <span className="next-meal-badge">
                  Next ·{" "}
                  {nextMeal.mealSlot ? SLOT_LABELS[nextMeal.mealSlot] : "Meal"}
                  {nextMeal.plannedTime
                    ? ` at ${shortTime(nextMeal.plannedTime)}`
                    : ""}
                </span>
                <h2>{nextMeal.meal?.name ?? "Planned meal"}</h2>
                <p>{kcal(nextMeal.plannedKcal ?? 0)} kcal</p>
                <Link
                  to={`/plan/${plan.planId}/items/${nextMeal.itemKey}/replace`}
                  className="outline-button with-icon"
                >
                  <RefreshCw size={14} />
                  Replace meal
                </Link>
              </>
            ) : (
              <>
                <span className="next-meal-badge">Daily plan</span>
                <h2>No planned meals left</h2>
                <p>Your diary shows what you actually ate.</p>
                <Link to={`/nutrition?date=${date}`} className="outline-button">
                  Open diary
                </Link>
              </>
            )}
          </div>
        </div>

        <aside className="plans-card">
          <div className="plans-title">
            <SlidersHorizontal size={16} />
            <h3>
              {plan ? `Plan version ${plan.activeVersion}` : "Day conditions"}
            </h3>
          </div>
          <p className="plans-text">
            {plan
              ? `Active version: ${CHANGE_REASONS[plan.changeReason]}. Changed time, ingredients or equipment? Update today's conditions.`
              : "Tell VEYA how much time you have and what is available before you plan the day."}
          </p>
          <Link to="/settings?tab=day" className="plans-link">
            Update day conditions →
          </Link>
          {plan && (
            <Link to={`/plan?date=${date}`} className="plans-link">
              Open the plan →
            </Link>
          )}
        </aside>
      </section>

      <footer className="dashboard-footer">
        <p>
          Calories and macros are estimates; you can correct them in the diary.
        </p>
        <p>VEYA · Reach your goals at your own pace</p>
      </footer>
    </>
  );
}

function MealRow({ item }: { item: PlanItem }) {
  return (
    <div className="meal-item">
      <div className="meal-main">
        <div className="meal-title">
          <span className="meal-name">
            {item.mealSlot ? SLOT_LABELS[item.mealSlot] : "Meal"}
          </span>
          <span className="meal-hour">
            {shortTime(item.plannedTime) || "—"}
          </span>
        </div>
        <p className="meal-description">{item.meal?.name ?? "Planned meal"}</p>
      </div>
      <div className="meal-side">
        <span className="meal-calories">{kcal(item.plannedKcal ?? 0)}</span>
        <span
          className={`meal-status ${item.status === "PLANNED" ? "planned" : "logged"}`}
        >
          {STATUS_LABELS[item.status]}
        </span>
      </div>
    </div>
  );
}

export default Dashboard;
