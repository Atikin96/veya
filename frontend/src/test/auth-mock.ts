import { vi } from "vitest";
import type { Account } from "../api/types";

/** A signed-in account for component tests that mock ../auth/AuthContext. */
export const testAccount: Account = {
  userId: "00000000-0000-4000-8000-000000000001",
  email: "user@example.com",
  adultConfirmedAt: "2026-12-01T10:00:00Z",
  createdAt: "2026-12-01T10:00:00Z",
  hasProfile: true,
};

export function authState(overrides: Record<string, unknown> = {}) {
  return {
    status: "authenticated" as const,
    account: testAccount,
    restoreError: null,
    login: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn(),
    refreshAccount: vi.fn().mockResolvedValue(undefined),
    retry: vi.fn(),
    ...overrides,
  };
}
