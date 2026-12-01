import { describe, expect, it } from "vitest";
import { alertIds, filterCounts, freshIds, groupTables, isOutside, matchesFilter, sortTables, tileFor, type BoardData } from "../src/app/staff/till/tillState";

// The till screen's pure helpers: floor order, Inside/Outside groups, and each tile's state from the board data. Invented data.

const tbl = (label: string) => ({ id: `id-${label}`, label });
const roshinah = [...Array.from({ length: 30 }, (_, i) => tbl(`O-${i + 1}`)), ...Array.from({ length: 30 }, (_, i) => tbl(String(i + 1)))].reverse();
const NOW = "2026-12-01T18:00:00.000Z";
const empty: BoardData = { now: NOW, tables: [], calls: [], orders: [], tabs: [], cardPaid: [] };
const order = (table: string, status: "new" | "accepted" | "ready", id = `${table}-${status}`) => ({ id, table, status, source: "guest", at: NOW, acceptedAt: null, readyMinutes: null, lines: [{ name: "Tea", qty: 2, note: null }] });
const tab = (table: string, totalFils: number) => ({ id: `tab-${table}`, table, openedAt: NOW, totalFils, paidFils: 0, balanceFils: totalFils, paying: false, pointsTo: null, canClose: true });
const call = (table: string, kind: string, id = `${table}-${kind}`) => ({ id, table, kind, at: NOW });

describe("table order", () => {
  it("knows an outside table by its O- prefix", () => {
    expect(isOutside("O-1")).toBe(true);
    expect(isOutside("o-12")).toBe(true);
    expect(isOutside("1")).toBe(false);
    expect(isOutside("Bar")).toBe(false);
  });
  it("puts inside tables first, then outside, each in numeric order", () => {
    const labels = sortTables(roshinah).map((t) => t.label);
    expect(labels.slice(0, 12)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);
    expect(labels[29]).toBe("30");
    expect(labels.slice(30, 33)).toEqual(["O-1", "O-2", "O-3"]);
    expect(labels.at(-1)).toBe("O-30");
    expect(labels).toHaveLength(60);
  });
  it("does not change the list it was given", () => {
    const list = [tbl("2"), tbl("1")];
    sortTables(list);
    expect(list.map((t) => t.label)).toEqual(["2", "1"]);
  });
});

describe("groups", () => {
  it("Inside and Outside for a venue with O- tables", () => {
    const g = groupTables(roshinah);
    expect(g.map((x) => [x.key, x.tables.length])).toEqual([["inside", 30], ["outside", 30]]);
    expect(g[1].tables[0].label).toBe("O-1");
  });
  it("one group for any other venue's labels", () => {
    const g = groupTables([tbl("Bar 2"), tbl("10"), tbl("2"), tbl("Bar 10")]);
    expect(g).toHaveLength(1);
    expect(g[0].key).toBe("all");
    expect(g[0].tables.map((t) => t.label)).toEqual(["2", "10", "Bar 2", "Bar 10"]);
  });
  it("only Outside when every table is outside, nothing when there are no tables", () => {
    expect(groupTables([tbl("O-2"), tbl("O-1")]).map((x) => x.key)).toEqual(["outside"]);
    expect(groupTables([])).toEqual([]);
  });
});

describe("tile state", () => {
  it("free when nothing is open", () => {
    expect(tileFor(tbl("4"), empty)).toMatchObject({ state: "free", newRounds: 0, totalFils: null, calls: [], attention: false });
  });
  it("a round not served yet is the loudest state, with the number of such rounds", () => {
    const data = { ...empty, orders: [order("4", "new", "a"), order("4", "new", "b")], tabs: [tab("4", 9500)] };
    expect(tileFor(tbl("4"), data)).toMatchObject({ state: "new", newRounds: 2, totalFils: 9500, attention: true });
  });
  it("older rounds still marked accepted or ready count as not served yet", () => {
    const data = { ...empty, orders: [order("4", "accepted"), order("4", "ready")], tabs: [tab("4", 1)] };
    expect(tileFor(tbl("4"), data)).toMatchObject({ state: "new", newRounds: 2, attention: true });
  });
  it("served with the bill open shows the tab total", () => {
    expect(tileFor(tbl("O-3"), { ...empty, tabs: [tab("O-3", 12500)] })).toMatchObject({ state: "open", totalFils: 12500, attention: false });
  });
  it("a waiter or bill call is marked and needs attention, whatever the state", () => {
    const t = tileFor(tbl("7"), { ...empty, calls: [call("7", "waiter"), call("7", "bill")], tabs: [tab("7", 3000)] });
    expect(t).toMatchObject({ state: "open", calls: ["waiter", "bill"], attention: true });
  });
  it("only counts its own table (1 is not 11, O-1 is not 1)", () => {
    const data = { ...empty, orders: [order("11", "new"), order("O-1", "new")], calls: [call("O-1", "waiter")], tabs: [tab("11", 1)] };
    expect(tileFor(tbl("1"), data).state).toBe("free");
    expect(tileFor(tbl("O-1"), data)).toMatchObject({ state: "new", calls: ["waiter"] });
  });
});

describe("filters", () => {
  it("counts all, needs attention and open bills", () => {
    const data = { ...empty, orders: [order("1", "new")], calls: [call("3", "bill")], tabs: [tab("1", 100), tab("2", 200), tab("3", 300)] };
    const tiles = ["1", "2", "3", "4"].map((l) => tileFor(tbl(l), data));
    expect(filterCounts(tiles)).toEqual({ all: 4, attention: 2, open: 3 });
    expect(tiles.filter((t) => matchesFilter(t, "attention")).map((t) => t.label)).toEqual(["1", "3"]);
    expect(tiles.filter((t) => matchesFilter(t, "open")).map((t) => t.label)).toEqual(["1", "2", "3"]);
    expect(tiles.filter((t) => matchesFilter(t, "all"))).toHaveLength(4);
  });
});

describe("alerts", () => {
  it("rings for new rounds, calls, card payments and rounds a guest took back", () => {
    const data: BoardData = {
      ...empty,
      orders: [order("1", "new", "o1"), order("2", "accepted", "o2")],
      calls: [call("3", "waiter", "c1")],
      cardPaid: [{ id: "p1", table: "4", amountFils: 100, method: null, at: NOW, closed: true }],
      guestCancelled: [{ id: "g1", table: "5", at: NOW, lines: [] }],
    };
    expect(alertIds(data).sort()).toEqual(["c1", "o1", "p1", "x:g1"]);
    expect(freshIds(new Set(["o1", "c1"]), alertIds(data)).sort()).toEqual(["p1", "x:g1"]);
  });
});
