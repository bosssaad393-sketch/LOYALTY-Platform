import { describe, expect, it } from "vitest";
import { vcard, venueContact } from "../src/lib/contact";
import { feedbackView, FeedbackInput } from "../src/lib/feedbackRules";

describe("the contact card", () => {
  it("is blank when nothing is set, and never invents a detail", () => {
    expect(venueContact({})).toEqual({ phone: null, whatsapp: null, email: null, website: null });
  });

  it("drops malformed values", () => {
    const c = venueContact({ BRAND_EMAIL: "not an email", BRAND_WEBSITE: "http://plain.test", BRAND_PHONE: "call me" });
    expect(c).toEqual({ phone: null, whatsapp: null, email: null, website: null });
  });

  it("writes a vCard with only the details that exist", () => {
    const v = vcard("Orbyn; Lounge", { phone: null, whatsapp: null, email: null, website: null }, "https://o.test");
    expect(v.startsWith("BEGIN:VCARD\r\nVERSION:3.0\r\n")).toBe(true);
    expect(v).toContain("FN:Orbyn\\; Lounge");
    expect(v).toContain("URL:https://o.test");
    expect(v).not.toContain("TEL");
    expect(v).not.toContain("EMAIL");
    expect(v.trimEnd().endsWith("END:VCARD")).toBe(true);
  });
});

describe("feedback rules", () => {
  it("accepts a rating from 1 to 5 and trims the message", () => {
    expect(FeedbackInput.parse({ venue: "orbyn", rating: 4, message: "  good  " })).toEqual({ venue: "orbyn", rating: 4, message: "good" });
    expect(FeedbackInput.safeParse({ venue: "orbyn", rating: 0 }).success).toBe(false);
    expect(FeedbackInput.safeParse({ venue: "orbyn", rating: 6 }).success).toBe(false);
    expect(FeedbackInput.safeParse({ venue: "orbyn", rating: 3, message: "x".repeat(601) }).success).toBe(false);
    expect(FeedbackInput.safeParse({ venue: "Not A Slug", rating: 3 }).success).toBe(false);
  });

  it("summarises for the owner: newest first, average, low ratings", () => {
    const item = (id: string, rating: number, createdAt: string) => ({ id, rating, message: "", firstName: null, createdAt });
    const v = feedbackView([item("a", 5, "2026-11-01T10:00:00Z"), item("b", 2, "2026-11-03T10:00:00Z"), item("c", 4, "2026-11-02T10:00:00Z")]);
    expect(v.items.map((i) => i.id)).toEqual(["b", "c", "a"]);
    expect(v).toMatchObject({ count: 3, average: 3.7, low: 1 });
    expect(feedbackView([])).toMatchObject({ count: 0, average: null, low: 0 });
  });

  it("adds the venue's Instagram page, and only a real instagram.com address", () => {
    const none = { phone: null, whatsapp: null, email: null, website: null };
    expect(vcard("Orbyn", none, null, "https://www.instagram.com/calabos04")).toContain("item2.URL:https://www.instagram.com/calabos04\r\nitem2.X-ABLabel:Instagram");
    expect(vcard("Orbyn", none, null, "https://evil.test/x")).not.toContain("Instagram");
  });
});

describe("the contact card of one branch", () => {
  const none = { phone: null, whatsapp: null, email: null, website: null };
  const sanad = { name: "Sanad", phone: "+973 7790 9080", address: "Bldg 1, Rd 2, Block 745, Sanad", mapsUrl: "https://maps.app.goo.gl/abc123", lat: 26.15, lng: 50.58 };

  it("carries the branch's own number, address, pin and map link, and the venue's email, site and Instagram", () => {
    const v = vcard("Al Roshinah", { ...none, email: "hello@example.test", website: "https://example.test", phone: "+97317000000" }, null, "https://www.instagram.com/example_bh", sanad);
    expect(v).toContain("FN:Al Roshinah Sanad");
    expect(v).toContain("ORG:Al Roshinah");
    expect(v).toContain("TEL;TYPE=WORK,VOICE,PREF:+97377909080");
    expect(v).toContain("TEL;TYPE=WORK,VOICE:+97317000000");
    expect(v.indexOf("+97377909080")).toBeLessThan(v.indexOf("+97317000000")); // the branch's number first
    expect(v).toContain("EMAIL;TYPE=WORK:hello@example.test");
    expect(v).toContain("URL:https://example.test");
    expect(v).toContain("ADR;TYPE=WORK:;;Bldg 1\\, Rd 2\\, Block 745\\, Sanad;;;;");
    expect(v).toContain("GEO:26.15;50.58");
    expect(v).toContain("item3.URL:https://maps.app.goo.gl/abc123\r\nitem3.X-ABLabel:Google Maps");
    expect(v).toContain("item2.URL:https://www.instagram.com/example_bh");
  });

  it("leaves out what the branch does not have, and never writes the same number twice", () => {
    const v = vcard("Al Roshinah", { ...none, phone: "+97377909080" }, null, null, { name: "Sanad", phone: "+97377909080", address: null, mapsUrl: null, lat: null, lng: null });
    expect(v.match(/TEL/g)).toHaveLength(1);
    for (const absent of ["ADR", "GEO", "Google Maps", "EMAIL", "Instagram"]) expect(v).not.toContain(absent);
    expect(vcard("Al Roshinah", none, null, null, { name: "Sanad", mapsUrl: "javascript:alert(1)", phone: "call me" })).not.toMatch(/javascript|TEL/);
  });

  it("is unchanged for a venue without branches", () => {
    expect(vcard("Orbyn", { ...none, phone: "+97317000000" }, "https://o.test")).toBe(vcard("Orbyn", { ...none, phone: "+97317000000" }, "https://o.test", null, null));
    expect(vcard("Orbyn", { ...none, phone: "+97317000000" }, "https://o.test")).toContain("TEL;TYPE=WORK,VOICE:+97317000000");
  });
});

describe("the contact card with the venue's other places", () => {
  const none = { phone: null, whatsapp: null, email: null, website: null };
  const sanad = { name: "Sanad", phone: "+97377909080" };

  it("adds each other place's number under its own name, after this branch's", () => {
    const v = vcard("Al Roshinah", none, "https://example.test", null, sanad, [{ name: "Zallaq Springs", phone: "+973 7790 9060" }, { name: "Asmak Al Roshinah", phone: "+97377909050" }]);
    expect(v).toContain("TEL;TYPE=WORK,VOICE,PREF:+97377909080");
    expect(v).toContain("item4.TEL;TYPE=WORK,VOICE:+97377909060\r\nitem4.X-ABLabel:Zallaq Springs");
    expect(v).toContain("item5.TEL;TYPE=WORK,VOICE:+97377909050\r\nitem5.X-ABLabel:Asmak Al Roshinah");
    expect(v.indexOf("PREF")).toBeLessThan(v.indexOf("item4.TEL"));
  });

  it("skips a place with no number, a bad number, or a number already on the card", () => {
    const v = vcard("Al Roshinah", none, null, null, sanad, [{ name: "No phone" }, { name: "Bad", phone: "call me" }, { name: "Same", phone: "+97377909080" }, { name: "", phone: "+97317111111" }]);
    expect(v.match(/TEL/g)).toHaveLength(1);
    expect(v).not.toContain("X-ABLabel");
  });
});
