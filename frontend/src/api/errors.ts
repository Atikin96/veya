import { isAxiosError } from "axios";
import type { components } from "../types/api/veya-api";

type Problem = components["schemas"]["Problem"];
export type ErrorCode = components["schemas"]["ErrorCode"];
export type BlockingConstraint = components["schemas"]["BlockingConstraint"];
export type FieldError = components["schemas"]["FieldError"];

/** An RFC 9457 Problem Details response of the VEYA API (NFR-14), or a network failure (status 0). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | "NETWORK_ERROR" | "UNKNOWN";
  readonly fieldErrors: FieldError[];
  readonly blockingConstraints: BlockingConstraint[];
  readonly currentVersion?: number;

  constructor(
    status: number,
    code: ApiError["code"],
    message: string,
    fieldErrors: FieldError[] = [],
    blockingConstraints: BlockingConstraint[] = [],
    currentVersion?: number,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.blockingConstraints = blockingConstraints;
    this.currentVersion = currentVersion;
  }

  /** The message for one request field (e.g. "email"), if the server rejected it. */
  fieldMessage(field: string): string | undefined {
    return this.fieldErrors.find(
      (error) => error.field === field || error.field.endsWith(`.${field}`),
    )?.message;
  }
}

function isProblem(data: unknown): data is Problem {
  return (
    typeof data === "object" &&
    data !== null &&
    "status" in data &&
    "code" in data &&
    "title" in data
  );
}

/** Plain-language texts for responses that are not RFC 9457 problem documents (for example from a proxy). */
const STATUS_MESSAGES: Record<number, string> = {
  401: "Your session has expired. Please sign in again.",
  403: "You do not have access to this action.",
  404: "We could not find what you were looking for.",
  500: "Something went wrong on our side. Your data is unchanged; please try again.",
  502: "The VEYA server is temporarily unavailable. Please try again in a moment.",
  503: "The VEYA server is temporarily unavailable. Please try again in a moment.",
};

/** Converts any thrown value into an ApiError with a user-readable message. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (isAxiosError(error)) {
    const data = error.response?.data;
    if (error.response && isProblem(data)) {
      return new ApiError(
        data.status,
        data.code,
        data.detail || data.title,
        data.errors ?? [],
        data.blockingConstraints ?? [],
        data.currentVersion,
      );
    }
    if (!error.response) {
      return new ApiError(
        0,
        "NETWORK_ERROR",
        "The VEYA server cannot be reached. Check your connection and try again.",
      );
    }
    return new ApiError(
      error.response.status,
      "UNKNOWN",
      STATUS_MESSAGES[error.response.status] ??
        `The server answered with status ${error.response.status}.`,
    );
  }
  return new ApiError(
    0,
    "UNKNOWN",
    error instanceof Error ? error.message : "Something went wrong.",
  );
}

/** A short message for display; field errors are appended when there is no dedicated field to show them. */
export function errorMessage(error: unknown): string {
  const apiError = toApiError(error);
  if (apiError.code === "VALIDATION_FAILED" && apiError.fieldErrors.length > 0) {
    return `${apiError.message} ${apiError.fieldErrors
      .map((field) => `${field.field}: ${field.message}`)
      .join("; ")}`;
  }
  return apiError.message;
}
