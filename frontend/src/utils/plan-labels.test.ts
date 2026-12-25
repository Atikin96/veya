import { describe, expect, it } from "vitest";
import { byTime } from "./plan-labels";
import { mealItem, workoutItem } from "../test/fixtures";

describe("byTime", () => {
  it("orders meals without a time by their usual hour, around meals that have one", () => {
    const dinner = mealItem({ mealSlot: "DINNER", plannedTime: "20:05:00", itemKey: "dinner" });
    const lunch = mealItem({ mealSlot: "LUNCH", plannedTime: null, itemKey: "lunch" });
    const breakfast = mealItem({ mealSlot: "BREAKFAST", plannedTime: null, itemKey: "breakfast" });

    const sorted = [dinner, lunch, breakfast].sort(byTime).map((i) => i.itemKey);

    expect(sorted).toEqual(["breakfast", "lunch", "dinner"]);
  });

  it("puts a workout without a time last", () => {
    const workout = workoutItem({ plannedTime: null, itemKey: "workout" });
    const dinner = mealItem({ mealSlot: "DINNER", plannedTime: null, itemKey: "dinner" });

    expect([workout, dinner].sort(byTime).map((i) => i.itemKey)).toEqual(["dinner", "workout"]);
  });
});
