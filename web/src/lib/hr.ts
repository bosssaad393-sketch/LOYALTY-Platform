import { z } from "zod";

// HR files (Saad, 22 Dec 2026): one file per employee and dated records under it. Pure: shapes, checks and sums.

export const DEPARTMENTS = ["kitchen", "waiter", "reception", "cashier", "hr", "it", "supplies", "drivers", "cleaning", "management", "other"] as const;
export const CONTRACTS = ["permanent", "full_time", "part_time", "temporary", "trial"] as const;
export const STATUSES = ["active", "on_leave", "left"] as const;
export const KINDS = ["leave", "warning", "wage", "attendance", "document", "note", "review", "goal", "training", "onboarding"] as const;
/** What a new starter needs before they are fully set up. Each is ticked once, with the day it was done. */
export const ONBOARDING = ["contract_signed", "id_copies", "health_check", "uniform", "till_login", "training_done", "bank_details"] as const;
export type Kind = (typeof KINDS)[number];
export const SUBS: Record<Kind, readonly string[]> = {
  leave: ["annual", "sick", "unpaid", "emergency", "maternity", "other"],
  warning: ["verbal", "written", "final"],
  wage: ["salary", "advance", "bonus", "deduction", "overtime"],
  attendance: ["present", "absent", "late", "day_off"],
  document: ["contract", "cpr", "passport", "visa", "certificate", "other"],
  note: [],
  review: ["monthly", "quarterly", "yearly", "probation"],
  goal: ["open", "done"],
  training: ["planned", "completed"],
  onboarding: ONBOARDING,
};

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number) => z.string().trim().max(max).transform((s) => s || null).nullable().optional();
const clock = z.string().regex(/^[0-2]\d:[0-5]\d$/).nullable().optional();

export const EmployeeInput = z.object({
  id: z.uuid().optional(),
  staffId: z.uuid().nullable().optional(),
  name: z.string().trim().min(1).max(80),
  cpr: z.string().trim().regex(/^\d{9}$/).nullable().optional(),
  nationality: text(40), phone: text(20), nickname: text(40), location: text(60),
  email: z.string().trim().max(120).regex(/^$|^[^@\s]+@[^@\s]+\.[^@\s]+$/).transform((s) => s || null).nullable().optional(),
  /** Experience before joining, in months. */
  priorMonths: z.number().int().min(0).max(720).nullable().optional(),
  department: z.enum(DEPARTMENTS),
  position: text(60), inCharge: text(80), hireSource: text(80), interviewedBy: text(80),
  hiredOn: day.nullable().optional(),
  contractType: z.enum(CONTRACTS).nullable().optional(),
  contractEnd: day.nullable().optional(),
  wageFils: z.number().int().min(0).max(100_000_000).nullable().optional(),
  status: z.enum(STATUSES),
  leftOn: day.nullable().optional(),
  gender: z.enum(["male", "female"]).nullable().optional(),
  birthDate: day.nullable().optional(),
  passportNo: text(20), iban: text(34), emergencyName: text(80), emergencyPhone: text(20),
  passportExpiry: day.nullable().optional(), cprExpiry: day.nullable().optional(), visaExpiry: day.nullable().optional(),
  /** The LMRA work permit. */
  permitExpiry: day.nullable().optional(), healthExpiry: day.nullable().optional(),
  /** Fixed monthly allowances on top of the wage (housing, transport). */
  allowanceFils: z.number().int().min(0).max(100_000_000).nullable().optional(),
  shiftStart: clock, shiftEnd: clock,
  /** The weekly day off: 0 = Sunday … 6 = Saturday. */
  dayOff: z.number().int().min(0).max(6).nullable().optional(),
  /** Annual leave days a year. */
  leaveDays: z.number().int().min(0).max(90).optional(),
  notes: text(2000),
});
export type EmployeeInput = z.infer<typeof EmployeeInput>;

export const RecordInput = z.object({
  employeeId: z.uuid(),
  kind: z.enum(KINDS),
  sub: z.string().max(40).nullable().optional(),
  day, dayTo: day.nullable().optional(),
  timeIn: clock, timeOut: clock,
  amountFils: z.number().int().min(0).max(100_000_000).nullable().optional(),
  score: z.number().int().min(1).max(5).nullable().optional(),
  title: text(120), detail: text(2000),
  /** A document only: "data:<type>;base64,<bytes>". */
  file: z.string().max(4_300_000).optional(),
}).refine((r) => !r.sub || SUBS[r.kind].includes(r.sub), "Check the type.").refine((r) => !r.dayTo || r.dayTo >= r.day, "The end date is before the start.");
export type RecordInput = z.infer<typeof RecordInput>;

export type Employee = { id: string; staffId: string | null; empNo: number; name: string; cpr: string | null; nationality: string | null; phone: string | null; nickname: string | null; email: string | null; location: string | null; priorMonths: number | null; department: string; position: string | null; inCharge: string | null; hireSource: string | null; interviewedBy: string | null; hiredOn: string | null; contractType: string | null; contractEnd: string | null; wageFils: number | null; status: string; leftOn: string | null; gender: string | null; birthDate: string | null; passportNo: string | null; passportExpiry: string | null; cprExpiry: string | null; visaExpiry: string | null; permitExpiry: string | null; healthExpiry: string | null; iban: string | null; emergencyName: string | null; emergencyPhone: string | null; allowanceFils: number | null; shiftStart: string | null; shiftEnd: string | null; dayOff: number | null; leaveDays: number; notes: string | null; login: { name: string; role: string; active: boolean } | null };
export type HrRecord = { id: string; employeeId: string; kind: Kind; sub: string | null; day: string; dayTo: string | null; timeIn: string | null; timeOut: string | null; amountFils: number | null; score: number | null; title: string | null; detail: string | null; hasFile: boolean; source: string; status: string; at: string };

const DAY = 86_400_000;
/** Whole months between two days (YYYY-MM-DD), never below zero. */
export function monthsBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number), [y2, m2, d2] = to.split("-").map(Number);
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY) + 1;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
/** Hours between in and out; a shift that ends after midnight counts into the next day. */
export const hoursOf = (r: Pick<HrRecord, "timeIn" | "timeOut">) => (r.timeIn && r.timeOut ? Math.round((((mins(r.timeOut) - mins(r.timeIn) + 1440) % 1440) / 60) * 100) / 100 : 0);

/** The average review score, one decimal; null with no scored review. */
export function avgScore(records: readonly HrRecord[]): number | null {
  const xs = records.filter((x) => x.kind === "review" && x.score != null).map((x) => x.score!);
  return xs.length ? Math.round((xs.reduce((n, x) => n + x, 0) / xs.length) * 10) / 10 : null;
}

/** What the file adds up to since `from` (a YYYY-MM-DD day, usually 1 January or the start of the month). */
export function summaryOf(e: Pick<Employee, "contractEnd" | "wageFils">, records: readonly HrRecord[], from: string, today: string) {
  const r = records.filter((x) => x.day >= from);
  const att = r.filter((x) => x.kind === "attendance");
  const leave = r.filter((x) => x.kind === "leave" && x.status === "approved");
  const wage = r.filter((x) => x.kind === "wage");
  const sum = (xs: readonly HrRecord[]) => xs.reduce((n, x) => n + (x.amountFils ?? 0), 0);
  const left = e.contractEnd ? daysBetween(today, e.contractEnd) - 1 : null;
  return {
    daysPresent: att.filter((x) => x.sub !== "absent" && x.sub !== "day_off").length,
    daysAbsent: att.filter((x) => x.sub === "absent").length,
    daysLate: att.filter((x) => x.sub === "late").length,
    hours: Math.round(att.reduce((n, x) => n + hoursOf(x), 0) * 100) / 100,
    leaveDays: leave.reduce((n, x) => n + daysBetween(x.day, x.dayTo ?? x.day), 0),
    sickDays: leave.filter((x) => x.sub === "sick").reduce((n, x) => n + daysBetween(x.day, x.dayTo ?? x.day), 0),
    warnings: r.filter((x) => x.kind === "warning").length,
    paidFils: sum(wage.filter((x) => x.sub !== "deduction")) - sum(wage.filter((x) => x.sub === "deduction")),
    documents: records.filter((x) => x.kind === "document").length,
    avgScore: avgScore(r),
    onboarded: new Set(records.filter((x) => x.kind === "onboarding").map((x) => x.sub)).size,
    contractDaysLeft: left,
    contractEndingSoon: left !== null && left <= 30,
  };
}

const TYPES: [string, string, (b: Uint8Array) => boolean][] = [
  ["application/pdf", "pdf", (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46],
  ["image/jpeg", "jpg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["image/png", "png", (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
];
/** A PDF, JPEG or PNG up to 3 MB, told by its first bytes (never by its name). Null otherwise. */
export function parseDoc(dataUrl: string): { bytes: Buffer; type: string; ext: string } | null {
  const m = /^data:[a-z/+.-]+;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  const bytes = Buffer.from(m[1], "base64");
  if (bytes.length < 8 || bytes.length > 3 * 1024 * 1024) return null;
  const t = TYPES.find(([, , is]) => is(bytes));
  return t ? { bytes, type: t[0], ext: t[1] } : null;
}

// ---- GCC paperwork, rota, leave balance, payslip and end of service. Pure sums over the same rows. ----

export const EXPIRING = ["cprExpiry", "passportExpiry", "visaExpiry", "permitExpiry", "healthExpiry", "contractEnd"] as const;
export type Expiry = { doc: (typeof EXPIRING)[number]; day: string; daysLeft: number };
/** Papers that have run out or run out within `within` days, soonest first. */
export function expiriesOf(e: Employee, today: string, within = 60): Expiry[] {
  if (e.status === "left") return [];
  return EXPIRING.flatMap((doc) => (e[doc] ? [{ doc, day: e[doc]!, daysLeft: daysBetween(today, e[doc]!) - 1 }] : [])).filter((x) => x.daysLeft <= within).sort((a, b) => a.daysLeft - b.daysLeft);
}

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
/** Days of [a, b] that fall inside [from, to]. */
export const overlapDays = (a: string, b: string, from: string, to: string) => { const s = a > from ? a : from, e = b < to ? b : to; return e >= s ? daysBetween(s, e) : 0; };
export const weekOf = (d: string) => { const start = addDays(d, -new Date(`${d}T12:00:00Z`).getUTCDay()); return Array.from({ length: 7 }, (_, i) => addDays(start, i)); };

/** Minutes after the planned start; 0 when on time, with no plan, or on the day off. */
export function lateMinutes(e: Pick<Employee, "shiftStart">, timeIn: string | null): number {
  return e.shiftStart && timeIn ? Math.max(0, mins(timeIn) - mins(e.shiftStart)) : 0;
}
/** Late counts after this many minutes. */
export const GRACE = 10;

export type RotaCell = { day: string; state: "off" | "leave" | "present" | "late" | "no_show" | "planned" | "none"; text: string };
/** One employee's week: what was planned and, for days that have passed, what happened. */
export function rotaOf(e: Employee, records: readonly HrRecord[], days: readonly string[], today: string): RotaCell[] {
  return days.map((day) => {
    const mine = records.filter((r) => r.employeeId === e.id);
    const att = mine.filter((r) => r.kind === "attendance" && r.day === day && r.timeIn).sort((a, b) => a.timeIn!.localeCompare(b.timeIn!));
    const plan = e.shiftStart && e.shiftEnd ? `${e.shiftStart}–${e.shiftEnd}` : "";
    if (att.length) { const late = lateMinutes(e, att[0].timeIn); return { day, state: late > GRACE ? "late" : "present", text: `${att[0].timeIn}–${att[att.length - 1].timeOut ?? "…"}` }; }
    if (mine.some((r) => r.kind === "leave" && r.status === "approved" && r.day <= day && (r.dayTo ?? r.day) >= day)) return { day, state: "leave", text: "" };
    if (e.dayOff === new Date(`${day}T12:00:00Z`).getUTCDay() || mine.some((r) => r.kind === "attendance" && r.day === day && r.sub === "day_off")) return { day, state: "off", text: "" };
    if ((e.hiredOn && day < e.hiredOn) || (e.leftOn && day > e.leftOn)) return { day, state: "none", text: "" };
    if (!plan) return { day, state: "none", text: "" };
    return { day, state: day < today ? "no_show" : "planned", text: plan };
  });
}

/** Annual leave: earned a month at a time since joining, less the approved annual leave taken. Needs every leave record. */
export function leaveBalance(e: Pick<Employee, "hiredOn" | "leftOn" | "leaveDays">, records: readonly HrRecord[], today: string) {
  const earned = e.hiredOn ? Math.round(((monthsBetween(e.hiredOn, e.leftOn ?? today) * e.leaveDays) / 12) * 10) / 10 : 0;
  const taken = records.filter((r) => r.kind === "leave" && r.sub === "annual" && r.status === "approved").reduce((n, r) => n + daysBetween(r.day, r.dayTo ?? r.day), 0);
  return { earned, taken, left: Math.round((earned - taken) * 10) / 10 };
}

/** One month's pay: wage and allowances, plus overtime and bonus, less advances, deductions, unpaid leave and absent days (a day = wage / 30). */
export function payslipOf(e: Pick<Employee, "wageFils" | "allowanceFils">, records: readonly HrRecord[], month: string) {
  const from = `${month}-01`, to = addDays(`${month === month.slice(0, 5) + "12" ? Number(month.slice(0, 4)) + 1 + "-01" : month.slice(0, 5) + String(Number(month.slice(5)) + 1).padStart(2, "0")}-01`, -1);
  const inMonth = records.filter((r) => r.day >= from && r.day <= to);
  const sum = (s: string) => inMonth.filter((r) => r.kind === "wage" && r.sub === s).reduce((n, r) => n + (r.amountFils ?? 0), 0);
  const basic = e.wageFils ?? 0, dayRate = Math.round(basic / 30);
  const unpaidDays = records.filter((r) => r.kind === "leave" && r.sub === "unpaid" && r.status === "approved").reduce((n, r) => n + overlapDays(r.day, r.dayTo ?? r.day, from, to), 0);
  const absentDays = inMonth.filter((r) => r.kind === "attendance" && r.sub === "absent").length;
  const p = { basicFils: basic, allowanceFils: e.allowanceFils ?? 0, overtimeFils: sum("overtime"), bonusFils: sum("bonus"), advanceFils: sum("advance"), deductionFils: sum("deduction"), unpaidDays, absentDays, daysOffFils: (unpaidDays + absentDays) * dayRate, paidFils: sum("salary") };
  return { ...p, netFils: p.basicFils + p.allowanceFils + p.overtimeFils + p.bonusFils - p.advanceFils - p.deductionFils - p.daysOffFils };
}

/**
 * An estimate of what leaving today would cost: the leaving indemnity (half a month's wage a year for the first three
 * years, a full month a year after that, by the month) and pay for annual leave not taken. A guide only: the venue's
 * accountant confirms the figure and what has already been paid to the SIO.
 */
export function endOfService(e: Pick<Employee, "hiredOn" | "leftOn" | "leaveDays" | "wageFils">, records: readonly HrRecord[], today: string) {
  if (!e.hiredOn || e.wageFils == null) return null;
  const months = monthsBetween(e.hiredOn, e.leftOn ?? today);
  const indemnityFils = Math.round((e.wageFils * (Math.min(months, 36) * 0.5 + Math.max(0, months - 36))) / 12);
  const leaveLeft = Math.max(0, leaveBalance(e, records, today).left);
  const leaveFils = Math.round((e.wageFils / 30) * leaveLeft);
  return { months, indemnityFils, leaveLeft, leaveFils, totalFils: indemnityFils + leaveFils };
}

/** What the team costs on one day: each person employed that day, (wage + allowances) / 30. */
export function labourCostOn(employees: readonly Employee[], day: string): number {
  return employees.filter((e) => (!e.hiredOn || e.hiredOn <= day) && (!e.leftOn || e.leftOn >= day) && (e.status !== "left" || !!e.leftOn)).reduce((n, e) => n + Math.round(((e.wageFils ?? 0) + (e.allowanceFils ?? 0)) / 30), 0);
}

export type Punch = { pin: number; day: string; time: string };
/** The fingerprint clock's attendance lines: "<user id> TAB <YYYY-MM-DD HH:MM:SS> TAB ...". Lines it cannot read are dropped. */
export function parseAttlog(body: string): Punch[] {
  return body.split(/\r?\n/).flatMap((line) => {
    const m = /^\s*(\d{1,9})\t(\d{4}-\d{2}-\d{2}) ([0-2]\d:[0-5]\d):[0-5]\d(?:\t|$)/.exec(line);
    return m ? [{ pin: Number(m[1]), day: m[2], time: m[3] }] : [];
  });
}
