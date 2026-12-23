import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

// public/staff-sw.js run in a bare context with a stand-in cache and network: what a staff device can open offline.
const CODE = readFileSync(path.join(process.cwd(), "public/staff-sw.js"), "utf8");
const HOST = "https://venue.test";
const PAGE = `<script src="/_next/static/chunks/a.js"></script><script>self.x=["\\"/_next/static/chunks/b.js\\"","/_next/static/chunks/"]</script><link href="/_next/static/c.css?dpl=1">`;
const pathOf = (r: string | { url: string }) => { const u = new URL(typeof r === "string" ? r : r.url, HOST); return u.pathname + u.search; };

type Answer = { status?: number; body?: BodyInit; redirected?: boolean; wait?: Promise<unknown> } | null;
function worker(site: Record<string, Answer>, open: string[] = []) {
  const stores = new Map<string, Map<string, Response>>();
  const cache = (name: string) => {
    const m = stores.get(name) ?? stores.set(name, new Map()).get(name)!;
    return { match: async (r: string) => m.get(pathOf(r))?.clone(), put: async (r: string, res: Response) => void m.set(pathOf(r), res) };
  };
  const fetched: string[] = [];
  const on: Record<string, (e: unknown) => void> = {};
  const self = { location: { origin: HOST }, addEventListener: (n: string, f: (e: unknown) => void) => { on[n] = f; }, skipWaiting() {},
    clients: { claim: async () => {}, matchAll: async () => open.map((url) => ({ url: HOST + url })) } };
  const fetchIt = async (r: string) => {
    fetched.push(pathOf(r));
    const a = site[pathOf(r)];
    await a?.wait;
    if (!a) throw new TypeError("no network");
    const res = new Response(a.body ?? "file", { status: a.status ?? 200 });
    if (!a.redirected) return res;
    // A real copy of a redirected answer still says so; a hand-made Response cannot, so both are told to.
    const mark = (r: Response): Response => Object.defineProperties(r, { redirected: { value: true }, clone: { value: () => mark(Response.prototype.clone.call(r)) } });
    return mark(res);
  };
  vm.runInNewContext(CODE, { self, fetch: fetchIt, caches: { open: async (n: string) => cache(n), match: async (r: string) => { for (const n of stores.keys()) { const k = await cache(n).match(r); if (k) return k; } } }, URL, Response, setTimeout, Promise, Set, Error });
  /** null = the worker leaves the request alone. */
  const go = async (url: string, mode = "navigate", method = "GET"): Promise<string | null> => {
    let answer: Promise<Response> | null = null;
    const more: Promise<unknown>[] = [];
    on.fetch({ request: { url: HOST + url, mode, method }, respondWith: (p: Promise<Response>) => { answer = p; }, waitUntil: (p: Promise<unknown>) => { more.push(p); } });
    if (!answer) return null;
    const text = await (await (answer as Promise<Response>)).text();
    if (!Object.values(site).some((a) => a?.wait)) await Promise.all(more);
    return text;
  };
  const kept = () => [...(stores.get("till-v1")?.keys() ?? [])].sort();
  return { go, kept, fetched, site, ask: async (keep: unknown) => { const more: Promise<unknown>[] = []; on.message({ data: { keep }, waitUntil: (p: Promise<unknown>) => { more.push(p); } }); await Promise.all(more); }, activate: () => { let p: unknown; on.activate({ waitUntil: (x: unknown) => { p = x; } }); return p as Promise<void>; } };
}
const FILES = { "/_next/static/chunks/a.js": {}, "/_next/static/chunks/b.js": {}, "/_next/static/c.css?dpl=1": {} };

describe("the staff worker", () => {
  it("keeps a page with every file it names, and opens it with no internet", async () => {
    const w = worker({ "/device": { body: PAGE }, ...FILES });
    expect(await w.go("/device")).toBe(PAGE);
    expect(w.kept()).toEqual([...Object.keys(FILES), "/device"].sort());
    for (const k of Object.keys(w.site)) w.site[k] = null;
    expect(await w.go("/device")).toBe(PAGE);
    expect(await w.go("/_next/static/chunks/a.js", "cors")).toBe("file");
  });

  it("opens the kept page when the new one stalls half way", async () => {
    const w = worker({ "/device": { body: PAGE }, ...FILES });
    await w.go("/device");
    w.site["/device"] = { body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("<ma")); } }), wait: Promise.resolve() };
    expect(await w.go("/device")).toBe(PAGE);
  }, 10_000);

  it("does not keep a page with a missing file, a redirect to sign in, or an error", async () => {
    const w = worker({ "/device": { body: PAGE }, ...FILES, "/_next/static/chunks/b.js": { status: 404 } });
    await w.go("/device");
    expect(w.kept()).not.toContain("/device");
    const r = worker({ "/device": { body: "sign in", redirected: true }, "/staff/till": { body: "broken", status: 500 } });
    expect(await r.go("/device")).toBe("sign in");
    expect(await r.go("/staff/till")).toBe("broken");
    expect(r.kept()).toEqual([]);
  });

  // What the live site really answers when signed out: status 200, no redirect, and the way to go in the HTML.
  const SIGN_IN = `<html id="__next_error__"><template data-dgst="NEXT_REDIRECT;replace;/staff?go=device;307;"></template></html>`;
  it("never puts the 'go and sign in' page, a plain 200, in place of the kept one", async () => {
    const w = worker({ "/device": { body: PAGE }, ...FILES });
    await w.go("/device");
    w.site["/device"] = { body: SIGN_IN };
    expect(await w.go("/device")).toBe(SIGN_IN); // online it still goes to sign in
    w.site["/device"] = null;
    expect(await w.go("/device")).toBe(PAGE);
  });

  it("keeps the screen when it asks, after a sign-in that loaded no page; once, and only a staff screen", async () => {
    const w = worker({ "/device": { body: SIGN_IN } });
    await w.go("/device");
    w.site["/device"] = { body: PAGE };
    Object.assign(w.site, FILES);
    await w.ask("/device");
    expect(w.kept()).toContain("/device");
    const n = w.fetched.length;
    for (const page of ["/device", "/staff", "https://elsewhere.test/", undefined]) await w.ask(page);
    expect(w.fetched).toHaveLength(n);
  });

  it("shows the kept page when the network is slow or the server is down, and still keeps the late answer", async () => {
    const w = worker({ "/device": { body: "old" } });
    await w.go("/device");
    let arrive = () => {};
    w.site["/device"] = { body: "new", wait: new Promise<void>((r) => { arrive = r; }) };
    vi.useFakeTimers();
    const slow = w.go("/device");
    await vi.advanceTimersByTimeAsync(1900);
    expect(await Promise.race([slow, Promise.resolve("still waiting")])).toBe("still waiting");
    await vi.advanceTimersByTimeAsync(200);
    vi.useRealTimers();
    expect(await slow).toBe("old");
    arrive();
    await new Promise((r) => setTimeout(r, 20));
    w.site["/device"] = { body: "error page", status: 503 };
    expect(await w.go("/device")).toBe("new");
  });

  it("keeps the page that was open before the worker was", async () => {
    const w = worker({ "/device": { body: PAGE }, ...FILES }, ["/device?x=1", "/staff/board"]);
    await w.activate();
    await new Promise((r) => setTimeout(r, 20));
    expect(w.kept()).toContain("/device");
    expect(w.fetched).not.toContain("/staff/board");
  });

  it("keeps dish photos, and leaves every API call and every other page alone", async () => {
    const photo = "/venues/cafe/menu/001-s.webp";
    const w = worker({ [photo]: { body: "photo" } });
    await w.go(photo, "no-cors");
    w.site[photo] = null;
    expect(await w.go(photo, "no-cors")).toBe("photo");
    for (const url of ["/api/staff/board", "/api/staff/board/close", "/venues/cafe/logo.webp"]) expect(await w.go(url, "cors")).toBeNull();
    for (const url of ["/staff", "/staff/board", "/"]) expect(await w.go(url)).toBeNull();
    expect(await w.go("/device", "navigate", "POST")).toBeNull();
  });
});
