import { boardJson } from "@/lib/boardWire";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { cartOrderable, placeOrder, readBoard } from "@/lib/table/db";
import { CartInput } from "@/lib/table/rules";
import { AwayDetailsInput } from "@/lib/table/away";
import { startAwayOrder } from "@/lib/table/awayDb";
import { logTable } from "@/lib/table/audit";
import { db } from "@/lib/supabase";

/**
 * Staff take an order that is not for a table (0046): a pick-up at the counter, or a Talabat or Keeta order keyed in
 * from the app's own device. It gets its own number and goes on the board and the till like a table's round.
 */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const body = await request.json().catch(() => null);
    const cart = CartInput.safeParse(body);
    if (!cart.success) return fail("Add at least one item.");
    const details = AwayDetailsInput.safeParse(body?.details);
    if (!details.success) {
      const why = details.error.issues[0]?.message;
      return fail(why === "ref" ? "Type the app's order number." : why === "phone" ? "Check the phone number." : "Check the order details.");
    }
    // Checked first, so a sold-out dish never uses up an order number.
    if (!(await cartOrderable(staff.venueId, cart.data))) return fail("Something in this order is sold out.", 409);
    const away = await startAwayOrder(staff.venueId, details.data, staff.id);
    const r = await placeOrder({ id: away.id, venueId: staff.venueId }, cart.data, { source: "staff", staffId: staff.id });
    if (!r.ok) {
      // Sold out in the moment between the check and the order: the empty order goes, so it shows nowhere.
      await db().from("away_orders").delete().eq("table_id", away.id).eq("venue_id", staff.venueId);
      await db().from("venue_tables").delete().eq("id", away.id).eq("venue_id", staff.venueId);
      return fail("Something in this order is sold out.", 409);
    }
    await logTable(staff.venueId, staff.id, "order_taken", { tableId: away.id }, { items: cart.data.items.reduce((n, i) => n + i.qty, 0), channel: details.data.channel });
    return boardJson(request, { ...(await readBoard(staff.venueId)), madeId: away.id });
  });
}
