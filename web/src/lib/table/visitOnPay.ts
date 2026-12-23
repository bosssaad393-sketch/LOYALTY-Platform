import "server-only";
import { db } from "../supabase";
import { listBranches } from "../branchesDb";
import { recordVisit } from "../vouchersDb";
import { refreshWalletCards } from "../staffApi";
import { awardTabPoints, tabCards, venueCard } from "./points";

// What a paid bill gives the guest whose card is on it. A points venue adds the bill's points (awardTabPoints).
// A visit-card venue counts the visit by itself (Saad, 2026-12-01): the cashier closing the bill is the proof the
// guest was there, so nobody has to scan the card as well.

type Raw = Record<string, unknown>;

/**
 * Called right after a tab is closed as paid by a staff member. Never throws: a bill must close even when the visit
 * cannot be counted; the reason then goes to the owner's log.
 * - Only a tab with a guest's card on it (the guest opened the table's page on the phone that holds their card); every
 *   further guest card on the bill (tab_guests, 0053) gets its visit too.
 * - Once per tab (tabs.points_added marks it done), and the venue's own rule still holds: one visit per sitting,
 *   so a card a waiter already scanned at this sitting is not counted twice.
 */
export async function rewardPaidTab(venueId: string, tabId: string, staffId: string): Promise<void> {
  try {
    const venue = ((await db().from("venues").select("card_mode").eq("id", venueId).maybeSingle()).data ?? null) as Raw | null;
    if (venue?.card_mode !== "visits") { await awardTabPoints(venueId, tabId); return; }
    const tab = ((await db().from("tabs").select("status, card_id, points_added").eq("id", tabId).eq("venue_id", venueId).maybeSingle()).data ?? null) as Raw | null;
    if (!tab || tab.status !== "paid" || !tab.card_id || (tab.points_added ?? null) !== null) return;
    // The branch the visit is counted at: the cashier's own, or the venue's only branch.
    const staff = ((await db().from("staff_users").select("branch_id").eq("id", staffId).eq("venue_id", venueId).maybeSingle()).data ?? null) as Raw | null;
    const own = (await listBranches(venueId)).filter((b) => b.kind === "branch");
    const branchId = (staff?.branch_id as string | null) ?? (own.length === 1 ? own[0].id : null);
    // Every guest on the bill (0053) gets their visit, also when one of them paid for the table.
    let counted = 0;
    for (const cardId of await tabCards(venueId, tabId, String(tab.card_id))) {
      if (!(await venueCard(venueId, cardId))) continue;
      try {
        await recordVisit(cardId, staffId, branchId);
        counted += 1;
        await refreshWalletCards(cardId, 0).catch(() => undefined);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // Already counted at this sitting (a waiter scanned the card): nothing to do. Anything else is for the owner.
        if (!/already recorded/i.test(msg)) await db().from("audit_log").insert({ venue_id: venueId, actor: "system", action: "tab_visit_failed", detail: { tab: tabId, error: msg.slice(0, 200) } });
      }
    }
    await db().from("tabs").update({ points_added: counted }).eq("id", tabId).eq("venue_id", venueId);
  } catch (e) {
    console.error("paid tab reward failed", e instanceof Error ? e.message : e);
  }
}
