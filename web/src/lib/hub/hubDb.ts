import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { isUuid } from "../ids";
import { db } from "../supabase";
import { must } from "../must";
import { CartInput } from "../table/rules";
import { actOnOrder, closeTabCash, placeOrder, TILL_METHODS, venueTable } from "../table/db";
import { openAwayTable } from "../table/awayDb";
import { tabMoney } from "../tap/payments";
import { missing } from "../till/store";

// The venue hub in the cloud (0056): its key, and the steps it took while the venue had no internet. Every read and
// write is filtered by the venue the hub belongs to, which comes from its key, never from what it sends.

export type Hub = { id: string; venueId: string; name: string; createdBy: string | null };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** A new hub key for the venue. Shown once to the owner; only its hash is kept. */
export async function createHub(venueId: string, name: string, staffId: string): Promise<{ id: string; key: string } | "not_ready"> {
  const key = `hub_${randomBytes(32).toString("base64url")}`;
  const r = await db().from("venue_hubs").insert({ venue_id: venueId, name, token_hash: sha256(key), created_by: staffId }).select("id").single();
  if (r.error) {
    if (missing(r.error)) return "not_ready";
    throw new Error(r.error.message);
  }
  await db().from("audit_log").insert({ venue_id: venueId, actor: staffId, action: "hub_added", detail: { hub: (r.data as { id: string }).id, name } });
  return { id: (r.data as { id: string }).id, key };
}

export async function listHubs(venueId: string) {
  const r = await db().from("venue_hubs").select("id, name, created_at, last_seen_at, revoked_at").eq("venue_id", venueId).order("created_at");
  if (r.error) {
    if (missing(r.error)) return null;
    throw new Error(r.error.message);
  }
  return ((r.data ?? []) as { id: string; name: string; created_at: string; last_seen_at: string | null; revoked_at: string | null }[]).map((h) => ({ id: h.id, name: h.name, createdAt: h.created_at, lastSeenAt: h.last_seen_at, off: !!h.revoked_at }));
}

export async function revokeHub(venueId: string, hubId: string, staffId: string): Promise<boolean> {
  const r = must(await db().from("venue_hubs").update({ revoked_at: new Date().toISOString() }).eq("id", hubId).eq("venue_id", venueId).is("revoked_at", null).select("id")) as unknown[];
  if (r.length) await db().from("audit_log").insert({ venue_id: venueId, actor: staffId, action: "hub_revoked", detail: { hub: hubId } });
  return r.length > 0;
}

/** The hub behind a bearer key, or null (unknown, switched off, or a database without 0056). */
export async function hubFromRequest(request: Request): Promise<Hub | null> {
  const m = /^Bearer (hub_[A-Za-z0-9_-]{20,100})$/.exec(request.headers.get("authorization") ?? "");
  if (!m) return null;
  const r = await db().from("venue_hubs").select("id, venue_id, name, created_by, revoked_at").eq("token_hash", sha256(m[1])).maybeSingle();
  if (r.error || !r.data) return null;
  const h = r.data as { id: string; venue_id: string; name: string; created_by: string | null; revoked_at: string | null };
  if (h.revoked_at) return null;
  await db().from("venue_hubs").update({ last_seen_at: new Date().toISOString() }).eq("id", h.id).eq("venue_id", h.venue_id);
  return { id: h.id, venueId: h.venue_id, name: h.name, createdBy: h.created_by };
}

const Ref = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);
const At = z.iso.datetime({ offset: true });
export const HubEntry = z.discriminatedUnion("kind", [
  /** A round taken on a till or handheld through the hub. `ref` is also the round's clientRef (0052). */
  z.object({ kind: z.literal("round"), ref: Ref, at: At, tableId: z.uuid(), items: CartInput.shape.items }),
  /** A round carried to the table: a cloud round by id, or a round the hub took itself by its ref. */
  z.object({ kind: z.literal("serve"), ref: Ref, at: At, orderId: z.uuid().optional(), orderRef: Ref.optional() }),
  /** A bill paid in full at the venue. `totalFils` is what the hub's bill said, to compare with the cloud's. */
  z.object({ kind: z.literal("close"), ref: Ref, at: At, tableId: z.uuid(), method: z.enum(TILL_METHODS), tenderedFils: z.number().int().min(1).max(10_000_000).optional(), totalFils: z.number().int().min(0).max(10_000_000),
    /** What the paid bill had on it: everything up to the hub's last copy of the board (its open rounds by id: two clocks differ a little), and the rounds taken after it. */
    seenAt: At.optional(), orderIds: z.array(z.uuid()).max(2000).optional(), refs: z.array(Ref).max(2000).optional() }),
]);
export type HubEntry = z.infer<typeof HubEntry>;
export type HubResult = { ref: string; result: string; done: boolean };

/**
 * Applies the hub's steps in the order they happened. A step already applied (same ref) answers what it did then.
 * A refused step is recorded with its reason and never tried again: the owner sees it in the list.
 */
export async function applyHubEntries(hub: Hub, entries: HubEntry[]): Promise<HubResult[]> {
  const out: HubResult[] = [];
  for (const e of entries) {
    const seen = await db().from("hub_applied").select("result").eq("venue_id", hub.venueId).eq("ref", e.ref).maybeSingle();
    if (seen.error) throw new Error(seen.error.message);
    if (seen.data) { out.push({ ref: e.ref, result: (seen.data as { result: string }).result, done: true }); continue; }
    const result = await applyOne(hub, e);
    const saved = await db().from("hub_applied").insert({ venue_id: hub.venueId, ref: e.ref, hub_id: hub.id, kind: e.kind, result, happened_at: e.at });
    // Another copy of the same batch got there first: its answer stands.
    if (saved.error && saved.error.code !== "23505") throw new Error(saved.error.message);
    out.push({ ref: e.ref, result, done: true });
  }
  return out;
}

async function applyOne(hub: Hub, e: HubEntry): Promise<string> {
  const v = hub.venueId;
  // Steps are recorded in the name of the owner who added the hub (the hub cannot see who held the handheld).
  const staff = hub.createdBy;
  if (!staff) return "refused: the hub's owner left the team; add a new hub key";
  // A table, or a pick-up / delivery order whose bill is still open (0046), like board/add.
  const place = async (id: string) => (await venueTable(v, id)) ?? (await openAwayTable(v, id));
  if (e.kind === "round") {
    const table = await place(e.tableId);
    if (!table) return "refused: table not found";
    try {
      const r = await placeOrder(table, { items: e.items }, { source: "staff", staffId: staff, made: true }, e.ref);
      return r.ok ? `placed ${r.orderId}` : "refused: something in it is off the menu";
    } catch (x) {
      // Values the database will never take: said once, so it does not hold up every step behind it. Anything else is tried again.
      if (/^(22...|23502|23514)$/.test((x as { code?: string }).code ?? "")) return "refused: the database could not take this round";
      throw x;
    }
  }
  if (e.kind === "serve") {
    const orderId = e.orderId ?? (e.orderRef ? await orderIdByRef(v, e.orderRef) : null);
    if (!orderId) return "refused: round not found";
    const r = await actOnOrder(v, orderId, "serve", undefined, staff);
    return r === "ok" ? "served" : r === "not_allowed" ? "already served or cancelled" : `refused: ${r}`;
  }
  // This step was cut off after the money was taken: only the next guests' bill was left to open.
  const waiting = isUuid(e.ref) ? must(await db().from("tabs").select("id, status, closed_at").eq("id", e.ref).eq("venue_id", v).maybeSingle()) as { id: string; status: string; closed_at: string | null } | null : null;
  if (waiting && (waiting.status === "open" || waiting.closed_at)) return "closed";
  const tab = must(await db().from("tabs").select("id").eq("venue_id", v).eq("table_id", e.tableId).eq("status", "open").maybeSingle()) as { id: string } | null;
  if (!tab && waiting) { await openNextBill(v, e.tableId, waiting.id); return "closed"; }
  if (!tab) return "refused: no open bill on that table (closed elsewhere?)";
  // Rounds that came after the guests paid: the next guests' handheld, or a phone on mobile data, reached the cloud first.
  const all = must(await db().from("orders").select("id, client_ref, created_at").eq("venue_id", v).eq("tab_id", tab.id).neq("status", "cancelled")) as { id: string; client_ref: string | null; created_at: string }[];
  const later = e.seenAt ? all.filter((o) => Date.parse(o.created_at) > Date.parse(e.seenAt!) && !e.orderIds?.includes(o.id) && !(o.client_ref && e.refs?.includes(o.client_ref))) : [];
  if (later.length && later.length === all.length) {
    if (!waiting) return "refused: no open bill on that table (closed elsewhere?)";
    await openNextBill(v, e.tableId, waiting.id);
    return "closed";
  }
  const next = waiting?.id ?? (later.length ? await setAside(v, e.tableId, e.ref) : null);
  if (next && later.length) await moveOrders(v, later.map((o) => o.id), next);
  // The guests ate and paid at the venue: rounds still open on the bill were carried out.
  const open = must(await db().from("orders").select("id").eq("venue_id", v).eq("tab_id", tab.id).in("status", ["new", "accepted", "ready"])) as { id: string }[];
  for (const o of open) await actOnOrder(v, o.id, "serve", undefined, staff);
  const before = await tabMoney(v, tab.id).catch(() => null);
  const r = await closeTabCash(v, tab.id, staff, e.method, e.tenderedFils ?? null);
  // Another copy of this step, or a till, has the bill in hand right now: nothing is written down, the hub sends it again.
  if (r === "busy" || r === "not_found") throw new Error(`close ${e.ref}: ${r}`);
  if (r !== "ok") {
    if (next) await moveTab(v, next, tab.id);
    return `refused: ${r}`;
  }
  if (next) await openNextBill(v, e.tableId, next);
  await db().from("audit_log").insert({ venue_id: v, actor: staff, action: "bill_closed", detail: { tabId: tab.id, method: e.method, via: "hub", hub: hub.id, at: e.at } });
  const cloud = before?.bill.totalFils ?? null;
  return cloud !== null && cloud !== e.totalFils ? `closed; venue bill ${e.totalFils} fils, cloud bill ${cloud} fils: check it` : "closed";
}

/** A bill for the next guests, not open yet: a table has one open bill, and the paid one is still that. Its id is the step's own reference, so a retry finds it. */
async function setAside(venueId: string, tableId: string, ref: string): Promise<string> {
  return (must(await db().from("tabs").insert({ ...(isUuid(ref) ? { id: ref } : {}), venue_id: venueId, table_id: tableId, status: "paid" }).select("id").single()) as { id: string }).id;
}
const moveOrders = async (venueId: string, ids: string[], tabId: string) => void must(await db().from("orders").update({ tab_id: tabId }).eq("venue_id", venueId).in("id", ids).select("id"));
/** Every round of one bill to another, and the empty bill away. */
async function moveTab(venueId: string, from: string, to: string) {
  must(await db().from("orders").update({ tab_id: to }).eq("venue_id", venueId).eq("tab_id", from).select("id"));
  must(await db().from("tabs").delete().eq("id", from).eq("venue_id", venueId).select("id"));
}
async function openNextBill(venueId: string, tableId: string, tabId: string) {
  const r = await db().from("tabs").update({ status: "open" }).eq("id", tabId).eq("venue_id", venueId).select("id");
  if (!r.error) return;
  if (r.error.code !== "23505") throw new Error(r.error.message);
  // A new bill was opened on the table in the same moment: their rounds go on that one.
  const open = must(await db().from("tabs").select("id").eq("venue_id", venueId).eq("table_id", tableId).eq("status", "open").maybeSingle()) as { id: string } | null;
  if (!open) throw new Error(r.error.message);
  await moveTab(venueId, tabId, open.id);
}

async function orderIdByRef(venueId: string, ref: string): Promise<string | null> {
  const r = await db().from("orders").select("id").eq("venue_id", venueId).eq("client_ref", ref).maybeSingle();
  return r.error || !r.data ? null : (r.data as { id: string }).id;
}

/** The last steps the hub sent and what became of them, newest first (the owner's check). */
export async function hubLog(venueId: string, limit = 50) {
  const r = await db().from("hub_applied").select("ref, kind, result, happened_at, applied_at").eq("venue_id", venueId).order("applied_at", { ascending: false }).limit(limit);
  if (r.error && !missing(r.error)) throw new Error(r.error.message);
  if (r.error) return [];
  return (r.data ?? []) as { ref: string; kind: string; result: string; happened_at: string; applied_at: string }[];
}
