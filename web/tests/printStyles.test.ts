import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// A bill printed the moment it opens catches the page's fade-in at its first frame, which is invisible: blank paper.
it("nothing fades in on paper", () => {
  expect(readFileSync("src/app/globals.css", "utf8")).toMatch(/@media print \{ \*[^}]*animation: none !important/);
});
