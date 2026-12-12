"use client";

import { useCallback, useEffect, useState } from "react";
import { bhd } from "@/lib/format";
import type { Dish, LiveTable, OrdersRange, OrdersView, PayMethod } from "@/lib/ownerOrders";
import { tx } from "@/lib/uiArabic";
import { useT, type T } from "@/lib/uiLang";
import { n } from "./format";
import { dayLabel } from "./pointsText";
import { Loading, LoadError, PageHead, useGet } from "./ui";
import type { Call } from "./types";

const RANGES: { id: OrdersRange; label: string }[] = [
  { id: "today", label: tx("Today") },
  { id: "7d", label: tx("7 days") },
  { id: "30d", label: tx("30 days") },
];

/** How often the open tables are read again while this section is on screen. */
const LIVE_MS = 15_000;
/** A round waiting this long is marked on its card, so the owner's eye goes there first. */
const LATE_MINUTES = 20;

const STATUS: Record<string, string> = { new: tx("New"), accepted: tx("Being made"), ready: tx("Ready") };
const METHOD: Record<PayMethod, string> = { cash: tx("Cash"), card: tx("Card"), benefit: tx("Benefit"), tap: tx("Paid online"), mixed: tx("Split payment"), talabat: tx("Talabat"), keeta: tx("Keeta"), unknown: tx("Not recorded") };

const money = (fils: number) => bhd(fils / 1000);

/** "45 min", or "1 h 20 min" past the hour. */
function minutes(m: number, t: T): string {
  if (m < 60) return t("{n} min", { n: m });
  return m % 60 ? t("{h} h {m} min", { h: Math.floor(m / 60), m: m % 60 }) : t("{h} h", { h: Math.floor(m / 60) });
}

const dishName = (d: { name: string; nameAr: string | null }, t: T) => (t.lang === "ar" && d.nameAr ? d.nameAr : d.name);

function period(v: OrdersView, t: T): string {
  if (v.range === "today") return t("Today, {date}", { date: dayLabel(v.to, t) });
  return t("{from} to {to}", { from: dayLabel(v.from, t), to: dayLabel(v.to, t) });
}

/** Orders: what tables have open right now, what sells most and how long a round waits before it is served. */
export default function Orders({ call }: { call: Call }) {
  const t = useT();
  const [range, setRange] = useState<OrdersRange>("today");
  const full = useGet<OrdersView>(call, `/api/owner/orders?range=${range}`);
  const [live, setLive] = useState<Pick<OrdersView, "live" | "now"> | null>(null);

  // Re-read the open tables every 15 seconds while the page is visible, and at once when it comes back into view.
  const refresh = useCallback(() => {
    call<Pick<OrdersView, "live" | "now">>("/api/owner/orders?part=live").then((r) => { if (r.ok) setLive(r.data); });
  }, [call]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, LIVE_MS);
    const back = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", back); };
  }, [refresh]);

  const v = full.data;
  const fresh = v !== null && v.range === range;
  // Whichever read of the open tables is newer: the full answer or the 15-second one.
  const now = live && (!v || live.now > v.now) ? live : v;
  const s = v?.summary;

  return (
    <>
      <PageHead eyebrow={t("Tables and menu")} title={t("Orders")}>{t("What the tables are ordering now, what sells most, and how long a round waits before it is served.")}</PageHead>
      {/* The orders log for the venue's records and audits: every round in the period, cancelled ones and their reasons included. */}
      <div className="ow-actions ow-above">
        <a className="ow-btn" href={`/api/owner/orders/export?range=${range}`} download>{t("Download the orders log (CSV)")}</a>
        <a className="ow-btn" href="/api/owner/orders/export?range=365d" download>{t("Download the last 12 months")}</a>
      </div>

      <fieldset className="ow-seg oo-seg">
        <legend className="ow-sr">{t("Period")}</legend>
        <div className="ow-seg-row">
          {RANGES.map((r) => (
            <label key={r.id} className="ow-seg-opt">
              <input type="radio" name="oo-range" value={r.id} checked={range === r.id} onChange={() => setRange(r.id)} />
              <span>{t(r.label)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {full.error && !v && <LoadError text={full.error} onRetry={full.reload} />}
      {!v && !full.error && <Loading />}

      {v && s && (
        <div className={`oo${fresh ? "" : " is-busy"}`} aria-busy={!fresh}>
          <section className="ow-panel oo-figs-panel" aria-labelledby="oo-h-figs">
            <h2 className="ow-h" id="oo-h-figs">{period(v, t)}</h2>
            <dl className="ow-figs">
              <div>
                <dt>{t("Orders")}</dt>
                <dd><b>{n(s.orders)}</b><small>{s.cancelled ? t("{n} cancelled, not counted", { n: n(s.cancelled) }) : t("Rounds sent from the tables")}</small></dd>
              </div>
              <div>
                <dt>{t("Dishes sold")}</dt>
                <dd><b>{n(s.dishes)}</b><small>{t("Plates and drinks")}</small></dd>
              </div>
              <div>
                <dt>{t("Money on closed bills")}</dt>
                <dd><b>{money(s.billsFils)}</b><small>{t("BHD")} · {s.bills === 1 ? t("1 bill") : t("{n} bills", { n: n(s.bills) })}</small></dd>
              </div>
              <div>
                <dt>{t("Average time to serve")}</dt>
                <dd><b>{s.avgServeMinutes === null ? "–" : minutes(s.avgServeMinutes, t)}</b><small>{s.avgServeMinutes === null ? t("No served round yet") : t("From sending to served, {n} rounds", { n: n(s.servedTimed) })}</small></dd>
              </div>
            </dl>
          </section>

          <section className="oo-sec" aria-labelledby="oo-h-now">
            <div className="oo-sec-head">
              <h2 className="oo-h2" id="oo-h-now">{t("Being ordered now")}</h2>
              <p className="ow-note">{t("Updates every 15 seconds")}</p>
            </div>
            {now && now.live.length > 0 ? (
              <ul className="oo-live">
                {now.live.map((x) => <TableCard key={x.table} x={x} t={t} />)}
              </ul>
            ) : (
              <p className="ow-panel oo-empty">{t("No table has an order open right now.")}</p>
            )}
          </section>

          <section className="ow-panel" aria-labelledby="oo-h-top">
            <h2 className="ow-h" id="oo-h-top">{t("Most sold")} · {t(RANGES.find((r) => r.id === v.range)?.label ?? "Today")}</h2>
            {v.top.length ? (
              <ol className="ow-list ow-ranked oo-top">
                {v.top.map((d, i) => (
                  <li key={d.name} className="ow-item">
                    <span className="ow-rank" aria-hidden="true">{i + 1}</span>
                    <span className="ow-item-main">
                      <b>{dishName(d, t)}{i === 0 && <> <span className="ow-tag">{t("Best seller")}</span></>}</b>
                      <span className="oo-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, Math.round((d.qty / v.top[0].qty) * 100))}%` }} /></span>
                    </span>
                    <span className="ow-item-side oo-side">
                      <span className="ow-fig">{t("{n} sold", { n: n(d.qty) })}</span>
                      <small>{t("BHD {n}", { n: money(d.fils) })}</small>
                    </span>
                  </li>
                ))}
              </ol>
            ) : <p className="ow-note">{t("Nothing ordered in this period yet.")}</p>}
          </section>

          <div className="oo-two">
            <section className="ow-panel" aria-labelledby="oo-h-tables">
              <h2 className="ow-h" id="oo-h-tables">{t("Busiest tables")}</h2>
              {v.tables.length ? (
                <ul className="ow-list">
                  {v.tables.map((x) => (
                    <li key={x.table} className="ow-item">
                      <span className="ow-item-main"><b>{t("Table {label}", { label: x.table })}</b></span>
                      <span className="ow-item-side oo-side">
                        <span className="ow-fig">{x.orders === 1 ? t("1 order") : t("{n} orders", { n: n(x.orders) })}</span>
                        <small>{t("BHD {n}", { n: money(x.fils) })}</small>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : <p className="ow-note">{t("Nothing ordered in this period yet.")}</p>}
            </section>

            <section className="ow-panel" aria-labelledby="oo-h-paid">
              <h2 className="ow-h" id="oo-h-paid">{t("How bills were paid")}</h2>
              {s.byMethod.length ? (
                <>
                  <ul className="ow-list">
                    {s.byMethod.map((m) => (
                      <li key={m.method} className="ow-item">
                        <span className="ow-item-main"><b>{t(METHOD[m.method])}</b></span>
                        <span className="ow-item-side oo-side">
                          <span className="ow-fig">{m.bills === 1 ? t("1 bill") : t("{n} bills", { n: n(m.bills) })}</span>
                          <small>{t("BHD {n}", { n: money(m.fils) })}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {s.avgBillFils !== null && <p className="ow-note">{t("Average bill")}: {t("BHD {n}", { n: money(s.avgBillFils) })}</p>}
                </>
              ) : <p className="ow-note">{t("No bill closed in this period yet.")}</p>}
            </section>
          </div>
        </div>
      )}
    </>
  );
}

function Dishes({ dishes, t }: { dishes: Dish[]; t: T }) {
  return (
    <ul className="oo-dishes">
      {dishes.map((d) => <li key={d.name}><b dir="ltr">{n(d.qty)} ×</b> <span>{dishName(d, t)}</span></li>)}
    </ul>
  );
}

/** One table with a bill open: the rounds not served yet with how long each has waited, then what was served. */
function TableCard({ x, t }: { x: LiveTable; t: T }) {
  const late = x.longestWait >= LATE_MINUTES;
  return (
    <li className={`oo-card${x.waiting.length ? "" : " oo-calm"}${late ? " oo-late" : ""}`}>
      <div className="oo-card-head">
        <b className="oo-table">{t("Table {label}", { label: x.table })}</b>
        <span className="oo-state">{x.waiting.length ? t("Waiting {time}", { time: minutes(x.longestWait, t) }) : t("All served")}</span>
      </div>
      {x.waiting.map((r) => (
        <div key={r.id} className={`oo-round${r.minutes >= LATE_MINUTES ? " oo-round-late" : ""}`}>
          <p className="oo-round-meta"><span>{t(STATUS[r.status] ?? "New")}</span><span>{t("sent {time} ago", { time: minutes(r.minutes, t) })}</span></p>
          <Dishes dishes={r.dishes} t={t} />
        </div>
      ))}
      {x.served.length > 0 && (
        <div className="oo-round oo-served">
          <p className="oo-round-meta"><span>{x.served.length === 1 ? t("Served, 1 round") : t("Served, {n} rounds", { n: n(x.served.length) })}</span></p>
          <Dishes dishes={mergeDishes(x.served.flatMap((r) => r.dishes))} t={t} />
        </div>
      )}
      <p className="oo-total"><span>{t("Bill so far")}</span><b>{t("BHD {n}", { n: money(x.totalFils) })}</b></p>
    </li>
  );
}

function mergeDishes(list: Dish[]): Dish[] {
  const out = new Map<string, Dish>();
  for (const d of list) {
    const row = out.get(d.name) ?? { ...d, qty: 0 };
    row.qty += d.qty;
    out.set(d.name, row);
  }
  return [...out.values()];
}
