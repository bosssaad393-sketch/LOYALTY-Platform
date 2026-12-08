"use client";

import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";
import type { MealPick } from "@/lib/table/meals";
import "./mealSwitch.css";

const PICKS: MealPick[] = ["breakfast", "lunch", "both"];
/** The venue's outside-catering menu (a PDF in its public folder). Not set = no such row. Fixed when the site is built. */
const CATERING = process.env.NEXT_PUBLIC_BRAND_CATERING_URL?.trim() || "";
const ARROW = <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>;

/**
 * Breakfast, Lunch or Both. Until the guest has chosen (Saad, 2026-12-03: they must choose, nothing is picked for them)
 * it is the only thing in the menu's place: three large choices. Once chosen it shrinks to one track at the top of the
 * menu, the picked part filled and sliding, so the guest can change their mind. Names only, no times.
 */
export default function MealSwitch({ value, onChange }: { value: MealPick | null; onChange: (pick: MealPick) => void }) {
  const t = useTranslations("meals");

  if (value === null) {
    return (
      <section className="meal-ask" aria-labelledby="meal-ask-h">
        <h2 className="meal-ask-h" id="meal-ask-h">{t("choose")}</h2>
        <div className="meal-ask-list">
          {PICKS.map((id, i) => (
            <button key={id} type="button" className="meal-card" style={{ "--i": i } as CSSProperties} onClick={() => onChange(id)}>
              <b>{t(id)}</b>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          ))}
          {CATERING && (
            <a className="meal-card" style={{ "--i": PICKS.length } as CSSProperties} href={CATERING} target="_blank" rel="noopener">
              <b>{t("catering")}</b>
              {ARROW}
            </a>
          )}
        </div>
      </section>
    );
  }

  const at = Math.max(0, PICKS.indexOf(value));
  return (
    <div className="meal" role="radiogroup" aria-label={t("label")} style={{ "--n": PICKS.length, "--at": at } as CSSProperties}>
      <span className="meal-thumb" aria-hidden="true" />
      {PICKS.map((id) => {
        const on = id === value;
        return (
          <button key={id} type="button" role="radio" aria-checked={on} className={`meal-opt${on ? " on" : ""}`} onClick={() => onChange(id)}>
            <b>{t(id)}</b>
          </button>
        );
      })}
    </div>
  );
}
