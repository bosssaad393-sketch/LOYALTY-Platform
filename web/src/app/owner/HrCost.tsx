"use client";

import { useState } from "react";
import { labourCostOn, type Employee } from "@/lib/hr";
import { useT } from "@/lib/uiLang";
import { dateText, money, todayKey } from "./HrPeople";
import { Loading, LoadError, PageHead, useGet } from "./ui";
import type { Call } from "./types";
import "./dash.css";

type Reports = { days: { day: string; totals: { salesFils: number; bills: number } }[] };
const back = (d: string, n: number) => new Date(Date.parse(d) - n * 86_400_000).toISOString().slice(0, 10);
const pct = (cost: number, sales: number) => (sales > 0 ? `${Math.round((cost / sales) * 1000) / 10}%` : "—");

/** HR: what the team costs against what the till took, day by day. Cost = each person's wage and allowances / 30. */
export default function HrCost({ call }: { call: Call }) {
  const t = useT();
  const [today] = useState(todayKey);
  const [from, setFrom] = useState(() => back(today, 13));
  const [to, setTo] = useState(today);
  const people = useGet<{ employees: Employee[] }>(call, "/api/owner/hr/people");
  const res = useGet<Reports>(call, `/api/owner/reports?from=${from}&to=${to}`);
  const error = people.error ?? res.error;
  const sales = new Map((res.data?.days ?? []).map((d) => [d.day, d.totals]));
  const days: string[] = [];
  for (let d = to; d >= from && days.length < 62; d = back(d, 1)) days.push(d);
  const rows = days.map((day) => ({ day, cost: labourCostOn(people.data?.employees ?? [], day), sales: sales.get(day)?.salesFils ?? 0, bills: sales.get(day)?.bills ?? 0 }));
  const cost = rows.reduce((n, r) => n + r.cost, 0), took = rows.reduce((n, r) => n + r.sales, 0);
  const worst = Math.max(1, ...rows.map((r) => (r.sales > 0 ? r.cost / r.sales : 0)));
  return (
    <>
      <PageHead eyebrow={t("HR")} title={t("Staff cost")}>{t("What the team costs each day against what the till took. A day's cost is each person's monthly wage and allowances divided by 30.")}</PageHead>
      <div className="sd-filters rp-filters">
        <div className="sd-custom">
          <label><span>{t("From")}</span><input className="ow-in" type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label><span>{t("To")}</span><input className="ow-in" type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        </div>
        <button type="button" className="ow-btn ow-ghost" onClick={() => window.print()}>{t("Print")}</button>
      </div>
      {error && !(people.data && res.data) && <LoadError text={error} onRetry={() => { people.reload(); res.reload(); }} />}
      {!(people.data && res.data) && !error && <Loading />}
      {people.data && res.data && (
        <>
          <ul className="rp-tiles">{([[t("Sales"), money(took)], [t("Staff cost"), money(cost)], [t("Staff cost of sales"), pct(cost, took)], [t("Sales per BHD of wages"), cost > 0 ? (took / cost).toFixed(2) : "—"]] as [string, string][]).map(([k, val]) => <li key={k}><small>{k}</small><b dir="ltr">{val}</b></li>)}</ul>
          <section className="oo-card rp-card oo-calm rp-wide">
            <div className="oo-card-head"><span className="oo-table">{t("Day by day")}</span><span className="oo-state">{t("{n} days", { n: rows.length })}</span></div>
            {cost === 0 && <p className="ow-empty">{t("No wages entered yet. Add the monthly wage on each employee's file.")}</p>}
            <table className="rp-table">
              <thead><tr><th>{t("Date")}</th><th>{t("Bills")}</th><th>{t("Sales")}</th><th>{t("Staff cost")}</th><th>{t("Of sales")}</th><th aria-hidden="true" /></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.day}><th>{dateText(r.day, t)}</th><td data-l={t("Bills")}>{r.bills}</td><td data-l={t("Sales")} dir="ltr">{money(r.sales)}</td><td data-l={t("Staff cost")} dir="ltr">{money(r.cost)}</td><td data-l={t("Of sales")} dir="ltr">{pct(r.cost, r.sales)}</td><td className="hr-bar"><i aria-hidden="true"><em style={{ inlineSize: `${r.sales > 0 ? Math.min(100, (r.cost / r.sales / worst) * 100) : 0}%` }} /></i></td></tr>)}</tbody>
            </table>
          </section>
        </>
      )}
    </>
  );
}
