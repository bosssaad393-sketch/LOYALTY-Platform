import { z } from "zod";
import { db } from "@/lib/supabase";
import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { ACCESS } from "@/lib/roles";
import { eraseCard } from "@/lib/privacyDb";
import { guestStage, tagsOf } from "@/lib/guestCrm";
import { guestHabits, NO_HABITS, type BillRow, type LineRow, type VisitRow } from "@/lib/guestProfiles";

const PAGE = 1000;
const MAX_PAGES = 20;

/** Every row of a query, in pages (Supabase returns at most 1000 rows a request). A failing read gives no rows. */
async function rowsOf<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await page(i * PAGE, i * PAGE + PAGE - 1);
    if (error) return rows;
    const part = (data ?? []) as T[];
    rows.push(...part);
    if (part.length < PAGE) break;
  }
  return rows;
}

type CardRow = { id: string; code: string; points: number; visits: number; last_visit: string | null; created_at: string; members: unknown };
const shape = (c: CardRow) => ({ cardId: c.id, code: c.code, points: c.points, visits: c.visits, lastVisit: c.last_visit, joined: c.created_at, name: (c.members as { name: string } | null)?.name ?? "" });

/** Guest list (Profiles): names, points, visits, where each guest stands, their labels and their habits. Contact details stay out of the list (CSV export only). */
export async function GET(request: Request) {
  return withOwner(async (staff) => {
    const params = new URL(request.url).searchParams;
    // ?top=3: the most loyal guests, ranked by the database across every guest (not only the latest 500).
    const top = Number(params.get("top"));
    if (Number.isInteger(top) && top > 0) {
      const { data, error } = await db()
        .from("cards")
        .select("id, code, points, visits, last_visit, created_at, members(name, deleted_at)")
        .eq("venue_id", staff.venueId)
        .gt("visits", 0)
        .order("visits", { ascending: false })
        .order("points", { ascending: false })
        .limit(Math.min(top, 10));
      if (error) throw error;
      return Response.json({ guests: ((data ?? []) as CardRow[]).map(shape).filter((g) => g.name) });
    }
    const q = (params.get("q") ?? "").trim().toLowerCase();
    const list = (columns: string) => db()
      .from("cards")
      .select(columns)
      .eq("venue_id", staff.venueId)
      .order("last_visit", { ascending: false, nullsFirst: false })
      .limit(500);
    // Labels came with migration 0034: a database without the column still lists its guests, without labels.
    let got = await list("id, code, points, visits, last_visit, created_at, tags, members(name, deleted_at)");
    if (got.error) got = await list("id, code, points, visits, last_visit, created_at, members(name, deleted_at)");
    if (got.error) throw got.error;
    const now = Date.now();
    // Profiles: how often each guest comes, their usual day, what they order most and what they spent, worked out
    // in one pass over the venue's visits and bills. A venue with no till has no bills: those figures stay empty.
    const v = staff.venueId;
    const [visits, bills, lines] = await Promise.all([
      rowsOf<VisitRow>((from, to) => db().from("ledger").select("card_id, created_at").eq("venue_id", v).eq("kind", "earn").order("id", { ascending: true }).range(from, to)),
      rowsOf<BillRow>((from, to) => db().from("receipts").select("id, card_id, total_fils, refunded_at").eq("venue_id", v).order("id", { ascending: true }).range(from, to)),
      rowsOf<LineRow>((from, to) => db().from("receipt_items").select("receipt_id, name, qty").eq("venue_id", v).order("id", { ascending: true }).range(from, to)),
    ]);
    const habits = guestHabits(visits, bills, lines);
    const guests = ((got.data ?? []) as unknown as (CardRow & { tags?: unknown })[])
      .map((c) => ({ ...shape(c), tags: tagsOf(c.tags), stage: guestStage({ visits: c.visits, lastVisit: c.last_visit, joined: c.created_at }, now), ...(habits.get(c.id) ?? NO_HABITS) }))
      .filter((g) => g.name && (!q || g.name.toLowerCase().includes(q) || g.code.includes(q) || g.tags.some((t) => t.includes(q))));
    return Response.json({ guests });
  });
}

const Del = z.object({ cardId: z.uuid() });

/** Erases a guest for good (PDPL): their details, card and points history. Owner only. */
export async function DELETE(request: Request) {
  return withOwner(async (staff) => {
    const parsed = Del.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Guest missing.");
    if (!(await eraseCard(staff.venueId, parsed.data.cardId))) return fail("Guest not found.", 404);
    await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: "guest_erased", detail: { card: parsed.data.cardId } });
    return Response.json({ deleted: true });
  }, ACCESS.guestErase);
}
