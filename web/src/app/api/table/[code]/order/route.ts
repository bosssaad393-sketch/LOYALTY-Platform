import { notifyStaff } from "@/lib/staffPush";
import { logTable } from "@/lib/table/audit";
import { clientKey, createRateLimiter } from "@/lib/rateLimit";
import { fail } from "@/lib/staffApi";
import { guestCardFrom } from "@/lib/table/points";
import { findTable, placeOrder, tableView } from "@/lib/table/db";
import { CartInput } from "@/lib/table/rules";
import { rememberSentOrder, sentOrdersFrom } from "@/lib/table/sentOrders";
import { LIMITS, allowed } from "@/lib/rateLimitDb";
import { getVenue } from "@/lib/supabase";
import { tableOrdersOn } from "@/lib/tableOrders";
import { orderTable } from "@/lib/brand";

const limiter = createRateLimiter({ limit: 12, windowMs: 60_000 });

/**
 * A guest sends one round. Staff accept it on the board before anything is made, so a stray order can be cancelled: by staff,
 * or by the phone that sent it (it remembers its rounds in a signed cookie) until staff accept it.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/table/[code]/order">) {
  const table = await findTable((await ctx.params).code);
  if (!table) return fail("table_unavailable", 404);
  if (!limiter.allow(`${table.id}:${clientKey(request.headers)}`)) return fail("too_many", 429);
  const parsed = CartInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("bad_order");
  // A visit-card venue takes orders from the table only while its owner has that switched on (0030). The page hides
  // the button; this stops a phone that sends the order anyway.
  const venue = await Promise.resolve().then(() => getVenue(table.venueSlug)).catch(() => null);
  if (venue?.card_mode === "visits" && !(orderTable(table.label) && (await tableOrdersOn(venue.id)))) return fail("table_unavailable", 404);
  // Counted in the database, so the cap holds across every server instance.
  if (!(await allowed(LIMITS.orderPerCaller(table.id, request.headers), LIMITS.orderPerTable(table.id)))) return fail("too_many", 429);
  // Seats are for staff (0063): a guest's order never carries one.
  // Seats and held courses are staff tools: a guest order always goes straight to the kitchen, for the table.
  const r = await placeOrder(table, { items: parsed.data.items.map(({ seat, hold, ...i }) => { void seat; void hold; return i; }) }, { source: "guest" });
  if (!r.ok) return Response.json({ error: "unavailable", unavailable: r.unavailable }, { status: 409 });
  await notifyStaff(table.venueId);
  await logTable(table.venueId, "guest", "order_placed", { tableId: table.id }, { items: parsed.data.items.reduce((n, i) => n + i.qty, 0) });
  const cookie = request.headers.get("cookie");
  const remember = rememberSentOrder(cookie, r.orderId);
  const sent = remember ? sentOrdersFrom(cookie).add(r.orderId) : new Set<string>();
  return Response.json(
    { orderId: r.orderId, tab: await tableView(table, guestCardFrom(cookie), sent) },
    remember ? { headers: { "set-cookie": remember } } : undefined,
  );
}
