import { mkdtempSync, readFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { kitchenTicket, printable, receiptTicket } from "../../hub/lib/escpos.mjs";
import { routeRound } from "../../hub/lib/routing.mjs";
import { Journal } from "../../hub/lib/journal.mjs";
import { KEEP_MS, Paper } from "../../hub/lib/paper.mjs";
import { overlay, roundProblem, vatOf } from "../../hub/lib/overlay.mjs";
import { forwardHeaders, keepable, rewriteSetCookie } from "../../hub/lib/proxy.mjs";

// The venue hub on the venue PC (hub/): printer bytes, food/drinks routing, the journal that survives a power cut,
// the board it shows with no internet, and how it passes requests on. Invented data.

const printers = [
  { name: "Food kitchen", host: "x", sections: ["rest"] },
  { name: "Drinks", host: "y", sections: ["Hot drinks", "cold drinks"] },
  { name: "Counter", host: "z", role: "receipt" },
];
const names = new Map([["c1", "Breakfast"], ["c2", "Hot drinks"], ["c3", "Cold drinks"]]);

describe("hub printing", () => {
  it("sends each dish to its kitchen: drinks to the bar, everything else to food; the receipt printer gets none", () => {
    const lines = [{ name: "Shakshooka", qty: 1, cat: "c1" }, { name: "Karak", qty: 2, cat: "c2" }, { name: "Mojito", qty: 1, cat: "c3" }, { name: "Mystery", qty: 1, cat: null }];
    const r = routeRound(lines, printers, (c) => names.get(c) ?? "");
    expect(r.map((x) => [x.printer.name, x.lines.map((l) => l.name)])).toEqual([["Food kitchen", ["Shakshooka", "Mystery"]], ["Drinks", ["Karak", "Mojito"]]]);
    // A round with only drinks prints nothing in the food kitchen.
    expect(routeRound([lines[1]], printers, (c) => names.get(c) ?? "").map((x) => x.printer.name)).toEqual(["Drinks"]);
  });
  it("writes ESC/POS: starts clean, has the table and dishes, ends with a cut", () => {
    const b = kitchenTicket({ printer: "Drinks", venue: "Cafe", table: "O-5", no: 2, at: "2026-12-18T17:05:00Z", lines: [{ name: "Karak", qty: 2, note: "less sugar" }] });
    expect([...b.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    const text = b.toString("latin1");
    expect(text).toContain("TABLE O-5");
    expect(text).toContain("Round 2  20:05");
    expect(text).toContain("2 x Karak");
    expect(text).toContain("> less sugar");
    expect([...b.subarray(-4)]).toEqual([0x1d, 0x56, 0x42, 0x00]);
    expect(printable("كرك × 2 – tea")).toBe("??? x 2 - tea");
  });
  it("prints an offline receipt with the VAT inside the total and the change", () => {
    const text = receiptTicket({ venue: "Cafe", vatNumber: "200000000000003", table: "4", lines: [{ name: "Tea", qty: 2, priceFils: 550 }], totalFils: 1100, vatFils: vatOf(1100, 1000, true), rateBp: 1000, paid: true, method: "cash", tenderedFils: 2000, at: "2026-12-18T17:05:00Z" }).toString("latin1");
    expect(text).toContain("SIMPLIFIED TAX INVOICE");
    expect(text).toContain("Offline - receipt number given on sync");
    expect(text).toMatch(/TOTAL +BHD 1\.100/);
    expect(text).toMatch(/incl\. VAT 10% +BHD 0\.100/);
    expect(text).toMatch(/Change +BHD 0\.900/);
  });
});

describe("hub journal", () => {
  it("keeps steps across a restart, skips a half-written line, and forgets answered ones only when all are answered", () => {
    const f = join(mkdtempSync(join(tmpdir(), "hub-")), "journal.jsonl");
    const j = new Journal(f);
    expect(j.add({ kind: "round", ref: "ref-00000001", at: "t" })).toBe(true);
    expect(j.add({ kind: "round", ref: "ref-00000001", at: "t" })).toBe(false);
    j.add({ kind: "close", ref: "ref-00000002", at: "t" });
    appendFileSync(f, '{"kind":"rou');
    const again = new Journal(f);
    expect(again.pending().map((e) => e.ref)).toEqual(["ref-00000001", "ref-00000002"]);
    again.ack("ref-00000001", "placed x");
    again.compact();
    expect(new Journal(f).pending().map((e) => e.ref)).toEqual(["ref-00000002"]);
    again.ack("ref-00000002", "refused: no open bill");
    expect(again.refused().map((e) => e.result)).toEqual(["refused: no open bill"]);
    again.compact();
    expect(readFileSync(f, "utf8")).toBe("");
  });
});

describe("hub board with no internet", () => {
  const snap = {
    tables: [{ id: "aaaaaaaa-0000-4000-8000-000000000001", label: "1" }, { id: "aaaaaaaa-0000-4000-8000-000000000002", label: "2" }],
    tabs: [{ id: "tab-1", table: "1", openedAt: "t", totalFils: 1000, paidFils: 0, balanceFils: 1000, paying: false, pointsTo: null, canClose: true, lines: [{ name: "Tea", qty: 2, priceFils: 500 }] }],
    orders: [{ id: "ord-1", table: "1", status: "ready", source: "guest", at: "t", acceptedAt: null, readyMinutes: null, lines: [] }],
    calls: [{ id: "c", table: "1", kind: "bill", at: "t" }],
    cardPaid: [],
    menu: [{ id: "m1", name: "Drinks", items: [{ id: "d1", name: "Tea", priceFils: 500, available: true }, { id: "d2", name: "Latte", priceFils: 1500, available: false, choices: [{ en: "Oat milk", fils: 300, extra: true }] }] }],
  };
  it("adds a round to a new bill, serves a round, and takes a paid table off the board", () => {
    const b = overlay(snap, [
      { kind: "round", ref: "r1", at: "t", tableId: "aaaaaaaa-0000-4000-8000-000000000002", items: [{ id: "d1", qty: 3 }], localId: "loc-1" },
      { kind: "serve", ref: "s1", at: "t", orderId: "ord-1" },
    ]);
    expect(b.tabs.find((t) => t.table === "2")).toMatchObject({ totalFils: 1500, balanceFils: 1500, lines: [{ name: "Tea", qty: 3, priceFils: 500 }] });
    expect(b.orders.map((o) => [o.id, o.status])).toEqual([["loc-1", "new"]]);
    const closed = overlay(snap, [{ kind: "close", ref: "c1", at: "t", tableId: "aaaaaaaa-0000-4000-8000-000000000001", method: "cash", totalFils: 1000 }]);
    expect(closed.tabs).toEqual([]);
    expect(closed.calls).toEqual([]);
    // The cloud's copy is never changed.
    expect(snap.tabs).toHaveLength(1);
  });
  it("adds VAT on top when prices do not include it, and refuses sold-out or unknown dishes", () => {
    const b = overlay(snap, [{ kind: "round", ref: "r1", at: "t", tableId: "aaaaaaaa-0000-4000-8000-000000000001", items: [{ id: "d1", qty: 2 }], localId: "l" }], "t", { rateBp: 1000, inclusive: false });
    expect(b.tabs[0].totalFils).toBe(1000 + 1100);
    expect(roundProblem(snap, [{ id: "d2", qty: 1 }])).toMatch(/sold out/);
    expect(roundProblem(snap, [{ id: "nope", qty: 1 }])).toMatch(/not on the menu/);
    expect(roundProblem(snap, [{ id: "d1", qty: 1 }])).toBeNull();
  });
});

describe("hub passing requests on", () => {
  it("drops Secure and the domain from cookies, so a till on the venue Wi-Fi keeps its sign-in", () => {
    expect(rewriteSetCookie("loyalty_staff=abc; Path=/; Max-Age=60; HttpOnly; SameSite=Lax; Secure; Domain=orbyn.co")).toBe("loyalty_staff=abc; Path=/; Max-Age=60; HttpOnly; SameSite=Lax");
  });
  it("tells the cloud the request is for itself, and keeps only the till's pages and files", () => {
    const h = forwardHeaders({ host: "192.168.1.10:8787", origin: "http://192.168.1.10:8787", referer: "http://192.168.1.10:8787/staff/till", cookie: "a=b", "content-length": "5" }, "https://roshinah.orbyn.co");
    expect(h).toEqual({ origin: "https://roshinah.orbyn.co", referer: "https://roshinah.orbyn.co/staff/till", cookie: "a=b" });
    expect(keepable("/staff/waiter")).toBe(true);
    expect(keepable("/device")).toBe(true);
    expect(keepable("/venues/roshinah/menu/001-s.webp")).toBe(true);
    expect(keepable("/_next/static/chunks/a.js")).toBe(true);
    expect(keepable("/owner")).toBe(false);
    expect(keepable("/api/staff/board")).toBe(false);
  });
});

describe("tickets a printer did not take", () => {
  it("keeps them through a restart and prints each once, in order, when the printer is back", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "hub-")), "unprinted.json");
    const food = { name: "Food" }, drinks = { name: "Drinks" }, out = [];
    let on = false;
    const send = async (p, b) => { if (p.name === "Food" && !on) return false; out.push(p.name + ":" + b.toString()); return true; };
    const first = new Paper(file, send);
    expect(await first.print(food, Buffer.from("1"))).toBe(false);
    expect(await first.print(drinks, Buffer.from("a"))).toBe(true); // the other printer does not wait
    await first.retry();
    on = true;
    await first.print(food, Buffer.from("2")); // back on, but round 1 still waits: 2 goes behind it
    const again = new Paper(file, send); // the PC restarted
    await again.retry();
    await again.retry();
    expect(out).toEqual(["Drinks:a", "Food:1", "Food:2"]);
    expect(new Paper(file, send).waiting).toEqual([]);
  });
  it("drops a ticket from hours ago instead of printing it", async () => {
    const out = [];
    let on = false;
    const p = new Paper(join(mkdtempSync(join(tmpdir(), "hub-")), "u.json"), async (_, b) => { if (on) out.push(b.toString()); return on; });
    await p.print({ name: "Food" }, Buffer.from("old"), 0);
    on = true;
    await p.retry(KEEP_MS + 1);
    expect(out).toEqual([]);
    expect(p.waiting).toEqual([]);
  });
});
