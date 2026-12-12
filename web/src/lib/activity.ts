// The owner's activity log: who did what, in plain words. Pure, so the wording is easy to test.

export type ActivityRow = { id: string | number; action: string; actor: string; branchId: string | null; at: string; detail: Record<string, unknown> };

/** The actions an owner cares about, and how each one reads. Anything else stays out of the list. */
export const ACTIVITY_TEXT: Record<string, string> = {
  visit: "Recorded a visit",
  receipt_refund: "Refunded a bill",
  voucher_redeem: "Used a guest's voucher",
  voucher_void: "Cancelled a voucher",
  voucher_given: "Gave a guest a gift",
  birthday_gift: "Unlocked a birthday gift",
  friend_gift: "Unlocked a bring-a-friend gift",
  voucher_added: "Added a gift",
  voucher_changed: "Changed a gift",
  branch_added: "Added a branch",
  branch_changed: "Changed a branch",
  staff_added: "Added a team member",
  staff_branch_changed: "Moved a team member to another branch",
  staff_activated: "Switched a team member on",
  staff_deactivated: "Switched a team member off",
  pin_set: "Set a PIN",
  till_added: "Added a till",
  till_removed: "Removed a till",
  tills_switch: "Switched the trusted tills rule on or off",
  pin_locked: "Sign-in was paused after too many wrong PINs",
  guests_exported: "Downloaded the guest list",
  orders_exported: "Downloaded the orders log",
  tab_visit_failed: "A paid bill could not count the guest's visit",
  guest_erased: "Erased a guest",
  auto_message_changed: "Changed an automatic message",
  links_changed: "Changed the venue's links",
  bookings_switch: "Switched table requests on or off",
  table_orders_switch: "Switched ordering from the table on or off",
  table_calls_switch: "Switched calling the waiter from the table on or off",
  booking_confirmed: "Confirmed a table request",
  booking_declined: "Declined a table request",
  order_placed: "Ordered from the table",
  order_taken: "Took an order",
  order_served: "Served an order",
  order_cancelled: "Cancelled an order",
  call_answered: "Answered a table's call",
  bill_closed: "Closed a bill",
  table_moved: "Moved an order to another table",
  stamp: "Added a stamp",
  redeem: "Gave a reward",
  earn: "Added points",
};

export const ACTIVITY_ACTIONS = Object.keys(ACTIVITY_TEXT);

/** Minutes as people say them: "8 min", "1 h", "1 h 25 min". */
export function durationText(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

export type ActivityView = { id: string; what: string; who: string; branch: string | null; at: string; extra: string | null };

export function activityView(row: ActivityRow, staffNames: Map<string, string>, branchNames: Map<string, string>): ActivityView {
  const d = row.detail ?? {};
  // Tables: "Table 5", then how a bill was paid and what it came to, or what a call was for.
  const PAID: Record<string, string> = { cash: "Cash", card: "Card", benefit: "Benefit" };
  const CALL: Record<string, string> = { waiter: "Waiter", bill: "Bill", cash: "Cash", machine: "Card machine", coal: "Coal", reward: "Reward" };
  const took = typeof d.minutes === "number" && d.minutes >= 0 ? `${row.action === "order_served" ? "Served" : "Paid"} after ${durationText(d.minutes)}` : null;
  const why = row.action === "order_cancelled" && typeof d.reason === "string" && d.reason ? `Reason: ${d.reason}` : null;
  const where = row.action === "table_moved" && typeof d.from === "string" && typeof d.to === "string" ? `Table ${d.from} to table ${d.to}${d.joined === true ? " · Joined its bill" : ""}` : typeof d.table === "string" && d.table ? `Table ${d.table}` : null;
  const table = where ? [where, PAID[String(d.method)] ?? null, typeof d.total === "string" ? d.total : null, took, CALL[String(d.kind)] ?? null, why].filter(Boolean).join(" · ") : null;
  const extra = table ?? (row.action === "visit" && Number(d.vouchers_issued) > 0 ? "A gift was unlocked"
    : row.action === "guests_exported" ? `${Number(d.rows) || 0} guests`
    : row.action === "orders_exported" ? `${Number(d.rows) || 0} orders`
    : typeof d.name === "string" ? d.name
    : typeof d.title === "string" ? d.title : null);
  return {
    id: String(row.id),
    what: ACTIVITY_TEXT[row.action] ?? row.action,
    who: staffNames.get(row.actor) ?? (row.actor === "guest" ? "A guest" : row.actor === "system" ? "The system" : row.actor === "pos" ? "The till" : "Someone no longer on the team"),
    branch: row.branchId ? branchNames.get(row.branchId) ?? null : null,
    at: row.at,
    extra,
  };
}
