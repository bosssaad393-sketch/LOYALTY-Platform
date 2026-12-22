"use client";

import { useEffect, useState } from "react";
import { GRACE, expiriesOf, hoursOf, lateMinutes, type Employee, type HrRecord } from "@/lib/hr";
import { useT } from "@/lib/uiLang";
import { DEPT, RecordList, expiryText, todayKey } from "./HrPeople";
import { Loading, LoadError, Msg, PageHead, useGet } from "./ui";
import type { Call, Note } from "./types";
import "./dash.css";

type State = "leave" | "in" | "out" | "none";
const clockNow = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(11, 16);

/** HR Today: who is in, who has not checked in yet and who is on leave, with one button to stamp each person in or out. */
export default function HrToday({ call }: { call: Call }) {
  const t = useT();
  const res = useGet<{ employees: Employee[]; records: HrRecord[] }>(call, "/api/owner/hr/people");
  const [today] = useState(todayKey);
  const [now, setNow] = useState(clockNow);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  useEffect(() => { const id = setInterval(() => setNow(clockNow()), 30_000); return () => clearInterval(id); }, []);
  const v = res.data;
  if (res.error && !v) return <><PageHead eyebrow={t("HR")} title={t("Today")} /><LoadError text={res.error} onRetry={res.reload} /></>;
  if (!v) return <><PageHead eyebrow={t("HR")} title={t("Today")} /><Loading /></>;

  const rows = v.employees.filter((e) => e.status !== "left").map((e) => {
    const mine = v.records.filter((r) => r.employeeId === e.id);
    const att = mine.filter((r) => r.kind === "attendance" && r.day === today && r.timeIn);
    const open = att.find((r) => !r.timeOut);
    const onLeave = e.status === "on_leave" || mine.some((r) => r.kind === "leave" && r.day <= today && (r.dayTo ?? r.day) >= today);
    const state: State = open ? "in" : att.length ? "out" : onLeave ? "leave" : "none";
    const hours = Math.round(att.reduce((n, r) => n + hoursOf(r.timeOut ? r : { timeIn: r.timeIn, timeOut: now }), 0) * 100) / 100;
    const late = att.length ? lateMinutes(e, att.map((r) => r.timeIn!).sort()[0]) : 0;
    return { e, state, late: late > GRACE ? late : 0, first: open?.timeIn ?? null, last: att.map((r) => r.timeOut).filter(Boolean).sort().pop() ?? null, hours };
  }).sort((a, b) => "in none out leave".indexOf(a.state) - "in none out leave".indexOf(b.state) || a.e.empNo - b.e.empNo);
  const count = (s: State) => rows.filter((r) => r.state === s).length;
  const pending = v.records.filter((r) => r.kind === "leave" && r.status === "pending");
  const names = new Map(v.employees.map((e) => [e.id, `${e.name} · #${e.empNo}`]));
  const papers = v.employees.flatMap((e) => expiriesOf(e, today).map((x) => ({ e, x }))).sort((a, b) => a.x.daysLeft - b.x.daysLeft);

  async function press(id: string) {
    setBusy(id);
    const r = await call("/api/owner/hr/check", "POST", { employeeId: id });
    setBusy(null);
    if (r.ok) { setNote(null); setNow(clockNow()); res.reload(); } else setNote({ kind: "bad", text: t(r.error) });
  }
  const h = (n: number) => `${Math.floor(n)}:${String(Math.round((n % 1) * 60)).padStart(2, "0")}`;
  return (
    <>
      <PageHead eyebrow={t("HR")} title={t("Today")}>{t("Who is in, who has not checked in yet and who is on leave. Press once to check a person in, again to check them out.")}</PageHead>
      <ul className="rp-tiles">
        {([[t("Checked in"), count("in")], [t("Yet to check in"), count("none")], [t("Checked out"), count("out")], [t("On leave"), count("leave")], [t("Late today"), rows.filter((r) => r.late).length], [t("Leave requests waiting"), pending.length]] as [string, number][]).map(([k, n]) => <li key={k}><small>{k}</small><b>{n}</b></li>)}
      </ul>
      <Msg note={note} />
      {pending.length > 0 && <section className="oo-card rp-card rp-wide"><div className="oo-card-head"><span className="oo-table">{t("Leave requests waiting")}</span><span className="oo-state">{pending.length}</span></div><RecordList call={call} records={pending} names={names} onChanged={res.reload} /></section>}
      {papers.length > 0 && <section className="oo-card rp-card oo-calm rp-wide"><div className="oo-card-head"><span className="oo-table">{t("Papers to renew")}</span><span className="oo-state">{papers.length}</span></div><table className="rp-table"><tbody>{papers.map(({ e, x }) => <tr key={e.id + x.doc}><th>{e.name} · #{e.empNo}</th><td className={x.daysLeft < 0 ? "hr-none" : undefined}>{expiryText(x, t)}</td><td dir="ltr">{x.day}</td></tr>)}</tbody></table></section>}
      {rows.length === 0 && <p className="ow-empty">{t("No employee files yet. Add the first one.")}</p>}
      <ul className="oo-live rp-groups hr-today">
        {rows.map(({ e, state, late, first, last, hours }) => (
          <li key={e.id} className={`oo-card rp-card${state === "in" ? "" : " oo-calm"}`}>
            <div className="oo-card-head"><span className="oo-table">{e.name}</span><span className="oo-state" dir="ltr">#{e.empNo}</span></div>
            <p className="rp-who">{[t(DEPT[e.department] ?? e.department), e.position, e.inCharge && t("Reports to {a}", { a: e.inCharge })].filter(Boolean).join(" · ")}</p>
            <p className={`hr-state hr-${state}`}>{state === "in" ? `${t("Checked in at {t}", { t: first! })}${late ? ` · ${(late >= 60 ? t("{h} h {n} min late", { h: Math.floor(late / 60), n: late % 60 }) : t("{n} min late", { n: late }))}` : ""}` : state === "out" ? t("Checked out at {t}", { t: last! }) : state === "leave" ? t("On leave") : t("Yet to check in")}</p>
            <div className="hr-clock"><b dir="ltr">{h(hours)}</b><small>{t("hours today")}</small></div>
            {state !== "leave" && <button type="button" className={`ow-btn${state === "in" ? " ow-ghost" : ""}`} disabled={busy === e.id} onClick={() => press(e.id)}>{state === "in" ? t("Check out") : t("Check in")}</button>}
          </li>
        ))}
      </ul>
    </>
  );
}
