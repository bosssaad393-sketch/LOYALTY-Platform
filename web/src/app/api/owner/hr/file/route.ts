import { documentLink } from "@/lib/hrDb";
import { withOwner } from "@/lib/ownerApi";
import { fail } from "@/lib/staffApi";

/** A one-minute link to an attached document (?id= the record). Owner only: the file itself is private. */
export async function GET(request: Request) {
  return withOwner(async (staff) => {
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("Document not found.", 404);
    const url = await documentLink(staff.venueId, id);
    return url ? Response.json({ url }, { headers: { "cache-control": "no-store" } }) : fail("Document not found.", 404);
  }, true);
}
