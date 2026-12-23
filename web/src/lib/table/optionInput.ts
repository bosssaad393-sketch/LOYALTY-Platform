// What the owner's editor sends for options (dish options and shared groups, 0043 + 0063), checked and turned into
// the stored Choice shape. Pure, so it is tested on its own. Prices are typed by the owner in BHD; nothing is guessed.
import { z } from "zod";
import { ALLERGENS, parsePriceFils, type Choice, type DishSetup } from "./rules";

const optional = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
export const OptionIn = z.object({
  en: z.string().trim().min(1).max(40), ar: optional(40), price: z.string().trim().max(12).optional(),
  /** size = its price is the dish price; one / two = an answer to question 1 or 2; extra = add-on; no = free removal. */
  kind: z.enum(["size", "one", "two", "extra", "no"]).optional(),
  // The 0043 editor's fields, still accepted.
  extra: z.boolean().optional(), group: z.number().int().min(0).max(3).optional(),
  /** An extra can be had up to this many times. */
  max: z.number().int().min(1).max(10).optional(),
  /** Menu section (station) that makes this extra; checked against the venue's sections by the caller. */
  cat: z.uuid().optional(),
  /** Stock it uses each time; stock ids checked against the venue's stock by the caller. */
  use: z.array(z.object({ s: z.uuid(), q: z.number().positive().max(100000) })).max(4).optional(),
});
export type OptionInput = z.infer<typeof OptionIn>;

export const SetupIn = z.object({
  groups: z.array(z.uuid()).max(12).optional(),
  prompt: z.object({ en: z.string().trim().max(60), ar: optional(60), ids: z.array(z.uuid()).max(8) }).nullable().optional(),
  allergens: z.array(z.enum(ALLERGENS)).max(ALLERGENS.length).optional(),
});

const zeroOrPrice = (p: string | undefined) => (!p || /^0(\.0{1,3})?$/.test(p) ? 0 : parsePriceFils(p));

/**
 * The options as stored, or null when a price cannot be read (a size needs a price). `known` = the venue's own section
 * and stock ids: anything else is dropped, so an option can never point at another venue's data.
 */
export function readOptions(list: OptionInput[] | undefined, known: { cats?: ReadonlySet<string>; stock?: ReadonlySet<string> } = {}): Choice[] | undefined | null {
  if (!list) return undefined;
  const out: Choice[] = [];
  for (const c of list) {
    const kind = c.kind ?? (c.extra ? "extra" : c.group ? "two" : "one");
    const fils = kind === "no" ? 0 : zeroOrPrice(c.price);
    if (fils === null || (kind === "size" && !fils)) return null;
    const use = (c.use ?? []).filter((u) => known.stock?.has(u.s));
    out.push({
      en: c.en, ar: c.ar, ...(fils ? { fils } : {}),
      ...(kind === "extra" || kind === "no" ? { extra: true } : kind === "two" ? { g: 1 } : {}),
      ...(kind === "size" ? { size: true } : {}), ...(kind === "no" ? { no: true } : {}),
      ...(kind === "extra" && c.max && c.max > 1 ? { max: c.max } : {}),
      ...(c.cat && known.cats?.has(c.cat) && (kind === "extra") ? { cat: c.cat } : {}),
      ...(use.length ? { use } : {}),
    });
  }
  // Sizes are a question of their own, asked first: the dish's other questions move down one.
  if (out.some((c) => c.size)) return out.map((c) => (c.size || c.extra ? c : { ...c, g: (c.g ?? 0) + 1 }));
  return out;
}

/** The dish's set-up as stored, ids kept only when they are this venue's. */
export function readDishSetup(s: z.infer<typeof SetupIn>, known: { groups: ReadonlySet<string>; items: ReadonlySet<string> }): DishSetup {
  const prompt = s.prompt && s.prompt.en && s.prompt.ids.filter((id) => known.items.has(id)).length
    ? { en: s.prompt.en, ar: s.prompt.ar, ids: s.prompt.ids.filter((id) => known.items.has(id)) } : null;
  return {
    ...(s.groups?.filter((g) => known.groups.has(g)).length ? { groups: s.groups.filter((g) => known.groups.has(g)) } : {}),
    ...(prompt ? { prompt } : {}),
    ...(s.allergens?.length ? { allergens: s.allergens } : {}),
  };
}
