import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { addCategory, addItem, addedItemId, editItem, readMenu, removeItem } from "@/lib/table/db";
import { parsePriceFils } from "@/lib/table/rules";
import { OptionIn, readDishSetup, readOptions, SetupIn } from "@/lib/table/optionInput";
import { saveSetup, sharedGroups, venueIds } from "@/lib/table/optionsDb";

/** The options and set-up as stored, with only this venue's own sections, stock, groups and dishes kept. */
async function readExtras(venueId: string, d: { choices?: z.infer<typeof OptionIn>[]; setup?: z.infer<typeof SetupIn> }) {
  const ids = await venueIds(venueId);
  const choices = readOptions(d.choices, ids);
  const setup = d.setup ? readDishSetup(d.setup, { groups: new Set((await sharedGroups(venueId)).keys()), items: ids.items }) : undefined;
  return { choices, setup };
}

const optional = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const Fields = z.object({ nameEn: z.string().trim().min(1).max(80), nameAr: optional(80), noteEn: optional(400), noteAr: optional(400), price: z.string(), posName: z.string().trim().max(60).optional(), posGroup: z.string().trim().max(60).optional(),
  choices: z.array(OptionIn).max(24).optional(),
  /** 0063: shared groups, the "add a drink?" prompt, allergens. */
  setup: SetupIn.optional(),
});
const BAD_OPTION = "Enter each option's extra price in BHD, for example 0.300, or leave it empty. A size needs its price.";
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
      const { choices, setup } = await readExtras(staff.venueId, d);
      if (choices === null) return fail(BAD_OPTION);
      if (!(await addItem(staff.venueId, d.categoryId, { ...d, priceFils, choices }))) return fail("Section not found.", 404);
      const id = setup ? await addedItemId(staff.venueId, d.categoryId, d.nameEn) : null;
      if (setup && id) await saveSetup(staff.venueId, id, setup);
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
    const { choices, setup } = await readExtras(staff.venueId, parsed.data);
    if (choices === null) return fail(BAD_OPTION);
    if (!(await editItem(staff.venueId, parsed.data.id, { ...parsed.data, priceFils, choices }))) return fail("Item not found.", 404);
    // A database without 0063 saves the dish and its own options; the set-up waits for the migration.
    if (setup) await saveSetup(staff.venueId, parsed.data.id, setup);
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
