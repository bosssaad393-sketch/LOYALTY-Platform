"use client";

import { useState } from "react";
import type { Employee, HrRecord, Kind } from "@/lib/hr";
import { avgScore, hoursOf } from "@/lib/hr";
import { useT } from "@/lib/uiLang";
import { KIND, RecordForm, RecordList, money, todayKey } from "./HrPeople";
import { Loading, LoadError, PageHead, useGet } from "./ui";
import type { Call } from "./types";
import "./dash.css";

/** HR: one kind of record across the whole team (attendance, leave, warnings or wages) for any dates. */
export default function HrRecords({ call, kind }: { call: Call; kind: Kind }) {
  const t = useT();
  const [today] = useState(todayKey);
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  // Leave and training are booked ahead, so those lists run to the end of the year.
  const [to, setTo] = useState(kind === "leave" || kind === "training" ? `${today.slice(0, 4)}-12-31` : today);
  const [adding, setAdding] = useState(false);
  const people = useGet<{ employees: Employee[] }>(call, "/api/owner/hr/people");
  const res = useGet<{ records: HrRecord[] }>(call, `/api/owner/hr/records?kind=${kind}&from=${from}&to=${to}`);
  const records = res.data?.records ?? [];
  const employees = people.data?.employees ?? [];
  const names = new Map(employees.map((e) => [e.id, `${e.name} · #${e.empNo}`]));
  const total = records.reduce((n, r) => n + (r.sub === "deduction" ? -1 : 1) * (r.amountFils ?? 0), 0);
  const hours = Math.round(records.reduce((n, r) => n + hoursOf(r), 0) * 100) / 100;
  const till = useGet<{ rows?: { id: string; ordersTaken: number; takenFils: number; roundsServed: number; avgServeMinutes: number | null; callsHandled: number; avgCallMinutes: number | null; billsClosed: number }[] }>(call, kind === "review" ? `/api/owner/hr?from=${from}&to=${to}` : "/api/owner/hr/people");
  const tillRows = kind === "review" ? employees.flatMap((e) => { const r = e.staffId ? till.data?.rows?.find((x) => x.id === e.staffId) : undefined; return r ? [{ e, r }] : []; }).sort((a, b) => b.r.takenFils - a.r.takenFils) : [];
  const error = res.error ?? people.error;
  return (
    <>
      <PageHead eyebrow={t("HR")} title={t(KIND[kind])}>{t("The whole team, for the dates you pick.")}</PageHead>
      <div className="sd-filters rp-filters">
        <div className="sd-custom">
          <label><span>{t("From")}</span><input className="ow-in" type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label><span>{t("To")}</span><input className="ow-in" type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        </div>
        <button type="button" className="ow-btn ow-ghost" onClick={() => window.print()}>{t("Print")}</button>
        <button type="button" className="ow-btn rp-print" disabled={!employees.length} onClick={() => setAdding((a) => !a)}>{adding ? t("Cancel") : t("Add")}</button>
      </div>
      {error && !res.data && <LoadError text={error} onRetry={() => { res.reload(); people.reload(); }} />}
      {!res.data && !error && <Loading />}
      {res.data && (
        <section className="oo-card rp-card oo-calm rp-wide">
          <div className="oo-card-head"><span className="oo-table">{t("{n} records", { n: records.length })}</span><span className="oo-state" dir="ltr">{kind === "wage" ? money(total) : kind === "attendance" && hours ? `${hours} h` : ""}</span></div>
          {kind === "review" && records.length > 0 && (
            <ul className="rp-bars">
              {employees.map((e) => ({ e, score: avgScore(records.filter((r) => r.employeeId === e.id)) })).filter((x) => x.score != null).sort((a, b) => b.score! - a.score!).map(({ e, score }) => (
                <li key={e.id}><span>{e.name}</span><small>#{e.empNo}</small><b dir="ltr">{score} / 5</b><i aria-hidden="true"><em style={{ inlineSize: `${(score! / 5) * 100}%` }} /></i></li>
              ))}
            </ul>
          )}
          {adding && <RecordForm call={call} employees={employees} kind={kind} today={today} onSaved={() => { setAdding(false); res.reload(); }} />}
          {records.length === 0 && !adding && <p className="ow-empty">{employees.length ? t("Nothing recorded in these days.") : t("No employee files yet. Add the first one.")}</p>}
          <RecordList call={call} records={records} names={names} onChanged={res.reload} />
        </section>
      )}
      {kind === "review" && res.data && (
        <section className="oo-card rp-card oo-calm rp-wide">
          <div className="oo-card-head"><span className="oo-table">{t("From the till, same dates")}</span><span className="oo-state">{t("{n} people", { n: tillRows.length })}</span></div>
          {tillRows.length === 0 && <p className="ow-empty">{t("Link each employee to their till login on their file to see their work here.")}</p>}
          {tillRows.length > 0 && <table className="rp-table">
            <thead><tr><th>{t("Employee")}</th><th>{t("Orders taken")}</th><th>{t("Value")}</th><th>{t("Rounds served")}</th><th>{t("Minutes to serve")}</th><th>{t("Calls answered")}</th><th>{t("Minutes to answer")}</th><th>{t("Bills closed")}</th></tr></thead>
            <tbody>{tillRows.map(({ e, r }) => <tr key={e.id}><th>{e.name} · #{e.empNo}</th><td data-l={t("Orders taken")}>{r.ordersTaken}</td><td data-l={t("Value")} dir="ltr">{money(r.takenFils)}</td><td data-l={t("Rounds served")}>{r.roundsServed}</td><td data-l={t("Minutes to serve")}>{r.avgServeMinutes ?? "—"}</td><td data-l={t("Calls answered")}>{r.callsHandled}</td><td data-l={t("Minutes to answer")}>{r.avgCallMinutes ?? "—"}</td><td data-l={t("Bills closed")}>{r.billsClosed}</td></tr>)}</tbody>
          </table>}
        </section>
      )}
    </>
  );
}
