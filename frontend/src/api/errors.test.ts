import { AxiosError, type AxiosResponse } from "axios";
import { describe, expect, it } from "vitest";
import { ApiError, errorMessage, toApiError } from "./errors";

function axiosError(status: number | null, data?: unknown): AxiosError {
  const error = new AxiosError("request failed");
  if (status !== null) {
    error.response = { status, data } as AxiosResponse;
  }
  return error;
}

describe("toApiError", () => {
  it("keeps the message of an RFC 9457 problem document", () => {
    const error = toApiError(
      axiosError(422, {
        status: 422,
        code: "RECOVERY_NOT_FEASIBLE",
        title: "Not feasible",
        detail: "No dinner fits the available time.",
      }),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(422);
    expect(error.code).toBe("RECOVERY_NOT_FEASIBLE");
    expect(error.message).toBe("No dinner fits the available time.");
  });

  it("explains an unreachable server", () => {
    const error = toApiError(axiosError(null));
    expect(error.status).toBe(0);
    expect(error.code).toBe("NETWORK_ERROR");
    expect(error.message).toMatch(/cannot be reached/i);
  });

  it.each([
    [401, /session has expired/i],
    [403, /do not have access/i],
    [404, /could not find/i],
    [500, /something went wrong on our side/i],
    [503, /temporarily unavailable/i],
  ])("gives a plain message for a plain %i response", (status, pattern) => {
    expect(errorMessage(axiosError(status, "Invalid CORS request"))).toMatch(pattern);
  });

  it("falls back to the status for an unlisted response", () => {
    expect(errorMessage(axiosError(418, ""))).toBe(
      "The server answered with status 418.",
    );
  });
});
