"use client";

import { useEffect, type CSSProperties } from "react";
import { filsMoney } from "@/lib/format";
import { SELLER_DAYS, type Today } from "@/lib/ownerToday";
import VisitsChart from "./Chart";
import { ago, n } from "./format";
import { Arrow, Count } from "./ui";
import type { Tab } from "./types";
import { useT } from "@/lib/uiLang";

const REFRESH_MS = 30_000;

/** Reloads the floor figures every 30 seconds while the page is open and visible. */
export function useRefresh(reload: () => void) {
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") reload(); }, REFRESH_MS);
    return () => clearInterval(id);
  }, [reload]);
}

const mins = (m: number | null, t: ReturnType<typeof useT>) => (m === null ? "–" : m < 1 ? t("under 1 min") : t("{n} min", { n: m < 10 ? m.toFixed(1).replace(/\.0$/, "") : Math.round(m) }));

/** Now on the floor: tables open, calls and bills waiting, orders in the kitchen. */
export function FloorNow({ d, onOpen }: { d: Today; onOpen?: (tab: Tab) => void }) {
  const t = useT();
  const cells: { label: string; value: number; of?: number; alert: boolean; tab: Tab }[] = [
    { label: t("Tables open"), value: d.now.openTables, of: d.now.tables, alert: false, tab: "service" },
    { label: t("Waiter calls waiting"), value: d.now.callsWaiting, alert: d.now.callsWaiting > 0, tab: "service" },
    { label: t("Bills asked for"), value: d.now.billsWaiting, alert: d.now.billsWaiting > 0, tab: "service" },
    { label: t("Orders in the kitchen"), value: d.now.ordersInProgress, alert: false, tab: "orders" },
  ];
  return (
    <section className="fl-now rv" aria-labelledby="fl-h-now">
      <h2 className="fl-cap" id="fl-h-now"><i aria-hidden="true" />{t("On the floor now")}<span>{t("Updates every 30 seconds")}</span></h2>
      <div className="fl-now-row">
        {cells.map((c) => (
          <button key={c.label} type="button" className={`fl-cell${c.alert ? " alert" : ""}`} onClick={() => onOpen?.(c.tab)}>
            <span>{c.label}</span>
            <b>{n(c.value)}{c.of !== undefined && <small> / {n(c.of)}</small>}</b>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Today: menu sales, tables, orders, how fast calls are answered, the week's rating. */
export function FloorToday({ d }: { d: Today }) {
  const t = useT();
  const stars = d.rating.avg;
  return (
    <section className="ow-lead fl-today" aria-label={t("Today")}>
      <div className="ow-lead-main rv" style={{ "--i": 0 } as CSSProperties}>
        <span>{t("Menu sales today")}</span>
        <b dir="ltr">{filsMoney(d.today.salesFils)}</b>
        <em>{t("Ordered through the table menu. Till sales are not included.")}</em>
      </div>
      <div className="rv" style={{ "--i": 1 } as CSSProperties}><span>{t("Tables today")}</span><b><Count id="fl-tables" value={d.today.tables} /></b><em>{t("{n} menu orders", { n: n(d.today.orders) })}</em></div>
      <div className="rv" style={{ "--i": 2 } as CSSProperties}><span>{t("Waiter answers in")}</span><b>{mins(d.today.responseMin, t)}</b><em>{d.today.calls === 0 ? t("No calls today") : t("{n} calls today · 7 days: {w}", { n: n(d.today.calls), w: mins(d.today.responseMinWeek, t) })}</em></div>
      <div className="rv" style={{ "--i": 3 } as CSSProperties}><span>{t("Rating, 7 days")}</span><b>{stars === null ? "–" : <>{stars.toFixed(1)} <small className="fl-star" aria-hidden="true">★</small></>}</b><em>{t("{n} reviews", { n: n(d.rating.count) })}</em></div>
    </section>
  );
}

export function FloorChart({ d }: { d: Today }) {
  const t = useT();
  return (
    <section className="ow-panel rv" style={{ "--i": 4 } as CSSProperties} aria-labelledby="fl-h-chart">
      <h2 className="ow-h" id="fl-h-chart">{t("Tables per day, last 14 days")}</h2>
      <VisitsChart days={d.perDay} tables />
    </section>
  );
}

export function FloorSellers({ d }: { d: Today }) {
  const t = useT();
  return (
    <section className="ow-panel rv" style={{ "--i": 5 } as CSSProperties} aria-labelledby="fl-h-sell">
      <h2 className="ow-h" id="fl-h-sell">{t("Best sellers, {days} days", { days: SELLER_DAYS })}</h2>
      {d.sellers.length === 0 ? <p className="ow-note">{t("Nothing ordered through the menu yet.")}</p> : (
        <ol className="ow-list ow-ranked">
          {d.sellers.map((s, i) => (
            <li key={s.en} className="ow-item">
              <span className="ow-rank" aria-hidden="true">{i + 1}</span>
              <span className="ow-item-main"><b dir="auto">{t.lang === "ar" && s.ar ? s.ar : s.en}</b><small dir="ltr">{filsMoney(s.fils)}</small></span>
              <span className="ow-item-side ow-fig">× {n(s.qty)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function FloorReviews({ d, onOpen }: { d: Today; onOpen?: (tab: Tab) => void }) {
  const t = useT();
  return (
    <section className="ow-panel rv" style={{ "--i": 6 } as CSSProperties} aria-labelledby="fl-h-rev">
      <h2 className="ow-h" id="fl-h-rev">{t("Latest reviews")}</h2>
      {d.reviews.length === 0 ? <p className="ow-note">{t("No reviews yet.")}</p> : (
        <ul className="ow-list">
          {d.reviews.map((r) => (
            <li key={r.created_at} className={`ow-item fl-rev${r.rating <= 3 ? " low" : ""}`}>
              <span className="fl-stars" aria-label={t("{n} of 5 stars", { n: r.rating })}>{"★".repeat(r.rating)}<i>{"★".repeat(5 - r.rating)}</i></span>
              <span className="ow-item-main"><b dir="auto">{r.message || t("No comment")}</b><small>{[r.table_label ? t("Table {label}", { label: r.table_label }) : null, ago(r.created_at, t)].filter(Boolean).join(" · ")}</small></span>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="ow-link fl-more" onClick={() => onOpen?.("feedback")}>{t("All reviews")}<Arrow /></button>
    </section>
  );
}
