import { describe, expect, it } from "vitest";
import { sectionLines, servedCounts, tableTickets, type TicketRound } from "../src/lib/table/boardTickets";

const CATS = ["food", "drinks"];
const round = (id: string, table: string, at: string, lines: TicketRound["lines"]): TicketRound => ({ id, table, at, status: "new", lines });

describe("board tickets", () => {
  it("puts every waiting round of a table on one ticket, numbered in order", () => {
    const t = tableTickets([
      round("b", "O-14", "2026-12-12T06:01:00Z", [{ name: "Karak pot", qty: 1, note: null, cat: "drinks" }]),
      round("a", "O-14", "2026-12-12T06:00:00Z", [{ name: "Falafel", qty: 1, note: null, cat: "food" }]),
      round("c", "O-13", "2026-12-12T06:04:00Z", [{ name: "Eggs", qty: 1, note: null, cat: "food" }]),
    ], CATS);
    expect(t.map((x) => x.table)).toEqual(["O-14", "O-13"]);
    expect(t[0].rounds.map((r) => [r.id, r.no])).toEqual([["a", 1], ["b", 2]]);
    expect(t[0].since).toBe("2026-12-12T06:00:00Z");
    expect(t[0].items).toBe(2);
  });

  it("sorts the longest wait first", () => {
    const t = tableTickets([round("x", "A", "2026-12-12T06:09:00Z", []), round("y", "B", "2026-12-12T06:02:00Z", [])], CATS);
    expect(t.map((x) => x.table)).toEqual(["B", "A"]);
  });

  it("counts rounds already served, so the next one says Round 2", () => {
    const t = tableTickets([round("x", "A", "2026-12-12T06:09:00Z", [])], CATS, servedCounts([{ table: "A" }]));
    expect(t[0].rounds[0].no).toBe(2);
  });

  it("groups dishes by menu section in menu order and adds up the same dish", () => {
    const s = sectionLines([
      { name: "Tea", qty: 1, note: null, cat: "drinks" },
      { name: "Falafel", qty: 1, note: null, cat: "food" },
      { name: "Falafel", qty: 2, note: " ", cat: "food" },
      { name: "Falafel", qty: 1, note: "no onions", cat: "food" },
      { name: "Old dish", qty: 1, note: null, cat: "gone" },
    ], CATS);
    expect(s.map((x) => x.cat)).toEqual(["food", "drinks", null]);
    expect(s[0].lines).toEqual([
      { name: "Falafel", nameAr: null, qty: 3, note: null, cat: "food" },
      { name: "Falafel", nameAr: null, qty: 1, note: "no onions", cat: "food" },
    ]);
  });
});
