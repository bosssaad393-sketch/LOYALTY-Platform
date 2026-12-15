import { describe, expect, it } from "vitest";
import { voiceBrief, voiceLines, voiceNumbers, voiceSummary, voiceUpdate, type VoiceCart, type VoiceMenu } from "../src/lib/table/voiceOrder";

// The voice assistant's order rules at a table. Invented dishes only.

const MENU: VoiceMenu = [
  { nameEn: "Eggs", items: [
    { id: "a", nameEn: "Shakshooka", nameAr: "شكشوكة", priceFils: 2700, available: true },
    { id: "b", nameEn: "Plain Omelette", nameAr: null, priceFils: 1500, available: false },
  ] },
  { nameEn: "Drinks", items: [{ id: "c", nameEn: "Karak Cup", nameAr: "كرك", priceFils: 600, available: true }] },
];
const EMPTY: VoiceCart = { qty: {}, notes: {} };
const NUMBERS = voiceNumbers(MENU);

describe("the voice assistant at a table", () => {
  it("numbers the dishes in menu order and tells her the table, the prices and what is sold out", () => {
    expect(NUMBERS).toEqual(["a", "b", "c"]);
    const brief = voiceBrief(MENU, "7", EMPTY);
    expect(brief).toContain("table 7");
    expect(brief).toContain("1. Shakshooka (شكشوكة) 2.700");
    expect(brief).toContain("2. Plain Omelette 1.500 SOLD OUT");
    expect(brief).toContain("3. Karak Cup (كرك) 0.600");
    expect(brief).toContain("order on the guest's screen is empty");
  });

  it("sets quantities and notes, and says what is in the order with the total", () => {
    const r = voiceUpdate(MENU, NUMBERS, EMPTY, [{ number: 1, quantity: 2, note: "  no onions " }, { number: 3, quantity: 1 }]);
    expect(r.cart).toEqual({ qty: { a: 2, c: 1 }, notes: { a: "no onions" } });
    expect(r.reply).toContain("2 x Shakshooka (note: no onions), 1 x Karak Cup");
    expect(r.reply).toContain("Total BHD 6.000");
    expect(r.reply).toContain("Nothing has been sent yet");
    expect(voiceLines(MENU, r.cart)).toEqual([{ id: "a", qty: 2, note: "no onions" }, { id: "c", qty: 1 }]);
  });

  it("changes a quantity, and takes a dish out with 0", () => {
    const one = voiceUpdate(MENU, NUMBERS, EMPTY, [{ number: 1, quantity: 2, note: "spicy" }, { number: 3, quantity: 2 }]).cart;
    const two = voiceUpdate(MENU, NUMBERS, one, [{ number: 1, quantity: 0 }, { number: 3, quantity: 1 }]);
    expect(two.cart).toEqual({ qty: { c: 1 }, notes: {} });
    expect(voiceUpdate(MENU, NUMBERS, two.cart, [{ number: 3, quantity: 0 }]).reply).toContain("is empty");
  });

  it("refuses a sold-out dish, an unknown number and a silly quantity, and says so", () => {
    const r = voiceUpdate(MENU, NUMBERS, EMPTY, [{ number: 2, quantity: 1 }, { number: 9, quantity: 1 }, { number: 3, quantity: 50 }, { number: 1, quantity: 1.5 }]);
    expect(r.cart).toEqual(EMPTY);
    expect(r.reply).toContain("Plain Omelette is sold out");
    expect(r.reply).toContain("no dish number 9");
    expect(r.reply).toContain("Karak Cup: the quantity must be 0 to 20");
    expect(r.reply).toContain("Shakshooka: the quantity must be 0 to 20");
    expect(voiceUpdate(MENU, NUMBERS, EMPTY, []).reply).toContain("nothing changed");
  });

  it("never sends a dish that sold out after it was picked", () => {
    const cart = { qty: { a: 1, b: 2 }, notes: {} };
    expect(voiceLines(MENU, cart)).toEqual([{ id: "a", qty: 1 }]);
    expect(voiceSummary(MENU, cart)).not.toContain("Omelette");
  });

  it("cuts a long note to what the kitchen ticket takes", () => {
    const r = voiceUpdate(MENU, NUMBERS, EMPTY, [{ number: 1, quantity: 1, note: "x".repeat(300) }]);
    expect(r.cart.notes.a).toHaveLength(120);
  });
});
