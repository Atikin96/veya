
import { useMemo, useState } from "react";
import "./History.css";
import { Download, CalendarDays, Scale } from "lucide-react";
import { readMockDatabase } from "../../api/mock/mock-storage";
import type { components } from "../../types/api/veya-api";

type FoodEntry = components["schemas"]["FoodEntry"];
type ActivityEntry = components["schemas"]["ActivityEntry"];
type RecoveryProposal = components["schemas"]["RecoveryProposal"];

type HistoryTab = "overview" | "nutrition" | "activity" | "changes";

function getToday(): string {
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

function formatTime(date: string): string {
  return new Date(date).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getMealLabel(slot: FoodEntry["mealSlot"]): string {
  const labels: Record<FoodEntry["mealSlot"], string> = {
    BREAKFAST: "Breakfast",
    LUNCH: "Lunch",
    SNACK: "Snack",
    DINNER: "Dinner",
  };

  return labels[slot] ?? slot;
}

function getActivityLabel(status: ActivityEntry["status"]): string {
  const labels: Record<ActivityEntry["status"], string> = {
    COMPLETED: "Completed",
    SKIPPED: "Skipped",
    CHANGED: "Modified",
  };

  return labels[status];
}

function getProposalLabel(status: RecoveryProposal["status"]): string {
  const labels: Record<RecoveryProposal["status"], string> = {
    PENDING: "Awaiting a decision",
    STALE: "Outdated",
    ACCEPTED: "Accepted",
    EDITED: "Edited",
    REJECTED: "Declined",
  };

  return labels[status];
}

function getProposalClass(status: RecoveryProposal["status"]): string {
  if (status === "PENDING") return "warning";
  if (status === "ACCEPTED" || status === "EDITED") return "success";
  return "gray";
}

function History() {
  const [tab, setTab] = useState<HistoryTab>("overview");

  const [database] = useState(() => readMockDatabase());

  const foodEntries = database.foodEntries;
  const activityEntries = database.activityEntries;
  const proposals = database.proposals;

  const groupedDates = useMemo(() => {
    return Array.from(
      new Set([
        ...foodEntries.map((entry) => entry.date),
        ...activityEntries.map((entry) => entry.date),
      ]),
    ).sort((a, b) => b.localeCompare(a));
  }, [foodEntries, activityEntries]);

  const today = getToday();

  function exportEntries() {
    const rows = [
      ["Date", "Type", "Name", "Status", "Calories", "Duration"],
      ...foodEntries.map((entry) => [
        entry.date,
        "Nutrition",
        entry.foodName,
        getMealLabel(entry.mealSlot),
        String(entry.kcal),
        "",
      ]),
      ...activityEntries.map((entry) => [
        entry.date,
        "Activity",
        entry.exerciseName,
        getActivityLabel(entry.status),
        "",
        entry.durationMin === null ? "" : String(entry.durationMin),
      ]),
    ];

    const csv = rows
      .map((row) =>
        row
          .map((value) => `"${String(value).replaceAll('"', '""')}"`)
          .join(","),
      )
      .join("\n");

    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "veya-history.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function renderDay(date: string) {
    const meals = foodEntries.filter((entry) => entry.date === date);
    const activities = activityEntries.filter(
      (entry) => entry.date === date,
    );

    const totalKcal = meals.reduce((sum, entry) => sum + entry.kcal, 0);

    const sortedMeals = [...meals].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );

    const sortedActivities = [...activities].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );

    return (
      <div className="hs-card hs-day" key={date}>
        <div className="hs-day-head">
          <h3>{date === today ? "Today" : formatDate(date)}</h3>
          <span>
            {date === today ? "Day in progress" : "Entries saved"}
          </span>
        </div>

        {sortedMeals.map((entry) => (
          <div className="hs-entry" key={entry.entryId}>
            <span className="hs-time">{formatTime(entry.createdAt)}</span>
            <span className="hs-entry-name">
              {getMealLabel(entry.mealSlot)} · {entry.foodName}
            </span>
            <strong>{Math.round(entry.kcal)} kcal</strong>
          </div>
        ))}

        {sortedActivities.map((entry) => (
          <div className="hs-entry" key={entry.entryId}>
            <span className="hs-time">{formatTime(entry.createdAt)}</span>
            <span className="hs-entry-name">
              {entry.exerciseName} · {getActivityLabel(entry.status)}
            </span>
            <strong>
              {entry.durationMin !== null
                ? `${entry.durationMin} min`
                : "—"}
            </strong>
          </div>
        ))}

        <div className="hs-day-footer">
          <span>
            {meals.length > 0
              ? `Logged ${Math.round(totalKcal)} kcal`
              : "No meals logged"}
          </span>
          <span>
            {activities.length > 0
              ? `${activities.length} activity records`
              : "No activities recorded"}
          </span>
        </div>
      </div>
    );
  }

  const visibleDates =
    tab === "nutrition"
      ? groupedDates.filter((date) =>
          foodEntries.some((entry) => entry.date === date),
        )
      : tab === "activity"
        ? groupedDates.filter((date) =>
            activityEntries.some((entry) => entry.date === date),
          )
        : groupedDates;

  const visibleProposals = [...proposals].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  return (
    <div className="history">
      <div className="hs-heading">
        <div>
          <h1>Your journey, without judgment</h1>
          <p>Food and activity logs, and your decisions about plan changes.</p>
        </div>

        <button className="hs-export" onClick={exportEntries}>
          <Download size={14} />
          Export entries
        </button>
      </div>

      <div className="hs-toolbar">
        <div className="hs-tabs">
          {(
            [
              ["overview", "Overview"],
              ["nutrition", "Nutrition"],
              ["activity", "Activity"],
              ["changes", "Plan changes"],
            ] as [HistoryTab, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              className={tab === value ? "active" : ""}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <span className="hs-period">
          <CalendarDays size={14} />
          {groupedDates.length > 0
            ? `${groupedDates[groupedDates.length - 1]} — ${groupedDates[0]}`
            : "No entries yet"}
        </span>
      </div>

      {(tab === "overview" || tab === "nutrition" || tab === "activity") && (
        <>
          {tab === "overview" && (
            <div className="hs-top">
              <div className="hs-card">
                <div className="hs-card-head">
                  <h2>Weight trend</h2>
                  <span className="hs-link">No measurements yet</span>
                </div>

                <div className="hs-empty-measurements">
                  <Scale size={28} />
                  <p>
                    Your weight history will appear here when measurement
                    tracking is available.
                  </p>
                </div>
              </div>

              <div className="hs-card">
                <h2>Your activity at a glance</h2>

                <div className="hs-weights">
                  <div>
                    <strong className="hs-big">{foodEntries.length}</strong>
                    <span>Food entries</span>
                  </div>
                  <div>
                    <strong>{activityEntries.length}</strong>
                    <span>Activity entries</span>
                  </div>
                  <div>
                    <strong>{proposals.length}</strong>
                    <span>Plan proposals</span>
                  </div>
                </div>

                <p className="hs-small">
                  These numbers reflect records saved in your account.
                </p>
              </div>
            </div>
          )}

          <div className="hs-bottom">
            <section>
              <div className="hs-section-head">
                <h2>
                  {tab === "nutrition"
                    ? "Nutrition entries"
                    : tab === "activity"
                      ? "Activity entries"
                      : "Entry log"}
                </h2>
                <span className="hs-link">
                  {visibleDates.length} days
                </span>
              </div>

              {visibleDates.length === 0 ? (
                <div className="hs-card hs-day">
                  <h3>No entries yet</h3>
                  <p>
                    {tab === "nutrition"
                      ? "Your logged meals will appear here."
                      : tab === "activity"
                        ? "Your completed and skipped activities will appear here."
                        : "Your food and activity history will appear here as you use VEYA."}
                  </p>
                </div>
              ) : (
                visibleDates.map((date) => renderDay(date))
              )}
            </section>

            {tab === "overview" && (
              <section>
                <div className="hs-section-head">
                  <h2>Plan decisions</h2>
                </div>

                <div className="hs-card hs-decisions">
                  {visibleProposals.length === 0 ? (
                    <p>
                      No plan adjustments yet. Your recovery decisions will
                      appear here.
                    </p>
                  ) : (
                    visibleProposals.map((proposal) => (
                      <div
                        className="hs-decision"
                        key={proposal.proposalId}
                      >
                        <div className="hs-decision-top">
                          <span>
                            {formatDate(proposal.createdAt.slice(0, 10))} ·{" "}
                            {formatTime(proposal.createdAt)}
                          </span>
                          <span
                            className={`hs-pill ${getProposalClass(proposal.status)}`}
                          >
                            {getProposalLabel(proposal.status)}
                          </span>
                        </div>

                        <h4>Plan adjustment · Version {proposal.baseVersion}</h4>
                        <p>
                          {proposal.changes.length} proposed change
                          {proposal.changes.length === 1 ? "" : "s"}.
                          {proposal.status === "PENDING"
                            ? " The proposal is awaiting your decision."
                            : proposal.status === "ACCEPTED"
                              ? " You accepted this adjustment."
                              : proposal.status === "REJECTED"
                                ? " You declined this adjustment."
                                : ""}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}
          </div>
        </>
      )}

      {tab === "changes" && (
        <section>
          <div className="hs-section-head">
            <h2>Plan decisions</h2>
            <span className="hs-link">
              {visibleProposals.length} proposals
            </span>
          </div>

          <div className="hs-card hs-decisions">
            {visibleProposals.length === 0 ? (
              <p>
                No plan adjustments yet. When VEYA suggests a plan recovery,
                your decision will be recorded here.
              </p>
            ) : (
              visibleProposals.map((proposal) => (
                <div className="hs-decision" key={proposal.proposalId}>
                  <div className="hs-decision-top">
                    <span>
                      {formatDate(proposal.createdAt.slice(0, 10))} ·{" "}
                      {formatTime(proposal.createdAt)}
                    </span>
                    <span
                      className={`hs-pill ${getProposalClass(proposal.status)}`}
                    >
                      {getProposalLabel(proposal.status)}
                    </span>
                  </div>

                  <h4>Plan adjustment · Version {proposal.baseVersion}</h4>
                  <p>
                    {proposal.changes.length} proposed change
                    {proposal.changes.length === 1 ? "" : "s"}.
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      <p className="hs-footer">VEYA · Reach your goals at your own pace</p>
    </div>
  );
}

export default History;
