import { afterEach, describe, expect, it, vi } from "vitest";
import { boardHeaders, loadBoard, wholeBoard } from "../src/app/staff/boardWire";

afterEach(() => vi.unstubAllGlobals());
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
