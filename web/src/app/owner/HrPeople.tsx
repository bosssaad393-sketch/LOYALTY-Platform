"use client";

import { useState } from "react";
import { bhd } from "@/lib/format";
import { CONTRACTS, DEPARTMENTS, ONBOARDING, STATUSES, SUBS, endOfService, expiriesOf, hoursOf, leaveBalance, monthsBetween, summaryOf, type Employee, type HrRecord, type Kind } from "@/lib/hr";
import { tx } from "@/lib/uiArabic";
import { useT, type T } from "@/lib/uiLang";
import { ROLE } from "./Reports";
import { Loading, LoadError, Msg, PageHead, Sheet, useGet } from "./ui";
import type { Call, Note } from "./types";
import "./dash.css";

export const DEPT: Record<string, string> = { kitchen: tx("Kitchen"), waiter: tx("Waiters"), reception: tx("Reception"), cashier: tx("Cashier"), hr: tx("HR"), it: tx("IT"), supplies: tx("Supplies"), drivers: tx("Drivers"), cleaning: tx("Cleaning"), management: tx("Management"), other: tx("Other") };
const CONTRACT: Record<string, string> = { permanent: tx("Permanent"), full_time: tx("Full time"), part_time: tx("Part time"), temporary: tx("Temporary"), trial: tx("Trial period") };
const STATUS: Record<string, string> = { active: tx("Working"), on_leave: tx("On leave"), left: tx("Left") };
export const KIND: Record<Kind, string> = { attendance: tx("Attendance"), leave: tx("Leave"), warning: tx("Warnings"), wage: tx("Wages"), document: tx("Documents"), note: tx("Notes"), review: tx("Performance"), goal: tx("Goals"), training: tx("Training"), onboarding: tx("Onboarding") };
export const SUB: Record<string, string> = { annual: tx("Annual"), sick: tx("Sick"), unpaid: tx("Unpaid"), emergency: tx("Emergency"), maternity: tx("Maternity"), other: tx("Other"), verbal: tx("Verbal"), written: tx("Written"), final: tx("Final"), salary: tx("Salary"), advance: tx("Advance"), bonus: tx("Bonus"), deduction: tx("Deduction"), overtime: tx("Overtime"), present: tx("Present"), absent: tx("Absent"), late: tx("Late"), day_off: tx("Day off"), contract: tx("Contract"), cpr: tx("CPR card"), passport: tx("Passport"), visa: tx("Visa"), certificate: tx("Certificate"), monthly: tx("Monthly"), quarterly: tx("Quarterly"), yearly: tx("Yearly"), probation: tx("End of trial"), open: tx("In progress"), done: tx("Done"), planned: tx("Planned"), completed: tx("Completed"), contract_signed: tx("Contract signed"), id_copies: tx("CPR and passport copies"), health_check: tx("Health check"), uniform: tx("Uniform issued"), till_login: tx("Till PIN created"), training_done: tx("First training done"), bank_details: tx("Bank details") };
export const PAPER: Record<string, string> = { cprExpiry: tx("CPR card"), passportExpiry: tx("Passport"), visaExpiry: tx("Residence visa"), permitExpiry: tx("Work permit (LMRA)"), healthExpiry: tx("Health card"), contractEnd: tx("Contract") };
export const WEEKDAY = [tx("Sunday"), tx("Monday"), tx("Tuesday"), tx("Wednesday"), tx("Thursday"), tx("Friday"), tx("Saturday")];
const GENDER: Record<string, string> = { male: tx("Male"), female: tx("Female") };
export const LEAVE_STATE: Record<string, string> = { pending: tx("Waiting for HR"), approved: tx("Approved"), rejected: tx("Rejected") };
/** "Passport ends in 12 days" / "Passport ended 3 days ago". */
export const expiryText = (x: { doc: string; daysLeft: number }, t: T) => (x.daysLeft < 0 ? t("{doc} ended {n} days ago", { doc: t(PAPER[x.doc]), n: -x.daysLeft }) : t("{doc} ends in {n} days", { doc: t(PAPER[x.doc]), n: x.daysLeft }));
/** What each till login may open. Fixed by the app, shown so HR sees it next to the person. */
const CAN: Record<string, string> = { owner: tx("Everything: owner dashboard, HR, team, till"), manager: tx("Owner dashboard except team and HR, and the till"), staff: tx("The till, kitchen and waiter screens only"), developer: tx("Everything, for support") };

export const money = (fils: number) => `BHD ${bhd(fils / 1000)}`;
export const todayKey = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
/** "2 Jan – 8 Jan 2027": the year once when both days share it. */
export const rangeText = (from: string, to: string, t: T) => `${from.slice(0, 4) === to.slice(0, 4) ? new Date(`${from}T12:00:00Z`).toLocaleDateString(t.locale, { day: "numeric", month: "short", timeZone: "UTC" }) : dateText(from, t)} – ${dateText(to, t)}`;
export const dateText = (day: string, t: T) => new Date(`${day}T12:00:00Z`).toLocaleDateString(t.locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
type View = { employees: Employee[]; logins: { id: string; name: string; role: string; active: boolean }[]; records: HrRecord[] };

/** HR: every employee file. Search by name, CPR or ID number; open one to see the whole record. */
export default function HrPeople({ call }: { call: Call }) {
  const t = useT();
  const res = useGet<View>(call, "/api/owner/hr/people");
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<Employee | "new" | null>(null);
  const [today] = useState(todayKey);
  const v = res.data;
  if (res.error && !v) return <><PageHead eyebrow={t("HR")} title={t("Employees")} /><LoadError text={res.error} onRetry={res.reload} /></>;
  if (!v) return <><PageHead eyebrow={t("HR")} title={t("Employees")} /><Loading /></>;
  const year = `${today.slice(0, 4)}-01-01`;
  const person = v.employees.find((e) => e.id === open);
  if (person) return <Profile key={person.id} call={call} e={person} today={today} onBack={() => { setOpen(null); res.reload(); }} onEdit={() => setForm(person)} form={form && <EmployeeForm call={call} e={form === "new" ? null : form} logins={v.logins} onClose={() => setForm(null)} onSaved={() => { setForm(null); res.reload(); }} />} />;

  const needle = q.trim().toLowerCase();
  const shown = v.employees.filter((e) => (!dept || e.department === dept) && (!needle || e.name.toLowerCase().includes(needle) || (e.cpr ?? "").includes(needle) || String(e.empNo) === needle.replace(/^#/, "")));
  const working = v.employees.filter((e) => e.status !== "left");
  const sums = new Map(v.employees.map((e) => [e.id, summaryOf(e, v.records.filter((r) => r.employeeId === e.id), year, today)]));
  const tiles: [string, string][] = [
    [t("Employees"), String(working.length)],
    [t("On leave"), String(working.filter((e) => e.status === "on_leave").length)],
    [t("Papers ending in 60 days"), String(working.filter((e) => expiriesOf(e, today).length).length)],
    [t("Warnings this year"), String(v.records.filter((r) => r.kind === "warning").length)],
    [t("Wages a month"), money(working.reduce((n, e) => n + (e.wageFils ?? 0), 0))],
  ];
  const depts = DEPARTMENTS.filter((d) => v.employees.some((e) => e.department === d));
  return (
    <>
      <PageHead eyebrow={t("HR")} title={t("Employees")}>{t("One file per employee. Type a CPR number, a name or an ID number to open the full record.")}</PageHead>
      <ul className="rp-tiles">{tiles.map(([k, val]) => <li key={k}><small>{k}</small><b dir="ltr">{val}</b></li>)}</ul>
      <div className="sd-filters rp-filters">
        <input className="ow-in hr-search" type="search" inputMode="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("CPR, name or ID number")} aria-label={t("CPR, name or ID number")} />
        <button type="button" className="ow-btn rp-print" onClick={() => setForm("new")}>{t("Add an employee")}</button>
      </div>
      {depts.length > 1 && (
        <div className="rp-chips rp-kinds">
          <button type="button" className="rp-chip" aria-pressed={!dept} onClick={() => setDept("")}>{t("All")}</button>
          {depts.map((d) => <button key={d} type="button" className="rp-chip" aria-pressed={dept === d} onClick={() => setDept(d)}>{t(DEPT[d])}</button>)}
        </div>
      )}
      {v.employees.length === 0 && <p className="ow-empty">{t("No employee files yet. Add the first one.")}</p>}
      {v.employees.length > 0 && shown.length === 0 && <p className="ow-empty">{t("No employee matches.")}</p>}
      <ul className="oo-live rp-groups">
        {shown.map((e) => { const s = sums.get(e.id)!; return (
          <li key={e.id} className={`oo-card rp-card${e.status === "active" ? "" : " oo-calm"}${e.status === "left" ? " rp-off" : ""}`}>
            <button type="button" className="hr-open" onClick={() => setOpen(e.id)}>
              <div className="oo-card-head"><span className="oo-table">{e.name}</span><span className="oo-state" dir="ltr">#{e.empNo}</span></div>
              <p className="rp-who">{[t(DEPT[e.department] ?? e.department), e.position, t(STATUS[e.status] ?? e.status)].filter(Boolean).join(" · ")}</p>
              <dl className="rp-sum">
                <div><dt>{t("Days present")}</dt><dd>{s.daysPresent}</dd></div>
                <div><dt>{t("Leave days")}</dt><dd>{s.leaveDays}</dd></div>
                <div><dt>{t("Warnings")}</dt><dd>{s.warnings}</dd></div>
                <div><dt>{t("Contract ends")}</dt><dd>{e.contractEnd ? dateText(e.contractEnd, t) : "—"}</dd></div>
              </dl>
              {expiriesOf(e, today).slice(0, 2).map((x) => <p key={x.doc} className="hr-flag">{expiryText(x, t)}</p>)}
            </button>
          </li>
        ); })}
      </ul>
      {form && <EmployeeForm call={call} e={form === "new" ? null : form} logins={v.logins} onClose={() => setForm(null)} onSaved={() => { setForm(null); res.reload(); }} />}
    </>
  );
}

function Profile({ call, e, today, onBack, onEdit, form }: { call: Call; e: Employee; today: string; onBack: () => void; onEdit: () => void; form: React.ReactNode }) {
  const t = useT();
  const res = useGet<{ records: HrRecord[] }>(call, `/api/owner/hr/records?employee=${e.id}`);
  const [kind, setKind] = useState<Kind>("attendance");
  const [adding, setAdding] = useState(false);
  const records = res.data?.records ?? [];
  const s = summaryOf(e, records, `${today.slice(0, 4)}-01-01`, today);
  const month = summaryOf(e, records, `${today.slice(0, 8)}01`, today);
  const span = (m: number) => [Math.floor(m / 12) ? t("{n} years", { n: Math.floor(m / 12) }) : "", m % 12 || !m ? t("{n} months", { n: m % 12 }) : ""].filter(Boolean).join(" ");
  const here = e.hiredOn ? monthsBetween(e.hiredOn, e.leftOn ?? today) : null;
  const basic: [string, string | null][] = [[t("Employee ID"), `#${e.empNo}`], [t("Full name"), e.name], [t("Nickname"), e.nickname], [t("CPR"), e.cpr], [t("Nationality"), e.nationality], [t("Phone"), e.phone], [t("Email"), e.email]];
  const work: [string, string | null][] = [
    [t("Department"), t(DEPT[e.department] ?? e.department)], [t("Position"), e.position], [t("Location"), e.location], [t("In charge"), e.inCharge],
    [t("Employment type"), e.contractType && t(CONTRACT[e.contractType] ?? e.contractType)], [t("Status"), t(STATUS[e.status] ?? e.status)],
    [t("Source of hiring"), e.hireSource], [t("Interviewed by"), e.interviewedBy], [t("Date of joining"), e.hiredOn && dateText(e.hiredOn, t)],
    [t("Experience here"), here === null ? null : span(here)], [t("Total experience"), here === null || e.priorMonths == null ? null : span(here + e.priorMonths)],
    [t("Contract ends"), e.contractEnd && dateText(e.contractEnd, t)], [t("Monthly wage"), e.wageFils == null ? null : money(e.wageFils)], [t("Left on"), e.leftOn && dateText(e.leftOn, t)],
  ];
  const papers: [string, string | null][] = [[t("Gender"), e.gender && t(GENDER[e.gender])], [t("Date of birth"), e.birthDate && dateText(e.birthDate, t)], [t("CPR card ends"), e.cprExpiry && dateText(e.cprExpiry, t)], [t("Passport number"), e.passportNo], [t("Passport ends"), e.passportExpiry && dateText(e.passportExpiry, t)], [t("Residence visa ends"), e.visaExpiry && dateText(e.visaExpiry, t)], [t("Work permit (LMRA) ends"), e.permitExpiry && dateText(e.permitExpiry, t)], [t("Health card ends"), e.healthExpiry && dateText(e.healthExpiry, t)], [t("IBAN"), e.iban], [t("Emergency contact"), [e.emergencyName, e.emergencyPhone].filter(Boolean).join(" · ") || null]];
  const plan: [string, string | null][] = [[t("Planned shift"), e.shiftStart && e.shiftEnd ? `${e.shiftStart}–${e.shiftEnd}` : null], [t("Weekly day off"), e.dayOff == null ? null : t(WEEKDAY[e.dayOff])], [t("Monthly allowances"), e.allowanceFils == null ? null : money(e.allowanceFils)], [t("Annual leave a year"), t("{n} days", { n: e.leaveDays })]];
  const bal = leaveBalance(e, records, today);
  const eos = endOfService(e, records, today);
  const list = records.filter((r) => r.kind === kind);
  return (
    <>
      <PageHead eyebrow={`${t("Employee file")} #${e.empNo}`} title={e.name}>{[t(DEPT[e.department] ?? e.department), e.position].filter(Boolean).join(" · ")}</PageHead>
      <div className="sd-filters rp-filters">
        <button type="button" className="ow-btn ow-ghost" onClick={onBack}>{t("All employees")}</button>
        <button type="button" className="ow-btn ow-ghost" onClick={() => window.print()}>{t("Print")}</button>
        <button type="button" className="ow-btn rp-print" onClick={onEdit}>{t("Change details")}</button>
      </div>
      {expiriesOf(e, today).map((x) => <p key={x.doc} className="hr-flag">{expiryText(x, t)}</p>)}
      <ul className="rp-tiles">
        {([[t("Days present this month"), String(month.daysPresent)], [t("Hours this month"), String(month.hours)], [t("Absent this year"), String(s.daysAbsent)], [t("Late this year"), String(s.daysLate)], [t("Leave days this year"), String(s.leaveDays)], [t("Warnings this year"), String(s.warnings)], [t("Paid this year"), money(s.paidFils)], [t("Documents"), String(s.documents)], [t("Review score"), s.avgScore == null ? "—" : `${s.avgScore} / 5`], [t("Onboarding"), `${s.onboarded} / ${ONBOARDING.length}`], [t("Annual leave left"), res.data ? String(bal.left) : "—"]] as [string, string][]).map(([k, val]) => <li key={k}><small>{k}</small><b dir="ltr">{val}</b></li>)}
      </ul>
      <section className="oo-card rp-card oo-calm rp-wide">
        <div className="rp-sec"><h4>{t("Basic information")}</h4><dl className="rp-sum">{basic.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val ?? "—"}</dd></div>)}</dl></div>
        <div className="rp-sec"><h4>{t("Work information")}</h4><dl className="rp-sum">{work.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val ?? "—"}</dd></div>)}</dl></div>
        <div className="rp-sec"><h4>{t("Papers, bank and emergency contact")}</h4><dl className="rp-sum">{papers.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val ?? "—"}</dd></div>)}</dl></div>
        <div className="rp-sec"><h4>{t("Shift, allowances and leave")}</h4><dl className="rp-sum">{plan.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val ?? "—"}</dd></div>)}<div><dt>{t("Leave earned")}</dt><dd>{bal.earned}</dd></div><div><dt>{t("Annual leave taken")}</dt><dd>{bal.taken}</dd></div></dl></div>
        {eos && res.data && <div className="rp-sec"><h4>{t("If they left today (estimate)")}</h4><dl className="rp-sum"><div><dt>{t("Service")}</dt><dd>{span(eos.months)}</dd></div><div><dt>{t("Leaving indemnity")}</dt><dd>{money(eos.indemnityFils)}</dd></div><div><dt>{t("Pay for {n} leave days left", { n: eos.leaveLeft })}</dt><dd>{money(eos.leaveFils)}</dd></div><div><dt>{t("Total")}</dt><dd>{money(eos.totalFils)}</dd></div></dl><p className="rp-who">{t("A guide only: half a month's wage a year for the first three years, a full month a year after that, plus unused annual leave. Your accountant confirms the final figure and what was already paid to the SIO.")}</p></div>}
        <div className="rp-sec"><h4>{t("Till login and permissions")}</h4>
          {e.login ? <dl className="rp-sum"><div><dt>{t("Login")}</dt><dd>{e.login.name}{e.login.active ? "" : ` · ${t("deactivated")}`}</dd></div><div><dt>{t("Role")}</dt><dd>{t(ROLE[e.login.role] ?? e.login.role)}</dd></div><div><dt>{t("Can open")}</dt><dd>{t(CAN[e.login.role] ?? "")}</dd></div></dl> : <p className="rp-who">{t("No till login linked. This person cannot sign in to the till.")}</p>}
        </div>
        {e.notes && <div className="rp-sec"><h4>{t("Notes")}</h4><p className="hr-notes">{e.notes}</p></div>}
      </section>

      <div className="rp-chips rp-kinds" role="tablist">
        {(Object.keys(KIND) as Kind[]).map((k) => <button key={k} type="button" role="tab" className="rp-chip" aria-selected={kind === k} aria-pressed={kind === k} onClick={() => { setKind(k); setAdding(false); }}>{t(KIND[k])} · {records.filter((r) => r.kind === k).length}</button>)}
      </div>
      <section className="oo-card rp-card oo-calm rp-wide">
        <div className="oo-card-head"><span className="oo-table">{t(KIND[kind])}</span><button type="button" className="ow-btn ow-ghost" onClick={() => setAdding((a) => !a)}>{adding ? t("Cancel") : t("Add")}</button></div>
        {adding && <RecordForm call={call} employeeId={e.id} kind={kind} today={today} onSaved={() => { setAdding(false); res.reload(); }} />}
        {res.error && <LoadError text={res.error} onRetry={res.reload} />}
        {!res.data && !res.error && <Loading />}
        {res.data && list.length === 0 && !adding && <p className="ow-empty">{t("Nothing recorded yet.")}</p>}
        <RecordList call={call} records={list} onChanged={res.reload} />
      </section>
      {form}
    </>
  );
}

/** Rows of one kind. `names` adds the employee column for the team-wide screens. */
export function RecordList({ call, records, names, onChanged }: { call: Call; records: HrRecord[]; names?: Map<string, string>; onChanged?: () => void }) {
  const t = useT();
  const [note, setNote] = useState<Note | null>(null);
  if (!records.length) return null;
  async function show(id: string) {
    const r = await call<{ url: string }>(`/api/owner/hr/file?id=${id}`);
    if (r.ok) window.open(r.data.url, "_blank", "noopener"); else setNote({ kind: "bad", text: t(r.error) });
  }
  async function answer(id: string, status: "approved" | "rejected") {
    const r = await call("/api/owner/hr/records", "PATCH", { id, status });
    if (r.ok) { setNote(null); onChanged?.(); } else setNote({ kind: "bad", text: t(r.error) });
  }
  return (
    <>
      <Msg note={note} />
      <table className="rp-table hr-recs">
        <tbody>
          {records.map((r) => (
            <tr key={r.id}>
              <th>{names ? <>{names.get(r.employeeId) ?? "?"}<br /></> : null}<span className={names ? "rp-who" : undefined}>{r.dayTo && r.dayTo !== r.day ? rangeText(r.day, r.dayTo, t) : dateText(r.day, t)}</span></th>
              <td>{r.sub ? t(SUB[r.sub] ?? r.sub) : ""}{r.status !== "approved" ? ` · ${t(LEAVE_STATE[r.status] ?? r.status)}` : ""}</td>
              <td dir="ltr">{r.kind === "attendance" ? (r.timeIn ? `${r.timeIn} – ${r.timeOut ?? "…"}${hoursOf(r) ? ` · ${hoursOf(r)} h` : ""}` : "") : r.amountFils != null ? money(r.amountFils) : r.score != null ? `${r.score} / 5` : ""}</td>
              <td>{[[r.title, r.detail].filter(Boolean).join(": "), r.source === "fingerprint" ? t("Fingerprint") : ""].filter(Boolean).join(" · ")}</td>
              <td>{r.hasFile && <button type="button" className="ow-btn ow-ghost" onClick={() => show(r.id)}>{t("Open")}</button>}{r.status === "pending" && <span className="hr-answer"><button type="button" className="ow-btn" onClick={() => answer(r.id, "approved")}>{t("Approve")}</button><button type="button" className="ow-btn ow-ghost" onClick={() => answer(r.id, "rejected")}>{t("Reject")}</button></span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const fileUrl = (f: File) => new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => bad(r.error); r.readAsDataURL(f); });
const fils = (v: FormDataEntryValue | null) => (v && String(v).trim() ? Math.round(Number(v) * 1000) : null);
const val = (v: FormDataEntryValue | null) => (v && String(v).trim() ? String(v).trim() : null);

function F({ label, children }: { label: string; children: React.ReactNode }) { return <label className="ow-field"><span className="ow-lbl">{label}</span>{children}</label>; }
function In({ name, label, type = "text", value, ...rest }: { name: string; label: string; type?: string; value?: string | null } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value">) { return <label className="ow-field"><span className="ow-lbl">{label}</span><input className="ow-in" name={name} type={type} defaultValue={value ?? ""} autoComplete="off" {...rest} /></label>; }
function Sel({ name, label, value, options, blank }: { name: string; label: string; value?: string | null; options: [string, string][]; blank?: string }) { return <label className="ow-field"><span className="ow-lbl">{label}</span><select className="ow-in ow-select" name={name} defaultValue={value ?? ""}>{blank !== undefined && <option value="">{blank}</option>}{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>; }

export function RecordForm({ call, employeeId, employees, kind, today, onSaved }: { call: Call; employeeId?: string; employees?: Employee[]; kind: Kind; today: string; onSaved: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  async function submit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const file = f.get("file");
    if (kind === "document" && !(file instanceof File && file.size)) return setNote({ kind: "bad", text: t("Please attach a PDF, JPEG or PNG up to 3 MB.") });
    if (file instanceof File && file.size > 3 * 1024 * 1024) return setNote({ kind: "bad", text: t("Please attach a PDF, JPEG or PNG up to 3 MB.") });
    setBusy(true);
    const r = await call("/api/owner/hr/records", "POST", { employeeId: employeeId ?? String(f.get("employee")), kind, sub: val(f.get("sub")), day: String(f.get("day")), dayTo: val(f.get("dayTo")), timeIn: val(f.get("timeIn")), timeOut: val(f.get("timeOut")), amountFils: fils(f.get("amount")), score: f.get("score") ? Number(f.get("score")) : null, title: val(f.get("title")), detail: val(f.get("detail")), file: file instanceof File && file.size ? await fileUrl(file) : undefined });
    setBusy(false);
    if (r.ok) onSaved(); else setNote({ kind: "bad", text: t(r.error) });
  }
  return (
    <form className="hr-form" onSubmit={submit}>
      {employees && <F label={t("Employee")}><select className="ow-in ow-select" name="employee" required>{employees.filter((e) => e.status !== "left").map((e) => <option key={e.id} value={e.id}>{e.name} · #{e.empNo}</option>)}</select></F>}
      {SUBS[kind].length > 0 && <F label={t("Type")}><select className="ow-in ow-select" name="sub">{SUBS[kind].map((s) => <option key={s} value={s}>{t(SUB[s] ?? s)}</option>)}</select></F>}
      <F label={kind === "leave" ? t("From") : t("Date")}><input className="ow-in" type="date" name="day" defaultValue={today} required /></F>
      {kind === "leave" && <F label={t("To")}><input className="ow-in" type="date" name="dayTo" defaultValue={today} /></F>}
      {kind === "attendance" && <><F label={t("Clock in")}><input className="ow-in" type="time" name="timeIn" /></F><F label={t("Clock out")}><input className="ow-in" type="time" name="timeOut" /></F></>}
      {kind === "wage" && <F label={t("Amount (BHD)")}><input className="ow-in" type="number" name="amount" min="0" step="0.001" inputMode="decimal" required dir="ltr" /></F>}
      {kind === "review" && <F label={t("Score (1 to 5)")}><select className="ow-in ow-select" name="score" defaultValue="3" required>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} / 5</option>)}</select></F>}
      {(kind === "warning" || kind === "document" || kind === "note" || kind === "goal" || kind === "training" || kind === "review") && <F label={kind === "warning" ? t("Reason") : kind === "goal" ? t("Goal") : kind === "training" ? t("Course") : kind === "review" ? t("Reviewed by") : t("Title")}><input className="ow-in" name="title" maxLength={120} required={kind !== "document" && kind !== "review"} /></F>}
      {kind === "document" && <F label={t("File (PDF, JPEG or PNG, up to 3 MB)")}><input className="ow-in" type="file" name="file" accept="application/pdf,image/jpeg,image/png" required /></F>}
      <F label={t("Note")}><input className="ow-in" name="detail" maxLength={2000} /></F>
      <div className="ow-actions"><button className="ow-btn" type="submit" disabled={busy}>{busy ? t("Saving…") : t("Save")}</button></div>
      <Msg note={note} />
    </form>
  );
}

function EmployeeForm({ call, e, logins, onClose, onSaved }: { call: Call; e: Employee | null; logins: View["logins"]; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  async function submit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    setBusy(true);
    const r = await call("/api/owner/hr/people", "POST", { id: e?.id, staffId: val(f.get("staffId")), name: String(f.get("name")), cpr: val(f.get("cpr")), nationality: val(f.get("nationality")), phone: val(f.get("phone")), nickname: val(f.get("nickname")), email: val(f.get("email")), location: val(f.get("location")), priorMonths: f.get("priorYears") && String(f.get("priorYears")).trim() ? Math.round(Number(f.get("priorYears")) * 12) : null, department: String(f.get("department")), position: val(f.get("position")), inCharge: val(f.get("inCharge")), hireSource: val(f.get("hireSource")), interviewedBy: val(f.get("interviewedBy")), hiredOn: val(f.get("hiredOn")), contractType: val(f.get("contractType")), contractEnd: val(f.get("contractEnd")), wageFils: fils(f.get("wage")), status: String(f.get("status")), leftOn: val(f.get("leftOn")), gender: val(f.get("gender")), birthDate: val(f.get("birthDate")), passportNo: val(f.get("passportNo")), passportExpiry: val(f.get("passportExpiry")), cprExpiry: val(f.get("cprExpiry")), visaExpiry: val(f.get("visaExpiry")), permitExpiry: val(f.get("permitExpiry")), healthExpiry: val(f.get("healthExpiry")), iban: val(f.get("iban")), emergencyName: val(f.get("emergencyName")), emergencyPhone: val(f.get("emergencyPhone")), allowanceFils: fils(f.get("allowance")), shiftStart: val(f.get("shiftStart")), shiftEnd: val(f.get("shiftEnd")), dayOff: val(f.get("dayOff")) === null ? null : Number(f.get("dayOff")), leaveDays: val(f.get("leaveDays")) === null ? 30 : Number(f.get("leaveDays")), notes: val(f.get("notes")) });
    setBusy(false);
    if (r.ok) onSaved(); else setNote({ kind: "bad", text: t(r.error) });
  }
  return (
    <Sheet eyebrow={t("HR")} title={e ? t("Change details") : t("Add an employee")} onClose={onClose}>
      <form className="hr-form" onSubmit={submit}>
        <In name="name" label={t("Full name")} value={e?.name} required maxLength={80} />
        <In name="nickname" label={t("Nickname")} value={e?.nickname} maxLength={40} />
        <In name="cpr" label={t("CPR number (9 digits)")} value={e?.cpr} inputMode="numeric" pattern="[0-9]{9}" maxLength={9} dir="ltr" />
        <In name="cprExpiry" label={t("CPR card ends")} value={e?.cprExpiry} type="date" />
        <In name="nationality" label={t("Nationality")} value={e?.nationality} maxLength={40} />
        <Sel name="gender" label={t("Gender")} value={e?.gender} blank="—" options={[["male", t("Male")], ["female", t("Female")]]} />
        <In name="birthDate" label={t("Date of birth")} value={e?.birthDate} type="date" />
        <In name="passportNo" label={t("Passport number")} value={e?.passportNo} maxLength={20} dir="ltr" />
        <In name="passportExpiry" label={t("Passport ends")} value={e?.passportExpiry} type="date" />
        <In name="visaExpiry" label={t("Residence visa ends")} value={e?.visaExpiry} type="date" />
        <In name="permitExpiry" label={t("Work permit (LMRA) ends")} value={e?.permitExpiry} type="date" />
        <In name="healthExpiry" label={t("Health card ends")} value={e?.healthExpiry} type="date" />
        <In name="phone" label={t("Phone")} value={e?.phone} type="tel" maxLength={20} dir="ltr" />
        <In name="email" label={t("Email")} value={e?.email} type="email" maxLength={120} dir="ltr" />
        <Sel name="department" label={t("Department")} value={e?.department ?? "other"} options={DEPARTMENTS.map((d) => [d, t(DEPT[d])])} />
        <In name="position" label={t("Position")} value={e?.position} maxLength={60} />
        <In name="location" label={t("Location")} value={e?.location} maxLength={60} />
        <In name="inCharge" label={t("In charge (reports to)")} value={e?.inCharge} maxLength={80} />
        <In name="hiredOn" label={t("Date of joining")} value={e?.hiredOn} type="date" />
        <In name="priorYears" label={t("Experience before joining (years)")} value={e?.priorMonths == null ? "" : String(Math.round((e.priorMonths / 12) * 10) / 10)} type="number" min="0" max="60" step="0.5" inputMode="decimal" dir="ltr" />
        <In name="hireSource" label={t("Source of hiring")} value={e?.hireSource} maxLength={80} placeholder={t("Agency, referral, walk-in…")} />
        <In name="interviewedBy" label={t("Interviewed by")} value={e?.interviewedBy} maxLength={80} />
        <Sel name="contractType" label={t("Employment type")} value={e?.contractType} blank="—" options={CONTRACTS.map((c) => [c, t(CONTRACT[c])])} />
        <In name="contractEnd" label={t("Contract ends")} value={e?.contractEnd} type="date" />
        <In name="wage" label={t("Monthly wage (BHD)")} value={e?.wageFils == null ? "" : String(e.wageFils / 1000)} type="number" min="0" step="0.001" inputMode="decimal" dir="ltr" />
        <In name="allowance" label={t("Monthly allowances (BHD)")} value={e?.allowanceFils == null ? "" : String(e.allowanceFils / 1000)} type="number" min="0" step="0.001" inputMode="decimal" dir="ltr" />
        <In name="iban" label={t("IBAN")} value={e?.iban} maxLength={34} dir="ltr" />
        <In name="shiftStart" label={t("Shift starts")} value={e?.shiftStart} type="time" />
        <In name="shiftEnd" label={t("Shift ends")} value={e?.shiftEnd} type="time" />
        <Sel name="dayOff" label={t("Weekly day off")} value={e?.dayOff == null ? "" : String(e.dayOff)} blank="—" options={WEEKDAY.map((d, i) => [String(i), t(d)])} />
        <In name="leaveDays" label={t("Annual leave a year (days)")} value={String(e?.leaveDays ?? 30)} type="number" min="0" max="90" step="1" inputMode="numeric" dir="ltr" />
        <In name="emergencyName" label={t("Emergency contact")} value={e?.emergencyName} maxLength={80} />
        <In name="emergencyPhone" label={t("Emergency phone")} value={e?.emergencyPhone} type="tel" maxLength={20} dir="ltr" />
        <Sel name="status" label={t("Status")} value={e?.status ?? "active"} options={STATUSES.map((s) => [s, t(STATUS[s])])} />
        <In name="leftOn" label={t("Left on")} value={e?.leftOn} type="date" />
        <Sel name="staffId" label={t("Till login")} value={e?.staffId} blank={t("No till login")} options={logins.map((l) => [l.id, `${l.name} · ${t(ROLE[l.role] ?? l.role)}`])} />
        <label className="ow-field hr-full"><span className="ow-lbl">{t("Notes")}</span><textarea className="ow-in hr-area" name="notes" defaultValue={e?.notes ?? ""} maxLength={2000} rows={3} /></label>
        <p className="rp-who hr-full">{t("Attach the contract and ID copies from the Documents tab of the employee's file.")}</p>
        <div className="ow-actions hr-full"><button className="ow-btn" type="submit" disabled={busy}>{busy ? t("Saving…") : t("Save")}</button></div>
        <Msg note={note} />
      </form>
    </Sheet>
  );
}
