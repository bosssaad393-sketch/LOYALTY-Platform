import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { addCategory, addItem, editItem, readMenu, removeItem } from "@/lib/table/db";
import { parsePriceFils, type Choice } from "@/lib/table/rules";

const optional = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const Fields = z.object({ nameEn: z.string().trim().min(1).max(80), nameAr: optional(80), noteEn: optional(400), noteAr: optional(400), price: z.string(), posName: z.string().trim().max(60).optional(), posGroup: z.string().trim().max(60).optional(),
  choices: z.array(z.object({ en: z.string().trim().min(1).max(40), ar: optional(40), price: z.string().trim().max(12).optional(), extra: z.boolean().optional(), group: z.number().int().min(0).max(3).optional() })).max(12).optional(),
});
type OptionIn = NonNullable<z.infer<typeof Fields>["choices"]>;
/** The dish's options as stored; null when an extra price cannot be read. */
function readChoices(list: OptionIn | undefined): Choice[] | undefined | null {
  if (!list) return undefined;
  const out: Choice[] = [];
  for (const c of list) {
    const fils = !c.price || /^0(\.0{1,3})?$/.test(c.price) ? 0 : parsePriceFils(c.price);
    if (fils === null) return null;
    out.push({ en: c.en, ar: c.ar, ...(fils ? { fils } : {}), ...(c.extra ? { extra: true } : c.group ? { g: c.group } : {}) });
  }
  return out;
}
const BAD_OPTION = "Enter each option's extra price in BHD, for example 0.300, or leave it empty.";
const Post = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("category"), nameEn: z.string().trim().min(1).max(60), nameAr: optional(60) }),
  Fields.extend({ kind: z.literal("item"), categoryId: z.uuid() }),
]);
const Patch = Fields.extend({ id: z.uuid() });
const Delete = z.object({ id: z.uuid() });

const BAD_PRICE = "Enter the price in BHD, for example 1.500.";

export async function GET() {
  return withOwner(async (staff) => Response.json({ menu: await readMenu(staff.venueId, { all: true }) }));
}

export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = Post.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Add a name, and a price for an item.");
    const d = parsed.data;
    if (d.kind === "category") {
      await addCategory(staff.venueId, d.nameEn, d.nameAr);
    } else {
      const priceFils = parsePriceFils(d.price);
      if (priceFils === null) return fail(BAD_PRICE);
      const choices = readChoices(d.choices);
      if (choices === null) return fail(BAD_OPTION);
      if (!(await addItem(staff.venueId, d.categoryId, { ...d, priceFils, choices }))) return fail("Section not found.", 404);
    }
    return Response.json({ menu: await readMenu(staff.venueId, { all: true }) });
  });
}

export async function PATCH(request: Request) {
  return withOwner(async (staff) => {
    const parsed = Patch.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Add a name and a price.");
    const priceFils = parsePriceFils(parsed.data.price);
    if (priceFils === null) return fail(BAD_PRICE);
    const choices = readChoices(parsed.data.choices);
    if (choices === null) return fail(BAD_OPTION);
    if (!(await editItem(staff.venueId, parsed.data.id, { ...parsed.data, priceFils, choices }))) return fail("Item not found.", 404);
    return Response.json({ menu: await readMenu(staff.venueId, { all: true }) });
  });
}

export async function DELETE(request: Request) {
  return withOwner(async (staff) => {
    const parsed = Delete.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the item.");
    if (!(await removeItem(staff.venueId, parsed.data.id))) return fail("Item not found.", 404);
    return Response.json({ menu: await readMenu(staff.venueId, { all: true }) });
  });
}
