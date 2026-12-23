import "server-only";
import { randomBytes } from "node:crypto";
import { sampleMode } from "./demo";
import { GRACE, lateMinutes, parseDoc, type Punch, type Employee, type EmployeeInput, type HrRecord, type Kind, type RecordInput } from "./hr";
import { db } from "./supabase";
import { missing } from "./till/store";

// HR files in the database. Every query is scoped to the signed-in venue. Personal data: nothing here is logged.

type Raw = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v ? v : null);
const BUCKET = "hr";

const toEmployee = (r: Raw, login: Employee["login"]): Employee => ({ id: String(r.id), staffId: s(r.staff_id), empNo: Number(r.emp_no), name: String(r.name), cpr: s(r.cpr), nationality: s(r.nationality), phone: s(r.phone), nickname: s(r.nickname), email: s(r.email), location: s(r.location), priorMonths: r.prior_months == null ? null : Number(r.prior_months), department: String(r.department ?? "other"), position: s(r.position), inCharge: s(r.in_charge), hireSource: s(r.hire_source), interviewedBy: s(r.interviewed_by), hiredOn: s(r.hired_on), contractType: s(r.contract_type), contractEnd: s(r.contract_end), wageFils: r.wage_fils == null ? null : Number(r.wage_fils), status: String(r.status ?? "active"), leftOn: s(r.left_on), gender: s(r.gender), birthDate: s(r.birth_date), passportNo: s(r.passport_no), passportExpiry: s(r.passport_expiry), cprExpiry: s(r.cpr_expiry), visaExpiry: s(r.visa_expiry), permitExpiry: s(r.permit_expiry), healthExpiry: s(r.health_expiry), iban: s(r.iban), emergencyName: s(r.emergency_name), emergencyPhone: s(r.emergency_phone), allowanceFils: r.allowance_fils == null ? null : Number(r.allowance_fils), shiftStart: s(r.shift_start), shiftEnd: s(r.shift_end), dayOff: r.day_off == null ? null : Number(r.day_off), leaveDays: r.leave_days == null ? 30 : Number(r.leave_days), notes: s(r.notes), login });
const toRecord = (r: Raw): HrRecord => ({ id: String(r.id), employeeId: String(r.employee_id), kind: String(r.kind) as Kind, sub: s(r.sub), day: String(r.day), dayTo: s(r.day_to), timeIn: s(r.time_in), timeOut: s(r.time_out), amountFils: r.amount_fils == null ? null : Number(r.amount_fils), score: r.score == null ? null : Number(r.score), title: s(r.title), detail: s(r.detail), hasFile: !!r.file_path, source: String(r.source ?? "manual"), status: String(r.status ?? "approved"), at: String(r.created_at) });

/** Null = the HR tables are not in this database yet (migration 0066). */
export async function listEmployees(venueId: string): Promise<{ employees: Employee[]; logins: { id: string; name: string; role: string; active: boolean }[] } | null> {
  const r = await db().from("hr_employees").select("*").eq("venue_id", venueId).order("emp_no");
  if (r.error) { if (missing(r.error)) return null; throw new Error(r.error.message); }
  const st = await db().from("staff_users").select("id, name, role, active").eq("venue_id", venueId).order("name");
  if (st.error) throw new Error(st.error.message);
  const logins = ((st.data ?? []) as Raw[]).map((x) => ({ id: String(x.id), name: String(x.name), role: String(x.role), active: x.active !== false }));
  const byId = new Map(logins.map((l) => [l.id, l]));
  return { employees: ((r.data ?? []) as Raw[]).map((e) => toEmployee(e, byId.get(String(e.staff_id)) ?? null)), logins };
}

export async function recordsOf(venueId: string, by: { employeeId?: string; kind?: Kind; from?: string; to?: string }): Promise<HrRecord[]> {
  let q = db().from("hr_records").select("id, employee_id, kind, sub, day, day_to, time_in, time_out, amount_fils, score, title, detail, file_path, source, status, created_at").eq("venue_id", venueId);
  if (by.employeeId) q = q.eq("employee_id", by.employeeId);
  if (by.kind) q = q.eq("kind", by.kind);
  if (by.from) q = q.gte("day", by.from);
  if (by.to) q = q.lte("day", by.to);
  const r = await q.order("day", { ascending: false }).limit(2000);
  if (r.error) { if (missing(r.error)) return []; throw new Error(r.error.message); }
  return ((r.data ?? []) as Raw[]).map(toRecord);
}

export async function saveEmployee(venueId: string, input: EmployeeInput): Promise<"ok" | "not_found" | "duplicate_cpr" | "not_ready"> {
  const row = { staff_id: input.staffId ?? null, name: input.name, cpr: input.cpr ?? null, nationality: input.nationality ?? null, phone: input.phone ?? null, nickname: input.nickname ?? null, email: input.email ?? null, location: input.location ?? null, prior_months: input.priorMonths ?? null, department: input.department, position: input.position ?? null, in_charge: input.inCharge ?? null, hire_source: input.hireSource ?? null, interviewed_by: input.interviewedBy ?? null, hired_on: input.hiredOn ?? null, contract_type: input.contractType ?? null, contract_end: input.contractEnd ?? null, wage_fils: input.wageFils ?? null, status: input.status, left_on: input.leftOn ?? null, gender: input.gender ?? null, birth_date: input.birthDate ?? null, passport_no: input.passportNo ?? null, passport_expiry: input.passportExpiry ?? null, cpr_expiry: input.cprExpiry ?? null, visa_expiry: input.visaExpiry ?? null, permit_expiry: input.permitExpiry ?? null, health_expiry: input.healthExpiry ?? null, iban: input.iban ?? null, emergency_name: input.emergencyName ?? null, emergency_phone: input.emergencyPhone ?? null, allowance_fils: input.allowanceFils ?? null, shift_start: input.shiftStart ?? null, shift_end: input.shiftEnd ?? null, day_off: input.dayOff ?? null, leave_days: input.leaveDays ?? 30, notes: input.notes ?? null };
  if (input.cpr) {
    const same = await db().from("hr_employees").select("id").eq("venue_id", venueId).eq("cpr", input.cpr);
    if (same.error) return missing(same.error) ? "not_ready" : Promise.reject(new Error(same.error.message));
    if (((same.data ?? []) as Raw[]).some((x) => String(x.id) !== input.id)) return "duplicate_cpr";
  }
  if (input.id) {
    const r = await db().from("hr_employees").update(row).eq("venue_id", venueId).eq("id", input.id).select("id");
    if (r.error) return missing(r.error) ? "not_ready" : Promise.reject(new Error(r.error.message));
    return (r.data ?? []).length ? "ok" : "not_found";
  }
  const last = await db().from("hr_employees").select("emp_no").eq("venue_id", venueId).order("emp_no", { ascending: false }).limit(1);
  if (last.error) return missing(last.error) ? "not_ready" : Promise.reject(new Error(last.error.message));
  const empNo = Number(((last.data ?? []) as Raw[])[0]?.emp_no ?? 0) + 1;
  const r = await db().from("hr_employees").insert({ venue_id: venueId, emp_no: empNo, ...row });
  if (r.error) throw new Error(r.error.message);
  return "ok";
}

export async function addRecord(venueId: string, staffId: string, input: RecordInput, status: "approved" | "pending" = "approved"): Promise<"ok" | "not_found" | "bad_file"> {
  const own = await db().from("hr_employees").select("id").eq("venue_id", venueId).eq("id", input.employeeId);
  if (own.error) throw new Error(own.error.message);
  if (!(own.data ?? []).length) return "not_found";
  let filePath: string | null = null;
  if (input.kind === "document") {
    const doc = input.file ? parseDoc(input.file) : null;
    if (!doc) return "bad_file";
    if (sampleMode()) filePath = input.file!; // shortcut: the sample has no storage, so the file stays in the record
    else {
      filePath = `${venueId}/${input.employeeId}/${randomBytes(8).toString("hex")}.${doc.ext}`;
      const up = await db().storage.from(BUCKET).upload(filePath, doc.bytes, { contentType: doc.type, upsert: false });
      if (up.error) throw new Error(up.error.message);
    }
  }
  const r = await db().from("hr_records").insert({ venue_id: venueId, employee_id: input.employeeId, kind: input.kind, sub: input.sub ?? null, day: input.day, day_to: input.dayTo ?? null, time_in: input.timeIn ?? null, time_out: input.timeOut ?? null, amount_fils: input.amountFils ?? null, score: input.score ?? null, title: input.title ?? null, detail: input.detail ?? null, file_path: filePath, source: "manual", status, created_by: staffId });
  if (r.error) throw new Error(r.error.message);
  return "ok";
}

/** A link to one stored document that works for a minute. Null when the record is not this venue's or has no file. */
export async function documentLink(venueId: string, recordId: string): Promise<string | null> {
  const r = await db().from("hr_records").select("file_path").eq("venue_id", venueId).eq("id", recordId).eq("kind", "document");
  if (r.error) throw new Error(r.error.message);
  const path = s(((r.data ?? []) as Raw[])[0]?.file_path);
  if (!path) return null;
  if (path.startsWith("data:")) return path;
  const link = await db().storage.from(BUCKET).createSignedUrl(path, 60);
  if (link.error) throw new Error(link.error.message);
  return link.data.signedUrl;
}

/** Check-in board: the first press of the day stamps the time in, the next press stamps the time out (Bahrain clock). */
export async function checkInOut(venueId: string, staffId: string | null, employeeId: string, now = new Date(), at?: { day: string; time: string }): Promise<"in" | "out" | "same" | "not_found"> {
  const own = await db().from("hr_employees").select("id, shift_start").eq("venue_id", venueId).eq("id", employeeId);
  if (own.error) throw new Error(own.error.message);
  if (!(own.data ?? []).length) return "not_found";
  const shiftStart = s(((own.data ?? []) as Raw[])[0].shift_start);
  const local = new Date(now.getTime() + 3 * 3_600_000).toISOString();
  const day = at?.day ?? local.slice(0, 10), time = at?.time ?? local.slice(11, 16);
  const source = at ? "fingerprint" : "manual";
  const open = await db().from("hr_records").select("id, time_in, time_out").eq("venue_id", venueId).eq("employee_id", employeeId).eq("kind", "attendance").eq("day", day);
  if (open.error) throw new Error(open.error.message);
  // The clock sends a punch again when it is unsure we got it: the same minute twice changes nothing.
  if (at && ((open.data ?? []) as Raw[]).some((r) => r.time_in === time || r.time_out === time)) return "same";
  const row = ((open.data ?? []) as Raw[]).find((r) => r.time_in && !r.time_out);
  if (row) {
    const r = await db().from("hr_records").update({ time_out: time }).eq("venue_id", venueId).eq("id", String(row.id));
    if (r.error) throw new Error(r.error.message);
    return "out";
  }
  const r = await db().from("hr_records").insert({ venue_id: venueId, employee_id: employeeId, kind: "attendance", sub: !(open.data ?? []).length && lateMinutes({ shiftStart }, time) > GRACE ? "late" : "present", day, time_in: time, source, created_by: staffId });
  if (r.error) throw new Error(r.error.message);
  return "in";
}

/** HR answers a leave request. Only a waiting request can be answered. */
export async function answerLeave(venueId: string, recordId: string, status: "approved" | "rejected"): Promise<boolean> {
  const r = await db().from("hr_records").update({ status }).eq("venue_id", venueId).eq("id", recordId).eq("kind", "leave").eq("status", "pending").select("id");
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []).length > 0;
}

/** The employee file linked to a till login. Null when HR has not linked one (or the tables are not there yet). */
export async function employeeOfLogin(venueId: string, staffId: string): Promise<Employee | null> {
  const r = await db().from("hr_employees").select("*").eq("venue_id", venueId).eq("staff_id", staffId).limit(1);
  if (r.error) { if (missing(r.error)) return null; throw new Error(r.error.message); }
  const row = ((r.data ?? []) as Raw[])[0];
  return row && row.status !== "left" ? toEmployee(row, null) : null;
}

export type Device = { serial: string; lastSeenAt: string | null };
/** The venue's fingerprint clock, if HR has typed its serial number in. */
export async function deviceOf(venueId: string): Promise<Device | null> {
  const r = await db().from("hr_devices").select("serial, last_seen_at").eq("venue_id", venueId).limit(1);
  if (r.error) { if (missing(r.error)) return null; throw new Error(r.error.message); }
  const row = ((r.data ?? []) as Raw[])[0];
  return row ? { serial: String(row.serial), lastSeenAt: s(row.last_seen_at) } : null;
}

/** Sets (or, with null, removes) the venue's clock. "taken" = another venue already uses this serial number. */
export async function setDevice(venueId: string, serial: string | null): Promise<"ok" | "taken"> {
  if (serial) {
    const other = await db().from("hr_devices").select("venue_id").eq("serial", serial);
    if (other.error) throw new Error(other.error.message);
    if (((other.data ?? []) as Raw[]).some((x) => String(x.venue_id) !== venueId)) return "taken";
  }
  const gone = await db().from("hr_devices").delete().eq("venue_id", venueId);
  if (gone.error) throw new Error(gone.error.message);
  if (!serial) return "ok";
  const r = await db().from("hr_devices").insert({ venue_id: venueId, serial });
  if (r.error) throw new Error(r.error.message);
  return "ok";
}

/** A clock calling in. Null = a serial number no venue has registered. Marks the clock as seen. */
export async function venueOfDevice(serial: string): Promise<string | null> {
  if (!/^[A-Za-z0-9]{6,32}$/.test(serial)) return null;
  const r = await db().from("hr_devices").select("venue_id").eq("serial", serial).limit(1);
  if (r.error) { if (missing(r.error)) return null; throw new Error(r.error.message); }
  const row = ((r.data ?? []) as Raw[])[0];
  if (!row) return null;
  await db().from("hr_devices").update({ last_seen_at: new Date().toISOString() }).eq("serial", serial);
  return String(row.venue_id);
}

/** Punches from the clock: the user ID on the clock is the employee's ID number. An unknown ID is skipped. Returns how many were saved. */
export async function savePunches(venueId: string, punches: Punch[]): Promise<number> {
  const r = await db().from("hr_employees").select("id, emp_no").eq("venue_id", venueId);
  if (r.error) throw new Error(r.error.message);
  const byNo = new Map(((r.data ?? []) as Raw[]).map((e) => [Number(e.emp_no), String(e.id)]));
  let saved = 0;
  for (const p of [...punches].sort((a, b) => `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`)).slice(0, 2000)) {
    const id = byNo.get(p.pin);
    if (!id) continue;
    const done = await checkInOut(venueId, null, id, new Date(), { day: p.day, time: p.time });
    if (done === "in" || done === "out") saved++;
  }
  return saved;
}
