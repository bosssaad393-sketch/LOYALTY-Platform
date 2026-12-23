// The board the tills see while the internet is down: the last copy from the cloud, with every step the hub took
// since then laid on top (new rounds, served rounds, paid bills). Pure: no network, no files, so it can be tested.

const clone = (x) => JSON.parse(JSON.stringify(x));

/** Every dish on the menu by id, with its section. */
export function menuIndex(board) {
  const m = new Map();
  for (const s of board?.menu ?? []) for (const i of s.items ?? []) m.set(i.id, { ...i, section: { id: s.id, name: s.name } });
  return m;
}

/** A dish line priced like the cloud does: the dish price plus the options picked. */
export function priceLine(dish, item) {
  const opts = (item.opts ?? []).map((k) => dish.choices?.[k]).filter(Boolean);
  // A size's price replaces the dish price; every other option adds to it (rules.ts, unitPrice).
  const unit = (opts.find((c) => c.size)?.fils ?? dish.priceFils) + opts.reduce((s, c) => s + (c.size ? 0 : Number(c.fils) || 0), 0);
  const optText = opts.map((c) => (c.no ? `NO ${c.en}` : c.en)).join(", ");
  return { name: dish.name, nameAr: dish.nameAr ?? null, qty: item.qty, priceFils: unit, note: [optText, item.note].filter(Boolean).join(" / ") || null, cat: dish.section?.id ?? null };
}

/** Checks a round against the copy of the menu. null = fine, else why not. */
export function roundProblem(board, items) {
  const menu = menuIndex(board);
  for (const i of items) {
    const d = menu.get(i.id);
    if (!d) return "A dish is not on the menu any more.";
    if (d.available === false) return "Something in this order is sold out.";
  }
  return null;
}

const LOCAL = "00000000-0000-4000-8000-";
export const localTabId = (tableId) => `${LOCAL}${tableId.replace(/-/g, "").slice(-12)}`;
/** A bill opened here while the internet was down: the cloud knows it under another id. */
export const isLocalTab = (id) => id.startsWith(LOCAL);

/** `known`: references of rounds the snapshot has already. `tax`: the venue's VAT rule; when prices do not include VAT, a new round adds its VAT to the bill. */
export function overlay(snapshot, steps, now = new Date().toISOString(), tax = null, known = new Set()) {
  if (!snapshot) return null;
  const b = clone(snapshot);
  b.now = now;
  b.offline = true;
  const menu = menuIndex(b);
  const labelOf = new Map([...(b.tables ?? []), ...(b.away ?? [])].map((t) => [t.id, t.label]));
  const tabOf = (label) => b.tabs.find((t) => t.table === label);
  const paid = new Set();
  for (const s of steps) {
    if (s.kind === "round") {
      // On the snapshot's bill already, unless that bill was paid here first: then it is the next guests' round.
      if (known.has(s.ref) && !paid.has(s.tableId)) continue;
      const label = labelOf.get(s.tableId);
      if (!label) continue;
      const lines = s.items.map((i) => (menu.get(i.id) ? priceLine(menu.get(i.id), i) : null)).filter(Boolean);
      const net = lines.reduce((n, l) => n + l.priceFils * l.qty, 0);
      const sum = tax && tax.rateBp != null && !tax.inclusive ? net + vatOf(net, tax.rateBp, false) : net;
      let tab = tabOf(label);
      if (!tab) {
        tab = { id: localTabId(s.tableId), table: label, openedAt: s.at, totalFils: 0, paidFils: 0, balanceFils: 0, paying: false, pointsTo: null, canClose: true, lines: [] };
        b.tabs.push(tab);
      }
      tab.totalFils += sum;
      tab.balanceFils += sum;
      tab.canClose = true;
      tab.bill = null;
      tab.lines = tab.lines ?? [];
      for (const l of lines) {
        const same = tab.lines.find((x) => x.name === l.name && x.priceFils === l.priceFils);
        if (same) same.qty += l.qty;
        else tab.lines.push({ name: l.name, nameAr: l.nameAr, qty: l.qty, priceFils: l.priceFils });
      }
      b.orders.push({ id: s.localId, table: label, status: "new", source: "staff", at: s.at, acceptedAt: null, readyMinutes: null, lines: lines.map((l) => ({ name: l.name, nameAr: l.nameAr, qty: l.qty, note: l.note })) });
    } else if (s.kind === "serve") {
      const id = s.orderId ?? s.localOrderId;
      const o = b.orders.find((x) => x.id === id);
      b.orders = b.orders.filter((x) => x.id !== id);
      if (o) (b.served ??= []).push({ id: o.id, table: o.table, at: s.at, lines: o.lines });
    } else if (s.kind === "close") {
      paid.add(s.tableId);
      const label = labelOf.get(s.tableId);
      if (b.away) b.away = b.away.filter((a) => a.id !== s.tableId);
      b.tabs = b.tabs.filter((t) => t.table !== label);
      b.orders = b.orders.filter((o) => o.table !== label);
      b.calls = (b.calls ?? []).filter((c) => c.table !== label);
      b.served = (b.served ?? []).filter((o) => o.table !== label);
    }
  }
  return b;
}

/** VAT inside a total (prices include VAT) or on top of it, in fils, like the cloud's money rules. */
export function vatOf(totalFils, rateBp, inclusive) {
  if (rateBp == null) return null;
  return inclusive ? Math.round((totalFils * rateBp) / (10000 + rateBp)) : Math.round((totalFils * rateBp) / 10000);
}
