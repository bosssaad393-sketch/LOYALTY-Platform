import { describe, expect, it } from "vitest";
import { billEscpos } from "@/lib/till/escposBill";

const r = {
  venueName: "Al Roshinah", header: null, footer: "Thank you", vatNumber: "123456789", table: "5", closed: false, receiptNo: null,
  openedAt: "2026-12-21T10:00:00Z", closedAt: null,
  lines: [{ name: "Chicken Mandi", qty: 2, priceFils: 5500 }, { name: "Water", qty: 1, priceFils: 500 }],
  bill: { subtotalFils: 11500, voidFils: 0, discountFils: 0, vatFils: 1045, totalFils: 11500, rateBp: 1000, inclusive: true },
};

describe("58 mm bill", () => {
  it("prints the table, items, total and VAT, with no line wider than 32 characters", () => {
    const text = Buffer.from(billEscpos(r)).toString("latin1");
    expect(text).toContain("VAT no. 123456789");
    expect(text).toContain("Net");
    expect(text).toContain("BILL");
    expect(text).toContain("Table 5");
    expect(text).toContain("Chicken Mandi");
    expect(text).toContain("2 x 5.500 VAT 10% 1.000");
    expect(text).toMatch(/inclusive of\s+VAT 10%/);
    expect(text).toContain("BHD 11.500");
    expect(text).toContain("incl. VAT 10%");
    expect(text).toContain("BHD 1.045");
    for (const l of text.split("\n")) expect(l.replace(/[\x00-\x1f]/g, "").length).toBeLessThanOrEqual(34);
    expect(text).toContain("11.000");
  });
  it("says 10% next to every VAT, once each, and never cuts a big amount short", () => {
    const paper = (over: object) => Buffer.from(billEscpos({ ...r, ...over })).toString("latin1").replace(/\x1b[@]|\x1b[aE].|\x1d!./g, "").split("\n");
    const footer = "All prices are inclusive of VAT (10%)";
    const lines = paper({ footer, lines: [{ name: "Whole lamb", qty: 10, priceFils: 125000 }, ...r.lines] });
    for (const l of lines.filter((x) => x.includes("VAT") && !x.startsWith("VAT no."))) expect(l).toMatch(/VAT \(?10%/);
    expect(lines).toContain("VAT 10%                BHD 1.045");
    expect(lines).toContain("VAT 10% 113.636");
    expect(lines.join(" ").match(/inclusive of/g)).toHaveLength(1);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(33); // 32 and the cut command on the last one
    // A venue with no VAT rate prints no VAT at all.
    expect(paper({ vatNumber: null, bill: { ...r.bill, vatFils: 0, rateBp: null } }).join(" ")).not.toContain("VAT");
  });
});
