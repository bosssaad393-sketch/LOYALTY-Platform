"use client";

import { BUSY_WINDOW_DAYS, WEEKDAYS } from "@/lib/ownerInsights";
import { tx } from "@/lib/uiArabic";
import { useT } from "@/lib/uiLang";
import { n } from "./format";
import { useGet } from "./ui";
import type { Call, Insights } from "./types";

const WEEKDAY_EN = [tx("Sunday"), tx("Monday"), tx("Tuesday"), tx("Wednesday"), tx("Thursday"), tx("Friday"), tx("Saturday")];

/**
 * All guests in a few figures, above the list of profiles (it lived on the Overview until 2026-12-01, which had
 * grown too long). An extra: when it cannot be read the profiles below still work, so it shows nothing.
 */
export default function GuestInsights({ call, visitVenue }: { call: Call; visitVenue: boolean }) {
  const t = useT();
  const ins = useGet<Insights>(call, "/api/owner/insights").data;
  if (!ins || ins.visited === 0) return null;
  const figs: { label: string; value: string; note: string }[] = [
    { label: t("Returning guests"), value: ins.returningRate === null ? "–" : `${ins.returningRate}%`, note: t("{n} of {total} guests who visited came back", { n: n(ins.returning), total: n(ins.visited) }) },
    { label: t("Not seen for 30 days or more"), value: n(ins.lapsed), note: t("Visited before, but not in the last 30 days") },
    ...(visitVenue ? [] : [
      { label: t("Near a reward"), value: n(ins.nearReward), note: t("Close to their next reward") },
      { label: t("Reward ready"), value: n(ins.rewardReady), note: t("Can claim it on the next visit") },
    ]),
    { label: t("Busiest day"), value: ins.busiest ? t(WEEKDAY_EN[ins.busiest.weekday] ?? WEEKDAYS[ins.busiest.weekday]) : "–", note: ins.busiest ? t("{share}% of visits in the last {days} days", { share: ins.busiest.share, days: BUSY_WINDOW_DAYS }) : t("No visits in the last {days} days", { days: BUSY_WINDOW_DAYS }) },
  ];
  return (
    <section className="ow-panel pf-all" aria-label={t("Your guests")}>
      <dl className="ow-figs pf-figs">
        {figs.map((f) => <div key={f.label}><dt>{f.label}</dt><dd><b>{f.value}</b><small>{f.note}</small></dd></div>)}
      </dl>
      {!ins.complete && <p className="ow-note">{t("Counted over the first 20,000 records, so these figures are a little low.")}</p>}
    </section>
  );
}
