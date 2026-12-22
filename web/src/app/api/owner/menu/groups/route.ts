import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { OptionIn, readOptions } from "@/lib/table/optionInput";
import { saveGroup, sharedGroups, venueIds } from "@/lib/table/optionsDb";
import { listStock } from "@/lib/till/stockDb";

// Shared extra groups (0063): the owner builds "Breakfast add-ons" once and puts it on many dishes. Removing a group
// switches it off (active false): dishes that had it simply stop showing it, old orders keep their saved options.

const optional = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const Group = z.object({
  id: z.uuid().optional(),
  nameEn: z.string().trim().min(1).max(60), nameAr: optional(60),
  multi: z.boolean(), min: z.number().int().min(0).max(20), max: z.number().int().min(1).max(20).nullable(),
  options: z.array(OptionIn).min(1).max(24),
  active: z.boolean().optional(),
});

const list = async (venueId: string) => [...(await sharedGroups(venueId)).values()].filter((g) => g.active !== false);

export async function GET() {
  return withOwner(async (staff) => {
    // The venue's stock items, so an extra can be linked to what it uses (0051). Empty when stock is not set up.
    const stock = ((await listStock(staff.venueId))?.items ?? []).filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, unit: s.unit }));
    return Response.json({ groups: await list(staff.venueId), stock });
  });
}

export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = Group.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Give the group a name and at least one option.");
    const g = parsed.data;
    // A "choose one" group is always one answer; options of a group are add-ons or answers, never sizes.
    const options = readOptions(g.options.map((o) => ({ ...o, kind: o.kind === "no" ? "no" : g.multi ? "extra" : "one" })), await venueIds(staff.venueId));
    if (!options) return fail("Enter each option's extra price in BHD, for example 0.300, or leave it empty.");
    const max = g.multi ? g.max : 1;
    if (max !== null && g.min > max) return fail("The fewest picks cannot be more than the most.");
    const r = await saveGroup(staff.venueId, { id: g.id, nameEn: g.nameEn, nameAr: g.nameAr, multi: g.multi, min: g.multi ? g.min : Math.min(g.min, 1), max, options: options.map(({ extra, g: _g, ...o }) => { void extra; void _g; return o; }), active: g.active });
    if (r === "not_ready") return fail("Shared groups need the 0063 database update first.", 409);
    if (r === "not_found") return fail("Group not found.", 404);
    return Response.json({ groups: await list(staff.venueId) });
  });
}
