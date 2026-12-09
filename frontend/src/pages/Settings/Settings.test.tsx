import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import Settings from "./Settings";
import { authApi } from "../../api/auth.api";
import { profileApi } from "../../api/profile.api";
import { ApiError } from "../../api/errors";
import { useAuth } from "../../auth/AuthContext";
import { authState } from "../../test/auth-mock";
import type { ReferenceData } from "../../api/types";

vi.mock("../../auth/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../../api/auth.api", () => ({
  authApi: {
    listMyConsents: vi.fn(),
    getConsentDocuments: vi.fn(),
    withdrawConsent: vi.fn(),
    grantConsent: vi.fn(),
    exportMyData: vi.fn(),
    deleteMyAccount: vi.fn(),
  },
}));
vi.mock("../../api/profile.api", () => ({
  profileApi: {
    getReferenceData: vi.fn(),
    getProfile: vi.fn(),
    saveProfile: vi.fn(),
    getConstraints: vi.fn(),
    saveConstraints: vi.fn(),
  },
}));

const reference: ReferenceData = {
  goals: [
    { code: "LOSE_WEIGHT", name: "Lose weight" },
    { code: "MAINTAIN_WEIGHT", name: "Maintain weight" },
  ],
  mealSlots: [{ code: "BREAKFAST", name: "Breakfast", sortOrder: 1 }],
  equipment: [{ code: "MAT", name: "Mat" }],
  ingredients: [
    { code: "PEANUT", name: "Peanut" },
    { code: "OATS", name: "Oats" },
  ],
};

function renderAt(url: string) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Settings />
    </MemoryRouter>,
  );
}

describe("Settings", () => {
  let state: ReturnType<typeof authState>;

  beforeEach(() => {
    state = authState();
    vi.mocked(useAuth).mockReturnValue(state);
    vi.mocked(profileApi.getReferenceData).mockResolvedValue(reference);
  });

  describe("profile and goals (US-02)", () => {
    it("starts with an empty form before the first save and has no weight, height or age fields", async () => {
      vi.mocked(profileApi.getProfile).mockRejectedValue(
        new ApiError(404, "PROFILE_NOT_FOUND", "Profile not found"),
      );
      renderAt("/settings?tab=profile&welcome=1");

      expect(await screen.findByText(/not saved a profile yet/i)).toBeInTheDocument();
      expect(screen.getByText(/account has been created/i)).toBeInTheDocument();
      expect(screen.queryByLabelText(/weight/i)).toBeNull();
      expect(screen.queryByLabelText(/height/i)).toBeNull();
      expect(screen.queryByLabelText(/age/i)).toBeNull();
    });

    it("validates the targets on the client", async () => {
      const user = userEvent.setup();
      vi.mocked(profileApi.getProfile).mockRejectedValue(
        new ApiError(404, "PROFILE_NOT_FOUND", "Profile not found"),
      );
      renderAt("/settings");
      await screen.findByLabelText("My goal");

      await user.type(screen.getByLabelText("Daily energy target"), "300");
      await user.click(screen.getByRole("button", { name: "Save profile" }));

      expect(screen.getByText("Choose a goal.")).toBeInTheDocument();
      expect(screen.getByText(/between 500 and 10000 kcal/)).toBeInTheDocument();
      expect(profileApi.saveProfile).not.toHaveBeenCalled();
    });

    it("saves goal, targets and exclusions", async () => {
      const user = userEvent.setup();
      vi.mocked(profileApi.getProfile).mockResolvedValue({
        goal: "MAINTAIN_WEIGHT",
        energyTargetKcal: 2100,
        proteinTargetG: 100,
        fatTargetG: 70,
        carbsTargetG: 250,
        foodExclusions: [],
        updatedAt: "2026-12-01T10:00:00Z",
      });
      vi.mocked(profileApi.saveProfile).mockImplementation(async (body) => ({
        ...body,
        updatedAt: "2026-12-09T10:00:00Z",
      }));
      renderAt("/settings");
      expect(await screen.findByLabelText("Daily energy target")).toHaveValue(2100);

      await user.click(screen.getByRole("checkbox", { name: "Peanut" }));
      await user.click(screen.getByRole("button", { name: "Save profile" }));

      expect(profileApi.saveProfile).toHaveBeenCalledWith({
        goal: "MAINTAIN_WEIGHT",
        energyTargetKcal: 2100,
        proteinTargetG: 100,
        fatTargetG: 70,
        carbsTargetG: 250,
        foodExclusions: ["PEANUT"],
      });
      expect(await screen.findByText("Your profile has been saved.")).toBeInTheDocument();
      expect(state.refreshAccount).toHaveBeenCalled();
    });
  });

  describe("constraints of a day (US-03)", () => {
    it("saves constraints and reports plan items that became infeasible", async () => {
      const user = userEvent.setup();
      vi.mocked(profileApi.getConstraints).mockResolvedValue({
        date: "2026-12-09",
        availableTimeMin: null,
        availableEquipment: [],
        availableIngredients: [],
        excludedIngredients: [],
      });
      vi.mocked(profileApi.saveConstraints).mockResolvedValue({
        constraints: {
          date: "2026-12-09",
          availableTimeMin: 10,
          availableEquipment: [],
          availableIngredients: [],
          excludedIngredients: [],
        },
        planImpact: {
          planId: "11111111-1111-4111-8111-111111111111",
          recoveryRequired: true,
          infeasibleItems: [{ itemKey: "k", reason: "Workout needs 30 min, 10 min available." }],
        },
      });
      renderAt("/settings?tab=day");

      await user.type(await screen.findByLabelText(/time available/i), "10");
      await user.click(screen.getByRole("button", { name: "Save constraints" }));

      expect(profileApi.saveConstraints).toHaveBeenCalledWith(expect.any(String), {
        availableTimeMin: 10,
        availableEquipment: [],
        availableIngredients: [],
        excludedIngredients: [],
      });
      expect(await screen.findByText(/10 min available/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /review plan recovery/i })).toHaveAttribute(
        "href",
        "/recovery/11111111-1111-4111-8111-111111111111",
      );
    });

    it("does not let an ingredient be both available and excluded", async () => {
      const user = userEvent.setup();
      vi.mocked(profileApi.getConstraints).mockResolvedValue({
        date: "2026-12-09",
        availableTimeMin: null,
        availableEquipment: [],
        availableIngredients: [],
        excludedIngredients: [],
      });
      renderAt("/settings?tab=day");

      const have = await screen.findByRole("group", { name: "Ingredients I have" });
      await user.click(
        Array.from(have.querySelectorAll("input")).find((i) => i.parentElement?.textContent === "Oats")!,
      );

      const excluded = screen.getByRole("group", { name: "Exclude for this day only" });
      const oats = Array.from(excluded.querySelectorAll("input")).find(
        (i) => i.parentElement?.textContent === "Oats",
      )!;
      expect(oats).toBeDisabled();
    });
  });

  describe("privacy and account (LEG-2, LEG-4, US-04)", () => {
    beforeEach(() => {
      vi.mocked(authApi.getConsentDocuments).mockResolvedValue([
        {
          consentDocumentId: 2,
          consentType: "HEALTH_DATA_CONSENT",
          version: "1.0",
          publishedOn: "2026-01-01",
          summary: "Health data.",
        },
      ]);
      vi.mocked(authApi.listMyConsents).mockResolvedValue([
        {
          consentId: "c1",
          consentDocumentId: 2,
          consentType: "HEALTH_DATA_CONSENT",
          version: "1.0",
          grantedAt: "2026-12-01T10:00:00Z",
          withdrawnAt: null,
        },
      ]);
    });

    it("withdraws a consent", async () => {
      const user = userEvent.setup();
      vi.mocked(authApi.withdrawConsent).mockResolvedValue({
        consentId: "c1",
        consentDocumentId: 2,
        consentType: "HEALTH_DATA_CONSENT",
        version: "1.0",
        grantedAt: "2026-12-01T10:00:00Z",
        withdrawnAt: "2026-12-09T10:00:00Z",
      });
      renderAt("/settings?tab=privacy");

      await user.click(await screen.findByRole("button", { name: "Withdraw consent" }));

      expect(authApi.withdrawConsent).toHaveBeenCalledWith("c1");
      expect(authApi.listMyConsents).toHaveBeenCalledTimes(2);
    });

    it("deletes the account only after an explicit second confirmation", async () => {
      const user = userEvent.setup();
      vi.mocked(authApi.deleteMyAccount).mockResolvedValue(undefined);
      renderAt("/settings?tab=privacy");

      await user.click(await screen.findByRole("button", { name: "Delete account" }));
      expect(authApi.deleteMyAccount).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: /yes, delete permanently/i }));
      expect(authApi.deleteMyAccount).toHaveBeenCalledOnce();
    });

    it("shows the account email instead of a name", async () => {
      renderAt("/settings?tab=privacy");
      expect(await screen.findByLabelText("Email")).toHaveValue("user@example.com");
    });
  });
});
