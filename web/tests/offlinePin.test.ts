import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPin, openOffline, rememberPin } from "../src/app/staff/offlinePin";
import { unlockTables } from "../src/app/staff/boardWire";
import { memStorage } from "./helpers/memStorage";

// Opening the tables with no internet: only a PIN the server took on this device in the last 7 days. Invented PINs.
const START = Date.parse("2026-12-23T18:00:00Z");
const MIN = 60_000, DAY = 86_400_000;
let store: ReturnType<typeof memStorage>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  store = memStorage();
  vi.stubGlobal("localStorage", store);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("offline PIN", () => {
  it("opens for a PIN used here, not for another, and never keeps the PIN itself", async () => {
    expect(await openOffline("4711")).toBe("none");
    await rememberPin("4711");
    await rememberPin("9822");
    expect(await openOffline("4711")).toBe("ok");
    expect(await openOffline("9822")).toBe("ok");
    expect(await openOffline("4712")).toBe("wrong");
    expect(store.all()).not.toMatch(/4711|9822|4712/);
  });

  it("never keeps an owner's or manager's 6-digit PIN, which also opens the owner screen", async () => {
    await rememberPin("982211");
    expect(JSON.parse(store.getItem("tables-pin")!).pins).toEqual([]);
    expect(await openOffline("982211")).toBe("none");
    await rememberPin("4711");
    expect(await openOffline("982211")).toBe("wrong");
    await rememberPin("982211"); // taken by the server: the staff PIN stays, the wrong tries go
    expect(JSON.parse(store.getItem("tables-pin")!)).toMatchObject({ pins: [{}], wrong: [] });
  });

  it("stops after 30 wrong tries however often the clock is moved forward, until the server takes a PIN", async () => {
    await rememberPin("4711");
    let checked = 0;
    for (let move = 0; move < 12; move++) {
      for (let i = 0; i < 5; i++) { const before = store.getItem("tables-pin"); await openOffline(`0${100 + checked}`); if (store.getItem("tables-pin") !== before) checked++; }
      vi.setSystemTime(Date.now() + 11 * MIN);
    }
    expect(checked).toBe(30);
    expect(await openOffline("4711")).toBe("locked");
    await rememberPin("4711");
    expect(await openOffline("4711")).toBe("ok");
  });

  it("locks at the fifth wrong try, for the right PIN too, for 10 minutes", async () => {
    await rememberPin("4711");
    for (let i = 0; i < 4; i++) expect(await openOffline("0000")).toBe("wrong");
    expect(await openOffline("0000")).toBe("locked");
    expect(await openOffline("4711")).toBe("locked");
    vi.setSystemTime(START - 2 * DAY); // the clock turned back gives no free tries
    expect(await openOffline("4711")).toBe("locked");
    vi.setSystemTime(START + 11 * MIN);
    expect(await openOffline("4711")).toBe("ok");
  });

  it("counts a try the app was closed on, and a right PIN uses none up", async () => {
    await rememberPin("4711");
    for (let i = 0; i < 6; i++) expect(await openOffline("4711")).toBe("ok");
    const tries = Array.from({ length: 5 }, () => { void openOffline("0000"); return JSON.parse(store.getItem("tables-pin")!).wrong.length; });
    expect(tries).toEqual([1, 2, 3, 4, 5]); // written before the hash has even started
  });

  it("does not open when the try cannot be written down", async () => {
    await rememberPin("4711");
    vi.stubGlobal("localStorage", { ...store, setItem: () => { throw new Error("full"); } });
    expect(await openOffline("4711")).toBe("none");
  });

  it("forgets a PIN after 7 days, and at once when the server refuses it", async () => {
    await rememberPin("4711");
    vi.setSystemTime(START + 7 * DAY + 1);
    expect(await openOffline("4711")).toBe("wrong");
    await rememberPin("4711");
    await forgetPin("4711");
    expect(await openOffline("4711")).toBe("none");
  });

  it("keeps the PIN only on the server's yes: 200 keeps, 403 forgets, 429 and 500 change nothing", async () => {
    const says = (status: number) => vi.stubGlobal("fetch", async () => new Response("{}", { status }));
    says(500); await unlockTables("4711");
    says(429); await unlockTables("4711");
    expect(await openOffline("4711")).toBe("none");
    says(200); await unlockTables("4711");
    expect(await openOffline("4711")).toBe("ok");
    says(403); await unlockTables("4711");
    expect(await openOffline("4711")).toBe("none");
  });

  it("answers none where the browser has no crypto.subtle", async () => {
    await rememberPin("4711");
    vi.stubGlobal("crypto", {});
    expect(await openOffline("4711")).toBe("none");
  });
});
