
import { useState } from "react";
import "./Dashboard.css";
import { Link } from "react-router-dom";
import {
  CalendarDays,
  Info,
  Dumbbell,
  CircleCheck,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import dinner from "../../assets/images/dinner.png";
import { readMockDatabase } from "../../api/mock/mock-storage";
import { getCurrentMockAccount } from "../../api/mock/mock-account.storage";

const targetMacros = {
  kcal: 2000,
  proteinG: 120,
  fatG: 65,
  carbsG: 230,
};

function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDate(dateKey: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day, 12).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function Dashboard() {
  const [database] = useState(() => readMockDatabase());

  const plan = database.plan;
  const hasPlan = plan.items.length > 0;
  const account = getCurrentMockAccount();
  const displayName = account?.name.split(" ")[0] || "there";

  const isNewUser =
    database.foodEntries.length === 0 && plan.items.length === 0;

  const entries = database.foodEntries.filter(
    (entry) => entry.date === plan.date,
  );

  const consumed = entries.reduce(
    (total, entry) => ({
      kcal: total.kcal + entry.kcal,
      proteinG: total.proteinG + entry.proteinG,
      fatG: total.fatG + entry.fatG,
      carbsG: total.carbsG + entry.carbsG,
    }),
    { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 },
  );

  const macros = [
    {
      name: "Protein",
      eaten: Math.round(consumed.proteinG),
      goal: targetMacros.proteinG,
      fill: "protein-fill",
    },
    {
      name: "Fat",
      eaten: Math.round(consumed.fatG),
      goal: targetMacros.fatG,
      fill: "fat-fill",
    },
    {
      name: "Carbs",
      eaten: Math.round(consumed.carbsG),
      goal: targetMacros.carbsG,
      fill: "carbs-fill",
    },
  ];

  const mealItems = plan.items
    .filter((item) => item.itemType === "MEAL")
    .sort((a, b) => (a.plannedTime ?? "").localeCompare(b.plannedTime ?? ""));

  const meals =
    mealItems.length > 0
      ? mealItems.map((item) => {
          const linkedEntries = entries.filter(
            (entry) => entry.planItemKey === item.itemKey,
          );

          const matchingEntries =
            linkedEntries.length > 0
              ? linkedEntries
              : entries.filter((entry) => entry.mealSlot === item.mealSlot);

          const isLogged =
            item.status === "COMPLETED" || matchingEntries.length > 0;

          const loggedCalories = matchingEntries.reduce(
            (sum, entry) => sum + entry.kcal,
            0,
          );

          return {
            name: item.mealSlot
              ? item.mealSlot.charAt(0) +
                item.mealSlot.slice(1).toLowerCase()
              : "Meal",
            time: item.plannedTime?.slice(0, 5) ?? "—",
            description: isLogged
              ? matchingEntries.map((entry) => entry.foodName).join(", ")
              : (item.meal?.name ?? "Planned meal"),
            calories: isLogged ? loggedCalories : (item.plannedKcal ?? 0),
            status: isLogged ? "logged" : "planned",
            warning: undefined as string | undefined,
          };
        })
      : entries.map((entry) => ({
          name: entry.mealSlot
            ? entry.mealSlot.charAt(0) +
              entry.mealSlot.slice(1).toLowerCase()
            : "Meal",
          time: "Logged",
          description: entry.foodName,
          calories: entry.kcal,
          status: "logged",
          warning: undefined as string | undefined,
        }));

  const remainingPlannedKcal = plan.items
    .filter(
      (item) =>
        item.itemType === "MEAL" &&
        (item.status === "PLANNED" || item.status === "CHANGED"),
    )
    .reduce((sum, item) => sum + (item.plannedKcal ?? 0), 0);

  const forecastKcal = consumed.kcal + remainingPlannedKcal;

  const nextMeal = plan.items
    .filter(
      (item) =>
        item.itemType === "MEAL" &&
        (item.status === "PLANNED" || item.status === "CHANGED"),
    )
    .sort((a, b) =>
      (a.plannedTime ?? "").localeCompare(b.plannedTime ?? ""),
    )[0];

  const workout = plan.items.find(
    (item) =>
      item.itemType === "WORKOUT" &&
      (item.status === "PLANNED" || item.status === "CHANGED"),
  );

  const [year, month, day] = plan.date.split("-").map(Number);
  const planDate = new Date(year, month - 1, day, 12);
  const monday = new Date(planDate);
  monday.setDate(planDate.getDate() - ((planDate.getDay() + 6) % 7));

  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);

    return {
      label: `${date.toLocaleDateString("en-US", {
        weekday: "short",
      })} ${date.getDate()}`,
      date: toDateKey(date),
    };
  });

  if (isNewUser) {
    return (
      <div className="dashboard">
        <div className="dashboard-heading">
          <div className="dashboard-heading-info">
            <h1>Welcome to VEYA, {displayName}!</h1>
            <p>Your plan fits your life, not the other way around.</p>
          </div>

          <div className="dashboard-actions">
            <Link to="/plan/create" className="add-entry-button">
              + Create my plan
            </Link>
            <Link to="/nutrition" className="add-entry-button">
              + Add first meal
            </Link>
          </div>
        </div>

        <div className="dashboard-date">
          <div className="dashboard-date-info">
            <h2>{formatDate(plan.date)}</h2>
            <p className="selected-date">Your first day with VEYA</p>
          </div>
        </div>

        <section className="welcome-card">
          <div className="welcome-icon">
            <Dumbbell size={28} />
          </div>

          <span className="welcome-eyebrow">YOUR JOURNEY STARTS HERE</span>

          <h2>Make your first day count.</h2>

          <p>
            Start by adding a meal to your food diary. VEYA will help you track
            your nutrition and build a plan that adapts to your everyday life.
          </p>

          <Link to="/nutrition" className="welcome-button">
            Open nutrition diary →
          </Link>

          <Link to="/plan/create" className="welcome-button">
            Create your daily plan →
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
          <p>
            Your nutrition and activity data will appear here as you use VEYA.
          </p>
          <p>VEYA · Reach your goals at your own pace</p>
        </footer>
      </div>
    );
  }

  return (
    <div className="dashboard">
      <div className="dashboard-heading">
        <div className="dashboard-heading-info">
          <h1>Good afternoon, {displayName}</h1>
          <p>Your plan fits your life, not the other way around.</p>
        </div>
        <Link to="/nutrition" className="add-entry-button">
          + Add entry
        </Link>
      </div>

      <div className="dashboard-date">
        <div className="dashboard-date-info">
          <h2>{formatDate(plan.date)}</h2>
          <p className="selected-date">
            {planDate.toLocaleDateString("en-US", {
              weekday: "long",
            })}
            {" · Today"}
          </p>
        </div>

        <div className="week-calendar">
          {days.map((day) => (
            <button
              key={day.date}
              className={`day-item ${day.date === plan.date ? "active" : ""}`}
              type="button"
            >
              <span>{day.label}</span>
            </button>
          ))}
          <button
            className="calendar-button"
            aria-label="Open calendar"
            type="button"
          >
            <CalendarDays size={18} />
          </button>
        </div>
      </div>

      {plan.recoveryRequired && (
        <section className="recovery-card">
          <div className="recovery-card-content">
            <Info className="recovery-card-icon" size={20} />
            <div className="recovery-card-heading">
              <h2>Your daily plan needs an adjustment.</h2>
              <p>
                Your logged meals stay unchanged. Review suggestions for the
                remaining items in your plan.
              </p>
            </div>
            <Link
              to="/nutrition/plan-review"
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
              <svg viewBox="0 0 120 120" className="calories-circle">
                <circle className="calories-circle-bg" cx="60" cy="60" r="48" />
                <circle
                  className="calories-circle-progress"
                  cx="60"
                  cy="60"
                  r="48"
                  style={{
                    strokeDasharray: `${
                      Math.min(consumed.kcal / targetMacros.kcal, 1) * 301.6
                    } 301.6`,
                  }}
                />
              </svg>
              <div className="calories-chart-center">
                <strong>
                  {Math.round(consumed.kcal).toLocaleString("en-US")}
                </strong>
                <span>eaten, kcal</span>
              </div>
            </div>

            <div className="remaining-info">
              <span>Remaining</span>
              <strong>
                {Math.round(targetMacros.kcal - consumed.kcal).toLocaleString(
                  "en-US",
                )}
              </strong>
              <span>
                of {targetMacros.kcal.toLocaleString("en-US")} kcal for today
              </span>
            </div>
          </div>

          <div className="macros">
            {macros.map((macro) => (
              <div className="macro" key={macro.name}>
                <div className="macro-value">
                  <span>{macro.name}</span>
                  <span>
                    {macro.eaten} / {macro.goal} g
                  </span>
                </div>
                <div className="progress">
                  <div
                    className={`progress-fill ${macro.fill}`}
                    style={{
                      width: `${Math.min(
                        (macro.eaten / macro.goal) * 100,
                        100,
                      )}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card meals-card">
          <div className="meals-header">
            <h2 className="card-title">Meals</h2>
            <Link to="/nutrition" className="meals-link">
              Go to diary →
            </Link>
          </div>

          <div className="meals-list">
            {meals.length > 0 ? (
              meals.map((meal, index) => (
                <div
                  className="meal-item"
                  key={`${meal.name}-${meal.time}-${index}`}
                >
                  <div className="meal-main">
                    <div className="meal-title">
                      <span className="meal-name">{meal.name}</span>
                      <span className="meal-hour">{meal.time}</span>
                    </div>
                    <p className="meal-description">
                      {meal.description}
                      {meal.warning && (
                        <>
                          {" "}
                          · <span className="meal-warning">{meal.warning}</span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="meal-side">
                    <span className="meal-calories">
                      {Math.round(meal.calories)}
                    </span>
                    <span className={`meal-status ${meal.status}`}>
                      {meal.status === "logged" ? "Logged" : "Planned"}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <p className="meal-description">
                No meals recorded yet. Add your first meal in the diary.
              </p>
            )}
          </div>

          <p className="meals-footer">
            {hasPlan
              ? `${Math.round(remainingPlannedKcal)} kcal still planned · daily forecast ${Math.round(forecastKcal).toLocaleString("en-US")} kcal`
              : `No meal plan yet · ${Math.round(consumed.kcal).toLocaleString("en-US")} kcal logged today`}
          </p>
        </div>

        <div className="card movement-card">
          <h2 className="card-title">Movement</h2>
          <div className="workout">
            <div className="workout-top">
              <Dumbbell size={18} className="workout-icon" />
              <span className={`meal-status ${workout ? "planned" : "logged"}`}>
                {workout ? "Planned" : "No upcoming workout"}
              </span>
            </div>
            <h3>{workout?.exercise?.name ?? "No workout planned"}</h3>
            <p>
              {workout
                ? `${workout.plannedTime?.slice(0, 5) ?? "Time not set"} · ${workout.durationMin ?? "—"} min`
                : "You can add an activity to your plan."}
            </p>
            <Link to="/workouts" className="outline-button">
              Open workout
            </Link>
          </div>
          <div className="activity">
            <div className="activity-row">
              <CircleCheck size={18} className="activity-icon" />
              <div>
                <h4>Daily activity</h4>
                <p>Keep moving at your own pace</p>
              </div>
            </div>
            <div className="progress">
              <div
                className="progress-fill protein-fill"
                style={{ width: workout ? "50%" : "100%" }}
              />
            </div>
            <p className="activity-caption">
              {workout
                ? "Your planned activity is still ahead"
                : "No pending workouts"}
            </p>
          </div>
        </div>
      </section>

      <section className="dashboard-next">
        <div className="card next-meal-card">
          <img
            className="next-meal-image"
            src={dinner}
            alt="Meal illustration"
          />
          <div className="next-meal-info">
            {!hasPlan ? (
              <>
                <span className="next-meal-badge">Your next step</span>
                <h2>Your personal plan starts here</h2>
                <p>
                  Your logged meals are saved. Create your daily plan when
                  you're ready.
                </p>
                <div className="dashboard-actions">
                  <Link to="/plan/create" className="outline-button">
                    Create my daily plan
                  </Link>
                  <Link to="/workouts" className="outline-button">
                    Explore activities
                  </Link>
                </div>
              </>
            ) : nextMeal ? (
              <>
                <span className="next-meal-badge">
                  Next · {nextMeal.mealSlot?.toLowerCase() ?? "Meal"} at{" "}
                  {nextMeal.plannedTime?.slice(0, 5) ?? "—"}
                </span>
                <h2>{nextMeal.meal?.name ?? "Your next planned meal"}</h2>
                <p>{nextMeal.plannedKcal ?? 0} kcal</p>
                <Link
                  to={
                    nextMeal.mealSlot === "DINNER"
                      ? "/nutrition/replace-dinner"
                      : "/nutrition"
                  }
                  className="outline-button with-icon"
                >
                  <RefreshCw size={14} />
                  {nextMeal.mealSlot === "DINNER"
                    ? "Replace meal"
                    : "Open nutrition diary"}
                </Link>
              </>
            ) : (
              <>
                <span className="next-meal-badge">Daily plan</span>
                <h2>All planned meals are completed</h2>
                <p>You can review your nutrition diary.</p>
                <Link to="/nutrition" className="outline-button">
                  Open diary
                </Link>
              </>
            )}
          </div>
        </div>

        <aside className="plans-card">
          <div className="plans-title">
            <SlidersHorizontal size={16} />
            <h3>Evening plans changed?</h3>
          </div>
          <p className="plans-text">
            Tell us how much time you have and what is available. VEYA will
            suggest a suitable option.
          </p>
          <div className="plans-chips">
            <span className="chip">Flexible time</span>
            <span className="chip">Your equipment</span>
          </div>
          {plan.recoveryRequired ? (
            <Link to="/nutrition/plan-review" className="plans-link">
              Review your plan →
            </Link>
          ) : hasPlan ? (
            <p className="plans-link">Your plan is up to date ✓</p>
          ) : (
            <Link to="/plan/create" className="plans-link">
              Create your personal plan →
            </Link>
          )}
        </aside>
      </section>

      <footer className="dashboard-footer">
        <p>
          Calories and macros are estimates; you can edit them in the diary.
        </p>
        <p>VEYA · Reach your goals at your own pace</p>
      </footer>
    </div>
  );
}

export default Dashboard;
