import { db } from "@/lib/supabase";
import { withOwner } from "@/lib/ownerApi";

type Raw = Record<string, unknown>;
const PAGE = 1000;
const MAX_PAGES = 50;
const RANGES: Record<string, number> = { today: 1, "7d": 7, "30d": 30, "90d": 90, "365d": 365 };

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // Quote everything and neutralise spreadsheet formulas.
  return `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
};

async function allRows(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<Raw[]> {
  const out: Raw[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await page(i * PAGE, i * PAGE + PAGE - 1);
    if (error) throw error;
    const part = (data ?? []) as Raw[];
    out.push(...part);
    if (part.length < PAGE) break;
  }
  return out;
}

/** Bahrain wall-clock time (UTC+3) as "YYYY-MM-DD HH:MM", or empty. */
const bahrain = (iso: unknown) => {
  const t = Date.parse(String(iso ?? ""));
  return Number.isFinite(t) ? new Date(t + 3 * 3_600_000).toISOString().slice(0, 16).replace("T", " ") : "";
};
const minutes = (from: unknown, to: unknown) => {
  const a = Date.parse(String(from ?? "")), b = Date.parse(String(to ?? ""));
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? String(Math.round((b - a) / 60_000)) : "";
};

/**
 * The orders log as a CSV for the venue's own records and audits: every round in the period, cancelled ones
 * included, with its dishes, who served it, why it was cancelled, and how its bill was paid. Owner only; each
 * download is written to the activity log. ?range=today|7d|30d|90d|365d (30 days when not given).
 */
export async function GET(request: Request) {
  return withOwner(async (staff) => {
    const asked = new URL(request.url).searchParams.get("range") ?? "30d";
    const days = RANGES[asked] ?? 30;
    const range = RANGES[asked] ? asked : "30d";
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const v = staff.venueId;
    const [orders, tables, team] = await Promise.all([
      allRows((from, to) => db().from("orders").select("*").eq("venue_id", v).gte("created_at", since).order("created_at", { ascending: true }).range(from, to)),
      allRows((from, to) => db().from("venue_tables").select("id, label").eq("venue_id", v).range(from, to)),
      allRows((from, to) => db().from("staff_users").select("id, name").eq("venue_id", v).range(from, to)),
    ]);
    const ids = orders.map((o) => String(o.id));
    const tabIds = [...new Set(orders.map((o) => String(o.tab_id ?? "")).filter(Boolean))];
    const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / 200) }, (_, i) => list.slice(i * 200, i * 200 + 200));
    const lines: Raw[] = [];
    for (const c of chunks(ids)) lines.push(...(((await db().from("order_items").select("order_id, name_en, price_fils, qty").eq("venue_id", v).in("order_id", c)).data ?? []) as Raw[]));
    const tabs: Raw[] = [];
    for (const c of chunks(tabIds)) tabs.push(...(((await db().from("tabs").select("id, status, paid_method, closed_at").eq("venue_id", v).in("id", c)).data ?? []) as Raw[]));

    const label = new Map(tables.map((t) => [String(t.id), String(t.label)]));
    const name = new Map(team.map((t) => [String(t.id), String(t.name)]));
    const tab = new Map(tabs.map((t) => [String(t.id), t]));
    const head = ["order_id", "sent_at_bahrain", "table", "sent_by", "status", "dishes", "total_bhd", "served_at_bahrain", "minutes_to_serve", "served_by", "cancelled_at_bahrain", "cancel_reason", "bill_id", "bill_status", "bill_paid_by", "bill_closed_at_bahrain"];
    const rows = [head.map(cell).join(",")];
    for (const o of orders) {
      const mine = lines.filter((l) => l.order_id === o.id);
      const total = mine.reduce((s, l) => s + (Number(l.price_fils) || 0) * (Number(l.qty) || 0), 0);
      const t = tab.get(String(o.tab_id ?? ""));
      rows.push([
        o.id, bahrain(o.created_at), label.get(String(o.table_id)) ?? "", o.source === "staff" ? `staff: ${name.get(String(o.created_by ?? "")) ?? ""}`.trim() : "guest", o.status,
        mine.map((l) => `${l.qty}x ${l.name_en}`).join("; "), (total / 1000).toFixed(3),
        bahrain(o.served_at), minutes(o.created_at, o.served_at), name.get(String(o.served_by ?? "")) ?? "",
        bahrain(o.cancelled_at), o.cancel_reason ?? "",
        o.tab_id ?? "", t?.status ?? "", t?.paid_method ?? "", bahrain(t?.closed_at),
      ].map(cell).join(","));
    }
    await db().from("audit_log").insert({ venue_id: v, actor: staff.id, action: "orders_exported", detail: { rows: rows.length - 1, range } });
    // A byte-order mark so Excel reads Arabic and other non-Latin text correctly.
    return new Response("\ufeff" + rows.join("\n") + "\n", {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${staff.venueSlug}-orders-${range}.csv"`, "cache-control": "no-store" },
    });
  }, true);
}
