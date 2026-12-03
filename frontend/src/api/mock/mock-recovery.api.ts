
import type { components } from "../../types/api/veya-api";
import {
  readMockDatabase,
  updateMockDatabase,
  createMockId,
} from "./mock-storage";
import { getMockMealsForSlot } from "./mock-meals";

type Plan = components["schemas"]["Plan"];
type PlanItem = components["schemas"]["PlanItem"];
type RecoveryProposal = components["schemas"]["RecoveryProposal"];
type RecoveryChange = components["schemas"]["RecoveryChange"];
type DecisionRequest = components["schemas"]["DecisionRequest"];
type DecisionResult = components["schemas"]["DecisionResult"];
type CreateRecoveryProposalRequest =
  components["schemas"]["CreateRecoveryProposalRequest"];

const DAILY_TARGET_KCAL = 2000;

function createChanges(plan: Plan): RecoveryChange[] {
  const plannedMeals = plan.items.filter(
    (item) =>
      item.status === "PLANNED" &&
      item.itemType === "MEAL" &&
      item.mealSlot !== null,
  );

  const changes: RecoveryChange[] = [];

  for (const plannedItem of plannedMeals) {
    const slot = plannedItem.mealSlot;

    if (!slot) {
      continue;
    }

    const alternatives = getMockMealsForSlot(slot).filter(
      (meal) => meal.mealId !== plannedItem.meal?.mealId,
    );

    if (alternatives.length === 0) {
      continue;
    }

    const currentKcal = plannedItem.plannedKcal ?? 0;

    // Prefer a lower-calorie alternative when the daily forecast is exceeded.
    const alternative = alternatives
      .filter((meal) => meal.kcal < currentKcal)
      .sort((a, b) => a.kcal - b.kcal)[0];

    if (!alternative) {
      continue;
    }

    changes.push({
      changeId: createMockId(),
      changeNo: changes.length + 1,
      changeType: "REPLACE",
      targetItemKey: plannedItem.itemKey,
      before: plannedItem,
      after: {
        itemType: "MEAL",
        mealSlot: slot,
        plannedTime: plannedItem.plannedTime,
        meal: {
          mealId: alternative.mealId,
          name: alternative.name,
        },
        exercise: null,
        plannedKcal: alternative.kcal,
        plannedProteinG: alternative.proteinG,
        plannedFatG: alternative.fatG,
        plannedCarbsG: alternative.carbsG,
        durationMin: null,
      },
      reason: {
        category: "NUTRITION",
        text: `Replace ${plannedItem.meal?.name ?? "this meal"} with ${alternative.name} to reduce the remaining calorie forecast.`,
      },
    });
  }

  return changes;
}

export const mockRecoveryApi = {
  async createRecoveryProposal(
    planId: string,
    data?: CreateRecoveryProposalRequest,
  ): Promise<RecoveryProposal> {
    const database = readMockDatabase();
    const plan = database.plan;

    if (plan.planId !== planId) {
      throw new Error("Plan not found.");
    }

    if (
      data?.baseVersion !== undefined &&
      data.baseVersion !== plan.activeVersion
    ) {
      throw new Error("The plan version is outdated. Refresh and try again.");
    }

    if (!plan.recoveryRequired) {
      throw new Error("Recovery is not required for this plan.");
    }

    const changes = createChanges(plan);

    if (changes.length === 0) {
      throw new Error("There are no alternative future meals available.");
    }

    const consumedKcal = database.foodEntries
      .filter((entry) => entry.date === plan.date)
      .reduce((sum, entry) => sum + entry.kcal, 0);

    const remainingBefore = plan.items
      .filter(
        (item) =>
          item.status === "PLANNED" &&
          item.itemType === "MEAL",
      )
      .reduce((sum, item) => sum + (item.plannedKcal ?? 0), 0);

    const remainingAfter = changes.reduce((sum, change) => {
      const before = change.before?.plannedKcal ?? 0;
      const after = change.after?.plannedKcal ?? 0;
      return sum + after - before;
    }, remainingBefore);

    const proposal: RecoveryProposal = {
      proposalId: createMockId(),
      planId: plan.planId,
      baseVersion: plan.activeVersion,
      status: "PENDING",
      createdAt: new Date().toISOString(),
      changes,
      totals: {
        targetKcal: DAILY_TARGET_KCAL,
        consumedKcal,
        remainingPlannedKcalBefore: remainingBefore,
        remainingPlannedKcalAfter: remainingAfter,
        forecastKcal: consumedKcal + remainingAfter,
      },
    };

    updateMockDatabase((current) => ({
      ...current,
      proposals: [...current.proposals, proposal],
    }));

    return proposal;
  },

  async getRecoveryProposal(proposalId: string): Promise<RecoveryProposal> {
    const proposal = readMockDatabase().proposals.find(
      (item) => item.proposalId === proposalId,
    );

    if (!proposal) {
      throw new Error("Recovery proposal not found.");
    }

    return proposal;
  },

  async decideRecoveryProposal(
    proposalId: string,
    data: DecisionRequest,
  ): Promise<DecisionResult> {
    if (data.decision === "EDIT") {
      throw new Error("Editing a recovery proposal is not available yet.");
    }

    const database = readMockDatabase();
    const proposal = database.proposals.find(
      (item) => item.proposalId === proposalId,
    );

    if (!proposal) {
      throw new Error("Recovery proposal not found.");
    }

    if (proposal.status !== "PENDING") {
      throw new Error("This proposal has already been decided.");
    }

    if (data.baseVersion !== database.plan.activeVersion) {
      throw new Error("The plan version is outdated.");
    }

    let updatedPlan: Plan = database.plan;

    if (data.decision === "ACCEPT") {
      const updatedItems = database.plan.items.map((item): PlanItem => {
        const change = proposal.changes.find(
          (candidate) => candidate.targetItemKey === item.itemKey,
        );

        if (!change || !change.after || item.status !== "PLANNED") {
          return item;
        }

        return {
          ...change.after,
          itemKey: item.itemKey,
          status: "CHANGED",
        };
      });

      updatedPlan = {
        ...database.plan,
        activeVersion: database.plan.activeVersion + 1,
        changeReason: "RECOVERY_ACCEPTED",
        versionCreatedAt: new Date().toISOString(),
        recoveryRequired: false,
        items: updatedItems,
      };
    } else {
      updatedPlan = {
        ...database.plan,
        recoveryRequired: false,
      };
    }

    const decidedAt = new Date().toISOString();

    const updatedProposal: RecoveryProposal = {
      ...proposal,
      status: data.decision === "ACCEPT" ? "ACCEPTED" : "REJECTED",
    };

    updateMockDatabase((current) => ({
      ...current,
      plan: updatedPlan,
      proposals: current.proposals.map((item) =>
        item.proposalId === proposalId ? updatedProposal : item,
      ),
    }));

    return {
      proposalId,
      decision: data.decision,
      decidedAt,
      plan: updatedPlan,
    };
  },
};
