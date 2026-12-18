import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { getVenue } from "@/lib/supabase";
import { createCard, hasCardAt } from "@/lib/cards";
import { allowed, LIMITS } from "@/lib/rateLimitDb";
import { joinFields } from "@/lib/joinFields";
import { fullMobile } from "@/lib/dialCodes";
import { GUEST_CARD_COOKIE, guestCardFrom } from "@/lib/table/points";
import { sentOrdersFrom } from "@/lib/table/sentOrders";
import { findTable, tableView } from "@/lib/table/db";

// "Your number is your card" (Saad, 2026-12-15): a guest at a table gets their loyalty from the table's own page with a
// first name and a mobile number. No Wallet card to add, nothing to show: this phone remembers the card, and every bill
// paid at the venue counts by itself. The Wallet card stays available from the card link for those who want it.

const Input = z.object({
  name: z.string().trim().min(1).max(80),
  mobile: z.string().trim().min(4).max(30),
  dial: z.string().regex(/^\+\d{1,4}$/).optional(),
  terms: z.literal(true),
  news: z.boolean().default(false),
});

const YEAR = 365 * 24 * 3600;
const remember = (cardId: string) =>
  `${GUEST_CARD_COOKIE}=${cardId}; Path=/; Max-Age=${YEAR}; HttpOnly; SameSite=Lax${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

export async function POST(request: Request, ctx: RouteContext<"/api/table/[code]/join">) {
  const table = await findTable((await ctx.params).code);
  if (!table) return fail("table_unavailable", 404);
  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("incomplete");
  const { name, mobile, dial, news } = parsed.data;
  const phone = fullMobile(dial ?? "", mobile);
  if (!phone) return fail("bad_mobile");
  // A phone that already holds a card here does not need a second one.
  if (guestCardFrom(request.headers.get("cookie"))) return fail("has_card", 409);

  const venue = await getVenue(table.venueSlug);
  if (!venue) return fail("table_unavailable", 404);
  if (!(await allowed(LIMITS.joinPerCaller(request.headers), LIMITS.joinPerVenue(venue.id)))) return fail("too_many", 429);
  // A venue that also asks for an email or a year of birth keeps its full sign-up page.
  const fields = joinFields(venue.join_fields);
  const strict = Array.isArray(venue.join_fields) && venue.join_fields.length > 0;
  if (strict && (fields.includes("email") || fields.includes("birthyear"))) return fail("full_form", 409);
  // Typing a number never opens someone's card: an existing member is added to the bill by staff, who can see them.
  if (await hasCardAt(venue.id, { phone })) return fail("already_member", 409);

  const card = await createCard(venue, { name, phone, news });
  const tab = await tableView(table, card.id, sentOrdersFrom(request.headers.get("cookie")));
  return Response.json({ tab, cardId: card.id }, { headers: { "set-cookie": remember(card.id) } });
}
