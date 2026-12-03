"use client";

import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";
import type { MealPick, MealTimes } from "@/lib/table/meals";
import "./mealSwitch.css";

/** "06:00" as "6:00". */
const clock = (hhmm: string) => hhmm.replace(/^0(\d)/, "$1");

/**
 * Breakfast, Lunch or Both, at the top of the menu: one track, the picked part filled and sliding between them.
 * The meal being served now carries a small dot, so a guest sees at a glance what the kitchen is cooking.
 */
export default function MealSwitch({ times, now, value, onChange }: {
  times: MealTimes | null;
  now: "breakfast" | "lunch" | null;
  value: MealPick;
  onChange: (pick: MealPick) => void;
}) {
  const t = useTranslations("meals");
  const options: { id: MealPick; name: string; hint: string }[] = [
    { id: "breakfast", name: t("breakfast"), hint: times ? t("range", { from: clock(times.breakfast), to: clock(times.lunch) }) : "" },
    { id: "lunch", name: t("lunch"), hint: times ? t("from", { time: clock(times.lunch) }) : "" },
    { id: "both", name: t("both"), hint: t("full") },
  ];
  const at = Math.max(0, options.findIndex((o) => o.id === value));
  return (
    <div className="meal" role="radiogroup" aria-label={t("label")} style={{ "--n": options.length, "--at": at } as CSSProperties}>
      <span className="meal-thumb" aria-hidden="true" />
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} className={`meal-opt${on ? " on" : ""}`} onClick={() => onChange(o.id)}>
            <b>{o.name}</b>
            {o.hint && (
              <small>
                {o.id === now && <i className="meal-dot" aria-hidden="true" />}
                {o.hint}
                {o.id === now && <span className="ow-sr"> ({t("now")})</span>}
              </small>
            )}
          </button>
        );
      })}
    </div>
  );
}
