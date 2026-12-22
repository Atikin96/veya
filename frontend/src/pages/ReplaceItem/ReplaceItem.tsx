import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CircleCheck, Dumbbell, Utensils } from "lucide-react";
import "./ReplaceItem.css";
import { planApi } from "../../api/plan.api";
import { errorMessage, toApiError, type BlockingConstraint } from "../../api/errors";
import { SLOT_LABELS, type Plan, type PlanItem, type Reason } from "../../api/types";
import BlockingConstraints from "../../components/BlockingConstraints";
import { formatLongDate, shortTime } from "../../utils/date";

interface Option {
  id: number;
  name: string;
  kcal: number | null;
  detail: string;
  durationMin: number | null;
  reasons: Reason[];
}

/**
 * US-10 (meal) and US-14 (exercise): feasible alternatives for one PLANNED item with the reasons why they fit. The
 * active plan changes only when the user confirms; the server checks baseVersion (409 when the plan changed).
 */
function ReplaceItem() {
  const { planId = "", itemKey = "" } = useParams();
  const navigate = useNavigate();

  const [plan, setPlan] = useState<Plan | null>(null);
  const [options, setOptions] = useState<Option[]>([]);
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [blocked, setBlocked] = useState<BlockingConstraint[]>([]);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [stale, setStale] = useState(false);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const p = await planApi.getPlan(planId);
        if (!active) return;
        setPlan(p);
        const current = p.items.find((i) => i.itemKey === itemKey);
        if (!current || current.status !== "PLANNED") return;
        if (current.itemType === "MEAL") {
          const result = await planApi.getMealOptions(planId, itemKey);
          if (!active) return;
          setBaseVersion(result.baseVersion);
          setOptions(
            result.options.map((o) => ({
              id: o.mealId,
              name: o.name,
              kcal: o.kcal,
              detail: `P ${Math.round(o.proteinG)} g · F ${Math.round(o.fatG)} g · C ${Math.round(o.carbsG)} g · ${o.prepTimeMin} min`,
              durationMin: null,
              reasons: o.reasons,
            })),
          );
        } else {
          const result = await planApi.getExerciseOptions(planId, itemKey);
          if (!active) return;
          setBaseVersion(result.baseVersion);
          setOptions(
            result.options.map((o) => ({
              id: o.exerciseId,
              name: o.name,
              kcal: null,
              detail: `${o.durationMin} min`,
              durationMin: o.durationMin,
              reasons: o.reasons,
            })),
          );
        }
      } catch (e) {
        if (!active) return;
        const apiError = toApiError(e);
        if (apiError.status === 422) setBlocked(apiError.blockingConstraints);
        else setLoadError(apiError.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [planId, itemKey, reloads]);

  const item: PlanItem | undefined = plan?.items.find((i) => i.itemKey === itemKey);
  const choice = options.find((o) => o.id === selected) ?? null;
  const dayKcal = useMemo(
    () => (plan?.items ?? []).reduce((sum, i) => sum + (i.plannedKcal ?? 0), 0),
    [plan],
  );

  const confirm = async () => {
    if (!item || !choice || baseVersion === null) return;
    setSaving(true);
    setSaveError("");
    try {
      await planApi.replaceItem(
        planId,
        itemKey,
        item.itemType === "MEAL"
          ? { baseVersion, mealId: choice.id }
          : { baseVersion, exerciseId: choice.id, durationMin: choice.durationMin ?? item.durationMin ?? 30 },
      );
      navigate(`/plan?date=${plan?.date ?? ""}`, { replace: true });
    } catch (e) {
      const apiError = toApiError(e);
      if (apiError.code === "STALE_PLAN_VERSION") setStale(true);
      if (apiError.status === 422) setBlocked(apiError.blockingConstraints);
      setSaveError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const reload = () => {
    setLoading(true);
    setStale(false);
    setSaveError("");
    setSelected(null);
    setReloads((n) => n + 1);
  };

  const isMeal = item?.itemType === "MEAL";
  const title = isMeal
    ? `Replace ${item?.mealSlot ? SLOT_LABELS[item.mealSlot].toLowerCase() : "meal"}?`
    : "Replace workout?";
  const backTo = plan ? `/plan?date=${plan.date}` : "/plan";

  return (
    <div className="replace">
      <div className="rp-heading">
        <div>
          <h1>{item ? title : "Replace item"}</h1>
          {plan && (
            <p>
              {formatLongDate(plan.date)} · Options that meet your exclusions, time and equipment.
            </p>
          )}
        </div>
        <Link to={backTo} className="rp-back">
          <ArrowLeft size={14} />
          Back to plan
        </Link>
      </div>

      {loading && <p aria-busy="true">Looking for suitable options...</p>}
      {loadError && (
        <p className="app-error" role="alert">
          {loadError}
        </p>
      )}
      {!loading && plan && !item && <p className="app-error">This item is not part of the active plan.</p>}
      {!loading && item && item.status !== "PLANNED" && (
        <p className="app-error">
          This item is already {item.status.toLowerCase()} and can no longer be replaced.
        </p>
      )}

      {!loading && item && item.status === "PLANNED" && (
        <div className="rp-layout">
          <div className="rp-card rp-current">
            <span className="rp-label">
              CURRENT {isMeal ? "MEAL" : "WORKOUT"}
              {item.plannedTime && ` · ${shortTime(item.plannedTime)}`}
            </span>
            <h2>{item.meal?.name ?? item.exercise?.name}</h2>
            {isMeal ? (
              <>
                <p className="rp-current-kcal">
                  <strong>{Math.round(item.plannedKcal ?? 0)}</strong> kcal / serving
                </p>
                <p className="rp-small">
                  P {Math.round(item.plannedProteinG ?? 0)} g · F {Math.round(item.plannedFatG ?? 0)} g ·
                  C {Math.round(item.plannedCarbsG ?? 0)} g
                </p>
              </>
            ) : (
              <p className="rp-current-kcal">
                <strong>{item.durationMin}</strong> min
              </p>
            )}
            <div className="rp-current-bottom">
              <span className="rp-chip">Not done yet</span>
            </div>
          </div>

          <div className="rp-options">
            <div className="rp-options-head">
              <h2>Suitable options</h2>
              <span>{options.length} options</span>
            </div>

            <BlockingConstraints
              title="No alternative fits your current constraints"
              constraints={blocked}
            />

            {options.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={selected === o.id}
                className={selected === o.id ? "rp-option active" : "rp-option"}
                onClick={() => setSelected(o.id)}
              >
                <span className="rp-option-icon" aria-hidden="true">
                  {isMeal ? <Utensils size={18} /> : <Dumbbell size={18} />}
                </span>
                <div className="rp-option-info">
                  <h3>{o.name}</h3>
                  {o.kcal !== null && <strong>{Math.round(o.kcal)} kcal</strong>}
                  <span>{o.detail}</span>
                </div>
                <div className="rp-option-bottom">
                  <span>{o.reasons.map((r) => r.text).join(" ")}</span>
                  <span className="rp-select-text">{selected === o.id ? "Selected" : "Select"}</span>
                </div>
                <div className="rp-radio">
                  {selected === o.id ? <CircleCheck size={18} /> : <span></span>}
                </div>
              </button>
            ))}
          </div>

          <div className="rp-card rp-change">
            <h2>What will change</h2>
            <span className="rp-chip">This item only</span>

            {isMeal ? (
              <>
                <div className="rp-compare">
                  <div>
                    <span>Before</span>
                    <strong>{Math.round(item.plannedKcal ?? 0)}</strong>
                  </div>
                  <ArrowRight size={16} />
                  <div>
                    <span>After, kcal</span>
                    <strong>{choice?.kcal != null ? Math.round(choice.kcal) : "—"}</strong>
                  </div>
                </div>
                {choice?.kcal != null && (
                  <>
                    <div className="rp-diff">
                      <span>Difference</span>
                      <strong>
                        {choice.kcal - (item.plannedKcal ?? 0) >= 0 ? "+" : "−"}
                        {Math.abs(Math.round(choice.kcal - (item.plannedKcal ?? 0)))} kcal
                      </strong>
                    </div>
                    <p className="rp-small">
                      Planned day: {Math.round(dayKcal)} →{" "}
                      {Math.round(dayKcal - (item.plannedKcal ?? 0) + choice.kcal)} kcal.
                    </p>
                  </>
                )}
              </>
            ) : (
              <div className="rp-compare rp-compare-text">
                <div>
                  <span>Before</span>
                  <strong>{item.exercise?.name}</strong>
                </div>
                <ArrowRight size={16} />
                <div>
                  <span>After</span>
                  <strong>{choice ? `${choice.name}, ${choice.durationMin} min` : "—"}</strong>
                </div>
              </div>
            )}

            {saveError && (
              <p className="app-error" role="alert">
                {saveError}
              </p>
            )}
            {stale && (
              <button type="button" className="rp-cancel" onClick={reload}>
                Reload the current plan
              </button>
            )}

            <button
              type="button"
              className="rp-confirm"
              disabled={!choice || saving || stale}
              onClick={confirm}
            >
              {saving ? "Saving..." : "Confirm replacement"}
            </button>
            <Link to={backTo} className="rp-cancel">
              Cancel
            </Link>

            <p className="rp-small">
              Until you confirm, the current item stays in your plan. A new plan version is created;
              the earlier version is kept.
            </p>
          </div>
        </div>
      )}

      <p className="rp-footer">Calories and macros are estimates from the meal catalogue.</p>
    </div>
  );
}

export default ReplaceItem;