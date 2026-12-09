import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { session } from "./session";

describe("session token storage (US-01, US-30)", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps only the token and its expiry in sessionStorage, nothing in localStorage", () => {
    session.save("jwt-value", 3600);

    expect(session.token()).toBe("jwt-value");
    expect(localStorage.length).toBe(0);
    const stored = JSON.parse(sessionStorage.getItem("veya.session.v1") ?? "{}");
    expect(Object.keys(stored).sort()).toEqual(["accessToken", "expiresAt"]);
  });

  it("drops an expired token", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
    session.save("jwt-value", 60);

    vi.setSystemTime(new Date("2026-12-09T10:01:01Z"));

    expect(session.token()).toBeNull();
    expect(sessionStorage.getItem("veya.session.v1")).toBeNull();
  });

  it("ignores malformed stored values", () => {
    sessionStorage.setItem("veya.session.v1", "{not json");
    expect(session.token()).toBeNull();
  });

  it("notifies subscribers on save and clear", () => {
    const listener = vi.fn();
    const unsubscribe = session.subscribe(listener);

    session.save("a", 60);
    session.clear();
    unsubscribe();
    session.save("b", 60);

    expect(listener).toHaveBeenCalledTimes(2);
  });
});
