import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AR } from "../src/lib/uiArabic";

// The owner's Profiles list (src/app/owner/Guests.tsx): paged, no Delete on the cards, the right plural for bills,
// and no "Not known yet" lines on the list cards. Read from the source: the repo has no DOM test setup.

const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");
const guests = read("src/app/owner/Guests.tsx");
const record = read("src/app/owner/GuestRecord.tsx");
const cards = guests.slice(guests.indexOf('<ul className="pf-list">'), guests.indexOf("</ul>"));

describe("Profiles list", () => {
  it("shows 24 profiles at a time with Show more and a count", () => {
    expect(guests).toMatch(/PROFILE_PAGE = 24\b/);
    expect(cards).toContain("shown.map(");
    expect(guests).toContain('t("Show more")');
    expect(guests).toContain('t("Showing {n} of {total}"');
  });

  it("starts again at the first page when the search, filter or sort changes", () => {
    expect(guests).toMatch(/const view = `\$\{dq\}.*\$\{stage\}.*\$\{sort\}`/);
    expect(guests).toContain("page.view === view ? page.size : PROFILE_PAGE");
  });

  it("has no Delete button on the cards; Delete sits in the opened profile, for the owner only", () => {
    expect(cards).not.toContain("setTarget(");
    expect(cards).not.toMatch(/t\("Delete/);
    const sheet = guests.slice(guests.indexOf("{opened && ("), guests.indexOf("{showing && ("));
    expect(sheet).toMatch(/isOwner && \(/);
    expect(sheet).toContain("setTarget(opened)");
  });

  it("says 1 bill, not 1 bills, on the cards and in the record", () => {
    expect(record).toContain('t("{money} over 1 bill"');
    expect(record).toMatch(/bills === 1/);
    expect(cards).toContain("spentText(");
    expect(guests).not.toContain('"{money} over {n} bills"');
    expect(AR["{money} over 1 bill"]).toBeTruthy();
  });

  it("leaves unknown habits off the list cards, keeps Visits and Last visit", () => {
    expect(cards).not.toContain("Not known yet");
    expect(cards).toContain('t("Visits")');
    expect(cards).toContain('t("Last visit")');
    expect(record).toContain('t("Not known yet")');
  });
});
