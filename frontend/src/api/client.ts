import axios from "axios";
import { session } from "./session";

const API_BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:8080";

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.request.use((config) => {
  const token = session.token();

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

/**
 * US-30: a 401 on an authenticated request means the token is missing, expired or no longer valid (e.g. the account
 * was deleted). The session is cleared; the AuthProvider then shows the sign-in screen. A failed sign-in also answers
 * 401 and is left to the login form.
 */
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const url: string = error.config?.url ?? "";
    if (
      error.response?.status === 401 &&
      !url.includes("/auth/login") &&
      session.token() !== null
    ) {
      session.clear();
    }

    return Promise.reject(error);
  },
);
