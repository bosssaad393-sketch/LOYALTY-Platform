"use client";

import { useState } from "react";
import { bhd } from "@/lib/format";
import type { DayReport, Group, InvRow, RangeReport, Totals } from "@/lib/ownerReports";
import { tx } from "@/lib/uiArabic";
import { useT, type T } from "@/lib/uiLang";
import { Loading, LoadError, PageHead, useGet } from "./ui";
import type { Call } from "./types";
import "./dash.css";

const METHOD: Record<string, string> = { cash: tx("Cash"), card: tx("Card"), benefit: tx("Benefit"), tap: tx("Paid online"), mixed: tx("Split payment"), talabat: tx("Talabat"), keeta: tx("Keeta"), voucher: tx("Voucher"), gift: tx("Gift card"), debt: tx("On account"), cheque: tx("Cheque"), wallet: tx("Wallet"), unknown: tx("Not recorded") };
export const ROLE: Record<string, string> = { owner: tx("Owner"), manager: tx("Manager"), staff: tx("Staff"), developer: tx("Developer"), guest: tx("Guest QR") };
const money = (fils: number) => `BHD ${bhd(fils / 1000)}`;
const key = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10);
const dayShort = (day: string, t: T) => new Date(`${day}T12:00:00Z`).toLocaleDateString(t.locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dayName = (day: string, t: T) => new Date(`${day}T12:00:00Z`).toLocaleDateString(t.locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const clock = (iso: string, t: T) => new Date(iso).toLocaleTimeString(t.locale, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bahrain" });

const KINDS = [["closing", tx("Daily closing")], ["period", tx("Sales by period")], ["hourly", tx("Hourly")], ["menu", tx("Menu")], ["category", tx("Categories")], ["staff", tx("Employees")], ["customers", tx("Customers")], ["inventory", tx("Inventory")], ["tax", tx("Tax")], ["other", tx("Payments and discounts")]] as const;
type Kind = (typeof KINDS)[number][0];
const PRESETS = [["today", tx("Today"), 0, 0], ["yesterday", tx("Yesterday"), 1, 1], ["7d", tx("7 days"), 6, 0], ["30d", tx("30 days"), 29, 0]] as const;
type View = { from: string; to: string; days: DayReport[]; range: RangeReport; inventory: InvRow[] };

/** Reports: one button per report, any exact dates. Every figure comes from the till's own paid bills and stock moves. */
export default function Reports({ call }: { call: Call }) {
  const t = useT();
  const [now] = useState(() => Date.now());
  const today = key(now);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [kind, setKind] = useState<Kind>("closing");
  const res = useGet<View>(call, `/api/owner/reports?from=${from}&to=${to}`);
  const v = res.data;
  const month = `${today.slice(0, 8)}01`;
  const pick = (a: string, b: string) => { setFrom(a); setTo(b); };
  return (
    <>
      <PageHead eyebrow={t("Tables and menu")} title={t("Reports")}>{t("Pick a report and the exact dates. Every figure comes from the till's own paid bills.")}</PageHead>
      <div className="sd-filters rp-filters">
        <div className="rp-chips">
          {PRESETS.map(([id, label, back, end]) => { const a = key(now - back * 86_400_000), b = key(now - end * 86_400_000); return <button key={id} type="button" className="rp-chip" aria-pressed={from === a && to === b} onClick={() => pick(a, b)}>{t(label)}</button>; })}
          <button type="button" className="rp-chip" aria-pressed={from === month && to === today} onClick={() => pick(month, today)}>{t("This month")}</button>
        </div>
        <div className="sd-custom">
          <label><span>{t("From")}</span><input className="ow-in" type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label><span>{t("To")}</span><input className="ow-in" type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        </div>
        <button type="button" className="ow-btn ow-ghost rp-print" onClick={() => window.print()}>{t("Print")}</button>
      </div>
      <div className="rp-chips rp-kinds" role="tablist">
        {KINDS.map(([id, label]) => <button key={id} type="button" role="tab" className="rp-chip" aria-selected={kind === id} aria-pressed={kind === id} onClick={() => setKind(id)}>{t(label)}</button>)}
      </div>
      {res.error && !v && <LoadError text={res.error} onRetry={res.reload} />}
      {!v && !res.error && <Loading />}
      {v && (
        <>
          <section className="oo-card rp-card oo-calm rp-over">
            <div className="oo-card-head"><span className="oo-table">{t("Overview")}</span><span className="oo-state">{[...new Set([v.from, v.to])].map((d) => dayShort(d, t)).join(" – ")}</span></div>
            <Summary x={v.range.totals} />
          </section>
          {v.range.totals.bills === 0 && kind !== "inventory" && kind !== "closing" && <p className="ow-empty">{t("No paid bills in these days.")}</p>}
          {kind === "closing" && <Closing days={v.days} />}
          {kind === "period" && <Table head={[t("Date"), t("Bills"), t("Sales"), t("Average bill"), t("Discounts"), t("VAT")]} rows={v.days.filter((d) => d.totals.bills).map((d) => [dayName(d.day, t), d.totals.bills, money(d.totals.salesFils), money(d.totals.avgBillFils), dash(d.totals.discountFils), dash(d.totals.vatFils)])} />}
          {kind === "hourly" && <Bars rows={v.range.hourly.map((h) => ({ k: String(h.hour), label: `${String(h.hour).padStart(2, "0")}:00`, note: t("{n} bills", { n: h.bills }), fils: h.fils }))} />}
          {kind === "menu" && <Table head={[t("Dish"), t("Sold"), t("Sales")]} rows={v.range.topDishes.map((x) => [t.lang === "ar" && x.nameAr ? x.nameAr : x.name, x.qty, money(x.fils)])} />}
          {kind === "category" && <Bars rows={v.range.sections.map((c) => ({ k: c.name, label: c.name === "Other" && !c.nameAr ? t("Other") : t.lang === "ar" && c.nameAr ? c.nameAr : c.name, note: t("{n} sold", { n: c.qty }), fils: c.fils }))} />}
          {kind === "staff" && <Table head={[t("Name"), t("Position"), t("Orders"), t("Sales entered"), t("Served"), t("Bills closed")]} rows={v.range.staff.map((p) => [p.id ? p.name : t("Guest QR"), t(ROLE[p.role] ?? p.role), p.ordersTaken, dash(p.takenFils), p.roundsServed || "—", p.billsClosed ? `${p.billsClosed} · ${money(p.closedFils)}` : "—"])} />}
          {kind === "customers" && (
            <>
              <Table head={[t("Guests"), t("Bills"), t("Sales")]} rows={[[t("Loyalty members"), v.range.members.bills, money(v.range.members.fils)], [t("Without a card"), v.range.walkIns.bills, money(v.range.walkIns.fils)]]} />
              {v.range.customers.length > 0 && <Table head={[t("Member"), t("Bills"), t("Sales")]} rows={v.range.customers.map((c) => [c.name, c.bills, money(c.fils)])} />}
            </>
          )}
          {kind === "inventory" && (v.inventory.length === 0 ? <p className="ow-empty">{t("No supplies yet. Add them in Stock.")}</p> : <Table head={[t("Supply"), t("Received"), t("Used"), t("Wasted"), t("On hand"), t("Value")]} rows={v.inventory.map((i) => [i.name, qty(i.received, i.unit), qty(i.used, i.unit) + (i.usedFils ? ` · ${money(i.usedFils)}` : ""), qty(i.wasted, i.unit) + (i.wastedFils ? ` · ${money(i.wastedFils)}` : ""), qty(i.onHand, i.unit), i.valueFils == null ? "—" : money(i.valueFils)])} />)}
          {kind === "tax" && <Table head={[t("Date"), t("Sales before VAT"), t("VAT"), t("Sales")]} rows={[...v.days.filter((d) => d.totals.bills).map((d) => [dayName(d.day, t), money(d.totals.salesFils - d.totals.vatFils), dash(d.totals.vatFils), money(d.totals.salesFils)]), [t("Total"), money(v.range.totals.salesFils - v.range.totals.vatFils), dash(v.range.totals.vatFils), money(v.range.totals.salesFils)]]} />}
          {kind === "other" && (
            <>
              <Table head={[t("Payments"), t("Bills"), t("Sales")]} rows={v.range.methods.map((m) => [t(METHOD[m.method] ?? m.method), m.bills, money(m.fils)])} />
              <Table head={[t("Date"), t("Discounts"), t("Voided")]} rows={v.days.filter((d) => d.totals.discountFils || d.totals.voidFils).map((d) => [dayName(d.day, t), dash(d.totals.discountFils), dash(d.totals.voidFils)])} />
            </>
          )}
        </>
      )}
    </>
  );
}

const dash = (fils: number) => (fils ? money(fils) : "—");
const qty = (n: number, unit: string) => (n ? `${n.toLocaleString("en-GB", { maximumFractionDigits: 3 })} ${unit}` : "—");

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  if (!rows.length) return null;
  return (
    <section className="oo-card rp-card oo-calm rp-wide">
      <table className="rp-table">
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j === 0 ? <th key={j}>{c}</th> : <td key={j} dir="ltr" data-l={head[j]}>{c}</td>))}</tr>)}</tbody>
      </table>
    </section>
  );
}

function Bars({ rows }: { rows: { k: string; label: string; note: string; fils: number }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.fils));
  if (!rows.length) return null;
  return (
    <section className="oo-card rp-card oo-calm rp-wide">
      <ul className="rp-bars">{rows.map((r) => <li key={r.k}><span>{r.label}</span><small>{r.note}</small><b dir="ltr">{money(r.fils)}</b><i aria-hidden="true"><em style={{ inlineSize: `${Math.round((r.fils / top) * 100)}%` }} /></i></li>)}</ul>
    </section>
  );
}

function Closing({ days }: { days: DayReport[] }) {
  const t = useT();
  if (!days.length) return <p className="ow-empty">{t("No bills or shifts in these days.")}</p>;
  return (
    <>
      {days.map((d, i) => (
        <details key={d.day} className="rp-day" open={i === 0}>
          <summary>
            <span className="rp-dayname">{dayName(d.day, t)}</span>
            <span className="rp-daysum"><b dir="ltr">{money(d.totals.salesFils)}</b><small>{t("{n} bills", { n: d.totals.bills })} · {t("{n} shifts", { n: d.groups.filter((g) => g.shift).length })}</small></span>
          </summary>
          <ul className="oo-live rp-groups">{d.groups.map((g, j) => <GroupCard key={g.shift?.id ?? `loose-${j}`} g={g} />)}</ul>
        </details>
      ))}
    </>
  );
}

function GroupCard({ g }: { g: Group }) {
  const t = useT();
  const s = g.shift;
  const nm = (x: { name: string; nameAr: string | null }) => (t.lang === "ar" && x.nameAr ? x.nameAr : x.name);
  const top = g.sections[0]?.fils || 1;
  return (
    <li className={`oo-card rp-card${s ? (s.closedAt ? " oo-calm" : "") : " oo-calm"}`}>
      <div className="oo-card-head">
        <span className="oo-table">{s ? t("Shift Z{n}", { n: s.zNo }) : t("Outside a shift")}</span>
        <span className="oo-state" dir="ltr">{s ? `${clock(s.openedAt, t)} – ${s.closedAt ? clock(s.closedAt, t) : t("open")}` : ""}</span>
      </div>
      {s && <p className="rp-who">{t("Opened by {a}", { a: s.openedByName ?? "—" })}{s.closedAt ? ` · ${t("Closed by {a}", { a: s.closedByName ?? "—" })}` : ""}{` · ${t("Float {m}", { m: money(s.floatFils) })}`}{s.countedCashFils != null ? ` · ${t("Counted {m}", { m: money(s.countedCashFils) })}` : ""}</p>}

      <Summary x={g.totals} />

      {g.methods.length > 0 && (
        <div className="rp-sec">
          <h4>{t("Payments")}</h4>
          <ul className="oo-dishes">{g.methods.map((m) => <li key={m.method}><span>{t(METHOD[m.method] ?? m.method)}</span><small>{t("{n} bills", { n: m.bills })}</small><b dir="ltr">{money(m.fils)}</b></li>)}</ul>
        </div>
      )}

      <div className="rp-sec">
        <h4>{t("Staff")}</h4>
        {g.staff.length === 0 ? <p className="ow-empty">{t("No one recorded.")}</p> : (
          <table className="rp-table">
            <thead><tr><th>{t("Name")}</th><th>{t("Position")}</th><th>{t("Orders")}</th><th>{t("Sales entered")}</th><th>{t("Served")}</th><th>{t("Bills closed")}</th></tr></thead>
            <tbody>
              {g.staff.map((p) => (
                <tr key={p.id ?? "guest"}>
                  <th>{p.id ? p.name : t("Guest QR")}</th>
                  <td data-l={t("Position")}>{t(ROLE[p.role] ?? p.role)}</td>
                  <td data-l={t("Orders")}>{p.ordersTaken}</td>
                  <td data-l={t("Sales entered")} dir="ltr">{p.takenFils ? money(p.takenFils) : "—"}</td>
                  <td data-l={t("Served")}>{p.roundsServed || "—"}</td>
                  <td data-l={t("Bills closed")} dir="ltr">{p.billsClosed ? `${p.billsClosed} · ${money(p.closedFils)}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {g.sections.length > 0 && (
        <div className="rp-sec">
          <h4>{t("Sales by menu section")}</h4>
          <ul className="rp-bars">
            {g.sections.map((c) => (
              <li key={c.name}>
                <span>{c.name === "Other" && !c.nameAr ? t("Other") : nm(c)}</span>
                <small>{t("{n} sold", { n: c.qty })}</small>
                <b dir="ltr">{money(c.fils)}</b>
                <i aria-hidden="true"><em style={{ inlineSize: `${Math.round((c.fils / top) * 100)}%` }} /></i>
              </li>
            ))}
          </ul>
        </div>
      )}

      {g.topDishes.length > 0 && (
        <div className="rp-sec">
          <h4>{t("Best sellers")}</h4>
          <ul className="oo-dishes">{g.topDishes.slice(0, 5).map((x) => <li key={x.name}><b dir="ltr">{x.qty} ×</b><span>{nm(x)}</span><small dir="ltr">{money(x.fils)}</small></li>)}</ul>
        </div>
      )}
    </li>
  );
}

function Summary({ x }: { x: Totals }) {
  const t = useT();
  const rows: [string, string][] = [
    [t("Sales"), money(x.salesFils)],
    [t("Bills"), String(x.bills)],
    [t("Average bill"), x.bills ? money(x.avgBillFils) : "—"],
    [t("Before discounts"), money(x.subtotalFils)],
    [t("Discounts"), x.discountFils ? money(x.discountFils) : "—"],
    [t("Voided"), x.voidFils ? money(x.voidFils) : "—"],
    [t("VAT"), x.vatFils ? money(x.vatFils) : "—"],
    [t("Guests"), x.covers ? String(x.covers) : "—"],
  ];
  return (
    <div className="rp-sec">
      <h4>{t("Summary")}</h4>
      <dl className="rp-sum">{rows.map(([k, val]) => <div key={k}><dt>{k}</dt><dd dir="ltr">{val}</dd></div>)}</dl>
    </div>
  );
}
