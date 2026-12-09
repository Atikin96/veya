import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Dumbbell, RefreshCw, Utensils } from "lucide-react";
import { planApi } from "../../api/plan.api";
import { errorMessage, toApiError } from "../../api/errors";
import { SLOT_LABELS, type Plan, type PlanItem } from "../../api/types";
import { formatLongDate, shortTime, todayIso } from "../../utils/date";
import "./PlanDay.css";

const CHANGE_REASONS: Record<Plan["changeReason"], string> = {
  INITIAL_PLAN: "initial plan",
  MEAL_REPLACEMENT: "meal replaced",
  EXERCISE_REPLACEMENT: "exercise replaced",
  RECOVERY_ACCEPTED: "recovery proposal accepted",
  RECOVERY_EDITED: "recovery proposal accepted with your edits",
};

const STATUS_LABELS: Record<PlanItem["status"], string> = {
  PLANNED: "Planned",
  COMPLETED: "Completed",
  SKIPPED: "Skipped",
  MISSED: "Missed",
  CHANGED: "Changed",
};

/**
 * The active plan version of a day (US-09/US-12), its items and statuses (US-13/US-14), replacements (US-10/US-14)
 * and the recovery entry point (US-15). Completed items are frozen; only PLANNED items offer actions.
 */
function PlanDay() {
  const [params, setParams] = useSearchParams();
  const date = params.get("date") ?? todayIso();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "none" | "error">("loading");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let active = true;
    planApi
      .getPlanByDate(date)
      .then((p) => {
        if (!active) return;
        setPlan(p);
        setState("ready");
      })
      .catch((e: unknown) => {
        if (!active) return;
        const apiError = toApiError(e);
        setPlan(null);
        if (apiError.code === "PLAN_NOT_FOUND") {
          setState("none");
        } else {
          setError(apiError.message);
          setState("error");
        }
      });
    return () => {
      active = false;
    };
  }, [date, reloads]);

  const record = async (item: PlanItem, status: "COMPLETED" | "SKIPPED" | "MISSED") => {
    if (!plan) return;
    setBusyKey(item.itemKey);
    setError("");
    setNotice("");
    try {
      const result = await planApi.recordStatus(plan.planId, item.itemKey, { status });
      const deviation = result.newDeviations.find((d) => d.type === "KCAL_DIFFERENCE");
      setNotice(
        deviation?.kcalDifference != null
          ? `Recorded. Your diary differs from the plan by ${Math.round(deviation.kcalDifference)} kcal.`
          : "Status recorded.",
      );
      setReloads((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e));
      if (toApiError(e).status === 409) setReloads((n) => n + 1);
    } finally {
      setBusyKey(null);
    }
  };

  const changeDate = (value: string) => {
    if (!value) return;
    setState("loading");
    setParams({ date: value }, { replace: true });
  };

  return (
    <main className="plan-day">
      <Link to="/" className="pd-back">
        <ArrowLeft size={16} /> Back to dashboard
      </Link>

      <header className="pd-heading">
        <div>
          <h1>Plan for {formatLongDate(date)}</h1>
          {plan && (
            <p>
              Version {plan.activeVersion} · {CHANGE_REASONS[plan.changeReason]} ·{" "}
              {new Date(plan.versionCreatedAt).toLocaleString("en-GB", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          )}
        </div>
        <input
          type="date"
          aria-label="Plan date"
          value={date}
          onChange={(e) => changeDate(e.target.value)}
        />
      </header>

      {state === "loading" && <p aria-busy="true">Loading the plan...</p>}
      {state === "error" && (
        <p className="app-error" role="alert">
          {error}
        </p>
      )}
      {state === "none" && (
        <section className="pd-card">
          <h2>No plan for this day</h2>
          <p>Create a plan from a suggested menu and add your workouts.</p>
          <Link className="pd-primary" to={`/plan/create?date=${date}`}>
            Create a plan
          </Link>
        </section>
      )}

      {state === "ready" && plan && (
        <>
          {plan.recoveryRequired && (
            <section className="pd-alert" role="status">
              <AlertTriangle size={18} />
              <div>
                <strong>Your day has changed significantly.</strong>
                <p>VEYA can propose how to adjust the rest of your plan. Nothing changes until you decide.</p>
              </div>
              <Link className="pd-primary" to={`/recovery/${plan.planId}`}>
                Review recovery
              </Link>
            </section>
          )}

          {notice && <p role="status">{notice}</p>}
          {error && (
            <p className="app-error" role="alert">
              {error}
            </p>
          )}

          <ul className="pd-items">
            {plan.items.map((item) => (
              <li key={item.itemKey} className={`pd-item pd-${item.status.toLowerCase()}`}>
                <span className="pd-icon">
                  {item.itemType === "MEAL" ? <Utensils size={16} /> : <Dumbbell size={16} />}
                </span>
                <div className="pd-item-main">
                  <span className="pd-item-label">
                    {item.itemType === "MEAL" && item.mealSlot
                      ? SLOT_LABELS[item.mealSlot]
                      : "Workout"}
                    {item.plannedTime && ` · ${shortTime(item.plannedTime)}`}
                  </span>
                  <strong>{item.meal?.name ?? item.exercise?.name}</strong>
                  <span className="pd-item-detail">
                    {item.itemType === "MEAL"
                      ? `${Math.round(item.plannedKcal ?? 0)} kcal · P ${Math.round(item.plannedProteinG ?? 0)} g · F ${Math.round(item.plannedFatG ?? 0)} g · C ${Math.round(item.plannedCarbsG ?? 0)} g`
                      : `${item.durationMin} min`}
                  </span>
                </div>
                <span className="pd-status">{STATUS_LABELS[item.status]}</span>

                {item.status === "PLANNED" && (
                  <div className="pd-actions">
                    <Link to={`/plan/${plan.planId}/items/${item.itemKey}/replace`}>
                      <RefreshCw size={13} /> Replace
                    </Link>
                    {item.itemType === "MEAL" ? (
                      <>
                        <Link to={`/nutrition?date=${date}&itemKey=${item.itemKey}`}>Log what I ate</Link>
                        <button
                          type="button"
                          disabled={busyKey === item.itemKey}
                          onClick={() => record(item, "COMPLETED")}
                        >
                          Confirm eaten
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === item.itemKey}
                          onClick={() => record(item, "SKIPPED")}
                        >
                          Skipped
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === item.itemKey}
                          onClick={() => record(item, "MISSED")}
                        >
                          Missed
                        </button>
                      </>
                    ) : (
                      <>
                        <Link to={`/workouts?date=${date}&itemKey=${item.itemKey}`}>Log workout</Link>
                        <button
                          type="button"
                          disabled={busyKey === item.itemKey}
                          onClick={() => record(item, "MISSED")}
                        >
                          Missed
                        </button>
                      </>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>

          <p className="pd-note">
            "Confirm eaten" compares the diary entries you linked to this meal with the plan. A
            difference of 200 kcal or more, or a skipped or missed item, makes recovery available.
          </p>
        </>
      )}
    </main>
  );
}

export default PlanDay;
