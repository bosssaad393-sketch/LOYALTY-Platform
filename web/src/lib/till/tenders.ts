import "server-only";
import { randomInt } from "node:crypto";
import { must } from "../must";
import { db } from "../supabase";
import { payMethodSwitches, type PayMethodSwitches } from "./payMethods";
import { missing, openShiftOf } from "./store";

// The payment screen's own money (0064): which methods are on, vouchers and gift cards with a balance, and debt
// accounts. Balances change with a compare-and-set (the row is only written when it still holds what was read), so two
// tills at once can never spend the same balance twice. A database without 0064 answers "not_ready".

type DbError = { code?: string; message?: string } | null;
const fail = (e: DbError) => { if (e) throw new Error(e.message ?? "database error"); };

export async function payMethodsOf(venueId: string): Promise<PayMethodSwitches> {
  const r = await db().from("venues").select("pay_methods").eq("id", venueId).maybeSingle();
  const stored = r.error ? null : (r.data as { pay_methods?: unknown } | null)?.pay_methods ?? null;
  return payMethodSwitches(stored);
}

export async function savePayMethods(venueId: string, actor: string, m: PayMethodSwitches): Promise<"ok" | "not_ready"> {
  const { error } = await db().from("venues").update({ pay_methods: { ...m, cash: true } }).eq("id", venueId);
  if (error) { if (missing(error)) return "not_ready"; throw new Error(error.message); }
  await db().from("audit_log").insert({ venue_id: venueId, actor, action: "pay_methods_changed", detail: m });
  return "ok";
}

// ---- vouchers and gift cards ----------------------------------------------------------------------------------------

export type TillCard = { id: string; kind: "voucher" | "gift"; code: string; issuedFils: number; balanceFils: number; note: string | null; active: boolean; createdAt: string };
type CardRow = { id: string; kind: "voucher" | "gift"; code: string; issued_fils: number; balance_fils: number; note: string | null; active: boolean; created_at: string };
const CARD_COLS = "id, kind, code, issued_fils, balance_fils, note, active, created_at";
const toCard = (r: CardRow): TillCard => ({ id: r.id, kind: r.kind, code: r.code, issuedFils: r.issued_fils, balanceFils: r.balance_fils, note: r.note, active: r.active, createdAt: r.created_at });

export async function listCards(venueId: string): Promise<TillCard[] | null> {
  const r = await db().from("till_cards").select(CARD_COLS).eq("venue_id", venueId).order("created_at", { ascending: false }).limit(200);
  if (r.error) { if (missing(r.error)) return null; fail(r.error); }
  return ((r.data ?? []) as CardRow[]).map(toCard);
}

export async function cardByCode(venueId: string, code: string): Promise<TillCard | null> {
  const r = await db().from("till_cards").select(CARD_COLS).eq("venue_id", venueId).eq("code", code).maybeSingle();
  if (r.error) { if (missing(r.error)) return null; fail(r.error); }
  return r.data ? toCard(r.data as CardRow) : null;
}

// No 0/O or 1/I, so a code read out loud or from a print is typed right.
const CODE_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const newCode = (prefix: "V" | "G") => prefix + Array.from({ length: 7 }, () => CODE_ABC[randomInt(CODE_ABC.length)]).join("");

export async function issueCard(venueId: string, actor: string, kind: "voucher" | "gift", amountFils: number, note: string | null): Promise<TillCard | "not_ready"> {
  for (let i = 0; i < 5; i++) {
    const code = newCode(kind === "voucher" ? "V" : "G");
    const r = await db().from("till_cards").insert({ venue_id: venueId, kind, code, issued_fils: amountFils, balance_fils: amountFils, note, active: true, created_by: actor, created_at: new Date().toISOString() }).select(CARD_COLS).single();
    if (r.error?.code === "23505") continue;
    if (r.error) { if (missing(r.error)) return "not_ready"; fail(r.error); }
    await db().from("audit_log").insert({ venue_id: venueId, actor, action: "till_card_issued", detail: { kind, code, amount_fils: amountFils } });
    return toCard(r.data as CardRow);
  }
  throw new Error("Could not make a unique code. Try again.");
}

export async function setCardActive(venueId: string, actor: string, id: string, active: boolean): Promise<boolean> {
  const done = must(await db().from("till_cards").update({ active }).eq("id", id).eq("venue_id", venueId).select("id")) as unknown[];
  if (done.length) await db().from("audit_log").insert({ venue_id: venueId, actor, action: active ? "till_card_on" : "till_card_off", detail: { id } });
  return done.length > 0;
}

/** Takes `amountFils` off a card of this kind. */
export async function spendCard(venueId: string, kind: "voucher" | "gift", code: string, amountFils: number): Promise<{ ok: true; id: string } | { ok: false; reason: "not_found" | "off" | "short" | "busy" }> {
  const c = await cardByCode(venueId, code);
  if (!c || c.kind !== kind) return { ok: false, reason: "not_found" };
  if (!c.active) return { ok: false, reason: "off" };
  if (c.balanceFils < amountFils) return { ok: false, reason: "short" };
  const done = must(await db().from("till_cards").update({ balance_fils: c.balanceFils - amountFils }).eq("id", c.id).eq("venue_id", venueId).eq("balance_fils", c.balanceFils).select("id")) as unknown[];
  return done.length ? { ok: true, id: c.id } : { ok: false, reason: "busy" };
}

/** Puts money back on a card (the payment it was spent on did not go through). Retries the compare-and-set a few times. */
export async function refundCard(venueId: string, id: string, amountFils: number): Promise<void> {
  for (let i = 0; i < 5; i++) {
    const c = must(await db().from("till_cards").select("balance_fils").eq("id", id).eq("venue_id", venueId).maybeSingle()) as { balance_fils: number } | null;
    if (!c) return;
    const done = must(await db().from("till_cards").update({ balance_fils: c.balance_fils + amountFils }).eq("id", id).eq("venue_id", venueId).eq("balance_fils", c.balance_fils).select("id")) as unknown[];
    if (done.length) return;
  }
}

// ---- debt accounts ---------------------------------------------------------------------------------------------------

export type TillAccount = { id: string; name: string; phone: string | null; balanceFils: number; limitFils: number | null; note: string | null; active: boolean };
type AccRow = { id: string; name: string; phone: string | null; balance_fils: number; limit_fils: number | null; note: string | null; active: boolean };
const ACC_COLS = "id, name, phone, balance_fils, limit_fils, note, active";
const toAcc = (r: AccRow): TillAccount => ({ id: r.id, name: r.name, phone: r.phone, balanceFils: r.balance_fils, limitFils: r.limit_fils, note: r.note, active: r.active });

export async function listAccounts(venueId: string, activeOnly = false): Promise<TillAccount[] | null> {
  let q = db().from("till_accounts").select(ACC_COLS).eq("venue_id", venueId);
  if (activeOnly) q = q.eq("active", true);
  const r = await q.order("name").limit(500);
  if (r.error) { if (missing(r.error)) return null; fail(r.error); }
  return ((r.data ?? []) as AccRow[]).map(toAcc);
}

export async function addAccount(venueId: string, actor: string, a: { name: string; phone: string | null; limitFils: number | null; note: string | null }): Promise<TillAccount | "not_ready"> {
  const r = await db().from("till_accounts").insert({ venue_id: venueId, name: a.name, phone: a.phone, limit_fils: a.limitFils, note: a.note, balance_fils: 0, active: true, created_by: actor, created_at: new Date().toISOString() }).select(ACC_COLS).single();
  if (r.error) { if (missing(r.error)) return "not_ready"; fail(r.error); }
  await db().from("audit_log").insert({ venue_id: venueId, actor, action: "till_account_added", detail: { name: a.name } });
  return toAcc(r.data as AccRow);
}

export async function setAccountActive(venueId: string, actor: string, id: string, active: boolean): Promise<boolean> {
  const done = must(await db().from("till_accounts").update({ active }).eq("id", id).eq("venue_id", venueId).select("id")) as unknown[];
  if (done.length) await db().from("audit_log").insert({ venue_id: venueId, actor, action: active ? "till_account_on" : "till_account_off", detail: { id } });
  return done.length > 0;
}

async function moveAccount(venueId: string, id: string, deltaFils: number, checkLimit: boolean): Promise<"ok" | "not_found" | "off" | "limit" | "over" | "busy"> {
  for (let i = 0; i < 3; i++) {
    const a = must(await db().from("till_accounts").select(ACC_COLS).eq("id", id).eq("venue_id", venueId).maybeSingle()) as AccRow | null;
    if (!a) return "not_found";
    if (checkLimit && !a.active) return "off";
    const next = a.balance_fils + deltaFils;
    if (next < 0) return "over";
    if (checkLimit && a.limit_fils != null && next > a.limit_fils) return "limit";
    const done = must(await db().from("till_accounts").update({ balance_fils: next }).eq("id", id).eq("venue_id", venueId).eq("balance_fils", a.balance_fils).select("id")) as unknown[];
    if (done.length) return "ok";
  }
  return "busy";
}

/** Puts a bill on the account (what the guest owes goes up), within the account's limit. */
export const chargeAccount = (venueId: string, id: string, amountFils: number) => moveAccount(venueId, id, amountFils, true);
/** Takes a charge back off (the payment did not go through). */
export const unchargeAccount = (venueId: string, id: string, amountFils: number) => moveAccount(venueId, id, -amountFils, false);

/** The guest pays back some or all of what they owe, at the till, in the open shift (so the X and Z reports count it). */
export async function settleAccount(venueId: string, staffId: string, id: string, method: string, amountFils: number): Promise<"ok" | "no_shift" | "not_found" | "over" | "busy" | "not_ready"> {
  const shift = await openShiftOf(venueId);
  if (!shift) return "no_shift";
  const moved = await moveAccount(venueId, id, -amountFils, false);
  if (moved === "not_found" || moved === "over" || moved === "busy") return moved;
  const r = await db().from("till_account_payments").insert({ venue_id: venueId, account_id: id, shift_id: shift.id, method, amount_fils: amountFils, staff_id: staffId, created_at: new Date().toISOString() }).select("id");
  if (r.error) {
    await moveAccount(venueId, id, amountFils, false);
    if (missing(r.error)) return "not_ready";
    throw new Error(r.error.message);
  }
  await db().from("audit_log").insert({ venue_id: venueId, actor: staffId, action: "till_account_paid", detail: { account: id, method, amount_fils: amountFils } });
  return "ok";
}
