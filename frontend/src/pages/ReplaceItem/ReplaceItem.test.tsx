import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ReplaceItem from "./ReplaceItem";
import { planApi } from "../../api/plan.api";
import { ApiError } from "../../api/errors";
import { DINNER_KEY, PLAN_ID, WORKOUT_KEY, plan } from "../../test/fixtures";

vi.mock("../../api/plan.api", () => ({
  planApi: {
    getPlan: vi.fn(),
    getMealOptions: vi.fn(),
    getExerciseOptions: vi.fn(),
    replaceItem: vi.fn(),
  },
}));

function renderAt(itemKey: string) {
  render(
    <MemoryRouter initialEntries={[`/plan/${PLAN_ID}/items/${itemKey}/replace`]}>
      <Routes>
        <Route path="/plan/:planId/items/:itemKey/replace" element={<ReplaceItem />} />
        <Route path="/plan" element={<p>Plan page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ReplaceItem (US-10, US-14)", () => {
  beforeEach(() => {
    vi.mocked(planApi.getPlan).mockResolvedValue(plan());
    vi.mocked(planApi.getMealOptions).mockResolvedValue({
      planId: PLAN_ID,
      itemKey: DINNER_KEY,
      baseVersion: 1,
      options: [
        {
          mealId: 8,
          name: "Tofu vegetable stir-fry",
          kcal: 565,
          proteinG: 30,
          fatG: 18,
          carbsG: 60,
          prepTimeMin: 20,
          reasons: [{ category: "NUTRITION", text: "15 kcal lighter than the planned dinner." }],
        },
      ],
    });
  });

  it("lists meal alternatives with their reasons and confirms with the base version", async () => {
    const user = userEvent.setup();
    vi.mocked(planApi.replaceItem).mockResolvedValue(plan({ activeVersion: 2 }));
    renderAt(DINNER_KEY);

    await user.click(await screen.findByRole("button", { name: /tofu vegetable stir-fry/i }));
    expect(screen.getByText("15 kcal lighter than the planned dinner.")).toBeInTheDocument();
    expect(screen.getByText("−15 kcal")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Confirm replacement" }));

    expect(planApi.replaceItem).toHaveBeenCalledWith(PLAN_ID, DINNER_KEY, { baseVersion: 1, mealId: 8 });
    expect(await screen.findByText("Plan page")).toBeInTheDocument();
  });

  it("asks to reload after 409 STALE_PLAN_VERSION and does not navigate", async () => {
    const user = userEvent.setup();
    vi.mocked(planApi.replaceItem).mockRejectedValue(
      new ApiError(409, "STALE_PLAN_VERSION", "The plan has changed.", [], [], 2),
    );
    renderAt(DINNER_KEY);

    await user.click(await screen.findByRole("button", { name: /tofu vegetable stir-fry/i }));
    await user.click(screen.getByRole("button", { name: "Confirm replacement" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The plan has changed.");
    expect(screen.getByRole("button", { name: /reload the current plan/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm replacement" })).toBeDisabled();
  });

  it("replaces an exercise with the option's duration", async () => {
    const user = userEvent.setup();
    vi.mocked(planApi.getExerciseOptions).mockResolvedValue({
      planId: PLAN_ID,
      itemKey: WORKOUT_KEY,
      baseVersion: 1,
      options: [
        {
          exerciseId: 3,
          name: "Bodyweight circuit",
          durationMin: 25,
          reasons: [{ category: "EQUIPMENT", text: "Needs no equipment." }],
        },
      ],
    });
    vi.mocked(planApi.replaceItem).mockResolvedValue(plan({ activeVersion: 2 }));
    renderAt(WORKOUT_KEY);

    await user.click(await screen.findByRole("button", { name: /bodyweight circuit/i }));
    await user.click(screen.getByRole("button", { name: "Confirm replacement" }));

    expect(planApi.replaceItem).toHaveBeenCalledWith(PLAN_ID, WORKOUT_KEY, {
      baseVersion: 1,
      exerciseId: 3,
      durationMin: 25,
    });
  });

  it("shows blocking constraints when no alternative is feasible (422)", async () => {
    vi.mocked(planApi.getMealOptions).mockRejectedValue(
      new ApiError(422, "NO_FEASIBLE_ALTERNATIVE", "No alternative", [], [
        { type: "INGREDIENT", message: "No meal can be made from the available ingredients." },
      ]),
    );
    renderAt(DINNER_KEY);

    expect(await screen.findByText(/available ingredients/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm replacement" })).toBeDisabled();
  });
});
