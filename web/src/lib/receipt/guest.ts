import "server-only";
import { db } from "../supabase";
import { must } from "../must";
import { receiptData } from "../till/store";
import { addFeedback } from "../feedback";

// The guest side of a receipt link: the closed bill, and one rating per bill (into the venue's feedback list).

type TabRow = { id: string; venue_id: string; status: string; card_id: string | null; table_id: string };

async function closedTab(tabId: string): Promise<TabRow | null> {
  const tab = must(await db().from("tabs").select("id, venue_id, status, card_id, table_id").eq("id", tabId).maybeSingle()) as TabRow | null;
  return tab && tab.status !== "open" ? tab : null;
}

async function rated(venueId: string, tabId: string): Promise<boolean> {
  const r = await db().from("feedback").select("id").eq("venue_id", venueId).eq("tab_id", tabId).limit(1);
  return !r.error && (r.data ?? []).length > 0;
}

/** The receipt for a closed bill, with whether the guest already rated it. Null for an open or unknown bill. */
export async function guestReceipt(tabId: string) {
  const tab = await closedTab(tabId);
  if (!tab) return null;
  const r = await receiptData(tab.venue_id, tabId);
  return r ? { receipt: r, rated: await rated(tab.venue_id, tabId) } : null;
}

/** Saves the guest's rating once. */
export async function rateReceipt(tabId: string, rating: number, message: string): Promise<"ok" | "not_found" | "already"> {
  const tab = await closedTab(tabId);
  if (!tab) return "not_found";
  if (await rated(tab.venue_id, tabId)) return "already";
  const table = must(await db().from("venue_tables").select("label").eq("id", tab.table_id).eq("venue_id", tab.venue_id).maybeSingle()) as { label: string } | null;
  await addFeedback(tab.venue_id, tab.card_id, rating, message, table?.label ?? null, { tabId });
  return "ok";
}
