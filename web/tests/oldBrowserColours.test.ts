import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brandTokens, DEFAULT_COLORS } from "../src/lib/brand";

// The Sunmi V2s (waiter handheld) runs an old Android browser without color-mix(): the glass ground, the panes and
// the muted text must use plain values, or the screen turns white with grey writing.
const glass = readFileSync(join(__dirname, "../src/app/glass.css"), "utf8");
const globals = readFileSync(join(__dirname, "../src/app/globals.css"), "utf8");

describe("staff screens on old browsers", () => {
  it("draws the glass ground, panes and text colours without color-mix", () => {
    const head = glass.slice(0, glass.indexOf("/* ---- The pane"));
    expect(head).not.toMatch(/:\s*color-mix|,\s*color-mix/);
    expect(glass).toMatch(/\.look-glass body \{ background: var\(--glass-ground\); \}/);
    expect(glass).toContain("--muted: var(--glass-muted)");
    expect(glass).not.toMatch(/--(muted|dim|g-tint|g-tint-strong):\s*color-mix/);
  });

  it("ships the plain glass tokens for every brand and as defaults", () => {
    const t = brandTokens(DEFAULT_COLORS);
    for (const k of ["--bg-rgb", "--glass-ground", "--glass-muted", "--glass-dim"]) {
      expect(t[k]).toBeTruthy();
      expect(globals).toContain(`${k}: ${t[k]};`);
    }
  });

  it("gives every full-height staff screen a 100vh fallback before 100dvh", () => {
    for (const f of ["staff/waiter/waiter.css", "staff/till/till.css", "staff/kitchen/kitchen.css"]) {
      const css = readFileSync(join(__dirname, "../src/app", f), "utf8");
      for (const m of css.matchAll(/(min-height|height): 100dvh;/g)) {
        const before = css.slice(Math.max(0, (m.index ?? 0) - 40), m.index);
        expect(before).toContain(`${m[1]}: 100vh;`);
      }
    }
  });
});
