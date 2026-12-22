import { z } from "zod";

// HR files (Saad, 22 Dec 2026): one file per employee and dated records under it. Pure: shapes, checks and sums.

export const DEPARTMENTS = ["kitchen", "waiter", "reception", "cashier", "hr", "it", "supplies", "drivers", "cleaning", "management", "other"] as const;
export const CONTRACTS = ["permanent", "full_time", "part_time", "temporary", "trial"] as const;
export const STATUSES = ["active", "on_leave", "left"] as const;
export const KINDS = ["leave", "warning", "wage", "attendance", "document", "note"] as const;
export type Kind = (typeof KINDS)[number];
export const SUBS: Record<Kind, readonly string[]> = {
  leave: ["annual", "sick", "unpaid", "emergency", "maternity", "other"],
  warning: ["verbal", "written", "final"],
  wage: ["salary", "advance", "bonus", "deduction", "overtime"],
  attendance: ["present", "absent", "late", "day_off"],
  document: ["contract", "cpr", "passport", "visa", "certificate", "other"],
  note: [],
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
  title: text(120), detail: text(2000),
  /** A document only: "data:<type>;base64,<bytes>". */
  file: z.string().max(4_300_000).optional(),
}).refine((r) => !r.sub || SUBS[r.kind].includes(r.sub), "Check the type.").refine((r) => !r.dayTo || r.dayTo >= r.day, "The end date is before the start.");
export type RecordInput = z.infer<typeof RecordInput>;

export type Employee = { id: string; staffId: string | null; empNo: number; name: string; cpr: string | null; nationality: string | null; phone: string | null; nickname: string | null; email: string | null; location: string | null; priorMonths: number | null; department: string; position: string | null; inCharge: string | null; hireSource: string | null; interviewedBy: string | null; hiredOn: string | null; contractType: string | null; contractEnd: string | null; wageFils: number | null; status: string; leftOn: string | null; notes: string | null; login: { name: string; role: string; active: boolean } | null };
export type HrRecord = { id: string; employeeId: string; kind: Kind; sub: string | null; day: string; dayTo: string | null; timeIn: string | null; timeOut: string | null; amountFils: number | null; title: string | null; detail: string | null; hasFile: boolean; source: string; at: string };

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

/** What the file adds up to since `from` (a YYYY-MM-DD day, usually 1 January or the start of the month). */
export function summaryOf(e: Pick<Employee, "contractEnd" | "wageFils">, records: readonly HrRecord[], from: string, today: string) {
  const r = records.filter((x) => x.day >= from);
  const att = r.filter((x) => x.kind === "attendance");
  const leave = r.filter((x) => x.kind === "leave");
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
