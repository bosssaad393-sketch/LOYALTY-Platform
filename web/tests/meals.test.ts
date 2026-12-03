import { describe, expect, it } from "vitest";
import { forMeal, hasBothMeals, mealNow, readMealTimes, showsAt } from "@/lib/table/meals";

// Bahrain is UTC+3: 09:00 in Bahrain is 06:00 UTC.
const at = (bahrainHHMM: string) => {
  const [h, m] = bahrainHHMM.split(":").map(Number);
  return new Date(Date.UTC(2026, 11, 3, (h - 3 + 24) % 24, m));
};
const times = { breakfast: "06:00", lunch: "12:00" };

describe("breakfast and lunch menus", () => {
  it("serves breakfast from opening until lunch time, then lunch", () => {
    expect(mealNow(times, at("06:00"))).toBe("breakfast");
    expect(mealNow(times, at("11:59"))).toBe("breakfast");
    expect(mealNow(times, at("12:00"))).toBe("lunch");
    expect(mealNow(times, at("15:30"))).toBe("lunch");
    expect(mealNow(times, at("23:59"))).toBe("lunch");
  });

  it("shows breakfast before opening, as it is next", () => {
    expect(mealNow(times, at("02:00"))).toBe("breakfast");
    expect(mealNow(times, at("05:59"))).toBe("breakfast");
  });

  it("does not switch without valid times", () => {
    expect(readMealTimes(null)).toBeNull();
    expect(readMealTimes({ breakfast: "6:00", lunch: "12:00" })).toBeNull();
    expect(readMealTimes({ breakfast: "13:00", lunch: "12:00" })).toBeNull();
    expect(readMealTimes(times)).toEqual(times);
    expect(mealNow(null)).toBeNull();
  });

  it("lets the guest pick breakfast, lunch or both", () => {
    const menu = [{ id: "a", meal: "breakfast" }, { id: "b", meal: "lunch" }, { id: "c", meal: "all" }];
    expect(forMeal(menu, "breakfast").map((s) => s.id)).toEqual(["a", "c"]);
    expect(forMeal(menu, "lunch").map((s) => s.id)).toEqual(["b", "c"]);
    expect(forMeal(menu, "both").map((s) => s.id)).toEqual(["a", "b", "c"]);
    expect(hasBothMeals(menu)).toBe(true);
    expect(hasBothMeals([{ meal: "breakfast" }, { meal: "all" }])).toBe(false);
  });

  it("keeps all-day sections and hides the other meal", () => {
    expect(showsAt("all", "lunch")).toBe(true);
    expect(showsAt(undefined, "lunch")).toBe(true);
    expect(showsAt("breakfast", "lunch")).toBe(false);
    expect(showsAt("lunch", "lunch")).toBe(true);
    expect(showsAt("breakfast", null)).toBe(true);
  });
});
