import { apiClient } from "./client";
import type { Body, Res } from "./types";

/** Dynamic Plan Recovery (US-16 to US-19). */
export const recoveryApi = {
  /** Stores a new proposal for the active version; 422 RECOVERY_NOT_FEASIBLE carries blockingConstraints. */
  createRecoveryProposal: async (
    planId: string,
    baseVersion: number,
  ): Promise<Res<"/api/v1/plans/{planId}/recovery-proposals", "post", 201>> =>
    (await apiClient.post(`/api/v1/plans/${planId}/recovery-proposals`, { baseVersion })).data,

  getRecoveryProposal: async (
    proposalId: string,
  ): Promise<Res<"/api/v1/recovery-proposals/{proposalId}", "get", 200>> =>
    (await apiClient.get(`/api/v1/recovery-proposals/${proposalId}`)).data,

  decideRecoveryProposal: async (
    proposalId: string,
    data: Body<"/api/v1/recovery-proposals/{proposalId}/decision", "post">,
  ): Promise<Res<"/api/v1/recovery-proposals/{proposalId}/decision", "post", 200>> =>
    (await apiClient.post(`/api/v1/recovery-proposals/${proposalId}/decision`, data)).data,
};
