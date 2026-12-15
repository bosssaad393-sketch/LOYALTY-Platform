// Breakfast and lunch: which menu sections a guest sees right now. Times are Bahrain time (UTC+3, no daylight saving).

export type Meal = "all" | "breakfast" | "lunch";
export type MealTimes = { breakfast: string; lunch: string };

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const minutes = (s: string) => {
  const m = HHMM.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** The venue's meal times when both are valid and breakfast starts before lunch; otherwise null (no switching). */
export function readMealTimes(raw: unknown): MealTimes | null {
  if (!raw || typeof raw !== "object") return null;
  const { breakfast, lunch } = raw as Record<string, unknown>;
  if (typeof breakfast !== "string" || typeof lunch !== "string") return null;
  const b = minutes(breakfast);
  const l = minutes(lunch);
  return b !== null && l !== null && b < l ? { breakfast, lunch } : null;
}

/** The meal being served at `now`: lunch from lunch time until midnight, breakfast the rest of the day (before opening too, as it is next). */
export function mealNow(times: MealTimes | null, now: Date = new Date()): "breakfast" | "lunch" | null {
  if (!times) return null;
  const bahrain = (now.getUTCHours() * 60 + now.getUTCMinutes() + 180) % 1440;
  return bahrain >= (minutes(times.lunch) as number) ? "lunch" : "breakfast";
}

/** What the guest picked on the menu: one meal, or both. */
export type MealPick = "breakfast" | "lunch" | "both";

/** The sections for the guest's pick: one meal keeps its own sections and the all-day ones; both keeps everything. */
export const forMeal = <T extends { meal?: string | null }>(sections: T[], pick: MealPick): T[] =>
  pick === "both" ? sections : sections.filter((s) => showsAt(s.meal, pick));

/** Whether the menu has both a breakfast and a lunch section, so the switch is worth showing. */
export const hasBothMeals = (sections: { meal?: string | null }[]) =>
  sections.some((s) => s.meal === "breakfast") && sections.some((s) => s.meal === "lunch");

/** Whether a section is shown for this meal. No meal (no switching) shows everything. */
export const showsAt = (sectionMeal: string | null | undefined, meal: "breakfast" | "lunch" | null) =>
  !meal || !sectionMeal || sectionMeal === "all" || sectionMeal === meal;
