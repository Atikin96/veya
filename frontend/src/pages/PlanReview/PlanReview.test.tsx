import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import PlanReview from "./PlanReview";
import { planApi } from "../../api/plan.api";
import { recoveryApi } from "../../api/recovery.api";
import { nutritionApi } from "../../api/nutrition.api";
import { workoutsApi } from "../../api/workouts.api";
import { ApiError } from "../../api/errors";
import type { Deviation, RecoveryProposal } from "../../api/types";
import { DINNER_KEY, PLAN_ID, mealItem, plan } from "../../test/fixtures";

vi.mock("../../api/plan.api", () => ({
  planApi: { getPlan: vi.fn(), getOpenDeviations: vi.fn() },
}));
vi.mock("../../api/recovery.api", () => ({
  recoveryApi: { createRecoveryProposal: vi.fn(), decideRecoveryProposal: vi.fn() },
}));
vi.mock("../../api/nutrition.api", () => ({ nutritionApi: { listMeals: vi.fn() } }));
vi.mock("../../api/workouts.api", () => ({ workoutsApi: { getExercises: vi.fn() } }));

const REPLACE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADD_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROPOSAL_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const deviation: Deviation = {
  deviationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  type: "KCAL_DIFFERENCE",
  itemKey: null,
  kcalDifference: 250,
  details: "Lunch was 250 kcal above the plan.",
  detectedAt: "2026-12-09T13:30:00Z",
};

function proposal(): RecoveryProposal {
  return {
    proposalId: PROPOSAL_ID,
    planId: PLAN_ID,
    baseVersion: 1,
    status: "PENDING",
    createdAt: "2026-12-09T14:00:00Z",
    changes: [
      {
        changeId: REPLACE_ID,
        changeNo: 1,
        changeType: "REPLACE",
        targetItemKey: DINNER_KEY,
        before: mealItem(),
        after: {
          itemType: "MEAL",
          mealSlot: "DINNER",
          plannedTime: "19:00",
          meal: { mealId: 8, name: "Tofu vegetable stir-fry" },
          exercise: null,
          plannedKcal: 565.4,
          plannedProteinG: 25,
          plannedFatG: 20,
          plannedCarbsG: 72,
          durationMin: null,
        },
        reason: { category: "NUTRITION", text: "A lighter dinner keeps the day close to your target." },
      },
      {
        changeId: ADD_ID,
        changeNo: 2,
        changeType: "ADD",
        targetItemKey: null,
        before: null,
        after: {
          itemType: "WORKOUT",
          mealSlot: null,
          plannedTime: "20:30",
          meal: null,
          exercise: { exerciseId: 3, name: "Bodyweight circuit" },
          plannedKcal: null,
          plannedProteinG: null,
          plannedFatG: null,
          plannedCarbsG: null,
          durationMin: 20,
        },
        reason: { category: "TIME", text: "Fits the 40 minutes you still have." },
      },
    ],
    totals: {
      targetKcal: 1900,
      consumedKcal: 1100,
      remainingPlannedKcalBefore: 580,
      remainingPlannedKcalAfter: 565.4,
      forecastKcal: 1665.4,
    },
  };
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={[`/recovery/${PLAN_ID}`]}>
      <Routes>
        <Route path="/recovery/:planId" element={<PlanReview />} />
        <Route path="/plan" element={<p>Plan page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("PlanReview (US-16 to US-19, Q12 option b)", () => {
  beforeEach(() => {
    vi.mocked(planApi.getPlan).mockResolvedValue(plan({ recoveryRequired: true }));
    vi.mocked(planApi.getOpenDeviations).mockResolvedValue([deviation]);
    vi.mocked(recoveryApi.createRecoveryProposal).mockResolvedValue(proposal());
    vi.mocked(recoveryApi.decideRecoveryProposal).mockResolvedValue({
      proposalId: PROPOSAL_ID,
      decision: "ACCEPT",
      decidedAt: "2026-12-09T14:05:00Z",
      plan: plan({ activeVersion: 2, changeReason: "RECOVERY_ACCEPTED" }),
    });
    vi.mocked(nutritionApi.listMeals).mockResolvedValue([
      {
        mealId: 8,
        name: "Tofu vegetable stir-fry",
        mealSlot: "DINNER",
        prepTimeMin: 20,
        kcal: 565.4,
        proteinG: 25,
        fatG: 20,
        carbsG: 72,
        ingredientCodes: ["SOY"],
      },
      {
        mealId: 9,
        name: "Buckwheat with chicken",
        mealSlot: "DINNER",
        prepTimeMin: 25,
        kcal: 447,
        proteinG: 40,
        fatG: 10,
        carbsG: 50,
        ingredientCodes: ["BUCKWHEAT", "CHICKEN"],
      },
    ]);
    vi.mocked(workoutsApi.getExercises).mockResolvedValue([
      { exerciseId: 2, name: "Brisk walking", metValue: 4.3, requiredEquipment: [] },
      { exerciseId: 3, name: "Bodyweight circuit", metValue: 8, requiredEquipment: [] },
    ]);
  });

  it("creates a proposal for the active version and shows deviations, reasons and totals", async () => {
    renderPage();

    expect(await screen.findByText("A lighter dinner keeps the day close to your target.")).toBeInTheDocument();
    expect(recoveryApi.createRecoveryProposal).toHaveBeenCalledWith(PLAN_ID, 1);
    expect(screen.getByText("Lunch was 250 kcal above the plan.", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("Fits the 40 minutes you still have.")).toBeInTheDocument();
    expect(screen.getByText("Pork with potatoes · 580 kcal")).toBeInTheDocument();
    expect(screen.getByText("Tofu vegetable stir-fry · 565 kcal")).toBeInTheDocument();
    expect(screen.getByText("1,665")).toBeInTheDocument();
  });

  it("ACCEPT sends the decision with the base version and returns to the plan", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /accept changes/i }));

    expect(recoveryApi.decideRecoveryProposal).toHaveBeenCalledWith(PROPOSAL_ID, {
      decision: "ACCEPT",
      baseVersion: 1,
    });
    expect(await screen.findByText("Plan page", {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it("REJECT keeps the plan", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /decline/i }));

    expect(recoveryApi.decideRecoveryProposal).toHaveBeenCalledWith(PROPOSAL_ID, {
      decision: "REJECT",
      baseVersion: 1,
    });
    expect(await screen.findByText("The original plan has been kept.")).toBeInTheDocument();
  });

  it("EDIT sends one choice per change with only the edited values", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /edit changes/i }));
    const dinner = screen.getByTestId("change-1");
    await within(dinner).findByRole("option", { name: /buckwheat with chicken/i });
    await user.selectOptions(within(dinner).getByLabelText("Meal"), "9");
    const portion = within(dinner).getByLabelText("Portion, %");
    await user.clear(portion);
    await user.type(portion, "75");
    expect(within(dinner).getByText("≈ 335 kcal")).toBeInTheDocument();
    await user.click(within(screen.getByTestId("change-2")).getByLabelText("Do not add"));
    await user.click(screen.getByRole("button", { name: /save edited plan/i }));

    expect(recoveryApi.decideRecoveryProposal).toHaveBeenCalledWith(PROPOSAL_ID, {
      decision: "EDIT",
      baseVersion: 1,
      edits: [
        { changeId: REPLACE_ID, action: "APPLY", mealId: 9, portionPercent: 75 },
        { changeId: ADD_ID, action: "SKIP" },
      ],
    });
    expect(await screen.findByText("Your edited plan has been saved as a new version.")).toBeInTheDocument();
  });

  it("EDIT cannot be saved when every change is skipped or a portion is out of range", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /edit changes/i }));
    const portion = within(screen.getByTestId("change-1")).getByLabelText("Portion, %");
    await user.clear(portion);
    await user.type(portion, "300");
    expect(screen.getByText("Portion must be between 25 and 200 %.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save edited plan/i })).toBeDisabled();

    await user.click(within(screen.getByTestId("change-1")).getByLabelText("Keep the original"));
    await user.click(within(screen.getByTestId("change-2")).getByLabelText("Do not add"));
    expect(screen.getByText(/apply at least one change/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save edited plan/i })).toBeDisabled();
  });

  it("shows a 400 INVALID_EDIT field error under the change it belongs to", async () => {
    const user = userEvent.setup();
    vi.mocked(recoveryApi.decideRecoveryProposal).mockRejectedValue(
      new ApiError(400, "INVALID_EDIT", "The edited proposal cannot be applied.", [
        { field: "edits[1].durationMin", message: "needs 45 min but only 40 min are available" },
      ]),
    );
    renderPage();

    await user.click(await screen.findByRole("button", { name: /edit changes/i }));
    const workout = screen.getByTestId("change-2");
    const duration = within(workout).getByLabelText("Duration, min");
    await user.clear(duration);
    await user.type(duration, "45");
    await user.click(screen.getByRole("button", { name: /save edited plan/i }));

    expect(
      await within(workout).findByText("needs 45 min but only 40 min are available"),
    ).toBeInTheDocument();
    expect(vi.mocked(recoveryApi.decideRecoveryProposal).mock.calls[0][1].edits?.[1]).toEqual({
      changeId: ADD_ID,
      action: "APPLY",
      durationMin: 45,
    });
  });

  it("a stale base version (409) blocks the decision and offers a new proposal", async () => {
    const user = userEvent.setup();
    vi.mocked(recoveryApi.decideRecoveryProposal).mockRejectedValue(
      new ApiError(409, "STALE_PLAN_VERSION", "Stale baseVersion 1: active plan version is 2.", [], [], 2),
    );
    renderPage();

    await user.click(await screen.findByRole("button", { name: /accept changes/i }));
    expect(await screen.findByText(/nothing was saved/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /accept changes/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /create a new proposal/i }));
    expect(await screen.findAllByText("A lighter dinner keeps the day close to your target.")).toHaveLength(1);
    expect(recoveryApi.createRecoveryProposal).toHaveBeenCalledTimes(2);
  });

  it("no feasible combination (422) shows the blocking constraints and no decision", async () => {
    vi.mocked(recoveryApi.createRecoveryProposal).mockRejectedValue(
      new ApiError(422, "RECOVERY_NOT_FEASIBLE", "No feasible recovery plan exists.", [], [
        { type: "TIME", itemKey: null, message: "Only 10 minutes are available." },
      ]),
    );
    renderPage();

    expect(await screen.findByText("No feasible adjustment for the rest of the day")).toBeInTheDocument();
    expect(screen.getByText("Only 10 minutes are available.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /accept changes/i })).not.toBeInTheDocument();
  });

  it("does not create a proposal when recovery is not required", async () => {
    vi.mocked(planApi.getPlan).mockResolvedValue(plan({ recoveryRequired: false }));
    renderPage();

    expect(await screen.findByText("Your plan is on track")).toBeInTheDocument();
    expect(recoveryApi.createRecoveryProposal).not.toHaveBeenCalled();
  });
});
