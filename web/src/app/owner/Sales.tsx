"use client";

import { useEffect, useRef, useState } from "react";
import { bhd } from "@/lib/format";
import type { Kpi, Ranked, SalesChannel, SalesPreset, SalesView, Split } from "@/lib/ownerSales";
import { tx } from "@/lib/uiArabic";
import { useT, type T } from "@/lib/uiLang";
import { n } from "./format";
import { dayLabel } from "./pointsText";
import { Loading, LoadError, PageHead, useGet } from "./ui";
import type { Call, Tab } from "./types";
import "./dash.css";

const PRESETS: { id: SalesPreset; label: string }[] = [
  { id: "today", label: tx("Today") },
  { id: "yesterday", label: tx("Yesterday") },
  { id: "7d", label: tx("7 days") },
  { id: "30d", label: tx("30 days") },
  { id: "month", label: tx("This month") },
  { id: "custom", label: tx("Custom") },
];
const CHANNEL: Record<SalesChannel, string> = { dine_in: tx("Dine-in"), pickup: tx("Pick-up"), talabat: tx("Talabat"), keeta: tx("Keeta") };
const METHOD: Record<string, string> = { cash: tx("Cash"), card: tx("Card"), benefit: tx("Benefit"), tap: tx("Paid online"), mixed: tx("Split payment"), talabat: tx("Talabat"), keeta: tx("Keeta"), unknown: tx("Not recorded") };
// 0 = Sunday, Bahrain time.
const WEEKDAY = [tx("Sun"), tx("Mon"), tx("Tue"), tx("Wed"), tx("Thu"), tx("Fri"), tx("Sat")];

const money = (fils: number) => bhd(fils / 1000);
const today = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
const nameOf = (d: { name: string; nameAr: string | null }, t: T) => (t.lang === "ar" && d.nameAr ? d.nameAr : d.name);
const time = (iso: string, t: T) => new Date(iso).toLocaleString(t.locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bahrain" });

/** Sales: the till's paid bills for a period against the one before. Every figure from real bills. */
export default function Sales({ call, onOpen }: { call: Call; onOpen?: (tab: Tab) => void }) {
  const t = useT();
  const [preset, setPreset] = useState<SalesPreset>("today");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [channel, setChannel] = useState<SalesChannel | "">("");
  const [allBills, setAllBills] = useState(false);
  const q = `preset=${preset}${preset === "custom" ? `&from=${from}&to=${to}` : ""}${channel ? `&channel=${channel}` : ""}`;
  const res = useGet<SalesView>(call, `/api/owner/sales?${q}`);
  const v = res.data;
  const fresh = !!v && v.period.preset === preset && (v.channel ?? "") === channel;

  return (
    <>
      <PageHead eyebrow={t("Tables and menu")} title={t("Sales")}>{t("Paid bills from the till, compared with the same stretch of time before. Nothing here is estimated.")}</PageHead>

      <div className="sd-filters">
        <fieldset className="ow-seg sd-seg">
          <legend className="ow-sr">{t("Period")}</legend>
          <div className="ow-seg-row">
            {PRESETS.map((r) => (
              <label key={r.id} className="ow-seg-opt">
                <input type="radio" name="sd-range" value={r.id} checked={preset === r.id} onChange={() => setPreset(r.id)} />
                <span>{t(r.label)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {preset === "custom" && (
          <div className="sd-custom">
            <label><span>{t("From")}</span><input className="ow-in" type="date" value={from} max={today()} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
            <label><span>{t("To")}</span><input className="ow-in" type="date" value={to} max={today()} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
          </div>
        )}
        {v && v.channels.length > 1 && (
          <fieldset className="ow-seg sd-chips">
            <legend className="ow-sr">{t("Channel")}</legend>
            {(["", ...v.channels] as (SalesChannel | "")[]).map((c) => (
              <label key={c || "all"} className="sd-chip">
                <input type="radio" name="sd-ch" checked={channel === c} onChange={() => setChannel(c)} />
                <span>{c ? t(CHANNEL[c]) : t("All channels")}</span>
              </label>
            ))}
          </fieldset>
        )}
      </div>

      {res.error && !v && <LoadError text={res.error} onRetry={res.reload} />}
      {!v && !res.error && <Loading />}

      {v && (
        <div className={`sd${fresh ? "" : " is-busy"}`} aria-busy={!fresh}>
          <p className="ow-note sd-period">
            {v.period.from === v.period.to ? dayLabel(v.period.from, t) : t("{from} to {to}", { from: dayLabel(v.period.from, t), to: dayLabel(v.period.to, t) })}
            {" · "}{v.period.prevFrom === v.period.prevTo ? t("compared with {day}", { day: dayLabel(v.period.prevFrom, t) }) : t("compared with {from} to {to}", { from: dayLabel(v.period.prevFrom, t), to: dayLabel(v.period.prevTo, t) })}
          </p>

          {v.kpis.bills.value === 0 && v.kpis.bills.prev === 0 ? (
            <section className="ow-panel"><p className="ow-note">{t("No paid bill in this period yet. The figures fill in as the till closes bills.")}</p></section>
          ) : (
            <>
              <section className="sd-kpis" aria-label={t("Key figures")}>
                <KpiCard label={t("Sales")} k={v.kpis.sales} fmt={(x) => t("BHD {n}", { n: money(x) })} note={t("Paid by guests, VAT in")} t={t} />
                <KpiCard label={t("Bills")} k={v.kpis.bills} fmt={n} note={t("Bills paid")} t={t} />
                <KpiCard label={t("Average bill")} k={v.kpis.avgBill} fmt={(x) => t("BHD {n}", { n: money(x) })} note={t("Sales per bill")} t={t} />
                <KpiCard label={t("Guests")} k={v.kpis.guests} fmt={n} note={v.kpis.guests.value === null ? t("Covers not typed on any bill") : t("Covers typed on {n} of {all} bills", { n: n(v.coversBills), all: n(v.kpis.bills.value ?? 0) })} t={t} />
              </section>

              <div className="sd-two">
                <section className="ow-panel" aria-labelledby="sd-h-trend">
                  <h2 className="ow-h" id="sd-h-trend">{v.byHour ? t("Sales by hour") : t("Sales by day")}</h2>
                  <Bars labels={v.buckets} values={v.trend} byHour={v.byHour} t={t} />
                </section>
                <section className="ow-panel" aria-labelledby="sd-h-money">
                  <h2 className="ow-h" id="sd-h-money">{t("Gross to net")}</h2>
                  <dl className="sd-rows">
                    <Row label={t("Gross sales")} value={money(v.money.grossFils)} />
                    <Row label={t("Voided dishes")} value={`− ${money(v.money.voidFils)}`} />
                    <Row label={t("Discounts")} value={`− ${money(v.money.discountFils)}`} />
                    <Row label={t("Paid by guests")} value={money(v.money.totalFils)} strong />
                    <Row label={t("VAT in it")} value={`− ${money(v.money.vatFils)}`} />
                    <Row label={t("Net sales")} value={money(v.money.netFils)} strong />
                    <Row label={t("Refunds")} value={t("Not recorded by the till")} muted />
                    <Row label={t("Gross profit")} value={t("Add dish costs to see it")} muted />
                  </dl>
                  <p className="ow-note">{t("BHD")}. {t("Voids and discounts come off before VAT, as on the bill.")}</p>
                </section>
              </div>

              <div className="sd-two">
                <section className="ow-panel" aria-labelledby="sd-h-guests">
                  <h2 className="ow-h" id="sd-h-guests">{t("Loyalty card guests")}</h2>
                  {v.cards.total ? (
                    <dl className="ow-figs">
                      <div><dt>{t("On bills")}</dt><dd><b>{n(v.cards.total)}</b><small>{t("Cards seen on paid bills")}</small></dd></div>
                      <div><dt>{t("New")}</dt><dd><b>{n(v.cards.new)}</b><small>{t("Joined in this period")}</small></dd></div>
                      <div><dt>{t("Returning")}</dt><dd><b>{n(v.cards.returning)}</b><small>{t("Joined before")}</small></dd></div>
                    </dl>
                  ) : <p className="ow-note">{t("No loyalty card on a paid bill in this period.")}</p>}
                </section>
                <section className="ow-panel" aria-labelledby="sd-h-status">
                  <h2 className="ow-h" id="sd-h-status">{t("Order status")}</h2>
                  <dl className="sd-rows">
                    <Row label={t("Bills paid")} value={n(v.status.paid)} />
                    <Row label={t("Bills open now")} value={n(v.status.open)} />
                    <Row label={t("Rounds cancelled")} value={n(v.status.cancelledRounds)} />
                    <Row label={t("Dishes voided")} value={v.status.voids ? t("{n}, BHD {fils}", { n: n(v.status.voids), fils: money(v.status.voidFils) }) : "0"} />
                    <Row label={t("Discounts given")} value={v.status.discounts ? t("{n}, BHD {fils}", { n: n(v.status.discounts), fils: money(v.status.discountFils) }) : "0"} />
                  </dl>
                </section>
              </div>

              <div className="sd-two">
                <section className="ow-panel" aria-labelledby="sd-h-top">
                  <h2 className="ow-h" id="sd-h-top">{t("Top dishes")}</h2>
                  <RankList list={v.top} t={t} empty={t("Nothing sold in this period.")} />
                  {onOpen && <button type="button" className="ow-btn sd-more" onClick={() => onOpen("orders")}>{t("Full report")}</button>}
                </section>
                <section className="ow-panel" aria-labelledby="sd-h-sec">
                  <h2 className="ow-h" id="sd-h-sec">{t("Sales by menu section")}</h2>
                  <RankList list={v.sections} t={t} empty={t("Nothing sold in this period.")} />
                </section>
              </div>

              <div className="sd-three">
                <SplitPanel id="sd-h-pay" title={t("Payment methods")} list={v.methods} label={(k) => t(METHOD[k] ?? k)} t={t} />
                <SplitPanel id="sd-h-svc" title={t("Sales by service")} list={v.services} label={(k) => t(CHANNEL[k as SalesChannel] ?? k)} t={t} />
                {v.zones.some((z) => z.key) && <SplitPanel id="sd-h-zone" title={t("Sales by area")} list={v.zones} label={(k) => k || t("No area set")} t={t} />}
              </div>

              {v.heat.hours.length > 0 && (
                <section className="ow-panel" aria-labelledby="sd-h-heat">
                  <h2 className="ow-h" id="sd-h-heat">{t("Bills by hour and weekday")}</h2>
                  <p className="ow-note">{t("Where the bills were paid, Bahrain time. Use it to plan staff.")}</p>
                  <div className="sd-scroll">
                    <table className="sd-heat">
                      <thead><tr><th scope="col"><span className="ow-sr">{t("Day")}</span></th>{v.heat.hours.map((h) => <th key={h} scope="col">{String(h).padStart(2, "0")}</th>)}</tr></thead>
                      <tbody>
                        {v.heat.rows.map((r) => (
                          <tr key={r.weekday}>
                            <th scope="row">{t(WEEKDAY[r.weekday])}</th>
                            {r.cells.map((c, i) => <td key={i} style={{ background: c ? `color-mix(in srgb, var(--gold) ${Math.round(12 + (c / v.heat.max) * 78)}%, transparent)` : undefined }} className={c / v.heat.max > 0.55 ? "is-hot" : ""}>{c || ""}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {v.days.length > 0 && (
                <section className="ow-panel" id="sd-days" aria-labelledby="sd-h-days">
                  <h2 className="ow-h" id="sd-h-days">{t("Day by day")}</h2>
                  <div className="sd-scroll">
                    <table className="sd-table">
                      <thead><tr><th scope="col">{t("Day")}</th><th scope="col">{t("Bills")}</th><th scope="col">{t("Sales")}</th><th scope="col">{t("Average bill")}</th><th scope="col">{t("Guests")}</th></tr></thead>
                      <tbody>
                        {v.days.map((d) => (
                          <tr key={d.day}><td>{dayLabel(d.day, t)}</td><td>{n(d.bills)}</td><td>{money(d.fils)}</td><td>{d.bills ? money(Math.round(d.fils / d.bills)) : "–"}</td><td>{d.guests === null ? "–" : n(d.guests)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              <section className="ow-panel" aria-labelledby="sd-h-bills">
                <h2 className="ow-h" id="sd-h-bills">{t("Transactions")}</h2>
                {v.bills.length ? (
                  <>
                    <ul className="ow-list sd-bills">
                      {(allBills ? v.bills : v.bills.slice(0, 12)).map((b) => (
                        <li key={b.id} className="ow-item">
                          <span className="ow-item-main">
                            <b>{b.receiptNo ? t("Receipt {n}", { n: b.receiptNo }) : t("Bill")} · {b.channel === "dine_in" ? t("Table {label}", { label: b.label }) : `${t(CHANNEL[b.channel])} ${b.label}`}</b>
                            <small>{time(b.closedAt, t)} · {t(METHOD[b.method] ?? b.method)}{b.voids ? ` · ${t("Void BHD {n}", { n: money(b.voidFils) })}` : ""}{b.discounts ? ` · ${t("Discount BHD {n}", { n: money(b.discountFils) })}` : ""}{b.cancelledRounds ? ` · ${t("{n} rounds cancelled", { n: b.cancelledRounds })}` : ""}</small>
                          </span>
                          <span className="ow-item-side ow-fig">{money(b.totalFils)}</span>
                        </li>
                      ))}
                    </ul>
                    {v.bills.length > 12 && <button type="button" className="ow-btn sd-more" onClick={() => setAllBills((x) => !x)}>{allBills ? t("Show fewer") : t("Show all {n}", { n: n(v.bills.length) })}</button>}
                    {v.billsTotal > v.bills.length && <p className="ow-note">{t("The newest {n} of {all} bills. Download the orders log for all of them.", { n: n(v.bills.length), all: n(v.billsTotal) })}</p>}
                  </>
                ) : <p className="ow-note">{t("No paid bill in this period.")}</p>}
              </section>
            </>
          )}
        </div>
      )}
    </>
  );
}

function KpiCard({ label, k, fmt, note, t }: { label: string; k: Kpi; fmt: (x: number) => string; note: string; t: T }) {
  const c = k.change;
  return (
    <div className="sd-kpi">
      <span className="sd-kpi-l">{label}</span>
      <b>{k.value === null ? "–" : fmt(k.value)}</b>
      <em className={c === null || c === 0 ? "" : c > 0 ? "up" : "down"}>
        {c === null ? (k.prev === 0 || k.prev === null ? t("Nothing to compare with") : "") : t("{trend}% on before", { trend: `${c > 0 ? "+" : ""}${c}` })}
      </em>
      <Spark values={k.series} />
      <small>{note}</small>
    </div>
  );
}

/** A small trend line, no axes: the shape only. Gaps where the value is unknown. */
function Spark({ values }: { values: (number | null)[] }) {
  const nums = values.map((x) => x ?? 0);
  const max = Math.max(0, ...nums);
  if (values.length < 2 || max === 0) return <span className="sd-spark" aria-hidden="true" />;
  const pts = nums.map((x, i) => `${((i / (values.length - 1)) * 100).toFixed(1)},${(28 - (x / max) * 26).toFixed(1)}`).join(" ");
  return <svg className="sd-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true" focusable="false"><polyline points={pts} vectorEffect="non-scaling-stroke" /></svg>;
}

/** Bars drawn at the box's real width so the labels stay readable on a phone. */
function Bars({ labels, values, byHour, t }: { labels: string[]; values: number[]; byHour: boolean; t: T }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const total = values.reduce((s, x) => s + x, 0);
  if (!total) return <p className="ow-note">{t("No sales in this period.")}</p>;
  const W = w || 320, H = 200, L = 44, B = 24, T0 = 8;
  const max = Math.max(...values);
  const bw = (W - L) / values.length;
  const every = Math.max(1, Math.ceil(values.length / Math.floor((W - L) / (byHour ? 30 : 56))));
  const label = (s: string) => (byHour ? s.padStart(2, "0") : new Date(`${s}T12:00:00Z`).toLocaleDateString(t.locale, { day: "numeric", month: "short", timeZone: "UTC" }));
  const best = values.indexOf(max);
  return (
    <div ref={box} className="ow-chart" dir="ltr">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={t("Sales in BHD. {total} in total. Highest: {at}, BHD {n}.", { total: money(total), at: label(labels[best]), n: money(max) })}>
        {[0, max / 2, max].map((g) => {
          const y = H - B - ((H - B - T0) * g) / max;
          return <g key={g}><line className="ow-axis" x1={L} x2={W} y1={y} y2={y} /><text className="ow-tick" x={0} y={y + 4}>{money(g).replace(/\.\d+$/, "")}</text></g>;
        })}
        {values.map((x, i) => {
          const h = ((H - B - T0) * x) / max;
          return <rect key={i} className="sd-bar" x={L + i * bw + bw * 0.15} y={H - B - h} width={Math.max(1, bw * 0.7)} height={h}><title>{`${label(labels[i])}: ${money(x)}`}</title></rect>;
        })}
        {labels.map((s, i) => (i % every === 0 ? <text key={s} className="ow-tick" x={L + i * bw + bw / 2} y={H - 6} textAnchor="middle">{label(s)}</text> : null))}
      </svg>
    </div>
  );
}

function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return <div className={`sd-row${strong ? " is-strong" : ""}${muted ? " is-muted" : ""}`}><dt>{label}</dt><dd>{value}</dd></div>;
}

function RankList({ list, t, empty }: { list: Ranked[]; t: T; empty: string }) {
  if (!list.length) return <p className="ow-note">{empty}</p>;
  const top = Math.max(...list.map((d) => d.qty));
  return (
    <ol className="ow-list ow-ranked">
      {list.map((d, i) => (
        <li key={d.name} className="ow-item">
          <span className="ow-rank" aria-hidden="true">{i + 1}</span>
          <span className="ow-item-main"><b>{nameOf(d, t)}</b><span className="oo-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, Math.round((d.qty / top) * 100))}%` }} /></span></span>
          <span className="ow-item-side oo-side"><span className="ow-fig">{t("{n} sold", { n: n(d.qty) })}</span><small>{t("BHD {n}", { n: money(d.fils) })}</small></span>
        </li>
      ))}
    </ol>
  );
}

function SplitPanel({ id, title, list, label, t }: { id: string; title: string; list: Split[]; label: (k: string) => string; t: T }) {
  const all = list.reduce((s, x) => s + x.fils, 0);
  return (
    <section className="ow-panel" aria-labelledby={id}>
      <h2 className="ow-h" id={id}>{title}</h2>
      {list.length ? (
        <ul className="ow-list">
          {list.map((m) => (
            <li key={m.key} className="ow-item">
              <span className="ow-item-main"><b>{label(m.key)}</b><small>{m.bills === 1 ? t("1 bill") : t("{n} bills", { n: n(m.bills) })}{all ? ` · ${Math.round((m.fils / all) * 100)}%` : ""}</small></span>
              <span className="ow-item-side ow-fig">{money(m.fils)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="ow-note">{t("No paid bill in this period.")}</p>}
    </section>
  );
}
