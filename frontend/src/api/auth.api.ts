import { apiClient } from "./client";
import { session } from "./session";
import type { Body, Res } from "./types";

/** Identity operations (US-01, US-04, LEG-2, LEG-4). Types follow docs/api/openapi.yaml. */
export const authApi = {
  getConsentDocuments: async (): Promise<Res<"/api/v1/consent-documents", "get", 200>> =>
    (await apiClient.get("/api/v1/consent-documents")).data,

  register: async (
    data: Body<"/api/v1/auth/register", "post">,
  ): Promise<Res<"/api/v1/auth/register", "post", 201>> =>
    (await apiClient.post("/api/v1/auth/register", data)).data,

  /** Signs in and keeps the access token for this browser tab. */
  login: async (
    data: Body<"/api/v1/auth/login", "post">,
  ): Promise<Res<"/api/v1/auth/login", "post", 200>> => {
    const response = await apiClient.post<Res<"/api/v1/auth/login", "post", 200>>(
      "/api/v1/auth/login",
      data,
    );
    session.save(response.data.accessToken, response.data.expiresIn);
    return response.data;
  },

  logout: (): void => {
    session.clear();
  },

  getMe: async (): Promise<Res<"/api/v1/me", "get", 200>> =>
    (await apiClient.get("/api/v1/me")).data,

  exportMyData: async (): Promise<Res<"/api/v1/me/export", "get", 200>> =>
    (await apiClient.get("/api/v1/me/export")).data,

  /** US-04: permanent deletion; the session ends afterwards. */
  deleteMyAccount: async (): Promise<void> => {
    await apiClient.delete("/api/v1/me", { params: { confirm: true } });
    session.clear();
  },

  listMyConsents: async (): Promise<Res<"/api/v1/me/consents", "get", 200>> =>
    (await apiClient.get("/api/v1/me/consents")).data,

  withdrawConsent: async (
    consentId: string,
  ): Promise<Res<"/api/v1/me/consents/{consentId}/withdrawal", "post", 200>> =>
    (await apiClient.post(`/api/v1/me/consents/${consentId}/withdrawal`)).data,

  grantConsent: async (
    consentDocumentId: number,
  ): Promise<Res<"/api/v1/me/consents", "post", 201>> =>
    (await apiClient.post("/api/v1/me/consents", { consentDocumentId })).data,
};
