import { z } from "zod";
import { getVenue } from "@/lib/supabase";
import { cardByInvite, createCard, hasCardAt } from "@/lib/cards";
import { markBagCard } from "@/lib/bag";
import { allowed, LIMITS } from "@/lib/rateLimitDb";
import { joinFields, parseBirthday, parseBirthYear } from "@/lib/joinFields";
import { listBranches } from "@/lib/branchesDb";
import { fullMobile } from "@/lib/dialCodes";

const JoinInput = z
  .object({
    venue: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().trim().min(1).max(80),
    mobile: z.string().trim().max(30).optional().default(""),
    // The country code chosen next to the number ("+973"). A number typed with its own "+" does not need it.
    dial: z.string().regex(/^\+\d{1,4}$/).optional(),
    email: z.string().trim().max(120).optional().default(""),
    terms: z.literal(true),
    news: z.boolean().default(false),
    // Optional: "YYYY-MM-DD", "DD/MM" or "DD/MM/YYYY". Only kept by venues that ask for it.
    birthday: z.string().trim().max(10).optional().default(""),
    // The year of birth, for venues that ask for it ("birthyear" in join_fields): there it must be given.
    birthYear: z.union([z.string().trim().max(4), z.number().int()]).optional(),
    // The branch whose QR the guest scanned (its slug), for the owner's numbers. Unknown = ignored.
    branch: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
    // The invite code of the member whose link the guest opened (bring a friend). Unknown = ignored.
    invite: z.string().regex(/^[a-z0-9]{8,16}$/).optional(),
    // Opened from the delivery-bag card (0058).
    src: z.literal("bag").optional(),
  });

export async function POST(request: Request) {
  const parsed = JoinInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ code: "incomplete", error: "Please fill in your name and mobile number, and accept the terms." }, { status: 400 });
  }
  const { venue: slug, name, mobile, dial, email, news, birthday, birthYear, branch, invite, src } = parsed.data;

  if (!mobile && !email) {
    return Response.json({ code: "contact_required", error: "Please add your mobile number." }, { status: 400 });
  }
  if (email && !z.email().safeParse(email).success) {
    return Response.json({ code: "bad_email", error: "That email address doesn't look right." }, { status: 400 });
  }
  // Every mobile is kept as one international number (+973..., +966...): no country code, or the wrong length for it, is refused.
  const phone = mobile ? fullMobile(dial ?? "", mobile) ?? undefined : undefined;
  if (mobile && !phone) {
    return Response.json({ code: "bad_mobile", error: "That mobile number doesn't look right. Please check the country and the number." }, { status: 400 });
  }

  try {
    const venue = await getVenue(slug);
    if (!venue) return Response.json({ code: "venue_unavailable", error: "This venue isn't available." }, { status: 404 });
    // Counted in the database so it holds on every server: one caller cannot fill the venue's card codes, and nobody can
    // use the "already a member" answer to test a list of numbers.
    if (!(await allowed(LIMITS.joinPerCaller(request.headers), LIMITS.joinPerVenue(venue.id)))) {
      return Response.json({ code: "too_many", error: "Too many sign-ups from here. Please wait a few minutes and try again." }, { status: 429 });
    }
    // What this venue asks for (0022): a venue that asks for mobile AND email needs both; birthday is always optional.
    // A venue that never set its fields keeps the old rule above (a mobile or an email).
    const fields = joinFields(venue.join_fields);
    const strict = Array.isArray(venue.join_fields) && venue.join_fields.length > 0;
    if (strict && fields.includes("mobile") && !mobile) return Response.json({ code: "contact_required", error: "Please add your mobile number." }, { status: 400 });
    if (strict && fields.includes("email") && !email) return Response.json({ code: "email_required", error: "Please add your email address." }, { status: 400 });
    const badDate = () => Response.json({ code: "bad_birthday", error: "That date of birth doesn't look right." }, { status: 400 });
    // A venue that asks for the year of birth needs it from every guest; the day and month stay optional.
    const year = fields.includes("birthyear") ? parseBirthYear(birthYear) : null;
    if (year === "bad") return badDate();
    if (fields.includes("birthyear") && year === null) return Response.json({ code: "birthyear_required", error: "Please choose your year of birth." }, { status: 400 });
    // With a year, the day and month are read as a full date: 29 February in a year without one, or a day still to come, is refused.
    const dayMonth = fields.includes("birthday") ? parseBirthday(birthday) : null;
    const born = dayMonth && dayMonth !== "bad" && year !== null && dayMonth.year === null ? parseBirthday(`${dayMonth.day}/${dayMonth.month}/${year}`) : dayMonth;
    if (born === "bad") return badDate();
    const branchId = branch ? (await listBranches(venue.id)).find((b) => b.slug === branch && b.kind === "branch")?.id ?? null : null;
    const mail = email ? email.toLowerCase() : undefined;
    // One card per guest per venue, so points never split over two cards. Same answer for mobile or email: it does not
    // tell anyone which of the two is on file.
    if (await hasCardAt(venue.id, { phone, email: mail })) {
      return Response.json({ code: "already_member", error: "You already have a card here. Open it from your Wallet or saved link, or ask staff to show it again." }, { status: 409 });
    }
    const invitedBy = invite ? await cardByInvite(venue.id, invite) : null;
    const card = await createCard(venue, { name, phone, email: mail, news, birthday: born, birthYear: year, branchId, invitedBy });
    if (src === "bag") await markBagCard(venue.id, card.id);
    return Response.json({ cardId: card.id });
  } catch (err) {
    console.error("join failed", err);
    return Response.json({ code: "server", error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
