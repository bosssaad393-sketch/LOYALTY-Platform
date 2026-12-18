// Which printer prints which dishes. Each printer names the menu sections it makes ("Drinks", "Shisha"); one printer
// may say "rest" and gets every section nobody else claimed. Al Roshinah: food kitchen = rest, drinks kitchen = drinks.

const norm = (s) => String(s ?? "").trim().toLowerCase();

/**
 * Splits one round over the kitchen printers. `sectionName(cat)` turns a section id into its name.
 * Answers [{ printer, lines }] for every printer with at least one dish of this round.
 */
export function routeRound(lines, printers, sectionName) {
  const kitchens = printers.filter((p) => p.role !== "receipt");
  const claimed = new Set(kitchens.flatMap((p) => (p.sections ?? []).filter((s) => s !== "rest").map(norm)));
  const out = [];
  for (const p of kitchens) {
    const mine = new Set((p.sections ?? []).map(norm));
    const rest = mine.has("rest") || !(p.sections ?? []).length;
    const take = lines.filter((l) => {
      const name = norm(sectionName(l.cat));
      return mine.has(name) || (rest && !claimed.has(name));
    });
    if (take.length) out.push({ printer: p, lines: take });
  }
  return out;
}

export const receiptPrinter = (printers) => printers.find((p) => p.role === "receipt") ?? null;
