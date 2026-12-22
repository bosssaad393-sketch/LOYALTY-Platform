import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { boardJson } from "../src/lib/boardWire";

const board = () => ({ now: new Date().toISOString(), tables: [{ id: "t1" }], menu: [{ id: "c1", items: [{ id: "i1" }] }] });
const get = (headers: Record<string, string> = {}) => new Request("http://x/api/staff/board", { headers });

describe("the board over the wire", () => {
  it("sends everything to a screen that says nothing", async () => {
    const d = await boardJson(get(), board()).json();
    expect(d.menu).toHaveLength(1);
    expect(d.menuTag).toBeTruthy();
  });

  it("leaves the menu out for a screen that holds it, and sends it again when it changed", async () => {
    const first = await boardJson(get(), board()).json();
    const d = await boardJson(get({ "x-board-menu": first.menuTag }), board()).json();
    expect(d.menu).toBeUndefined();
    expect(d.tables).toHaveLength(1);
    const changed = { ...board(), menu: [{ id: "c1", items: [] }] };
    expect((await boardJson(get({ "x-board-menu": first.menuTag }), changed).json()).menu).toEqual(changed.menu);
  });

  it("answers 304 only while the board is exactly what the screen holds; the clock alone does not count", async () => {
    const etag = boardJson(get(), board()).headers.get("etag")!;
    const same = boardJson(get({ "if-none-match": etag }), { ...board(), now: "2030-01-01T00:00:00.000Z" });
    expect(same.status).toBe(304);
    expect(boardJson(get({ "if-none-match": etag }), { ...board(), tables: [] }).status).toBe(200);
    // An action's answer is never cut to a 304.
    expect(boardJson(new Request("http://x/", { method: "POST", headers: { "if-none-match": etag } }), board()).status).toBe(200);
  });
});
