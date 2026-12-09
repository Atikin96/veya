
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import "./PlanReview.css";
import {
  Apple,
  Utensils,
  Lock,
  Sparkles,
  CheckCircle,
} from "lucide-react";
import { readMockDatabase } from "../../api/mock/mock-storage";
import { recoveryApi } from "../../api/recovery.api";
import type { components } from "../../types/api/veya-api";

type RecoveryProposal = components["schemas"]["RecoveryProposal"];
type DecisionRequest = components["schemas"]["DecisionRequest"];

function PlanReview() {
  const navigate = useNavigate();

  const [proposal, setProposal] = useState<RecoveryProposal | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;

    const loadProposal = async () => {
      try {
        const database = readMockDatabase();
        const pending = database.proposals.find(
          (item) =>
            item.planId === database.plan.planId &&
            item.status === "PENDING",
        );

        const result =
          pending ??
          (await recoveryApi.createRecoveryProposal(database.plan.planId, {
            baseVersion: database.plan.activeVersion,
          }));

        if (active) {
          setProposal(result);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not create a recovery proposal.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void loadProposal();

    return () => {
      active = false;
    };
  }, []);

  const handleDecision = async (
    decision: DecisionRequest["decision"],
  ) => {
    if (!proposal) return;

    setError("");
    setSuccess("");
    setSaving(true);

    try {
      await recoveryApi.decideRecoveryProposal(proposal.proposalId, {
        decision,
        baseVersion: proposal.baseVersion,
      });

      if (decision === "ACCEPT") {
        setSuccess("Your updated plan has been saved.");
        window.setTimeout(() => navigate("/"), 900);
      } else {
        setSuccess("The original plan has been kept.");
        window.setTimeout(() => navigate("/"), 900);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save your decision.",
      );
    } finally {
      setSaving(false);
    }
  };

  const changes = proposal?.changes ?? [];
  const totals = proposal?.totals;

  if (loading) {
    return (
      <div className="plan-review">
        <h1>Preparing your plan adjustment...</h1>
      </div>
    );
  }

  if (error && !proposal) {
    return (
      <div className="plan-review">
        <h1>Plan adjustment unavailable</h1>
        <p className="pr-small">{error}</p>
        <Link to="/nutrition" className="pr-decline">
          Back to nutrition
        </Link>
      </div>
    );
  }

  return (
    <div className="plan-review">
      <div className="pr-heading">
        <div>
          <h1>Bring your plan back into rhythm</h1>
          <p>
            {proposal
              ? `Plan version ${proposal.baseVersion} · Review the proposed changes.`
              : "Review your remaining plan."}
          </p>
        </div>
        <span className="pr-badge">
          {proposal?.status === "PENDING"
            ? "Awaiting your decision"
            : "No pending changes"}
        </span>
      </div>

      {proposal && (
        <>
          <div className="pr-layout">
            <section>
              <div className="pr-section-head">
                <h2>Change only what is still ahead</h2>
                <span>{changes.length} suggestions</span>
              </div>

              {changes.map((change) => {
                const before = change.before;
                const after = change.after;

                const isSnack = before?.mealSlot === "SNACK";

                return (
                  <div className="pr-item" key={change.changeId}>
                    <div className="pr-item-top">
                      <h3>
                        {isSnack ? (
                          <Apple size={18} />
                        ) : (
                          <Utensils size={18} />
                        )}
                        {before?.mealSlot ?? "Meal"} ·{" "}
                        {before?.plannedTime ?? "Scheduled"}
                      </h3>
                      <span className="pr-pill">
                        {before?.plannedKcal != null &&
                        after?.plannedKcal != null
                          ? `${after.plannedKcal - before.plannedKcal} kcal`
                          : change.changeType}
                      </span>
                    </div>

                    <div className="pr-change">
                      <span>
                        {before?.meal?.name ?? "Original meal"} ·{" "}
                        {before?.plannedKcal ?? "—"} kcal
                      </span>
                      <span className="pr-arrow">→</span>
                      <strong>
                        {after?.meal?.name ?? "Updated meal"} ·{" "}
                        {after?.plannedKcal ?? "—"} kcal
                      </strong>
                    </div>

                    <div className="pr-item-bottom">
                      <p>{change.reason.text}</p>
                    </div>
                  </div>
                );
              })}

              <div className="pr-locked">
                <Lock size={16} />
                <div>
                  <strong>Logged entries stay unchanged</strong>
                  <p>
                    Previously recorded meals are not modified by this
                    proposal.
                  </p>
                </div>
              </div>
            </section>

            <aside>
              <div className="pr-card">
                <h2>Your day after changes</h2>
                <span className="pr-label">
                  NUTRITION FORECAST, NOT LOGGED
                </span>

                <p className="pr-total">
                  <strong>
                    {Math.round(totals?.forecastKcal ?? 0).toLocaleString(
                      "en-US",
                    )}
                  </strong>{" "}
                  /{" "}
                  {(totals?.targetKcal ?? 2000).toLocaleString("en-US")}
                </p>
                <p className="pr-small">kcal if you follow the new plan</p>

                <div className="pr-row">
                  <span>Already logged</span>
                  <strong>
                    {Math.round(totals?.consumedKcal ?? 0)} kcal
                  </strong>
                </div>
                <div className="pr-row">
                  <span>New remaining plan</span>
                  <strong>
                    {Math.round(
                      totals?.remainingPlannedKcalAfter ?? 0,
                    )}{" "}
                    kcal
                  </strong>
                </div>
                <div className="pr-row">
                  <span>Original remaining plan</span>
                  <strong>
                    {Math.round(
                      totals?.remainingPlannedKcalBefore ?? 0,
                    )}{" "}
                    kcal
                  </strong>
                </div>
              </div>

              <div className="pr-tip">
                <Sparkles size={18} />
                <div>
                  <strong>Your plan remains under your control</strong>
                  <p>
                    Review the suggested changes before deciding. Your
                    existing food diary entries are preserved.
                  </p>
                </div>
              </div>
            </aside>
          </div>

          <div className="pr-decision">
            <div>
              <h2>You decide what changes</h2>
              <p>
                Your plan stays the same until you confirm. If you decline,
                all original items are kept.
              </p>
            </div>

            <div className="pr-buttons">
              <button
                className="pr-accept"
                disabled={saving}
                onClick={() => void handleDecision("ACCEPT")}
              >
                <CheckCircle size={15} />
                {saving ? "Saving..." : "Accept changes"}
              </button>

              <button
                className="pr-edit"
                type="button"
                disabled
                title="Editing is not available in the current API contract."
              >
                Edit unavailable
              </button>

              <button
                className="pr-decline"
                disabled={saving}
                onClick={() => void handleDecision("REJECT")}
              >
                Decline
              </button>
            </div>
          </div>
        </>
      )}

      {success && <p className="pr-small">{success}</p>}
      {error && <p className="pr-small">{error}</p>}

      <p className="pr-footer">VEYA · Reach your goals at your own pace</p>
    </div>
  );
}

export default PlanReview;
