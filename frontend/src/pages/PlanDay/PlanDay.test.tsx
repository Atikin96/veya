import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import PlanDay from "./PlanDay";
import { planApi } from "../../api/plan.api";
import { ApiError } from "../../api/errors";
import { DINNER_KEY, PLAN_ID, mealItem, plan, workoutItem } from "../../test/fixtures";

vi.mock("../../api/plan.api", () => ({
  planApi: { getPlanByDate: vi.fn(), recordStatus: vi.fn() },
}));

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/plan?date=2026-12-09"]}>
      <PlanDay />
    </MemoryRouter>,
  );
}

describe("PlanDay (US-09, US-10, US-13, US-14, US-15)", () => {
  it("offers to create a plan when the day has none", async () => {
    vi.mocked(planApi.getPlanByDate).mockRejectedValue(new ApiError(404, "PLAN_NOT_FOUND", "No plan"));
    renderPage();

    expect(await screen.findByRole("link", { name: "Create a plan" })).toHaveAttribute(
      "href",
      "/plan/create?date=2026-12-09",
    );
  });

  it("shows the active version and actions only for PLANNED items", async () => {
    vi.mocked(planApi.getPlanByDate).mockResolvedValue(
      plan({
        activeVersion: 2,
        changeReason: "MEAL_REPLACEMENT",
        items: [workoutItem({ status: "COMPLETED" }), mealItem()],
      }),
    );
    renderPage();

    expect(await screen.findByText(/version 2 · meal replaced/i)).toBeInTheDocument();
    const replaceLinks = screen.getAllByRole("link", { name: /replace/i });
    expect(replaceLinks).toHaveLength(1);
    expect(replaceLinks[0]).toHaveAttribute("href", `/plan/${PLAN_ID}/items/${DINNER_KEY}/replace`);
  });

  it("records a skipped meal and reloads the plan with the recovery entry point", async () => {
    const user = userEvent.setup();
    vi.mocked(planApi.getPlanByDate)
      .mockResolvedValueOnce(plan())
      .mockResolvedValueOnce(
        plan({ recoveryRequired: true, items: [workoutItem(), mealItem({ status: "SKIPPED" })] }),
      );
    vi.mocked(planApi.recordStatus).mockResolvedValue({
      planId: PLAN_ID,
      item: mealItem({ status: "SKIPPED" }),
      recoveryRequired: true,
      newDeviations: [],
    });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Skipped" }));

    expect(planApi.recordStatus).toHaveBeenCalledWith(PLAN_ID, DINNER_KEY, { status: "SKIPPED" });
    expect(await screen.findByRole("link", { name: "Review recovery" })).toHaveAttribute(
      "href",
      `/recovery/${PLAN_ID}`,
    );
  });
});
