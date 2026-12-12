/**
 * The staff board's orders, as one ticket per table (Saad, 2026-12-12: "they need to be more organised").
 * Every round still waiting at a table goes on that table's ticket, numbered in the order it came in; inside each
 * round the dishes sit under their menu section (in menu order), and the same dish with the same note is one line.
 * The table that has waited longest comes first. Pure: the board's data in, what to draw out.
 */

export type TicketLine = { name: string; nameAr?: string | null; qty: number; note: string | null; /** The dish's menu section id. */ cat?: string | null };
export type TicketRound = { id: string; table: string; at: string; status: string; lines: TicketLine[] };
export type TicketSection = { cat: string | null; lines: TicketLine[] };
export type TicketRoundOut = { id: string; at: string; status: string; /** 1 for the table's first round of the visit. */ no: number; sections: TicketSection[]; items: number };
export type TableTicket = { table: string; /** When the oldest round still waiting came in. */ since: string; rounds: TicketRoundOut[]; items: number };

/** Lines under their menu section, sections in menu order (unknown ones last), the same dish and note added up. */
export function sectionLines(lines: TicketLine[], catOrder: string[]): TicketSection[] {
  const rank = (cat: string | null | undefined) => {
    const i = cat ? catOrder.indexOf(cat) : -1;
    return i === -1 ? catOrder.length : i;
  };
  const merged = new Map<string, TicketLine>();
  for (const l of lines) {
    const note = l.note?.trim() || null;
    const key = `${l.cat ?? ""}|${l.name}|${note ?? ""}`;
    const had = merged.get(key);
    if (had) had.qty += l.qty;
    else merged.set(key, { name: l.name, nameAr: l.nameAr ?? null, qty: l.qty, note, cat: l.cat ?? null });
  }
  const out = new Map<string, TicketSection>();
  for (const l of merged.values()) {
    const cat = l.cat && catOrder.includes(l.cat) ? l.cat : null;
    const key = cat ?? "";
    const sec = out.get(key) ?? { cat, lines: [] };
    sec.lines.push(l);
    out.set(key, sec);
  }
  return [...out.values()].sort((a, b) => rank(a.cat) - rank(b.cat));
}

/**
 * One ticket per table. `servedBefore` is how many rounds each table already had served on its open bill, so a
 * table's second round says "Round 2" even after the first went out.
 */
export function tableTickets(rounds: TicketRound[], catOrder: string[], servedBefore: Map<string, number> = new Map()): TableTicket[] {
  const byTable = new Map<string, TicketRound[]>();
  for (const r of [...rounds].sort((a, b) => a.at.localeCompare(b.at))) {
    const list = byTable.get(r.table) ?? [];
    list.push(r);
    byTable.set(r.table, list);
  }
  const tickets: TableTicket[] = [];
  for (const [table, list] of byTable) {
    const first = servedBefore.get(table) ?? 0;
    const out = list.map((r, i) => {
      const sections = sectionLines(r.lines, catOrder);
      return { id: r.id, at: r.at, status: r.status, no: first + i + 1, sections, items: sections.reduce((n, s) => n + s.lines.reduce((m, l) => m + l.qty, 0), 0) };
    });
    tickets.push({ table, since: list[0].at, rounds: out, items: out.reduce((n, r) => n + r.items, 0) });
  }
  // Longest wait first; the same wait keeps the tables in name order.
  return tickets.sort((a, b) => a.since.localeCompare(b.since) || a.table.localeCompare(b.table));
}

/** How many rounds each table already had served, from the board's `served` list. */
export function servedCounts(served: { table: string }[] | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of served ?? []) out.set(s.table, (out.get(s.table) ?? 0) + 1);
  return out;
}
