"use client";

import { useState } from "react";
import { payslipOf, type Employee, type HrRecord } from "@/lib/hr";
import { useT } from "@/lib/uiLang";
import { DEPT, money, todayKey } from "./HrPeople";
import { Loading, LoadError, PageHead, useGet } from "./ui";
import type { Call } from "./types";
import "./dash.css";

/** HR payslips: one month's pay for each employee, worked out from the file. Open one to print it. */
export default function HrPayslips({ call, venue }: { call: Call; venue: string }) {
  const t = useT();
  const [today] = useState(todayKey);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [open, setOpen] = useState<string | null>(null);
  const people = useGet<{ employees: Employee[] }>(call, "/api/owner/hr/people");
  // Unpaid leave can start the month before, so read from there.
  const res = useGet<{ records: HrRecord[] }>(call, `/api/owner/hr/records?from=${new Date(Date.parse(`${month}-01`) - 31 * 86_400_000).toISOString().slice(0, 10)}&to=${new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10)}`);
  const error = people.error ?? res.error;
  const rows = (people.data?.employees ?? []).filter((e) => e.status !== "left" && e.wageFils != null).map((e) => ({ e, p: payslipOf(e, (res.data?.records ?? []).filter((r) => r.employeeId === e.id), month) }));
  const one = rows.find((r) => r.e.id === open);
  const total = rows.reduce((n, r) => n + r.p.netFils, 0);
  const lines = (p: ReturnType<typeof payslipOf>): [string, number, boolean][] => [[t("Basic wage"), p.basicFils, false], [t("Allowances"), p.allowanceFils, false], [t("Overtime"), p.overtimeFils, false], [t("Bonus"), p.bonusFils, false], [t("Advances"), p.advanceFils, true], [t("Deductions"), p.deductionFils, true], [t("{n} unpaid or absent days", { n: p.unpaidDays + p.absentDays }), p.daysOffFils, true]];
  return (
    <>
      <PageHead eyebrow={t("HR")} title={t("Payslips")}>{t("The month's pay for each employee: wage and allowances, plus overtime and bonus, less advances, deductions and unpaid or absent days. Social insurance is not worked out here: add it as a deduction.")}</PageHead>
      <div className="sd-filters rp-filters">
        <div className="sd-custom"><label><span>{t("Month")}</span><input className="ow-in" type="month" value={month} max={today.slice(0, 7)} onChange={(e) => { if (e.target.value) { setMonth(e.target.value); setOpen(null); } }} /></label></div>
        {one && <button type="button" className="ow-btn ow-ghost" onClick={() => setOpen(null)}>{t("All payslips")}</button>}
        <button type="button" className="ow-btn ow-ghost" onClick={() => window.print()}>{t("Print")}</button>
      </div>
      {error && !(people.data && res.data) && <LoadError text={error} onRetry={() => { people.reload(); res.reload(); }} />}
      {!(people.data && res.data) && !error && <Loading />}
      {people.data && res.data && !one && (
        <section className="oo-card rp-card oo-calm rp-wide">
          <div className="oo-card-head"><span className="oo-table">{new Date(`${month}-15T12:00:00Z`).toLocaleDateString(t.locale, { month: "long", year: "numeric", timeZone: "UTC" })}</span><span className="oo-state" dir="ltr">{money(total)}</span></div>
          {rows.length === 0 && <p className="ow-empty">{t("No wages entered yet. Add the monthly wage on each employee's file.")}</p>}
          <table className="rp-table">
            <thead><tr><th>{t("Employee")}</th><th>{t("Wage and allowances")}</th><th>{t("Added")}</th><th>{t("Taken off")}</th><th>{t("Net pay")}</th><th>{t("Paid so far")}</th><th aria-hidden="true" /></tr></thead>
            <tbody>{rows.map(({ e, p }) => <tr key={e.id}><th>{e.name} · #{e.empNo}</th><td data-l={t("Wage and allowances")} dir="ltr">{money(p.basicFils + p.allowanceFils)}</td><td data-l={t("Added")} dir="ltr">{money(p.overtimeFils + p.bonusFils)}</td><td data-l={t("Taken off")} dir="ltr">{money(p.advanceFils + p.deductionFils + p.daysOffFils)}</td><td data-l={t("Net pay")} dir="ltr"><b>{money(p.netFils)}</b></td><td data-l={t("Paid so far")} dir="ltr">{money(p.paidFils)}</td><td><button type="button" className="ow-btn ow-ghost" onClick={() => setOpen(e.id)}>{t("Open")}</button></td></tr>)}</tbody>
          </table>
        </section>
      )}
      {one && (
        <section className="oo-card rp-card oo-calm rp-wide">
          <div className="oo-card-head"><span className="oo-table">{venue} · {t("Payslip")} <span dir="ltr">{month}</span></span><span className="oo-state" dir="ltr">#{one.e.empNo}</span></div>
          <dl className="rp-sum"><div><dt>{t("Employee")}</dt><dd>{one.e.name}</dd></div><div><dt>{t("CPR")}</dt><dd dir="ltr">{one.e.cpr ?? "—"}</dd></div><div><dt>{t("Department")}</dt><dd>{t(DEPT[one.e.department] ?? one.e.department)}</dd></div><div><dt>{t("Position")}</dt><dd>{one.e.position ?? "—"}</dd></div><div><dt>{t("IBAN")}</dt><dd dir="ltr">{one.e.iban ?? "—"}</dd></div></dl>
          <table className="rp-table"><tbody>
            {lines(one.p).filter(([, fils]) => fils).map(([k, fils, minus]) => <tr key={k}><th>{k}</th><td dir="ltr">{minus ? "− " : ""}{money(fils)}</td></tr>)}
            <tr><th>{t("Net pay")}</th><td dir="ltr"><b>{money(one.p.netFils)}</b></td></tr>
            <tr><th>{t("Paid so far")}</th><td dir="ltr">{money(one.p.paidFils)}</td></tr>
          </tbody></table>
          <div className="hr-sign"><span>{t("Employee signature")}</span><span>{t("HR signature")}</span></div>
        </section>
      )}
    </>
  );
}
