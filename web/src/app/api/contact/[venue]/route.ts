import { getVenue } from "@/lib/supabase";
import { venueContact, vcard } from "@/lib/contact";
import { kitBase } from "@/lib/table/qrKit";
import { readLinks } from "@/lib/venueLinks";
import { listBranches } from "@/lib/branchesDb";

/**
 * "Save Contact": the venue's contact card as a .vcf file, which a phone opens in its own "add contact" screen.
 * A venue with branches gives ONE branch's card: `?b=<slug>` when that is one of its own branches, else its first
 * branch (for Al Roshinah: Sanad). The card is that branch's, and the numbers of the venue's other places follow
 * under their own names. Switched-off places are left out.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/contact/[venue]">) {
  const { venue: slug } = await params;
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return new Response("Not found", { status: 404 });
  const venue = await getVenue(slug);
  if (!venue) return new Response("Not found", { status: 404 });
  const h = request.headers;
  const base = kitBase(process.env.PUBLIC_BASE_URL, h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto"));
  const asked = new URL(request.url).searchParams.get("b") ?? "";
  const [{ instagram }, branches] = await Promise.all([readLinks(venue.id), listBranches(venue.id).catch(() => [])]);
  const own = branches.filter((b) => b.kind === "branch");
  const place = own.find((b) => b.slug === asked) ?? own[0] ?? null;
  // Every other place of the venue, sister counters included, as a labelled number (Saad, 2026-12-01).
  const others = branches.filter((b) => b.id !== place?.id).map((b) => ({ name: b.name, phone: b.phone }));
  return new Response(vcard(venue.name, venueContact(), base, instagram, place, others), {
    headers: {
      "content-type": "text/vcard; charset=utf-8",
      "content-disposition": `attachment; filename="${slug}.vcf"`,
      "cache-control": "no-store",
    },
  });
}
