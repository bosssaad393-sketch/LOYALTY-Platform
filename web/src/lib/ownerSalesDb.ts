import "server-only";
import { db } from "./supabase";
import { must } from "./must";
import { allRows, inChunks } from "./ownerOrdersDb";
import { salesReport, type Period, type SalesBill, type SalesChannel, type SalesLine, type SalesView } from "./ownerSales";
import { billFor, type Tax } from "./till/money";
import { adjustmentsOf, missing, venueTax } from "./till/store";

// Reads for the owner's Sales dashboard. Reads only, every query scoped to the signed-in venue. Columns from later
// migrations (0046 channels, 0049 zones and covers, 0054 frozen VAT) are optional: an older database still answers.

type Raw = Record<string, unknown>;
type Q = PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;

/** All rows with the wide column list, or with the narrow one when the database lacks a later column. */
async function tolerant(wide: string, narrow: string, page: (cols: string, f: number, t: number) => Q): Promise<Raw[]> {
  try {
    return await allRows<Raw>((f, t) => page(wide, f, t));
  } catch (e) {
    const probe = await page(wide, 0, 0);
    if (!missing(probe.error)) throw e;
    return allRows<Raw>((f, t) => page(narrow, f, t));
  }
}

const TAB_WIDE = "id, table_id, closed_at, paid_method, card_id, receipt_no, covers, vat_rate_bp, prices_include_vat";
const TAB_NARROW = "id, table_id, closed_at, paid_method, card_id";

export async function readSales(venueId: string, period: Period, channel: SalesChannel | null): Promise<SalesView> {
  const d = () => db();
  const fromIso = new Date(period.prevStart).toISOString();
  const toIso = new Date(period.end).toISOString();

  const [tabs, tables, open, tax] = await Promise.all([
    tolerant(TAB_WIDE, TAB_NARROW, (c, f, t) => d().from("tabs").select(c).eq("venue_id", venueId).eq("status", "paid").gte("closed_at", fromIso).lt("closed_at", toIso).order("closed_at").range(f, t)),
    tolerant("id, label, kind, zone", "id, label", (c, f, t) => d().from("venue_tables").select(c).eq("venue_id", venueId).order("id").range(f, t)),
    d().from("tabs").select("id").eq("venue_id", venueId).eq("status", "open").then((r) => ((r.data ?? []) as unknown[]).length),
    venueTax(venueId),
  ]);
  const tableOf = new Map(tables.map((x) => [String(x.id), x]));
  const awayIds = tables.filter((x) => x.kind === "away").map((x) => String(x.id));
  const away = awayIds.length
    ? await inChunks(awayIds, async (chunk) => {
        const r = await d().from("away_orders").select("table_id, channel, no").eq("venue_id", venueId).in("table_id", chunk);
        if (r.error && missing(r.error)) return [];
        return (must(r) ?? []) as Raw[];
      })
    : [];
  const awayOf = new Map(away.map((a) => [String(a.table_id), a]));

  const tabIds = tabs.map((x) => String(x.id));
  const orders = await inChunks(tabIds, (chunk) => allRows<Raw>((f, t) => d().from("orders").select("id, tab_id, status").eq("venue_id", venueId).in("tab_id", chunk).order("id").range(f, t)));
  const live = orders.filter((o) => o.status !== "cancelled");
  const tabOfOrder = new Map(live.map((o) => [String(o.id), String(o.tab_id)]));
  const items = await inChunks([...tabOfOrder.keys()], (chunk) => allRows<Raw>((f, t) => d().from("order_items").select("order_id, item_id, name_en, name_ar, price_fils, qty").eq("venue_id", venueId).in("order_id", chunk).order("id").range(f, t)));

  // Menu sections of the dishes sold, switched-off ones included.
  const itemIds = [...new Set(items.map((i) => i.item_id).filter((x): x is string => typeof x === "string"))];
  const menu = await inChunks(itemIds, async (chunk) => (must(await d().from("menu_items").select("id, category_id").eq("venue_id", venueId).in("id", chunk)) ?? []) as Raw[]);
  const cats = (must(await d().from("menu_categories").select("id, name_en, name_ar").eq("venue_id", venueId)) ?? []) as Raw[];
  const catOf = new Map(cats.map((c) => [String(c.id), c]));
  const sectionOf = new Map(menu.map((m) => [String(m.id), catOf.get(String(m.category_id))]));

  const [adjustments, guests] = await Promise.all([
    inChunks(tabIds, (chunk) => adjustmentsOf(venueId, chunk)),
    inChunks(tabIds, async (chunk) => {
      const r = await d().from("tab_guests").select("tab_id, card_id").eq("venue_id", venueId).in("tab_id", chunk);
      if (r.error && missing(r.error)) return [];
      return (must(r) ?? []) as Raw[];
    }),
  ]);

  const linesFils = new Map<string, number>();
  const lines: SalesLine[] = items.map((i) => {
    const tabId = tabOfOrder.get(String(i.order_id)) ?? "";
    const fils = Number(i.price_fils) * Number(i.qty);
    linesFils.set(tabId, (linesFils.get(tabId) ?? 0) + fils);
    const sec = typeof i.item_id === "string" ? sectionOf.get(i.item_id) : undefined;
    return { tabId, name: String(i.name_en), nameAr: (i.name_ar as string | null) ?? null, qty: Number(i.qty), fils, section: sec ? String(sec.name_en) : null, sectionAr: sec ? ((sec.name_ar as string | null) ?? null) : null };
  });

  const bills: SalesBill[] = tabs.map((x) => {
    const id = String(x.id);
    const adj = adjustments.filter((a) => a.tabId === id && !a.removed);
    // The VAT rule the bill was closed with (0054); today's settings for an older bill.
    const frozen: Tax = x.prices_include_vat === true || x.prices_include_vat === false ? { rateBp: (x.vat_rate_bp as number | null) ?? null, inclusive: x.prices_include_vat } : tax;
    const bill = billFor(linesFils.get(id) ?? 0, adj, frozen);
    const table = tableOf.get(String(x.table_id));
    const a = awayOf.get(String(x.table_id));
    const channel: SalesChannel = a && (a.channel === "pickup" || a.channel === "talabat" || a.channel === "keeta") ? a.channel : "dine_in";
    const cards = new Set<string>([...(x.card_id ? [String(x.card_id)] : []), ...guests.filter((g) => g.tab_id === id).map((g) => String(g.card_id))]);
    return {
      id,
      closedAt: String(x.closed_at),
      receiptNo: (x.receipt_no as number | null) ?? null,
      label: a ? `#${a.no}` : String(table?.label ?? "?"),
      channel,
      zone: channel === "dine_in" ? ((table?.zone as string | null) ?? null) : null,
      method: String(x.paid_method ?? "unknown"),
      covers: typeof x.covers === "number" ? x.covers : null,
      cardIds: [...cards],
      subtotalFils: bill.subtotalFils,
      voidFils: bill.voidFils,
      discountFils: bill.discountFils,
      vatFils: bill.vatFils,
      totalFils: bill.totalFils,
      voids: adj.filter((v) => v.kind === "void").length,
      discounts: adj.filter((v) => v.kind === "discount").length,
      cancelledRounds: orders.filter((o) => String(o.tab_id) === id && o.status === "cancelled").length,
    };
  });

  const cardIds = [...new Set(bills.flatMap((b) => b.cardIds))];
  const cards = await inChunks(cardIds, async (chunk) => (must(await d().from("cards").select("id, created_at").eq("venue_id", venueId).in("id", chunk)) ?? []) as Raw[]);
  return salesReport({ period, channel, allBills: bills, lines, openBills: open, cardsMadeAt: new Map(cards.map((c) => [String(c.id), String(c.created_at)])) });
}
