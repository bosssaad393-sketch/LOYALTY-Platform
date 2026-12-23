#!/usr/bin/env node
// The venue hub: runs on the venue's own PC (Windows or Mac, Node 22+, nothing to install).
// Tills and waiter handhelds on the venue Wi-Fi open http://<this PC>:8787/staff/till (or /staff/waiter).
// * Internet up: every request is passed to the cloud; each new round is printed on its kitchen or bar printer.
// * Internet down: the hub answers the till itself from its last copy of the board: new rounds (printed at once),
//   served, and bills paid in full (receipt printed). Everything is kept in data/journal.jsonl and sent to the
//   cloud, in order, when the internet is back. Discounts, voids, part payments and guest cards need the internet.
// Read hub/README.md first. Never put the hub key anywhere but config.json on this PC.

import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Journal } from "./lib/journal.mjs";
import { Paper } from "./lib/paper.mjs";
import { kitchenTicket, noticeTicket, receiptTicket } from "./lib/escpos.mjs";
import { routeRound, receiptPrinter } from "./lib/routing.mjs";
import { menuIndex, overlay, priceLine, roundProblem, vatOf } from "./lib/overlay.mjs";
import { forwardHeaders, keepable, rewriteSetCookie } from "./lib/proxy.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const cfgFile = process.argv[2] ?? join(here, "config.json");
if (!existsSync(cfgFile)) { console.error(`No ${cfgFile}. Copy config.example.json to config.json and fill it in.`); process.exit(1); }
const cfg = JSON.parse(readFileSync(cfgFile, "utf8"));
const CLOUD = new URL(cfg.cloud);
const PORT = Number(cfg.port ?? 8787);
const DATA = join(here, cfg.dataDir ?? "data");
mkdirSync(DATA, { recursive: true });
const file = (n) => join(DATA, n);
const readJson = (n, dflt) => { try { return JSON.parse(readFileSync(file(n), "utf8")); } catch { return dflt; } };
const writeJson = (n, v) => writeFileSync(file(n), JSON.stringify(v));
const sha = (s) => createHash("sha256").update(s).digest("hex");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const journal = new Journal(file("journal.jsonl"));
let state = readJson("snapshot.json", null); // { board, kitchen, receipt, venue, at }
const printed = new Set(readJson("printed.json", []));
const devices = new Set(readJson("devices.json", []));
// Pages and files kept so a till opens with no internet, on disk too (a restart during an outage keeps them).
mkdirSync(file("pages"), { recursive: true });
const pageFile = (path) => file(join("pages", sha(path)));
const keptPage = (path) => { try { const meta = readJson(join("pages", sha(path) + ".json"), null); return meta ? { type: meta.type, body: readFileSync(pageFile(path)) } : null; } catch { return null; } };
const keepPage = (path, type, body) => { writeFileSync(pageFile(path), body); writeJson(join("pages", sha(path) + ".json"), { path, type }); };
let online = false;

// ---- the cloud ------------------------------------------------------------------------------------------------------

async function cloud(path, init = {}) {
  return fetch(new URL(path, CLOUD), { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${cfg.key}` }, signal: AbortSignal.timeout(init.timeout ?? 6000) });
}

let refreshing = false;
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const r = await cloud("/api/hub/board");
    if (r.status === 401) { log("The cloud refused the hub key. Check config.json, or ask the owner for a new key."); online = true; return; }
    if (!r.ok) throw new Error(`board ${r.status}`);
    const fresh = await r.json();
    if (!online) log("Internet is back.");
    online = true;
    await sync().catch((e) => log("Could not send the offline steps yet:", e?.message ?? e));
    state = { ...fresh, at: new Date().toISOString() };
    writeJson("snapshot.json", state);
    await printNewRounds();
    await printNotices();
  } catch (e) {
    if (online) log("Internet is down: the hub is taking over.", e?.message ?? "");
    online = false;
  } finally {
    refreshing = false;
  }
}

/** Sends the journal to the cloud, oldest first, in batches. Stops at the first failure and tries again later. */
async function sync() {
  for (;;) {
    const batch = journal.pending().slice(0, 50);
    if (!batch.length) { journal.compact(); return; }
    const entries = batch.map(({ localId, localOrderId, ...e }) => {
      void localId;
      // A round the hub took itself is served by its reference; the cloud finds the round by it.
      if (e.kind === "serve" && localOrderId) return { ...e, orderRef: journal.entries.find((x) => x.localId === localOrderId)?.ref };
      return e;
    });
    const r = await cloud("/api/hub/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ entries }), timeout: 20000 });
    if (!r.ok) throw new Error(`sync ${r.status}`);
    const { results } = await r.json();
    for (const x of results) {
      journal.ack(x.ref, x.result);
      if (String(x.result).startsWith("refused") || String(x.result).includes("check it")) log("Needs a look:", x.ref, x.result);
    }
    log(`Sent ${results.length} offline steps to the cloud.`);
  }
}

// ---- printing -------------------------------------------------------------------------------------------------------

function sendToPrinter(p, bytes) {
  return new Promise((resolve) => {
    let over = false;
    const s = connect({ host: p.host, port: Number(p.port ?? 9100) });
    const done = (ok, why) => { if (over) return; over = true; s.destroy(); if (!ok) log(`Printer "${p.name}" failed: ${why}`); resolve(ok); };
    s.setTimeout(5000, () => done(false, "no answer"));
    s.on("error", (e) => done(false, e.message));
    // Handed over is not printed: a printer that hangs up on the data (jammed, restarting) resets the line just after.
    // Some never close the line themselves, so half a second of quiet counts as taken.
    s.on("close", (bad) => done(!bad, "it hung up"));
    s.on("connect", () => s.end(bytes, () => setTimeout(() => done(true), 500)));
  });
}

const paper = new Paper(file("unprinted.json"), sendToPrinter, log);
setInterval(() => void paper.retry(), 5000);

const sectionNames = () => new Map([...(state?.kitchen?.sections ?? []).map((s) => [s.id, s.name]), ...(state?.board?.menu ?? []).map((s) => [s.id, s.name])]);

async function printRound({ table, no, at, lines, offline }) {
  const names = sectionNames();
  for (const { printer, lines: mine } of routeRound(lines, cfg.printers ?? [], (cat) => names.get(cat) ?? "")) {
    await paper.print(printer, kitchenTicket({ printer: printer.name, venue: state?.venue ?? "", table, no, at, lines: mine, offline, width: cfg.printWidth ?? 42 }));
  }
}

/** Every round the kitchens have not had on paper yet (guest QR orders and till orders alike). */
async function printNewRounds() {
  if (!(cfg.printers ?? []).length) return;
  for (const o of state?.kitchen?.orders ?? []) {
    if (o.status !== "new" || printed.has(o.id) || (o.ref && printed.has(o.ref))) continue;
    printed.add(o.id);
    await printRound({ table: o.table, no: o.no, at: o.at, lines: o.lines });
  }
  writeJson("printed.json", [...printed].slice(-3000));
}

/** Changed orders and moved tables (only the last few minutes, so a restart never reprints old slips). */
async function printNotices() {
  const kitchens = (cfg.printers ?? []).filter((p) => p.role !== "receipt");
  if (!kitchens.length) return;
  for (const n of state?.kitchen?.notices ?? []) {
    const key = `n:${n.id}`;
    if (printed.has(key) || Date.now() - Date.parse(n.at) > 5 * 60_000) continue;
    printed.add(key);
    for (const printer of kitchens) await paper.print(printer, noticeTicket({ printer: printer.name, venue: state?.venue ?? "", notice: n, width: cfg.printWidth ?? 42 }));
  }
  writeJson("printed.json", [...printed].slice(-3000));
}

// ---- answering the till with no internet ----------------------------------------------------------------------------

const board = () => overlay(state?.board, journal.pending(), new Date().toISOString(), state?.receipt);
const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
const staffCookie = (req) => /(?:^|;\s*)loyalty_staff=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? null;

async function offlineApi(req, res, path, body) {
  // Only a till or handheld that was signed in while the internet was up may use the hub with no internet.
  const who = staffCookie(req);
  if (!who || !devices.has(sha(who))) return json(res, 401, { error: "Please sign in again." });
  if (!state?.board) return json(res, 503, { error: "The hub has no copy of the tables yet. It needs the internet once." });
  const at = new Date().toISOString();
  if (req.method === "GET" && path === "/api/staff/board") return json(res, 200, board());

  if (req.method === "POST" && path === "/api/staff/board/add") {
    if (!body?.tableId || !Array.isArray(body.items) || !body.items.length) return json(res, 400, { error: "Pick a table and at least one item." });
    const table = state.board.tables.find((t) => t.id === body.tableId);
    if (!table) return json(res, 404, { error: "Table not found." });
    const problem = roundProblem(state.board, body.items);
    if (problem) return json(res, 409, { error: problem });
    const ref = typeof body.clientRef === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.clientRef) ? body.clientRef : randomUUID();
    const localId = randomUUID();
    if (journal.add({ kind: "round", ref, at, tableId: table.id, items: body.items, localId })) {
      const menu = menuIndex(state.board);
      const lines = body.items.map((i) => priceLine(menu.get(i.id), i));
      printed.add(ref);
      writeJson("printed.json", [...printed].slice(-3000));
      void printRound({ table: table.label, no: null, at, lines, offline: true });
    }
    return json(res, 200, board());
  }

  if (req.method === "POST" && path === "/api/staff/board/order") {
    if (body?.action !== "serve") return json(res, 503, { error: "That needs the internet. Only Served works offline." });
    const local = journal.pending().find((e) => e.localId === body.orderId);
    journal.add({ kind: "serve", ref: randomUUID(), at, ...(local ? { localOrderId: local.localId } : { orderId: body.orderId }) });
    return json(res, 200, board());
  }

  if (req.method === "POST" && (path === "/api/staff/board/close" || path === "/api/staff/board/pay")) {
    const b = board();
    const tab = b.tabs.find((t) => t.id === body?.tabId);
    if (!tab) return json(res, 404, { error: "Bill not found." });
    if (path.endsWith("/pay") && Number(body.amountFils) !== tab.balanceFils) return json(res, 503, { error: "Part payments need the internet. Take the whole bill, or wait for the connection." });
    const tableId = b.tables.find((t) => t.label === tab.table)?.id;
    const method = body.method ?? "cash";
    const tendered = method === "cash" && body.tenderedFils ? Number(body.tenderedFils) : undefined;
    if (tendered !== undefined && tendered < tab.balanceFils) return json(res, 400, { error: "The cash handed over is less than the amount." });
    journal.add({ kind: "close", ref: randomUUID(), at, tableId, method, ...(tendered ? { tenderedFils: tendered } : {}), totalFils: tab.totalFils });
    const rp = receiptPrinter(cfg.printers ?? []);
    if (rp) {
      const r = state.receipt ?? {};
      void paper.print(rp, receiptTicket({ venue: state.venue, header: r.header, footer: r.footer, vatNumber: r.vatNumber, table: tab.table, lines: tab.lines ?? [], totalFils: tab.totalFils, vatFils: vatOf(tab.totalFils, r.rateBp, true), rateBp: r.rateBp, paid: true, method, tenderedFils: tendered, at, width: cfg.printWidth ?? 42 }));
    }
    // No receipt link: the hub printed the receipt itself (the cloud gives it a number when it syncs).
    return json(res, 200, { ...board(), changeFils: tendered ? tendered - tab.balanceFils : 0 });
  }

  return json(res, 503, { error: "That needs the internet. The hub keeps orders, served and paid bills until it is back." });
}

// ---- the server -----------------------------------------------------------------------------------------------------

function readBody(req) {
  return new Promise((resolve) => { const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => resolve(Buffer.concat(parts))); });
}

async function passOn(req, res, path, raw) {
  const r = await fetch(new URL(req.url, CLOUD), { method: req.method, headers: forwardHeaders(req.headers, `${CLOUD.protocol}//${CLOUD.host}`), body: ["GET", "HEAD"].includes(req.method) ? undefined : raw, redirect: "manual", signal: AbortSignal.timeout(15000) });
  const headers = {};
  r.headers.forEach((v, k) => { if (!["content-encoding", "content-length", "transfer-encoding", "set-cookie", "strict-transport-security"].includes(k)) headers[k] = v; });
  const cookies = r.headers.getSetCookie?.() ?? [];
  if (cookies.length) headers["set-cookie"] = cookies.map(rewriteSetCookie);
  if (headers.location) headers.location = headers.location.replace(`${CLOUD.protocol}//${CLOUD.host}`, "");
  const body = Buffer.from(await r.arrayBuffer());
  // A till that the cloud just let see the board is one the hub trusts while the internet is down.
  const who = staffCookie(req);
  if (who && path === "/api/staff/board" && r.ok && !devices.has(sha(who))) { devices.add(sha(who)); writeJson("devices.json", [...devices].slice(-200)); }
  if (req.method === "GET" && r.ok && keepable(path)) keepPage(path, headers["content-type"] ?? "text/html", body);
  res.writeHead(r.status, headers);
  res.end(body);
}

createServer(async (req, res) => {
  const path = new URL(req.url, "http://hub").pathname;
  try {
    if (path === "/hub/status") {
      return json(res, 200, { online, snapshotAt: state?.at ?? null, waiting: journal.pending().length, unprinted: paper.waiting.length, refused: journal.refused().map((e) => ({ kind: e.kind, at: e.at, result: e.result })), printers: (cfg.printers ?? []).map((p) => p.name) });
    }
    const raw = await readBody(req);
    if (online) {
      try { return await passOn(req, res, path, raw); } catch (e) { online = false; log("Cloud did not answer; the hub takes over.", e?.message ?? ""); }
    }
    if (path.startsWith("/api/")) {
      let body = null;
      try { body = raw.length ? JSON.parse(raw.toString("utf8")) : null; } catch { /* not JSON */ }
      return await offlineApi(req, res, path, body);
    }
    const kept = keepable(path) ? keptPage(path) : null;
    if (kept) { res.writeHead(200, { "content-type": kept.type }); return res.end(kept.body); }
    res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
    res.end("No internet, and this page was not kept on the hub. Open /staff/till or /staff/waiter.");
  } catch (e) {
    log("error", e?.message ?? e);
    if (!res.headersSent) json(res, 500, { error: "The hub had a problem. Try again." });
  }
}).listen(PORT, "0.0.0.0", () => log(`Venue hub on port ${PORT}. Tills open http://<this PC's address>:${PORT}/staff/till`));

await refresh();
setInterval(() => void refresh(), Number(cfg.pollSeconds ?? 3) * 1000);
