
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  Plus,
  Dumbbell,
  Check,
  CircleCheck,
  Search,
  Activity,
  Footprints,
  X,
} from "lucide-react";
import type { components } from "../../types/api/veya-api";
import { workoutsApi } from "../../api/workouts.api";
import "./Workouts.css";

type Exercise = components["schemas"]["Exercise"];
type ActivityEntry = components["schemas"]["ActivityEntry"];
type ActivityStatus = ActivityEntry["status"];

type Filter = "all" | "planned" | "completed" | "skipped" | "modified";

function getLocalDate(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function formatDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
  });
}

function getStatusLabel(status: ActivityStatus): string {
  switch (status) {
    case "COMPLETED":
      return "Completed";
    case "SKIPPED":
      return "Skipped";
    case "CHANGED":
      return "Modified";
  }
}

function getStatusClass(status: ActivityStatus): string {
  switch (status) {
    case "COMPLETED":
      return "completed";
    case "SKIPPED":
      return "skipped";
    case "CHANGED":
      return "modified";
  }
}

function getEquipmentLabel(equipment: string[]): string {
  if (equipment.length === 0) return "No equipment";

  return equipment
    .map((item) => item.toLowerCase().replaceAll("_", " "))
    .join(", ");
}

function Workouts() {
  const today = getLocalDate();

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [selectedExercise, setSelectedExercise] = useState("");
  const [duration, setDuration] = useState("30");
  const [status, setStatus] = useState<ActivityStatus>("COMPLETED");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function loadData() {
    setLoading(true);
    setError("");

    try {
      const [exerciseData, activityData] = await Promise.all([
        workoutsApi.getExercises(),
        workoutsApi.getActivityEntries(today),
      ]);

      setExercises(exerciseData);
      setEntries(activityData);

      if (exerciseData.length > 0) {
        setSelectedExercise(String(exerciseData[0].exerciseId));
      }
    } catch {
      setError("Could not load activity data. Please try again.");
    } finally {
      setLoading(false);
    }
  }

useEffect(() => {
  let isActive = true;

  async function fetchData() {
    try {
      const [exerciseData, activityData] = await Promise.all([
        workoutsApi.getExercises(),
        workoutsApi.getActivityEntries(today),
      ]);

      if (isActive) {
        setExercises(exerciseData);
        setEntries(activityData);

        if (exerciseData.length > 0) {
          setSelectedExercise(String(exerciseData[0].exerciseId));
        }
      }
    } catch {
      if (isActive) {
        setError("Could not load activity data. Please try again.");
      }
    } finally {
      if (isActive) {
        setLoading(false);
      }
    }
  }

  void fetchData();

  return () => {
    isActive = false;
  };
}, [today]);

  const filteredExercises = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return exercises;

    return exercises.filter((exercise) =>
      exercise.name.toLowerCase().includes(query),
    );
  }, [exercises, search]);

  const filteredEntries = useMemo(() => {
    if (filter === "all") return entries;
    if (filter === "planned") return [];

    const statusByFilter: Partial<Record<Filter, ActivityStatus>> = {
      completed: "COMPLETED",
      skipped: "SKIPPED",
      modified: "CHANGED",
    };

    return entries.filter(
      (entry) => entry.status === statusByFilter[filter],
    );
  }, [entries, filter]);

  async function handleAddActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedExercise) {
      setError("Please select an exercise.");
      return;
    }

    const durationValue = Number(duration);

    if (status !== "SKIPPED" && (!Number.isFinite(durationValue) || durationValue <= 0)) {
      setError("Enter a valid activity duration.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      await workoutsApi.createActivityEntry({
        date: today,
        exerciseId: Number(selectedExercise),
        status,
        durationMin: status === "SKIPPED" ? null : durationValue,
      });

      await loadData();
      setShowForm(false);
      setSuccess("Activity saved successfully.");
      setDuration("30");
    } catch {
      setError("Could not save this activity. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const completedCount = entries.filter(
    (entry) => entry.status === "COMPLETED",
  ).length;

  return (
    <div className="workouts">
      <div className="wk-heading">
        <div>
          <p>{formatDate(today)} · Your activity and exercise catalog.</p>
          <h1>Move at your own pace</h1>
        </div>

        <button className="wk-add" onClick={() => setShowForm((value) => !value)}>
          {showForm ? <X size={14} /> : <Plus size={14} />}
          {showForm ? "Close" : "Add activity"}
        </button>
      </div>

      {showForm && (
        <form className="wk-card" onSubmit={handleAddActivity}>
          <h2>Record an activity</h2>

          <div className="wk-selects">
            <div>
              <label htmlFor="activity-exercise">Exercise</label>
              <select
                id="activity-exercise"
                value={selectedExercise}
                onChange={(event) => setSelectedExercise(event.target.value)}
                required
              >
                {exercises.map((exercise) => (
                  <option
                    key={exercise.exerciseId}
                    value={exercise.exerciseId}
                  >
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
                onChange={(event) =>
                  setStatus(event.target.value as ActivityStatus)
                }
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
                  max="1440"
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
            <button
              className="wk-outline"
              type="button"
              onClick={() => setShowForm(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && <p role="alert">{error}</p>}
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
              <h2>Today's activities</h2>
              <span className="wk-pill completed">
                {completedCount} completed
              </span>
            </div>

            {loading ? (
              <p>Loading activities...</p>
            ) : filteredEntries.length === 0 ? (
              <div className="wk-empty">
                <Activity size={28} />
                <h3>
                  {filter === "planned"
                    ? "No planned workouts"
                    : "No activities recorded yet"}
                </h3>
                <p>
                  {filter === "planned"
                    ? "Your workout plan has not been created yet."
                    : "When you complete or skip an activity, you can record it here."}
                </p>
                {filter !== "planned" && (
                  <button
                    className="wk-primary"
                    onClick={() => setShowForm(true)}
                  >
                    <Plus size={14} />
                    Record your first activity
                  </button>
                )}
              </div>
            ) : (
              filteredEntries.map((entry) => (
                <div className="wk-card wk-done" key={entry.entryId}>
                  <CircleCheck size={22} />
                  <div>
                    <strong>{entry.exerciseName}</strong>
                    <span>
                      {entry.durationMin !== null
                        ? `${entry.durationMin} min`
                        : "No duration recorded"}
                    </span>
                  </div>
                  <span className={`wk-pill ${getStatusClass(entry.status)}`}>
                    {getStatusLabel(entry.status)}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="wk-card">
            <h2>Your activity summary</h2>
            <p>
              {entries.length === 0
                ? "Your activity history will appear here after you record your first activity."
                : `${entries.length} activity record${entries.length === 1 ? "" : "s"} today, including ${completedCount} completed.`}
            </p>
          </div>
        </section>

        <aside className="wk-card wk-change">
          <h2>Build your routine</h2>
          <div className="wk-icon">
            <Footprints size={22} />
          </div>
          <p className="wk-text">
            Start with an activity that fits your time, energy and available
            equipment. You can record completed, skipped or modified activities.
          </p>
          <button className="wk-primary" onClick={() => setShowForm(true)}>
            <Plus size={14} />
            Add activity
          </button>
          <p className="wk-small">
            Your activity records are saved in your account. They do not
            automatically create or change a workout plan.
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
          <p>Loading exercise catalog...</p>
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
                  onClick={() => {
                    setSelectedExercise(String(exercise.exerciseId));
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
            <span className="wk-chip">No activity entries today</span>
          ) : (
            entries.slice(-3).reverse().map((entry) => (
              <span className="wk-chip" key={entry.entryId}>
                {entry.exerciseName} · {getStatusLabel(entry.status)}
                {entry.durationMin !== null ? ` · ${entry.durationMin} min` : ""}
              </span>
            ))
          )}
        </div>
        <Link to="/history" className="wk-link">
          Go to history →
        </Link>
      </div>

      <p className="wk-footer">VEYA · Reach your goals at your own pace</p>
    </div>
  );
}

export default Workouts;
