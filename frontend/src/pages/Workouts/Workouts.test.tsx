import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import Workouts from "./Workouts";
import { workoutsApi } from "../../api/workouts.api";
import { planApi } from "../../api/plan.api";
import { ApiError } from "../../api/errors";
import { PLAN_ID, WORKOUT_KEY, plan } from "../../test/fixtures";

vi.mock("../../api/workouts.api", () => ({
  workoutsApi: { getExercises: vi.fn(), getActivityEntries: vi.fn(), createActivityEntry: vi.fn() },
}));
vi.mock("../../api/plan.api", () => ({ planApi: { getPlanByDate: vi.fn() } }));

function renderPage(url = "/workouts?date=2026-12-09") {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Workouts />
    </MemoryRouter>,
  );
}

describe("Workouts (US-12 to US-14)", () => {
  beforeEach(() => {
    vi.mocked(workoutsApi.getExercises).mockResolvedValue([
      { exerciseId: 1, name: "Running, 10 km/h", metValue: 9.8, requiredEquipment: [] },
      { exerciseId: 2, name: "Brisk walking", metValue: 4.3, requiredEquipment: [] },
    ]);
    vi.mocked(workoutsApi.getActivityEntries).mockResolvedValue([]);
    vi.mocked(planApi.getPlanByDate).mockResolvedValue(plan());
  });

  it("records a planned workout as skipped, linked by planItemKey, and offers recovery", async () => {
    const user = userEvent.setup();
    vi.mocked(planApi.getPlanByDate)
      .mockResolvedValueOnce(plan())
      .mockResolvedValue(plan({ recoveryRequired: true }));
    vi.mocked(workoutsApi.createActivityEntry).mockResolvedValue({
      entry: {
        entryId: "a1",
        date: "2026-12-09",
        exerciseId: 2,
        exerciseName: "Brisk walking",
        planItemKey: WORKOUT_KEY,
        status: "SKIPPED",
        durationMin: null,
        createdAt: "2026-12-09T18:00:00Z",
      },
      recoveryRequired: true,
    });
    renderPage(`/workouts?date=2026-12-09&itemKey=${WORKOUT_KEY}`);

    expect(await screen.findByLabelText("Planned workout")).toHaveValue(WORKOUT_KEY);
    expect(screen.getByLabelText("Exercise")).toHaveValue("2");

    await user.selectOptions(screen.getByLabelText("Activity status"), "SKIPPED");
    await user.click(screen.getByRole("button", { name: "Save activity" }));

    expect(workoutsApi.createActivityEntry).toHaveBeenCalledWith({
      date: "2026-12-09",
      exerciseId: 2,
      status: "SKIPPED",
      durationMin: null,
      planItemKey: WORKOUT_KEY,
    });
    expect(await screen.findByRole("link", { name: /review the recovery proposal/i })).toHaveAttribute(
      "href",
      `/recovery/${PLAN_ID}`,
    );
  });

  it("records an extra activity without a plan link", async () => {
    const user = userEvent.setup();
    vi.mocked(planApi.getPlanByDate).mockRejectedValue(new ApiError(404, "PLAN_NOT_FOUND", "No plan"));
    vi.mocked(workoutsApi.createActivityEntry).mockResolvedValue({
      entry: {
        entryId: "a2",
        date: "2026-12-09",
        exerciseId: 1,
        exerciseName: "Running, 10 km/h",
        planItemKey: null,
        status: "COMPLETED",
        durationMin: 45,
        createdAt: "2026-12-09T18:00:00Z",
      },
      recoveryRequired: null,
    });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Record an activity" }));
    await user.clear(screen.getByLabelText("Duration (minutes)"));
    await user.type(screen.getByLabelText("Duration (minutes)"), "45");
    await user.click(screen.getByRole("button", { name: "Save activity" }));

    expect(workoutsApi.createActivityEntry).toHaveBeenCalledWith({
      date: "2026-12-09",
      exerciseId: 1,
      status: "COMPLETED",
      durationMin: 45,
      planItemKey: null,
    });
  });

  it("validates the duration range", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Record an activity" }));
    await user.clear(screen.getByLabelText("Duration (minutes)"));
    await user.type(screen.getByLabelText("Duration (minutes)"), "700");
    await user.click(screen.getByRole("button", { name: "Save activity" }));

    expect(screen.getByRole("alert")).toHaveTextContent("between 1 and 600");
    expect(workoutsApi.createActivityEntry).not.toHaveBeenCalled();
  });

  it("lists planned workouts of the day", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Planned" }));

    expect(screen.getByRole("heading", { name: "Planned workouts" })).toBeInTheDocument();
    expect(screen.getByText(/30 min · 18:00/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record" })).toBeInTheDocument();
  });
});
