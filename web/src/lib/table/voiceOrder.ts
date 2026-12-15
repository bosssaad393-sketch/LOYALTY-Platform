// The voice assistant at a table (components/TalkRow.tsx). Pure rules, no browser and no database, so each is tested.
// She never sees ids or decides prices: she names dishes by the number she was given at the start of the call, and
// every answer she hears back is the order as the page holds it. The server still prices and checks the order when it
// is sent (lib/table/rules.ts priceCart).
import { filsText } from "./rules";

export type VoiceItem = { id: string; nameEn: string; nameAr: string | null; priceFils: number; available: boolean };
export type VoiceMenu = { nameEn: string; items: VoiceItem[] }[];
export type VoiceCart = { qty: Record<string, number>; notes: Record<string, string> };
export const VOICE_MAX_QTY = 20;
export const VOICE_NOTE_MAX = 120;

/** Dish numbers for one call: 1, 2, 3 in menu order. Fixed when the call starts, so a number never changes meaning mid-call. */
export function voiceNumbers(menu: VoiceMenu): string[] {
  return menu.flatMap((c) => c.items.map((i) => i.id));
}

/** What she is told when a call starts on a table's ordering page: where she is, the rules, and the numbered menu. */
export function voiceBrief(menu: VoiceMenu, tableLabel: string, cart: VoiceCart): string {
  let n = 0;
  const lines = menu.map((c) => `${c.nameEn}: ${c.items.map((i) => `${++n}. ${i.nameEn}${i.nameAr ? ` (${i.nameAr})` : ""} ${filsText(i.priceFils)}${i.available ? "" : " SOLD OUT"}`).join("; ")}`);
  return [
    `TABLE ORDER MODE. The guest is sitting at table ${tableLabel} and can order through you now.`,
    "This is the live menu, with the number of each dish. Use these numbers with update_order. Prices are in Bahraini dinars. A dish marked SOLD OUT cannot be ordered.",
    ...lines,
    voiceSummary(menu, cart),
  ].join("\n");
}

/** The order as the screen shows it, in one sentence she can rely on. */
export function voiceSummary(menu: VoiceMenu, cart: VoiceCart): string {
  const picked = menu.flatMap((c) => c.items).filter((i) => i.available && (cart.qty[i.id] ?? 0) > 0);
  if (!picked.length) return "The order on the guest's screen is empty.";
  const total = picked.reduce((sum, i) => sum + i.priceFils * cart.qty[i.id], 0);
  const parts = picked.map((i) => `${cart.qty[i.id]} x ${i.nameEn}${cart.notes[i.id] ? ` (note: ${cart.notes[i.id]})` : ""}`);
  return `The order on the guest's screen now: ${parts.join(", ")}. Total BHD ${filsText(total)}. Nothing has been sent yet.`;
}

/**
 * Applies what she asked for. A number she was never given, a sold-out dish or a silly quantity changes nothing for
 * that line and is named in the answer, so she tells the guest instead of believing it worked.
 */
export function voiceUpdate(menu: VoiceMenu, numbers: string[], cart: VoiceCart, items: { number: number; quantity: number; note?: string }[]): { cart: VoiceCart; reply: string } {
  const byId = new Map(menu.flatMap((c) => c.items).map((i) => [i.id, i]));
  const qty = { ...cart.qty };
  const notes = { ...cart.notes };
  const problems: string[] = [];
  if (!items.length) problems.push("No dish numbers were understood: nothing changed.");
  for (const it of items) {
    const id = numbers[it.number - 1];
    const dish = id ? byId.get(id) : undefined;
    if (!dish) { problems.push(`There is no dish number ${it.number}.`); continue; }
    if (!Number.isInteger(it.quantity) || it.quantity < 0 || it.quantity > VOICE_MAX_QTY) { problems.push(`${dish.nameEn}: the quantity must be 0 to ${VOICE_MAX_QTY}.`); continue; }
    if (it.quantity > 0 && !dish.available) { problems.push(`${dish.nameEn} is sold out and was not added.`); continue; }
    if (it.quantity === 0) { delete qty[id]; delete notes[id]; continue; }
    qty[id] = it.quantity;
    const note = it.note?.trim().slice(0, VOICE_NOTE_MAX);
    if (note) notes[id] = note;
    else if (it.note !== undefined) delete notes[id];
  }
  const next = { qty, notes };
  return { cart: next, reply: [...problems, voiceSummary(menu, next)].join(" ") };
}

/** The lines to send: what is picked and still available, each with its note. */
export function voiceLines(menu: VoiceMenu, cart: VoiceCart): { id: string; qty: number; note?: string }[] {
  return menu.flatMap((c) => c.items).filter((i) => i.available && (cart.qty[i.id] ?? 0) > 0).map((i) => ({ id: i.id, qty: cart.qty[i.id], ...(cart.notes[i.id] ? { note: cart.notes[i.id] } : {}) }));
}
