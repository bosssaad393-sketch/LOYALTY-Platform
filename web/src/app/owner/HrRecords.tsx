"use client";

import { useState } from "react";
import type { Employee, HrRecord, Kind } from "@/lib/hr";
import { hoursOf } from "@/lib/hr";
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
  const [to, setTo] = useState(today);
  const [adding, setAdding] = useState(false);
  const people = useGet<{ employees: Employee[] }>(call, "/api/owner/hr/people");
  const res = useGet<{ records: HrRecord[] }>(call, `/api/owner/hr/records?kind=${kind}&from=${from}&to=${to}`);
  const records = res.data?.records ?? [];
  const employees = people.data?.employees ?? [];
  const names = new Map(employees.map((e) => [e.id, `${e.name} · #${e.empNo}`]));
  const total = records.reduce((n, r) => n + (r.sub === "deduction" ? -1 : 1) * (r.amountFils ?? 0), 0);
  const hours = Math.round(records.reduce((n, r) => n + hoursOf(r), 0) * 100) / 100;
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
          {adding && <RecordForm call={call} employees={employees} kind={kind} today={today} onSaved={() => { setAdding(false); res.reload(); }} />}
          {records.length === 0 && !adding && <p className="ow-empty">{employees.length ? t("Nothing recorded in these days.") : t("No employee files yet. Add the first one.")}</p>}
          <RecordList call={call} records={records} names={names} />
        </section>
      )}
    </>
  );
}
