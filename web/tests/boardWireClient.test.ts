import { afterEach, describe, expect, it, vi } from "vitest";
import { boardHeaders, loadBoard, wholeBoard } from "../src/app/staff/boardWire";
import { memStorage } from "./helpers/memStorage";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const answer = (status: number, body?: unknown, etag = '"a.m1"') => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { etag } });

describe("the board kept on a staff screen", () => {
  it("downloads the menu once, then keeps it and skips unchanged polls", async () => {
    const seen: Record<string, string>[] = [];
    const replies = [
      answer(200, { tables: [], menu: [{ id: "c1" }], menuTag: "m1" }),
      answer(304),
      answer(200, { tables: [{ id: "t1" }], menuTag: "m1" }, '"b.m1"'),
      answer(423, { locked: true }),
    ];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: { headers?: Record<string, string> }) => { seen.push(init?.headers ?? {}); return replies.shift()!; }));

    const first = await loadBoard<{ tables: unknown[]; menu: unknown[] }>();
    expect(first?.board?.menu).toHaveLength(1);
    expect(seen[0]).toEqual({});

    const second = await loadBoard<{ tables: unknown[]; menu: unknown[] }>();
    expect(seen[1]).toEqual({ "x-board-menu": "m1", "if-none-match": '"a.m1"' });
    expect(second?.same).toBe(true);
    expect(second?.board).toBe(first?.board); // the same object: React does not redraw

    const third = await loadBoard<{ tables: unknown[]; menu: unknown[] }>();
    expect(third?.board?.tables).toHaveLength(1);
    expect(third?.board?.menu).toEqual([{ id: "c1" }]); // the menu the server left out is put back

    expect((await loadBoard())?.status).toBe(423);
  });

  it("puts the menu back into an action's answer, and leaves other answers alone", () => {
    expect(boardHeaders()).toEqual({ "x-board-menu": "m1" });
    expect(wholeBoard({ tables: [], menuTag: "m1" } as { tables: unknown[]; menu?: unknown }).menu).toEqual([{ id: "c1" }]);
    expect(wholeBoard({ error: "Sold out" })).toEqual({ error: "Sold out" });
  });
});

type Board = { tables: unknown[]; menu: unknown[]; away?: { phone: string | null }[]; reservations?: unknown[]; offline?: boolean };
/** The module as a page just opened has it: nothing in memory, only what the device kept. */
const fresh = async () => { vi.resetModules(); return import("../src/app/staff/boardWire"); };
const live = (extra = {}) => ({ tables: [{ id: "t1" }], menu: [{ id: "c1" }], menuTag: "m1", reservations: [{ phone: "33330000" }], away: [{ id: "a1", phone: "33331111" }], ...extra });
const net = (...replies: (Response | null)[]) => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); const r = replies.shift(); if (!r) throw new TypeError("no network"); return r; }));
  return calls;
};

describe("a screen started with no internet", () => {
  it("has the last board and its menu again, without any phone number", async () => {
    const store = memStorage();
    vi.stubGlobal("localStorage", store);
    net(answer(200, live()));
    await (await fresh()).loadBoard();
    const kept = (await fresh()).keptBoard<Board>();
    expect(kept).toMatchObject({ tables: [{ id: "t1" }], menu: [{ id: "c1" }], reservations: [], away: [{ id: "a1", phone: null }] });
    expect(store.all()).not.toMatch(/3333/);
  });

  it("keeps nothing that says who a guest is, throws the copy away after a day, and at sign-out", async () => {
    vi.useFakeTimers();
    const store = memStorage();
    vi.stubGlobal("localStorage", store);
    const w = await fresh();
    const board = live({
      away: [{ id: "a1", label: "P-1", phone: "33331111", name: "Guest One", note: "Villa 12 Road 34" }],
      tabs: [{ id: "b1", table: "1", totalFils: 600, name: "Guest Two", pointsTo: "Guest Three", guests: [{ name: "Guest Three", visits: 9, favourite: "Karak", tags: ["VIP"] }] }],
      calls: [{ id: "c1", table: "1", kind: "reward", guest: "Guest Four" }],
    });
    w.wholeBoard(board);
    expect(store.all()).not.toMatch(/Guest|Villa|VIP|Karak|3333/);
    expect((await fresh()).keptBoard()).toMatchObject({ away: [{ id: "a1", label: "P-1" }], tabs: [{ id: "b1", totalFils: 600 }], calls: [{ kind: "reward" }] });
    vi.advanceTimersByTime(24 * 60 * 60_000);
    expect(w.keptBoard()).toBeNull();
    expect(store.getItem("board-live")).toBeNull();
    w.wholeBoard(board);
    w.dropBoard();
    expect(w.keptBoard()).toBeNull();
  });

  it("writes the menu only when it changed, and never the hub's offline board", async () => {
    const store = memStorage();
    vi.stubGlobal("localStorage", store);
    const set = vi.spyOn(store, "setItem");
    const menus = () => set.mock.calls.filter(([k]) => k === "board-menu").length;
    const w = await fresh();
    w.wholeBoard(live());
    w.wholeBoard(live({ tables: [{ id: "t2" }] }));
    expect(menus()).toBe(1);
    w.wholeBoard(live({ menuTag: "m2" }));
    expect(menus()).toBe(2);
    w.wholeBoard(live({ tables: [{ id: "hub" }], offline: true }));
    expect(store.all()).not.toContain("hub");
  });

  it("carries on when the storage is full or blocked", async () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } });
    const w = await fresh();
    expect(w.wholeBoard(live()).tables).toHaveLength(1);
    expect(w.keptBoard()).toBeNull();
  });

  it("is locked until a PIN opens it, and a line that hangs counts as no internet", async () => {
    vi.stubGlobal("localStorage", memStorage());
    const w = await fresh();
    net();
    expect(await w.loadBoard()).toEqual({ status: 423, board: null });
    net(answer(200, live({ offline: true }))); // the hub's own copy is locked the same way
    expect((await w.loadBoard())?.status).toBe(423);
    w.markOpen("1234");
    expect(await w.loadBoard()).toBeNull();
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_ok, no) => init.signal!.addEventListener("abort", () => no(new Error("aborted"))))));
    const hung = w.loadBoard();
    await vi.advanceTimersByTimeAsync(8000);
    expect(await hung).toBeNull();
    w.closeBoard();
    net();
    expect((await w.loadBoard())?.status).toBe(423);
  });

  it("locks after 15 minutes offline without a touch, not one that was online a moment ago", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", memStorage());
    const w = await fresh();
    net(answer(200, live()));
    expect((await w.loadBoard())?.status).toBe(200);
    vi.advanceTimersByTime(14 * 60_000);
    expect(await w.loadBoard()).toBeNull();
    vi.advanceTimersByTime(2 * 60_000);
    expect((await w.loadBoard())?.status).toBe(423);
  });

  /** The page's own touch listener, as the browser would call it. */
  const touchable = async () => {
    const on: Record<string, () => void> = {};
    vi.stubGlobal("window", { addEventListener: (e: string, f: () => void) => { on[e] = f; } });
    return { w: await fresh(), tap: () => on.pointerdown() };
  };
  it("a screen put away for hours asks for a PIN again, whatever the first tap or poll finds", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", memStorage());
    for (const [what, tapped, replies] of [
      ["no internet, one tap", true, [null]],
      ["internet back after one failed poll, one tap", true, [null, answer(423, { locked: true })]],
      ["an outage slept through, no tap", false, [answer(423, { locked: true })]],
    ] as const) {
      const { w, tap } = await touchable();
      w.markOpen("1234");
      net(answer(200, live()), null);
      await w.loadBoard();
      expect(await w.loadBoard(), what).toBeNull(); // offline, in use
      vi.advanceTimersByTime(3 * 60 * 60_000);
      if (tapped) tap();
      const calls = net(...replies);
      for (const r of replies) { void r; expect((await w.loadBoard())?.status, what).toBe(423); }
      expect(calls, what).not.toContain("/api/staff/board/unlock");
    }
  });

  it("asks for the whole board again after a lock, so the screen that dropped it does not stay empty", async () => {
    vi.stubGlobal("localStorage", memStorage());
    const w = await fresh();
    const asked: (string | undefined)[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { headers: Record<string, string> }) => { const tag = init.headers["if-none-match"]; asked.push(tag); return tag ? answer(304) : answer(200, live()); }));
    await w.loadBoard();
    expect((await w.loadBoard())?.same).toBe(true);
    w.closeBoard();
    w.markOpen("1234");
    const again = await w.loadBoard<Board>();
    expect(again?.same).toBeUndefined();
    expect(again?.board?.tables).toHaveLength(1);
    expect(asked).toEqual([undefined, '"a.m1"', undefined]);
  });

  it("back online, opens the cloud's lock with the PIN already typed; a lock while online stays locked", async () => {
    vi.stubGlobal("localStorage", memStorage());
    const w = await fresh();
    w.markOpen("1234");
    net();
    await w.loadBoard();
    const calls = net(answer(423, { locked: true }), answer(200, { ok: true }), answer(200, live()));
    expect((await w.loadBoard())?.status).toBe(200);
    expect(calls).toEqual(["/api/staff/board", "/api/staff/board/unlock", "/api/staff/board"]);
    const locked = net(answer(423, { locked: true }));
    expect((await w.loadBoard())?.status).toBe(423);
    expect(locked).toHaveLength(1);
  });
});
