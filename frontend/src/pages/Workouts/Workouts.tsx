import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Plus,
  Dumbbell,
  Check,
  CircleCheck,
  CircleX,
  RefreshCw,
  Search,
  Activity,
  Footprints,
  X,
  CalendarClock,
} from "lucide-react";
import { workoutsApi } from "../../api/workouts.api";
import { planApi } from "../../api/plan.api";
import { errorMessage, toApiError } from "../../api/errors";
import type { ActivityEntry, Exercise, Plan, PlanItem } from "../../api/types";
import { addDays, formatLongDate, shortTime, todayIso } from "../../utils/date";
import "./Workouts.css";

type ActivityStatus = ActivityEntry["status"];
type Filter = "all" | "planned" | "completed" | "skipped" | "modified";

const STATUS_LABELS: Record<ActivityStatus, string> = {
  COMPLETED: "Completed",
  SKIPPED: "Skipped",
  CHANGED: "Modified",
};

const STATUS_CLASSES: Record<ActivityStatus, string> = {
  COMPLETED: "completed",
  SKIPPED: "skipped",
  CHANGED: "modified",
};

const STATUS_ICONS = { COMPLETED: CircleCheck, SKIPPED: CircleX, CHANGED: RefreshCw } as const;

function getEquipmentLabel(equipment: string[]): string {
  if (equipment.length === 0) return "No equipment";
  return equipment.map((item) => item.toLowerCase().replaceAll("_", " ")).join(", ");
}

/**
 * US-12 to US-14: the exercise catalogue, the day's planned workouts and actual activity records. A record linked to a
 * planned workout (planItemKey) sets that item's status; SKIPPED makes recovery available (US-15).
 */
function Workouts() {
  const [params, setParams] = useSearchParams();
  const date = params.get("date") ?? todayIso();
  const itemKeyParam = params.get("itemKey");

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(Boolean(itemKeyParam));
  const [selectedExercise, setSelectedExercise] = useState("");
  const [planItemKey, setPlanItemKey] = useState(itemKeyParam ?? "");
  const [duration, setDuration] = useState("30");
  const [status, setStatus] = useState<ActivityStatus>("COMPLETED");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [recoveryRequired, setRecoveryRequired] = useState(false);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([
      workoutsApi.getExercises(),
      workoutsApi.getActivityEntries(date),
      planApi.getPlanByDate(date).catch((e: unknown) => {
        if (toApiError(e).code === "PLAN_NOT_FOUND") return null;
        throw e;
      }),
    ])
      .then(([exerciseData, activityData, dayPlan]) => {
        if (!active) return;
        setExercises(exerciseData);
        setEntries(activityData);
        setPlan(dayPlan);
        setRecoveryRequired(Boolean(dayPlan?.recoveryRequired));
        const linked = dayPlan?.items.find((i) => i.itemKey === itemKeyParam);
        if (linked?.exercise) {
          setSelectedExercise(String(linked.exercise.exerciseId));
          if (linked.durationMin) setDuration(String(linked.durationMin));
        } else {
          setSelectedExercise((current) =>
            current || (exerciseData.length > 0 ? String(exerciseData[0].exerciseId) : ""),
          );
        }
      })
      .catch((e: unknown) => {
        if (active) setError(errorMessage(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [date, itemKeyParam, reloads]);

  const plannedWorkouts: PlanItem[] = (plan?.items ?? []).filter((i) => i.itemType === "WORKOUT");
  const openPlanned = plannedWorkouts.filter((i) => i.status === "PLANNED");

  const filteredExercises = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return exercises;
    return exercises.filter((exercise) => exercise.name.toLowerCase().includes(query));
  }, [exercises, search]);

  const filteredEntries = useMemo(() => {
    if (filter === "all") return entries;
    if (filter === "planned") return [];
    const statusByFilter: Partial<Record<Filter, ActivityStatus>> = {
      completed: "COMPLETED",
      skipped: "SKIPPED",
      modified: "CHANGED",
    };
    return entries.filter((entry) => entry.status === statusByFilter[filter]);
  }, [entries, filter]);

  const chooseLinked = (key: string) => {
    setPlanItemKey(key);
    const item = plannedWorkouts.find((i) => i.itemKey === key);
    if (item?.exercise) {
      setSelectedExercise(String(item.exercise.exerciseId));
      if (item.durationMin) setDuration(String(item.durationMin));
    }
  };

  async function handleAddActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedExercise) {
      setError("Please select an exercise.");
      return;
    }
    const durationValue = Number(duration);
    if (
      status !== "SKIPPED" &&
      (!Number.isInteger(durationValue) || durationValue < 1 || durationValue > 600)
    ) {
      setError("Enter a duration between 1 and 600 minutes.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const result = await workoutsApi.createActivityEntry({
        date,
        exerciseId: Number(selectedExercise),
        status,
        durationMin: status === "SKIPPED" ? null : durationValue,
        planItemKey: planItemKey || null,
      });
      setRecoveryRequired(Boolean(result.recoveryRequired));
      setShowForm(false);
      setPlanItemKey("");
      setSuccess("Activity saved.");
      setDuration("30");
      setReloads((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  const completedCount = entries.filter((entry) => entry.status === "COMPLETED").length;
  const goToDate = (value: string) => setParams({ date: value }, { replace: true });

  return (
    <div className="workouts">
      <div className="wk-heading">
        <div>
          <p>
            {formatLongDate(date)} · Your activity and exercise catalog.{" "}
            <button type="button" className="wk-link" onClick={() => goToDate(addDays(date, -1))}>
              ← Previous day
            </button>{" "}
            <button type="button" className="wk-link" onClick={() => goToDate(todayIso())}>
              Today
            </button>{" "}
            <button type="button" className="wk-link" onClick={() => goToDate(addDays(date, 1))}>
              Next day →
            </button>
          </p>
          <h1>Move at your own pace</h1>
        </div>

        <button className="wk-add" type="button" onClick={() => setShowForm((value) => !value)}>
          {showForm ? <X size={14} /> : <Plus size={14} />}
          {showForm ? "Close" : "Add activity"}
        </button>
      </div>

      {recoveryRequired && plan && (
        <p role="status">
          Your plan for this day needs an adjustment.{" "}
          <Link to={`/recovery/${plan.planId}`} className="wk-link">
            Review the recovery proposal →
          </Link>
        </p>
      )}

      {showForm && (
        <form className="wk-card" onSubmit={handleAddActivity} noValidate>
          <h2>Record an activity</h2>

          <div className="wk-selects">
            {openPlanned.length > 0 && (
              <div>
                <label htmlFor="activity-plan-item">Planned workout</label>
                <select
                  id="activity-plan-item"
                  value={planItemKey}
                  onChange={(event) => chooseLinked(event.target.value)}
                >
                  <option value="">Not planned (extra activity)</option>
                  {openPlanned.map((i) => (
                    <option key={i.itemKey} value={i.itemKey}>
                      {i.exercise?.name} · {i.durationMin} min
                      {i.plannedTime ? ` · ${shortTime(i.plannedTime)}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="activity-exercise">Exercise</label>
              <select
                id="activity-exercise"
                value={selectedExercise}
                onChange={(event) => setSelectedExercise(event.target.value)}
                required
              >
                {exercises.map((exercise) => (
                  <option key={exercise.exerciseId} value={exercise.exerciseId}>
                    {exercise.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="activity-status">Activity status</label>
              <select
                id="activity-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as ActivityStatus)}
              >
                <option value="COMPLETED">Completed</option>
                <option value="SKIPPED">Skipped</option>
                <option value="CHANGED">Modified</option>
              </select>
            </div>

            {status !== "SKIPPED" && (
              <div>
                <label htmlFor="activity-duration">Duration (minutes)</label>
                <input
                  id="activity-duration"
                  type="number"
                  min="1"
                  max="600"
                  value={duration}
                  onChange={(event) => setDuration(event.target.value)}
                  required
                />
              </div>
            )}
          </div>

          <div className="wk-buttons">
            <button className="wk-primary" type="submit" disabled={saving || exercises.length === 0}>
              <Check size={14} />
              {saving ? "Saving..." : "Save activity"}
            </button>
            <button className="wk-outline" type="button" onClick={() => setShowForm(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && (
        <p className="app-error" role="alert">
          {error}
        </p>
      )}
      {success && <p role="status">{success}</p>}

      <div className="wk-filters">
        {(
          [
            ["all", "All activities"],
            ["planned", "Planned"],
            ["completed", "Completed"],
            ["skipped", "Skipped"],
            ["modified", "Modified"],
          ] as [Filter, string][]
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={filter === value ? "active" : ""}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="wk-layout">
        <section className="wk-left">
          <div className="wk-card">
            <div className="wk-catalog-head">
              <h2>{filter === "planned" ? "Planned workouts" : "Activities of the day"}</h2>
              <span className="wk-pill completed">{completedCount} completed</span>
            </div>

            {loading ? (
              <p role="status" aria-busy="true">Loading activities...</p>
            ) : filter === "planned" ? (
              plannedWorkouts.length === 0 ? (
                <div className="wk-empty">
                  <CalendarClock size={28} />
                  <h3>No planned workouts</h3>
                  <p>Add workouts when you create the plan for this day.</p>
                  <Link className="wk-primary" to={plan ? `/plan?date=${date}` : `/plan/create?date=${date}`}>
                    {plan ? "Open the plan" : "Create a plan"}
                  </Link>
                </div>
              ) : (
                plannedWorkouts.map((item) => (
                  <div className="wk-card wk-done" key={item.itemKey}>
                    <CalendarClock size={22} />
                    <div>
                      <strong>{item.exercise?.name}</strong>
                      <span>
                        {item.durationMin} min
                        {item.plannedTime ? ` · ${shortTime(item.plannedTime)}` : ""}
                      </span>
                    </div>
                    {item.status === "PLANNED" ? (
                      <button
                        type="button"
                        className="wk-link"
                        onClick={() => {
                          chooseLinked(item.itemKey);
                          setShowForm(true);
                        }}
                      >
                        Record
                      </button>
                    ) : (
                      <span className="wk-pill">{item.status.toLowerCase()}</span>
                    )}
                  </div>
                ))
              )
            ) : filteredEntries.length === 0 ? (
              <div className="wk-empty">
                <Activity size={28} />
                <h3>No activities recorded yet</h3>
                <p>When you complete or skip an activity, you can record it here.</p>
                <button className="wk-primary" type="button" onClick={() => setShowForm(true)}>
                  <Plus size={14} />
                  Record an activity
                </button>
              </div>
            ) : (
              filteredEntries.map((entry) => {
                const StatusIcon = STATUS_ICONS[entry.status];
                return (
                <div className="wk-card wk-done" key={entry.entryId}>
                  <StatusIcon size={22} />
                  <div>
                    <strong>{entry.exerciseName}</strong>
                    <span>
                      {entry.durationMin !== null ? `${entry.durationMin} min` : "No duration recorded"}
                      {entry.planItemKey ? " · planned workout" : ""}
                    </span>
                  </div>
                  <span className={`wk-pill ${STATUS_CLASSES[entry.status]}`}>
                    {STATUS_LABELS[entry.status]}
                  </span>
                </div>
                );
              })
            )}
          </div>

          <div className="wk-card">
            <h2>Your activity summary</h2>
            <p>
              {entries.length === 0
                ? "Records for this day will appear here."
                : `${entries.length} activity record${entries.length === 1 ? "" : "s"}, including ${completedCount} completed. ${openPlanned.length} planned workout${openPlanned.length === 1 ? "" : "s"} still open.`}
            </p>
          </div>
        </section>

        <aside className="wk-card wk-change">
          <h2>Build your routine</h2>
          <div className="wk-icon">
            <Footprints size={22} />
          </div>
          <p className="wk-text">
            Plan workouts that fit your time and available equipment when you create a plan. Record
            what you actually did here: completed, skipped or modified.
          </p>
          <button className="wk-primary" type="button" onClick={() => setShowForm(true)}>
            <Plus size={14} />
            Add activity
          </button>
          <p className="wk-small">
            Recording an activity never changes your plan by itself. A skipped planned workout lets
            you review a recovery proposal.
          </p>
        </aside>
      </div>

      <section>
        <div className="wk-catalog-head">
          <h2>Exercise catalog</h2>
          <span>{filteredExercises.length} exercises</span>
        </div>

        <div className="wk-catalog-filters">
          <div>
            <label htmlFor="exercise-search">Search</label>
            <div className="wk-input-wrap">
              <input
                id="exercise-search"
                placeholder="Exercise name"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <Search size={13} />
            </div>
          </div>
        </div>

        {loading ? (
          <p role="status" aria-busy="true">Loading exercise catalog...</p>
        ) : filteredExercises.length === 0 ? (
          <div className="wk-card">
            <p>No exercises found. Try another search.</p>
          </div>
        ) : (
          <div className="wk-exercises">
            {filteredExercises.map((exercise) => (
              <div className="wk-card wk-ex-card" key={exercise.exerciseId}>
                <div className="wk-ex-top">
                  <div className="wk-icon">
                    {exercise.name.toLowerCase().includes("walk") ? (
                      <Footprints size={20} />
                    ) : (
                      <Dumbbell size={20} />
                    )}
                  </div>
                  <div>
                    <strong>{exercise.name}</strong>
                    <span>{getEquipmentLabel(exercise.requiredEquipment)}</span>
                    <span>MET: {exercise.metValue}</span>
                  </div>
                </div>
                <button
                  className="wk-link"
                  type="button"
                  onClick={() => {
                    setSelectedExercise(String(exercise.exerciseId));
                    setPlanItemKey("");
                    setShowForm(true);
                  }}
                >
                  Record this exercise →
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="wk-recent">
        <span>Recent entries</span>
        <div className="wk-recent-chips">
          {entries.length === 0 ? (
            <span className="wk-chip">No activity entries on this day</span>
          ) : (
            entries
              .slice(-3)
              .reverse()
              .map((entry) => (
                <span className="wk-chip" key={entry.entryId}>
                  {entry.exerciseName} · {STATUS_LABELS[entry.status]}
                  {entry.durationMin !== null ? ` · ${entry.durationMin} min` : ""}
                </span>
              ))
          )}
        </div>
        <Link to={`/history?date=${date}`} className="wk-link">
          Review this day →
        </Link>
      </div>

      <p className="wk-footer">VEYA · Reach your goals at your own pace</p>
    </div>
  );
}

export default Workouts;
