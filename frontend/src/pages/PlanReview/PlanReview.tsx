import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { CheckCircle, Dumbbell, Lock, Pencil, Sparkles, Utensils } from "lucide-react";
import "./PlanReview.css";
import { planApi } from "../../api/plan.api";
import { recoveryApi } from "../../api/recovery.api";
import { nutritionApi } from "../../api/nutrition.api";
import { workoutsApi } from "../../api/workouts.api";
import { ApiError, toApiError } from "../../api/errors";
import BlockingConstraints from "../../components/BlockingConstraints";
import {
  SLOT_LABELS,
  type Deviation,
  type Exercise,
  type MealCandidate,
  type MealSlot,
  type Plan,
  type RecoveryChange,
  type RecoveryProposal,
} from "../../api/types";
import type { components } from "../../types/api/veya-api";

type ChangeEdit = components["schemas"]["ChangeEdit"];
type PlanItemRef = components["schemas"]["PlanItemRef"];

/** Portion limits of an edited meal (Q12 option b, enforced again by the server). */
const MIN_PORTION = 25;
const MAX_PORTION = 200;

const DEVIATION_LABELS: Record<Deviation["type"], string> = {
  KCAL_DIFFERENCE: "Logged meal differs from the plan",
  ITEM_SKIPPED: "Planned item skipped",
  ITEM_MISSED: "Planned item missed",
  CONSTRAINT_INFEASIBLE: "A remaining item no longer fits today's conditions",
};

const CHANGE_LABELS: Record<RecoveryChange["changeType"], string> = {
  REPLACE: "Replace",
  ADD: "Add",
  REMOVE: "Remove",
};

const REASON_LABELS: Record<RecoveryChange["reason"]["category"], string> = {
  NUTRITION: "Nutrition",
  TIME: "Time",
  INGREDIENT: "Ingredients",
  EQUIPMENT: "Equipment",
  OTHER: "Other",
};

type Loaded =
  | { kind: "loading" }
  | { kind: "error"; error: ApiError }
  | { kind: "notRequired"; plan: Plan }
  | { kind: "infeasible"; plan: Plan; deviations: Deviation[]; error: ApiError }
  | { kind: "proposal"; plan: Plan; deviations: Deviation[]; proposal: RecoveryProposal };

/** US-16: a proposal is generated for the active version only when recovery is required. */
async function loadReview(planId: string): Promise<Loaded> {
  const plan = await planApi.getPlan(planId);
  if (!plan.recoveryRequired) return { kind: "notRequired", plan };
  const deviations = await planApi.getOpenDeviations(planId);
  try {
    const proposal = await recoveryApi.createRecoveryProposal(planId, plan.activeVersion);
    return { kind: "proposal", plan, deviations, proposal };
  } catch (err) {
    const error = toApiError(err);
    if (error.status === 422) return { kind: "infeasible", plan, deviations, error }; // US-19
    throw error;
  }
}

function describe(item: PlanItemRef | null | undefined): string {
  if (!item) return "—";
  if (item.itemType === "MEAL") {
    const kcal = item.plannedKcal != null ? ` · ${Math.round(item.plannedKcal)} kcal` : "";
    return `${item.meal?.name ?? "Meal"}${kcal}`;
  }
  const minutes = item.durationMin != null ? ` · ${item.durationMin} min` : "";
  return `${item.exercise?.name ?? "Workout"}${minutes}`;
}

function heading(change: RecoveryChange): string {
  const item = change.after ?? change.before;
  const what =
    item?.itemType === "MEAL" && item.mealSlot
      ? SLOT_LABELS[item.mealSlot]
      : item?.itemType === "WORKOUT"
        ? "Workout"
        : "Item";
  const time = item?.plannedTime ? ` · ${item.plannedTime}` : "";
  return `${CHANGE_LABELS[change.changeType]} ${what.toLowerCase()}${time}`;
}

/**
 * Dynamic Plan Recovery review (US-16 to US-19, UC-01, Fig. B.10): the proposal with a reason per change and the
 * resulting totals; the user accepts, edits (per change APPLY/SKIP with edited values, Q12 option b) or rejects.
 * The active plan changes only through that explicit decision.
 */
function PlanReview() {
  const { planId = "" } = useParams();
  const [generation, setGeneration] = useState(0);
  return (
    <RecoveryReview
      key={`${planId}-${generation}`}
      planId={planId}
      onRestart={() => setGeneration((g) => g + 1)}
    />
  );
}

function RecoveryReview({ planId, onRestart }: { planId: string; onRestart: () => void }) {
  const [state, setState] = useState<Loaded>({ kind: "loading" });

  useEffect(() => {
    let active = true;
    loadReview(planId)
      .then((loaded) => active && setState(loaded))
      .catch((err) => active && setState({ kind: "error", error: toApiError(err) }));
    return () => {
      active = false;
    };
  }, [planId]);

  if (state.kind === "loading") {
    return (
      <div className="plan-review" role="status" aria-busy="true">
        <h1>Preparing your plan adjustment...</h1>
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <div className="plan-review">
        <h1>Plan adjustment unavailable</h1>
        <p className="pr-small" role="alert">
          {state.error.message}
        </p>
        <Link to="/plan" className="pr-decline">
          Back to my plan
        </Link>
      </div>
    );
  }
  if (state.kind === "notRequired") {
    return (
      <div className="plan-review">
        <h1>Your plan is on track</h1>
        <p className="pr-small">
          No significant deviation is open for this day, so no recovery is needed. Small differences can still be
          adjusted by replacing an item.
        </p>
        <Link to={`/plan?date=${state.plan.date}`} className="pr-decline">
          Back to my plan
        </Link>
      </div>
    );
  }
  if (state.kind === "infeasible") {
    return (
      <div className="plan-review">
        <h1>No feasible adjustment for the rest of the day</h1>
        <DeviationList deviations={state.deviations} />
        <p className="pr-small">{state.error.message} Your plan has not been changed.</p>
        <BlockingConstraints constraints={state.error.blockingConstraints} />
        <div className="pr-buttons pr-inline">
          <Link to="/settings?tab=day" className="pr-edit">
            Change today's conditions
          </Link>
          <Link to={`/plan?date=${state.plan.date}`} className="pr-decline">
            Back to my plan
          </Link>
        </div>
      </div>
    );
  }
  return (
    <ProposalView
      plan={state.plan}
      deviations={state.deviations}
      proposal={state.proposal}
      onRestart={onRestart}
    />
  );
}

function DeviationList({ deviations }: { deviations: Deviation[] }) {
  if (deviations.length === 0) return null;
  return (
    <div className="pr-reason">
      <span className="pr-label">WHY YOUR PLAN NEEDS AN ADJUSTMENT</span>
      <ul className="pr-deviations">
        {deviations.map((d) => (
          <li key={d.deviationId}>
            <strong>{DEVIATION_LABELS[d.type]}</strong>
            {d.kcalDifference != null && ` (${d.kcalDifference > 0 ? "+" : ""}${Math.round(d.kcalDifference)} kcal)`}
            {d.details && ` — ${d.details}`}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The user's choice for one change; values start as proposed. */
interface Choice {
  action: "APPLY" | "SKIP";
  mealId: number | null;
  exerciseId: number | null;
  plannedTime: string;
  durationMin: string;
  portionPercent: string;
}

function initialChoice(change: RecoveryChange): Choice {
  return {
    action: "APPLY",
    mealId: change.after?.meal?.mealId ?? null,
    exerciseId: change.after?.exercise?.exerciseId ?? null,
    plannedTime: change.after?.plannedTime ?? "",
    durationMin: change.after?.durationMin != null ? String(change.after.durationMin) : "",
    portionPercent: "100",
  };
}

/** Only values that differ from the proposal are sent ("omitted = as proposed"). */
function toEdit(change: RecoveryChange, choice: Choice): ChangeEdit {
  const edit: ChangeEdit = { changeId: change.changeId, action: choice.action };
  const after = change.after;
  if (choice.action === "SKIP" || change.changeType === "REMOVE" || !after) return edit;
  if (choice.plannedTime && choice.plannedTime !== after.plannedTime) edit.plannedTime = choice.plannedTime;
  if (after.itemType === "MEAL") {
    if (choice.mealId != null && choice.mealId !== after.meal?.mealId) edit.mealId = choice.mealId;
    if (choice.portionPercent !== "100") edit.portionPercent = Number(choice.portionPercent);
  } else {
    if (choice.exerciseId != null && choice.exerciseId !== after.exercise?.exerciseId) {
      edit.exerciseId = choice.exerciseId;
    }
    if (choice.durationMin !== String(after.durationMin ?? "")) edit.durationMin = Number(choice.durationMin);
  }
  return edit;
}

function localProblem(change: RecoveryChange, choice: Choice): string | null {
  if (choice.action === "SKIP" || change.changeType === "REMOVE" || !change.after) return null;
  if (change.after.itemType === "MEAL") {
    const p = Number(choice.portionPercent);
    if (!Number.isInteger(p) || p < MIN_PORTION || p > MAX_PORTION) {
      return `Portion must be between ${MIN_PORTION} and ${MAX_PORTION} %.`;
    }
  } else {
    const d = Number(choice.durationMin);
    if (!Number.isInteger(d) || d < 1 || d > 600) return "Duration must be between 1 and 600 minutes.";
  }
  return null;
}

/** Field errors of a 400 INVALID_EDIT are named edits[i].field; i is the change's position. */
function errorsByChange(error: ApiError | null): Map<number, string[]> {
  const map = new Map<number, string[]>();
  for (const e of error?.fieldErrors ?? []) {
    const match = /^edits\[(\d+)\]/.exec(e.field);
    if (!match) continue;
    const index = Number(match[1]);
    map.set(index, [...(map.get(index) ?? []), e.message]);
  }
  return map;
}

function ProposalView({
  plan,
  deviations,
  proposal,
  onRestart,
}: {
  plan: Plan;
  deviations: Deviation[];
  proposal: RecoveryProposal;
  onRestart: () => void;
}) {
  const navigate = useNavigate();
  const changes = proposal.changes;
  const totals = proposal.totals;
  const [editing, setEditing] = useState(false);
  const [choices, setChoices] = useState<Choice[]>(() => changes.map(initialChoice));
  const [meals, setMeals] = useState<Partial<Record<MealSlot, MealCandidate[]>>>({});
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [catalogueError, setCatalogueError] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [success, setSuccess] = useState("");

  const conflict = error?.status === 409;
  const changeErrors = errorsByChange(error);
  const problems = changes.map((c, i) => localProblem(c, choices[i]));
  const applied = choices.filter((c) => c.action === "APPLY").length;

  const startEditing = () => {
    setEditing(true);
    setError(null);
    const slots = [
      ...new Set(
        changes
          .map((c) => (c.after?.itemType === "MEAL" ? c.after.mealSlot : null))
          .filter((s): s is MealSlot => s != null),
      ),
    ];
    const needsExercises = changes.some((c) => c.after?.itemType === "WORKOUT");
    Promise.all([
      Promise.all(slots.map((slot) => nutritionApi.listMeals({ mealSlot: slot }).then((m) => [slot, m] as const))),
      needsExercises ? workoutsApi.getExercises() : Promise.resolve([] as Exercise[]),
    ])
      .then(([bySlot, exerciseList]) => {
        setMeals(Object.fromEntries(bySlot));
        setExercises(exerciseList);
      })
      .catch((err) =>
        setCatalogueError(`${toApiError(err).message} Only the proposed items can be chosen right now.`),
      );
  };

  const update = (index: number, patch: Partial<Choice>) =>
    setChoices((current) => current.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  const submit = async (decision: "ACCEPT" | "REJECT" | "EDIT") => {
    setError(null);
    setSuccess("");
    setSaving(true);
    try {
      await recoveryApi.decideRecoveryProposal(proposal.proposalId, {
        decision,
        baseVersion: proposal.baseVersion,
        ...(decision === "EDIT" ? { edits: changes.map((c, i) => toEdit(c, choices[i])) } : {}),
      });
      setSuccess(
        decision === "REJECT"
          ? "The original plan has been kept."
          : decision === "EDIT"
            ? "Your edited plan has been saved as a new version."
            : "Your updated plan has been saved as a new version.",
      );
      window.setTimeout(() => navigate(`/plan?date=${plan.date}`), 900);
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="plan-review">
      <div className="pr-heading">
        <div>
          <h1>Bring your plan back into rhythm</h1>
          <p>
            Plan version {proposal.baseVersion} · {editing ? "Choose and adjust each change." : "Review the proposed changes."}
          </p>
        </div>
        <span className="pr-badge">Awaiting your decision</span>
      </div>

      <DeviationList deviations={deviations} />

      <div className="pr-layout">
        <section>
          <div className="pr-section-head">
            <h2>Change only what is still ahead</h2>
            <span>
              {changes.length} {changes.length === 1 ? "change" : "changes"}
            </span>
          </div>

          {catalogueError && <p className="pr-small pr-error">{catalogueError}</p>}

          {changes.map((change, index) => (
            <div className="pr-item" key={change.changeId} data-testid={`change-${change.changeNo}`}>
              <div className="pr-item-top">
                <h3>
                  {(change.after ?? change.before)?.itemType === "WORKOUT" ? (
                    <Dumbbell size={18} />
                  ) : (
                    <Utensils size={18} />
                  )}
                  {heading(change)}
                </h3>
                <span className="pr-pill">{REASON_LABELS[change.reason.category]}</span>
              </div>

              <div className="pr-change">
                <span>{change.changeType === "ADD" ? "Not planned" : describe(change.before)}</span>
                <span className="pr-arrow">→</span>
                <strong>{change.changeType === "REMOVE" ? "Removed" : describe(change.after)}</strong>
              </div>

              <div className="pr-item-bottom">
                <p>{change.reason.text}</p>
              </div>

              {editing && (
                <ChangeEditor
                  change={change}
                  index={index}
                  choice={choices[index]}
                  meals={change.after?.mealSlot ? (meals[change.after.mealSlot] ?? []) : []}
                  exercises={exercises}
                  onChange={(patch) => update(index, patch)}
                />
              )}
              {editing && problems[index] && <p className="pr-error">{problems[index]}</p>}
              {(changeErrors.get(index) ?? []).map((message) => (
                <p className="pr-error" key={message} role="alert">
                  {message}
                </p>
              ))}
            </div>
          ))}

          <div className="pr-locked">
            <Lock size={16} />
            <div>
              <strong>Completed items and logged entries stay unchanged</strong>
              <p>Only planned items that are still ahead can change; your diary is never modified.</p>
            </div>
          </div>
        </section>

        <aside>
          <div className="pr-card">
            <h2>Your day with the proposal</h2>
            <span className="pr-label">NUTRITION FORECAST, NOT LOGGED</span>
            <p className="pr-total">
              <strong>{Math.round(totals.forecastKcal).toLocaleString("en-US")}</strong>
              {totals.targetKcal != null && <> / {Math.round(totals.targetKcal).toLocaleString("en-US")}</>}
            </p>
            <p className="pr-small">kcal if you follow the proposed plan</p>
            <div className="pr-row">
              <span>Already logged</span>
              <strong>{Math.round(totals.consumedKcal)} kcal</strong>
            </div>
            <div className="pr-row">
              <span>Proposed remaining plan</span>
              <strong>{Math.round(totals.remainingPlannedKcalAfter)} kcal</strong>
            </div>
            <div className="pr-row">
              <span>Current remaining plan</span>
              <strong>{Math.round(totals.remainingPlannedKcalBefore)} kcal</strong>
            </div>
            {editing && (
              <p className="pr-card-note">
                Edited items change these numbers; the saved plan shows the exact result.
              </p>
            )}
          </div>

          <div className="pr-tip">
            <Sparkles size={18} />
            <div>
              <strong>Your plan remains under your control</strong>
              <p>Nothing changes until you confirm. Declining keeps every original item.</p>
            </div>
          </div>
        </aside>
      </div>

      {error && (
        <div className="pr-alert" role="alert">
          <p>{error.message}</p>
          {conflict && (
            <>
              <p>Your plan changed since this proposal was made, so it can no longer be applied. Nothing was saved.</p>
              <button type="button" className="pr-edit" onClick={onRestart}>
                Create a new proposal
              </button>
            </>
          )}
        </div>
      )}
      {success && (
        <p className="pr-success" role="status">
          {success}
        </p>
      )}

      <div className="pr-decision">
        {editing ? (
          <>
            <div>
              <h2>Save your edited plan</h2>
              <p>
                {applied === 0
                  ? "Apply at least one change, or decline the proposal to keep your plan."
                  : `${applied} of ${changes.length} changes will be applied.`}
              </p>
            </div>
            <div className="pr-buttons">
              <button
                type="button"
                className="pr-accept"
                disabled={saving || conflict || applied === 0 || problems.some(Boolean) || !!success}
                onClick={() => void submit("EDIT")}
              >
                <CheckCircle size={15} />
                {saving ? "Saving..." : "Save edited plan"}
              </button>
              <button
                type="button"
                className="pr-decline"
                disabled={saving}
                onClick={() => {
                  setEditing(false);
                  setChoices(changes.map(initialChoice));
                  setError(null);
                }}
              >
                Cancel editing
              </button>
            </div>
          </>
        ) : (
          <>
            <div>
              <h2>You decide what changes</h2>
              <p>Your plan stays the same until you confirm. If you decline, all original items are kept.</p>
            </div>
            <div className="pr-buttons">
              <button
                type="button"
                className="pr-accept"
                disabled={saving || conflict || !!success}
                onClick={() => void submit("ACCEPT")}
              >
                <CheckCircle size={15} />
                {saving ? "Saving..." : "Accept changes"}
              </button>
              <button
                type="button"
                className="pr-edit"
                disabled={saving || conflict || !!success}
                onClick={startEditing}
              >
                <Pencil size={15} />
                Edit changes
              </button>
              <button
                type="button"
                className="pr-decline"
                disabled={saving || conflict || !!success}
                onClick={() => void submit("REJECT")}
              >
                Decline
              </button>
            </div>
          </>
        )}
      </div>

      <p className="pr-footer">VEYA · Reach your goals at your own pace</p>
    </div>
  );
}

function ChangeEditor({
  change,
  index,
  choice,
  meals,
  exercises,
  onChange,
}: {
  change: RecoveryChange;
  index: number;
  choice: Choice;
  meals: MealCandidate[];
  exercises: Exercise[];
  onChange: (patch: Partial<Choice>) => void;
}) {
  const after = change.after;
  const name = `choice-${index}`;
  const isMeal = after?.itemType === "MEAL";
  const editable = choice.action === "APPLY" && change.changeType !== "REMOVE" && after != null;
  const mealOptions =
    after?.meal && !meals.some((m) => m.mealId === after.meal?.mealId)
      ? [{ mealId: after.meal.mealId, name: after.meal.name, kcal: after.plannedKcal ?? 0 }, ...meals]
      : meals;
  const exerciseOptions =
    after?.exercise && !exercises.some((e) => e.exerciseId === after.exercise?.exerciseId)
      ? [{ exerciseId: after.exercise.exerciseId, name: after.exercise.name }, ...exercises]
      : exercises;
  const selectedMeal = mealOptions.find((m) => m.mealId === choice.mealId);
  const portion = Number(choice.portionPercent);

  return (
    <fieldset className="pr-editor">
      <legend>Your choice for change {change.changeNo}</legend>
      <div className="pr-choice">
        <label>
          <input
            type="radio"
            name={name}
            checked={choice.action === "APPLY"}
            onChange={() => onChange({ action: "APPLY" })}
          />
          {change.changeType === "REMOVE" ? "Remove the item" : "Apply"}
        </label>
        <label>
          <input
            type="radio"
            name={name}
            checked={choice.action === "SKIP"}
            onChange={() => onChange({ action: "SKIP" })}
          />
          {change.changeType === "ADD" ? "Do not add" : "Keep the original"}
        </label>
      </div>

      {editable && isMeal && (
        <div className="pr-fields">
          <label>
            Meal
            <select
              value={choice.mealId ?? ""}
              onChange={(e) => onChange({ mealId: Number(e.target.value) })}
            >
              {mealOptions.map((m) => (
                <option key={m.mealId} value={m.mealId}>
                  {m.name} · {Math.round(m.kcal)} kcal
                </option>
              ))}
            </select>
          </label>
          <label>
            Portion, %
            <input
              type="number"
              min={MIN_PORTION}
              max={MAX_PORTION}
              step={5}
              value={choice.portionPercent}
              onChange={(e) => onChange({ portionPercent: e.target.value })}
            />
          </label>
          <label>
            Time
            <input
              type="time"
              value={choice.plannedTime}
              onChange={(e) => onChange({ plannedTime: e.target.value })}
            />
          </label>
          {selectedMeal && Number.isFinite(portion) && portion > 0 && (
            <p className="pr-small">≈ {Math.round((selectedMeal.kcal * portion) / 100)} kcal</p>
          )}
        </div>
      )}

      {editable && !isMeal && (
        <div className="pr-fields">
          <label>
            Exercise
            <select
              value={choice.exerciseId ?? ""}
              onChange={(e) => onChange({ exerciseId: Number(e.target.value) })}
            >
              {exerciseOptions.map((x) => (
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
              value={choice.durationMin}
              onChange={(e) => onChange({ durationMin: e.target.value })}
            />
          </label>
          <label>
            Time
            <input
              type="time"
              value={choice.plannedTime}
              onChange={(e) => onChange({ plannedTime: e.target.value })}
            />
          </label>
        </div>
      )}
    </fieldset>
  );
}

export default PlanReview;