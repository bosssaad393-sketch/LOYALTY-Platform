import { afterEach, describe, expect, it, vi } from "vitest";
import { readOutbox, type Queued } from "../src/app/staff/till/outbox";
import type { BoardMenuSection } from "../src/app/staff/till/tillState";
import { kitchenLines, restoreKept, roundDone, sendRef, unprinted } from "../src/lib/table/localPrint";
import { memStorage } from "./helpers/memStorage";

// A round's ticket handed to the Orbyn app (window.OrbynApp) at the tap. Invented menu.
const BURGER = "11111111-1111-4111-8111-111111111111", TEA = "22222222-2222-4222-8222-222222222222", T1 = "33333333-3333-4333-8333-333333333333";
const menu: BoardMenuSection[] = [
  { id: "grill", name: "Grills", items: [{ id: BURGER, name: "Burger", nameAr: "برجر", priceFils: 2000, available: true, choices: [
    { en: "Onion", ar: "بصل", no: true, extra: true }, { en: "Cheese", ar: "جبن", fils: 300, extra: true, max: 2 }, { en: "Karak", ar: "كرك", fils: 400, extra: true, cat: "drinks" },
  ] }] },
  { id: "drinks", name: "Drinks", items: [{ id: TEA, name: "Tea", nameAr: "شاي", priceFils: 600, available: true }] },
];
type Job = { key: string; q?: Queued; order?: { table: string; lines: { name: string }[] }; sections?: unknown; notice?: { table: string; removed: unknown[] } };
function app(answer: boolean | (() => boolean), kept = "[]") {
  const jobs: Job[] = [], offline: boolean[] = [], closed: string[] = [];
  vi.stubGlobal("OrbynApp", {
    print: (json: string, off: boolean) => { const j = JSON.parse(json) as Job; jobs.push(j); offline.push(off); return j.order ? (typeof answer === "function" ? answer() : answer) : true; },
    closed: (ref: string) => { closed.push(ref); }, kept: () => kept, waiting: () => 3,
  });
  return { jobs, offline, closed };
}
type Items = Parameters<typeof sendRef>[0]["body"]["items"];
const send = (items: Items, offline = false) => sendRef({ body: { tableId: T1, items }, label: "Table 5", table: "5", menu, venue: "Cafe", offline });
afterEach(() => vi.unstubAllGlobals());

describe("the kitchen's lines", () => {
  it("are English, with a removal marked NO and a routed drink in the drinks section", () => {
    expect(kitchenLines([{ id: BURGER, qty: 2, opts: [0, 1, 1, 2], note: "well done" }], menu)).toEqual([
      { qty: 2, name: "Burger", note: "well done", options: [{ en: "Onion", qty: 1, no: true }, { en: "Cheese", qty: 2, no: false }], cat: "grill" },
      { qty: 2, name: "+ Karak", note: "Burger", options: [{ en: "Karak", qty: 1, no: false }], cat: "drinks" },
    ]);
  });
});

it("the kitchen's paper has the typed note in full, however long the extras are", () => {
  const extras = ["Grilled halloumi slices", "Sun dried tomatoes", "Caramelised mushrooms", "Smoked beef bacon strips", "Spicy garlic mayonnaise"];
  const long: BoardMenuSection[] = [{ id: "grill", name: "Grills", items: [{ ...menu[0].items[0], choices: extras.map((en) => ({ en, ar: null, fils: 100, extra: true })) }] }];
  const [l] = kitchenLines([{ id: BURGER, qty: 1, opts: [0, 1, 2, 3, 4], note: "NUT ALLERGY - no nuts at all" }], long);
  expect(l.note).toBe("NUT ALLERGY - no nuts at all");
  expect(l.options.map((o) => o.en)).toEqual(extras);
});

describe("who prints a round", () => {
  it("this handheld, once the app has the ticket: the same reference in the queue, the order and the job", () => {
    const { jobs, offline } = app(true);
    const q = send([{ id: TEA, qty: 1 }], true);
    expect(q.ref).toMatch(/^dp-[A-Za-z0-9-]{8,61}$/);
    expect(q).toMatchObject({ path: "add", body: { tableId: T1, clientRef: q.ref, ticket: { lines: [{ qty: 1, name: "Tea", cat: "drinks" }] } } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ key: q.ref, q, venue: "Cafe", order: { table: "5", lines: [{ name: "Tea" }] }, sections: [{ id: "grill", name: "Grills" }, { id: "drinks", name: "Drinks" }] });
    expect(offline).toEqual([true]);
  });

  it.each([["says no", false], ["breaks", () => { throw new Error("bridge"); }]] as const)("not this handheld when the app %s: a plain reference, and the app still keeps the order", (_what, answer) => {
    const { jobs } = app(answer);
    const q = send([{ id: TEA, qty: 1 }]);
    expect(q.ref).not.toMatch(/^dp-/);
    expect(jobs[1]).toEqual({ key: q.ref, q });
  });

  it("nobody yet when every line is held; a mixed round prints without its held lines", () => {
    const { jobs } = app(true);
    const held = send([{ id: TEA, qty: 1, hold: true }]);
    expect(held.ref).not.toMatch(/^dp-/);
    expect(held.body.ticket).toBeUndefined();
    expect(jobs).toEqual([{ key: held.ref, q: held }]);
    send([{ id: TEA, qty: 1 }, { id: BURGER, qty: 1, hold: true }]);
    expect(jobs[1].order!.lines.map((l) => l.name)).toEqual(["Tea"]);
  });

  it("not this browser: no app, or one that lacks a method", () => {
    expect(send([{ id: TEA, qty: 1 }]).ref).not.toMatch(/^dp-/);
    vi.stubGlobal("OrbynApp", { print: () => true });
    expect(send([{ id: TEA, qty: 1 }]).ref).not.toMatch(/^dp-/);
    expect(unprinted()).toBe(0);
    expect(() => roundDone("Cafe", send([{ id: TEA, qty: 1 }]), true)).not.toThrow();
  });
});

describe("after the server answered", () => {
  it("tells the app, and cancels on paper only what this handheld printed and the server refused", () => {
    const { jobs, closed } = app(true);
    const q = send([{ id: TEA, qty: 2 }]);
    roundDone("Cafe", q, false);
    expect(jobs).toHaveLength(1);
    roundDone("Cafe", q, true);
    expect(jobs[1]).toMatchObject({ key: `stop-${q.ref}`, notice: { kind: "changed", table: "5", removed: [{ qty: 2, name: "Tea" }], changed: [] } });
    roundDone("Cafe", { ...q, ref: "plain-round-1" }, true);
    expect(jobs).toHaveLength(2);
    expect(closed).toEqual([q.ref, q.ref, "plain-round-1"]);
    expect(unprinted()).toBe(3);
  });

  it("puts back a round the browser lost, once, and never a payment", () => {
    const store = memStorage();
    const lost: Queued = { ref: "dp-lost-round", path: "add", body: { tableId: T1 }, at: "2026-12-23T18:00:00Z", label: "Table 5" };
    app(true, JSON.stringify([lost, { ...lost, ref: "a-payment-1", path: "close" }, null]));
    expect(restoreKept(store, "Cafe")).toEqual([lost]);
    restoreKept(store, "Cafe");
    expect(readOutbox(store, "Cafe")).toHaveLength(1);
    app(true, "not json");
    expect(restoreKept(store, "Cafe")).toHaveLength(1);
  });
});
