import { describe, expect, it } from "vitest";
import { canQueue, enqueue, flush, readOutbox, type Queued } from "../src/app/staff/till/outbox";

// The offline till's queue (0052). A stand-in for localStorage.
function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}
const q = (ref: string, path: Queued["path"] = "add"): Queued => ({ ref, path, body: { tableId: "t", items: [{ id: "d", qty: 1 }], clientRef: ref }, at: "2026-12-13T18:00:00Z", label: ref });

describe("the offline till queue", () => {
  it("keeps only steps that are safe to send twice", () => {
    expect(canQueue("add", {})).toBe(true);
    expect(canQueue("order", { action: "serve" })).toBe(true);
    expect(canQueue("order", { action: "cancel" })).toBe(false);
    expect(canQueue("close", {})).toBe(false);
    expect(canQueue("pay", {})).toBe(false);
  });
  it("keeps each step once, per venue, and survives junk in storage", () => {
    const s = mem();
    enqueue(s, "A", q("r1"));
    enqueue(s, "A", q("r1"));
    enqueue(s, "B", q("r2"));
    expect(readOutbox(s, "A").map((x) => x.ref)).toEqual(["r1"]);
    s.setItem("till-outbox:C", "{not json");
    expect(readOutbox(s, "C")).toEqual([]);
  });
  it("sends in order, drops refused steps with a note, and stops at the first network failure", async () => {
    const s = mem();
    for (const r of ["r1", "r2", "r3", "r4"]) enqueue(s, "A", q(r));
    const seen: string[] = [];
    const out = await flush(s, "A", async (x) => { seen.push(x.ref); return x.ref === "r2" ? "refused" : x.ref === "r3" ? "offline" : "sent"; });
    expect(seen).toEqual(["r1", "r2", "r3"]);
    expect(out).toMatchObject({ sent: 1, left: 2 });
    expect(out.refused.map((x) => x.ref)).toEqual(["r2"]);
    expect(readOutbox(s, "A").map((x) => x.ref)).toEqual(["r3", "r4"]);
    const done = await flush(s, "A", async () => "sent");
    expect(done).toMatchObject({ sent: 2, left: 0 });
    expect(s.m.has("till-outbox:A")).toBe(false);
  });
});
