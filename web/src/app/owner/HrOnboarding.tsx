"use client";

import { useState } from "react";
import { ONBOARDING, type Employee, type HrRecord } from "@/lib/hr";
import { useT } from "@/lib/uiLang";
import { DEPT, SUB, dateText, todayKey } from "./HrPeople";
import { Loading, LoadError, Msg, PageHead, useGet } from "./ui";
import type { Call, Note } from "./types";
import "./dash.css";

/** HR onboarding: each employee's starter checklist. A tick saves the step with today's date in their file. */
export default function HrOnboarding({ call }: { call: Call }) {
  const t = useT();
  const people = useGet<{ employees: Employee[] }>(call, "/api/owner/hr/people");
  const res = useGet<{ records: HrRecord[] }>(call, "/api/owner/hr/records?kind=onboarding");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [all, setAll] = useState(false);
  const error = people.error ?? res.error;
  if (error && !(people.data && res.data)) return <><PageHead eyebrow={t("HR")} title={t("Onboarding")} /><LoadError text={error} onRetry={() => { people.reload(); res.reload(); }} /></>;
  if (!people.data || !res.data) return <><PageHead eyebrow={t("HR")} title={t("Onboarding")} /><Loading /></>;
  const done = (id: string) => new Map(res.data!.records.filter((r) => r.employeeId === id).map((r) => [r.sub, r.day]));
  const rows = people.data.employees.filter((e) => e.status !== "left").map((e) => ({ e, steps: done(e.id) })).filter((r) => all || r.steps.size < ONBOARDING.length);
  async function tick(employeeId: string, step: string) {
    setBusy(employeeId + step);
    const r = await call("/api/owner/hr/records", "POST", { employeeId, kind: "onboarding", sub: step, day: todayKey() });
    setBusy(null);
    if (r.ok) { setNote(null); res.reload(); } else setNote({ kind: "bad", text: t(r.error) });
  }
  return (
    <>
      <PageHead eyebrow={t("HR")} title={t("Onboarding")}>{t("What each new starter still needs. Tick a step when it is done; it is saved in their file with today's date.")}</PageHead>
      <div className="sd-filters rp-filters"><label className="rp-check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> {t("Show finished too")}</label></div>
      <Msg note={note} />
      {rows.length === 0 && <p className="ow-empty">{people.data.employees.length ? t("Everyone is fully set up.") : t("No employee files yet. Add the first one.")}</p>}
      <ul className="oo-live rp-groups">
        {rows.map(({ e, steps }) => (
          <li key={e.id} className={`oo-card rp-card${steps.size < ONBOARDING.length ? "" : " oo-calm"}`}>
            <div className="oo-card-head"><span className="oo-table">{e.name}</span><span className="oo-state" dir="ltr">{steps.size} / {ONBOARDING.length}</span></div>
            <p className="rp-who">{[t(DEPT[e.department] ?? e.department), e.position, e.hiredOn && dateText(e.hiredOn, t)].filter(Boolean).join(" · ")}</p>
            <ul className="hr-steps">
              {ONBOARDING.map((s) => (
                <li key={s} className={steps.has(s) ? "hr-done" : undefined}>
                  <span>{t(SUB[s])}</span>
                  {steps.has(s) ? <small>{dateText(steps.get(s)!, t)}</small> : <button type="button" className="ow-btn ow-ghost" disabled={busy === e.id + s} onClick={() => tick(e.id, s)}>{t("Done")}</button>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  );
}
