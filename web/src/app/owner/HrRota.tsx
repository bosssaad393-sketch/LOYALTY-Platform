"use client";

import { useState } from "react";
import { rotaOf, weekOf, type Employee, type HrRecord } from "@/lib/hr";
import { tx } from "@/lib/uiArabic";
import { useT } from "@/lib/uiLang";
import { DEPT, WEEKDAY, todayKey } from "./HrPeople";
import { Loading, LoadError, PageHead, useGet } from "./ui";
import type { Call } from "./types";
import "./dash.css";

const STATE: Record<string, string> = { off: tx("Day off"), leave: tx("Leave"), no_show: tx("No show"), late: tx("Late"), present: "", planned: "", none: "" };
const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

/** HR rota: the week, Sunday to Saturday. Planned shifts come from each file; past days show what attendance recorded. */
export default function HrRota({ call }: { call: Call }) {
  const t = useT();
  const [today] = useState(todayKey);
  const [at, setAt] = useState(today);
  const days = weekOf(at);
  const people = useGet<{ employees: Employee[] }>(call, "/api/owner/hr/people");
  // Leave can start before the week, so read a month back.
  const res = useGet<{ records: HrRecord[] }>(call, `/api/owner/hr/records?from=${shift(days[0], -31)}&to=${days[6]}`);
  const error = people.error ?? res.error;
  const staff = (people.data?.employees ?? []).filter((e) => e.status !== "left");
  const rows = staff.map((e) => ({ e, cells: rotaOf(e, res.data?.records ?? [], days, today) }));
  const count = (s: string) => rows.reduce((n, r) => n + r.cells.filter((c) => c.state === s).length, 0);
  return (
    <>
      <PageHead eyebrow={t("HR")} title={t("Rota")}>{t("Who works when this week. The planned shift and day off come from each employee's file; days that have passed show who came, who was late and who did not turn up.")}</PageHead>
      <div className="sd-filters rp-filters">
        <button type="button" className="ow-btn ow-ghost" onClick={() => setAt(shift(days[0], -7))}>{t("Week before")}</button>
        <button type="button" className="ow-btn ow-ghost" onClick={() => setAt(today)}>{t("This week")}</button>
        <button type="button" className="ow-btn ow-ghost" onClick={() => setAt(shift(days[0], 7))}>{t("Week after")}</button>
        <button type="button" className="ow-btn ow-ghost" onClick={() => window.print()}>{t("Print")}</button>
      </div>
      {error && !(people.data && res.data) && <LoadError text={error} onRetry={() => { people.reload(); res.reload(); }} />}
      {!(people.data && res.data) && !error && <Loading />}
      {people.data && res.data && (
        <section className="oo-card rp-card oo-calm rp-wide">
          <div className="oo-card-head"><span className="oo-table" dir="ltr">{[days[0], days[6]].map((d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(t.locale, { day: "numeric", month: "short", timeZone: "UTC" })).join(" – ")}</span><span className="oo-state">{t(count("no_show") === 1 ? "{a} no-show · {b} late" : "{a} no-shows · {b} late", { a: count("no_show"), b: count("late") })}</span></div>
          {rows.length === 0 && <p className="ow-empty">{t("No employee files yet. Add the first one.")}</p>}
          <div className="hr-rota-wrap">
            <table className="rp-table hr-rota">
              <thead><tr><th>{t("Employee")}</th>{days.map((d) => <th key={d} className={d === today ? "hr-now" : undefined}>{t(WEEKDAY[new Date(`${d}T12:00:00Z`).getUTCDay()]).slice(0, 3)} <span dir="ltr">{d.slice(8)}</span></th>)}</tr></thead>
              <tbody>
                {rows.map(({ e, cells }) => (
                  <tr key={e.id}>
                    <th>{e.name}<br /><span className="rp-who">{t(DEPT[e.department] ?? e.department)}</span></th>
                    {cells.map((c) => <td key={c.day} className={`hr-cell hr-c-${c.state}`}><span dir="ltr">{c.text}</span>{STATE[c.state] && <small>{t(STATE[c.state])}</small>}{c.state === "none" && "—"}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
