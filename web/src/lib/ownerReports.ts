// Owner reports (Saad, 22 Dec 2026): every shift by date with its staff, their position and sales, sales by menu
// section and a summary; and the HR view of the team. Pure: built from rows the database already keeps, nothing estimated.

export type RBill = { id: string; closedAt: string; shiftId: string | null; closedBy: string | null; method: string; covers: number | null; cardId?: string | null; subtotalFils: number; discountFils: number; voidFils: number; vatFils: number; totalFils: number };
export type RLine = { tabId: string; orderId: string; createdBy: string | null; servedBy: string | null; name: string; nameAr: string | null; qty: number; fils: number; section: string | null; sectionAr: string | null };
export type RShift = { id: string; zNo: number; openedAt: string; closedAt: string | null; openedBy: string | null; closedBy: string | null; floatFils: number; countedCashFils: number | null };
export type RStaff = { id: string; name: string; role: string; active: boolean };

export type Totals = { bills: number; salesFils: number; subtotalFils: number; discountFils: number; voidFils: number; vatFils: number; covers: number; avgBillFils: number };
export type StaffSales = { id: string | null; name: string; role: string; ordersTaken: number; takenFils: number; roundsServed: number; billsClosed: number; closedFils: number };
export type Section = { name: string; nameAr: string | null; qty: number; fils: number };
export type Group = { shift: (RShift & { openedByName: string | null; closedByName: string | null }) | null; totals: Totals; methods: { method: string; bills: number; fils: number }[]; sections: Section[]; staff: StaffSales[]; topDishes: { name: string; nameAr: string | null; qty: number; fils: number }[] };
export type DayReport = { day: string; totals: Totals; groups: Group[] };

const TZ = "Asia/Bahrain";
export const bahrainDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
export const GUEST = "guest";

function totalsOf(bills: RBill[]): Totals {
  const s = (k: keyof Pick<RBill, "subtotalFils" | "discountFils" | "voidFils" | "vatFils" | "totalFils">) => bills.reduce((n, b) => n + b[k], 0);
  const salesFils = s("totalFils");
  return { bills: bills.length, salesFils, subtotalFils: s("subtotalFils"), discountFils: s("discountFils"), voidFils: s("voidFils"), vatFils: s("vatFils"), covers: bills.reduce((n, b) => n + (b.covers ?? 0), 0), avgBillFils: bills.length ? Math.round(salesFils / bills.length) : 0 };
}

function groupOf(bills: RBill[], lines: RLine[], staff: Map<string, RStaff>, shift: Group["shift"], top = 10): Group {
  const ids = new Set(bills.map((b) => b.id));
  const ls = lines.filter((l) => ids.has(l.tabId));
  const methods = new Map<string, { bills: number; fils: number }>();
  for (const b of bills) { const m = methods.get(b.method) ?? { bills: 0, fils: 0 }; m.bills++; m.fils += b.totalFils; methods.set(b.method, m); }
  const sections = new Map<string, Section>();
  const dishes = new Map<string, { name: string; nameAr: string | null; qty: number; fils: number }>();
  for (const l of ls) {
    const k = l.section ?? "";
    const s = sections.get(k) ?? { name: l.section ?? "Other", nameAr: l.sectionAr, qty: 0, fils: 0 };
    s.qty += l.qty; s.fils += l.fils; sections.set(k, s);
    const d = dishes.get(l.name) ?? { name: l.name, nameAr: l.nameAr, qty: 0, fils: 0 };
    d.qty += l.qty; d.fils += l.fils; dishes.set(l.name, d);
  }
  // Per person: orders they entered (null = the guest's own QR order), rounds they served, bills they closed.
  const per = new Map<string, StaffSales>();
  const row = (id: string | null) => {
    const k = id ?? GUEST;
    let r = per.get(k);
    if (!r) {
      const p = id ? staff.get(id) : undefined;
      r = { id, name: id ? p?.name ?? "?" : "Guest QR", role: id ? p?.role ?? "?" : GUEST, ordersTaken: 0, takenFils: 0, roundsServed: 0, billsClosed: 0, closedFils: 0 };
      per.set(k, r);
    }
    return r;
  };
  const taken = new Set<string>(), served = new Set<string>();
  for (const l of ls) {
    const r = row(l.createdBy);
    r.takenFils += l.fils;
    if (!taken.has(l.orderId)) { taken.add(l.orderId); r.ordersTaken++; }
    if (l.servedBy && !served.has(l.orderId)) { served.add(l.orderId); row(l.servedBy).roundsServed++; }
  }
  for (const b of bills) if (b.closedBy) { const r = row(b.closedBy); r.billsClosed++; r.closedFils += b.totalFils; }
  return {
    shift,
    totals: totalsOf(bills),
    methods: [...methods.entries()].map(([method, m]) => ({ method, ...m })).sort((a, b) => b.fils - a.fils),
    sections: [...sections.values()].sort((a, b) => b.fils - a.fils),
    staff: [...per.values()].sort((a, b) => (a.id === null ? 1 : b.id === null ? -1 : b.takenFils + b.closedFils - (a.takenFils + a.closedFils))),
    topDishes: [...dishes.values()].sort((a, b) => b.qty - a.qty || b.fils - a.fils).slice(0, top),
  };
}

/**
 * Days newest first. Inside a day: each shift opened that day (newest first, a shift that runs past midnight stays on
 * the day it opened), then the bills closed that day outside any shift. Each with its staff, sections and summary.
 */
export function buildReports(bills: RBill[], lines: RLine[], shifts: RShift[], staffList: RStaff[]): DayReport[] {
  const staff = new Map(staffList.map((s) => [s.id, s]));
  const nm = (id: string | null) => (id ? staff.get(id)?.name ?? "?" : null);
  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const days = new Map<string, { shifts: Map<string, RBill[]>; loose: RBill[] }>();
  const dayOf = (k: string) => { let d = days.get(k); if (!d) { d = { shifts: new Map(), loose: [] }; days.set(k, d); } return d; };
  for (const s of shifts) dayOf(bahrainDay(s.openedAt)).shifts.set(s.id, []);
  for (const b of bills) {
    const s = b.shiftId ? shiftById.get(b.shiftId) : undefined;
    if (s) dayOf(bahrainDay(s.openedAt)).shifts.get(s.id)!.push(b);
    else dayOf(bahrainDay(b.closedAt)).loose.push(b);
  }
  return [...days.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([day, d]) => {
    const groups: Group[] = [...d.shifts.entries()]
      .map(([id, bs]) => { const s = shiftById.get(id)!; return groupOf(bs, lines, staff, { ...s, openedByName: nm(s.openedBy), closedByName: nm(s.closedBy) }); })
      .sort((a, b) => b.shift!.openedAt.localeCompare(a.shift!.openedAt));
    if (d.loose.length) groups.push(groupOf(d.loose, lines, staff, null));
    const all = [...[...d.shifts.values()].flat(), ...d.loose];
    return { day, totals: totalsOf(all), groups };
  });
}

// ---- The whole period, for the report buttons (sales by period, hourly, menu, employees, customers, tax) ----------

export type Customer = { cardId: string; name: string; bills: number; fils: number };
export type RangeReport = Group & { hourly: { hour: number; bills: number; fils: number }[]; members: { bills: number; fils: number }; walkIns: { bills: number; fils: number }; customers: Customer[] };

/** One summary of every paid bill in the period: all dishes, each Bahrain hour that had a bill, and loyalty members against walk-ins. */
export function buildRange(bills: RBill[], lines: RLine[], staffList: RStaff[], memberNames: Map<string, string>): RangeReport {
  const g = groupOf(bills, lines, new Map(staffList.map((s) => [s.id, s])), null, Infinity);
  const hours = new Map<number, { bills: number; fils: number }>();
  const cust = new Map<string, Customer>();
  const members = { bills: 0, fils: 0 }, walkIns = { bills: 0, fils: 0 };
  for (const b of bills) {
    const h = (new Date(b.closedAt).getUTCHours() + 3) % 24;
    const x = hours.get(h) ?? { bills: 0, fils: 0 };
    x.bills++; x.fils += b.totalFils; hours.set(h, x);
    const side = b.cardId ? members : walkIns;
    side.bills++; side.fils += b.totalFils;
    if (b.cardId) {
      const c = cust.get(b.cardId) ?? { cardId: b.cardId, name: memberNames.get(b.cardId) ?? "?", bills: 0, fils: 0 };
      c.bills++; c.fils += b.totalFils; cust.set(b.cardId, c);
    }
  }
  return { ...g, hourly: [...hours.entries()].map(([hour, x]) => ({ hour, ...x })).sort((a, b) => a.hour - b.hour), members, walkIns, customers: [...cust.values()].sort((a, b) => b.fils - a.fils).slice(0, 30) };
}

export type InvItem = { id: string; name: string; unit: string; onHand: number; costFils: number | null; per: number };
export type InvMove = { stockId: string; kind: string; delta: number };
export type InvRow = { id: string; name: string; unit: string; onHand: number; valueFils: number | null; received: number; used: number; wasted: number; usedFils: number | null; wastedFils: number | null };

/** Supplies in the period: what came in, what dishes used, what was wasted, and what is on the shelf now. Cost only where the owner entered one. */
export function buildInventory(items: InvItem[], moves: InvMove[]): InvRow[] {
  return items.map((it) => {
    const mine = moves.filter((m) => m.stockId === it.id);
    const sum = (kind: string) => Math.round(mine.filter((m) => m.kind === kind).reduce((n, m) => n + Math.abs(m.delta), 0) * 1000) / 1000;
    const cost = (qty: number) => (it.costFils == null ? null : Math.round((qty / it.per) * it.costFils));
    const used = sum("sale"), wasted = sum("waste");
    return { id: it.id, name: it.name, unit: it.unit, onHand: it.onHand, valueFils: cost(Math.max(0, it.onHand)), received: sum("receive"), used, wasted, usedFils: cost(used), wastedFils: cost(wasted) };
  }).sort((a, b) => b.used + b.wasted + b.received - (a.used + a.wasted + a.received) || a.name.localeCompare(b.name));
}

// ---- HR ---------------------------------------------------------------------------------------------------------

export type HrOrder = { id: string; createdBy: string | null; servedBy: string | null; createdAt: string; servedAt: string | null; fils: number };
export type HrCall = { handledBy: string | null; createdAt: string; handledAt: string | null };
export type HrBill = { closedBy: string | null; closedAt: string; totalFils: number };
export type HrPerson = RStaff & { joinedAt: string; pinSetAt: string | null };
export type HrRow = { id: string; name: string; role: string; active: boolean; joinedAt: string; pinSetAt: string | null; ordersTaken: number; takenFils: number; roundsServed: number; avgServeMinutes: number | null; callsHandled: number; avgCallMinutes: number | null; billsClosed: number; closedFils: number; shiftsOpened: number; shiftsClosed: number; daysActive: number; lastActive: string | null };

const minutes = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 60_000;
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((n, x) => n + x, 0) / xs.length) * 10) / 10 : null);

/** One row per team member: what the till saw them do in the period. Hours are not here: the till has no clock-in. */
export function buildHr(people: HrPerson[], orders: HrOrder[], calls: HrCall[], bills: HrBill[], shifts: RShift[]): HrRow[] {
  return people.map((p) => {
    const mine = orders.filter((o) => o.createdBy === p.id);
    const served = orders.filter((o) => o.servedBy === p.id);
    const myCalls = calls.filter((c) => c.handledBy === p.id && c.handledAt);
    const closed = bills.filter((b) => b.closedBy === p.id);
    const opened = shifts.filter((s) => s.openedBy === p.id), shut = shifts.filter((s) => s.closedBy === p.id);
    const stamps = [...mine.map((o) => o.createdAt), ...served.map((o) => o.servedAt ?? o.createdAt), ...myCalls.map((c) => c.handledAt!), ...closed.map((b) => b.closedAt), ...opened.map((s) => s.openedAt), ...shut.map((s) => s.closedAt!).filter(Boolean)];
    return {
      id: p.id, name: p.name, role: p.role, active: p.active, joinedAt: p.joinedAt, pinSetAt: p.pinSetAt,
      ordersTaken: mine.length, takenFils: mine.reduce((n, o) => n + o.fils, 0),
      roundsServed: served.length, avgServeMinutes: avg(served.filter((o) => o.servedAt).map((o) => minutes(o.createdAt, o.servedAt!))),
      callsHandled: myCalls.length, avgCallMinutes: avg(myCalls.map((c) => minutes(c.createdAt, c.handledAt!))),
      billsClosed: closed.length, closedFils: closed.reduce((n, b) => n + b.totalFils, 0),
      shiftsOpened: opened.length, shiftsClosed: shut.length,
      daysActive: new Set(stamps.map(bahrainDay)).size,
      lastActive: stamps.length ? stamps.reduce((a, b) => (a > b ? a : b)) : null,
    };
  }).sort((a, b) => Number(b.active) - Number(a.active) || b.daysActive - a.daysActive || a.name.localeCompare(b.name));
}
