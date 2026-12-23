#!/usr/bin/env node
// The venue hub: runs on the venue's own PC (Windows or Mac, Node 22+, nothing to install).
// Tills and waiter handhelds on the venue Wi-Fi open http://<this PC>:8787/staff/till (or /staff/waiter).
// * Internet up: every request is passed to the cloud; each new round is printed on its kitchen or bar printer.
// * Internet down: the hub answers the till itself from its last copy of the board: new rounds (printed at once),
//   served, and bills paid in full (receipt printed). Everything is kept in data/journal.jsonl and sent to the
//   cloud, in order, when the internet is back. Discounts, voids, part payments and guest cards need the internet.
// Read hub/README.md first. Never put the hub key anywhere but config.json on this PC.

import { createServer } from "node:http";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Journal } from "./lib/journal.mjs";
import { Paper } from "./lib/paper.mjs";
import { saveFile } from "./lib/save.mjs";
import { billPage } from "./lib/bill.mjs";
import { kitchenTicket, noticeTicket, receiptTicket } from "./lib/escpos.mjs";
import { routeRound, receiptPrinter } from "./lib/routing.mjs";
import { isLocalTab, menuIndex, overlay, priceLine, roundProblem, vatOf } from "./lib/overlay.mjs";
import { forwardHeaders, isScreen, keepable, plainCsp, rewriteSetCookie } from "./lib/proxy.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const cfgFile = process.argv[2] ?? join(here, "config.json");
if (!existsSync(cfgFile)) { console.error(`No ${cfgFile}. Copy config.example.json to config.json and fill it in.`); process.exit(1); }
// Notepad may save the file with a byte-order mark, which JSON.parse refuses.
const cfg = JSON.parse(readFileSync(cfgFile, "utf8").replace(/^\uFEFF/, ""));
const CLOUD = new URL(cfg.cloud);
const PORT = Number(cfg.port ?? 8787);
const DATA = resolve(here, cfg.dataDir ?? "data");
mkdirSync(DATA, { recursive: true });
const file = (n) => join(DATA, n);
const readJson = (n, dflt) => { try { return JSON.parse(readFileSync(file(n), "utf8")); } catch { return dflt; } };
const writeJson = (n, v) => { try { saveFile(file(n), JSON.stringify(v)); return true; } catch (e) { log(`Could not save ${n}:`, e.message); return false; } };
const sha = (s) => createHash("sha256").update(s).digest("hex");
const LOG = cfg.logFile ? resolve(here, cfg.logFile) : null;
const log = (...a) => {
  console.log(new Date().toISOString().slice(11, 19), ...a);
  if (!LOG) return;
  try {
    appendFileSync(LOG, `${new Date().toISOString()} ${a.join(" ")}\n`);
    if (statSync(LOG).size > 5_000_000) renameSync(LOG, LOG + ".old");
  } catch { /* a log that cannot be written never stops the hub */ }
};

const journal = new Journal(file("journal.jsonl"));
let state = readJson("snapshot.json", null); // { board, kitchen, receipt, venue, at }
const printed = new Set(readJson("printed.json", []));
/** Steps the cloud did not take, or took at another amount: a person has to look. Kept for the status page. */
const toCheck = readJson("tocheck.json", []);
const devices = new Set(readJson("devices.json", []));
// Pages and files kept so a till opens with no internet, on disk too (a restart during an outage keeps them).
mkdirSync(file("pages"), { recursive: true });
const pageFile = (path) => file(join("pages", sha(path)));
const keptPage = (path) => { try { const meta = readJson(join("pages", sha(path) + ".json"), null); return meta ? { type: meta.type, body: readFileSync(pageFile(path)) } : null; } catch { return null; } };
const keepPage = (path, type, body) => { try { saveFile(pageFile(path), body); } catch { return; } writeJson(join("pages", sha(path) + ".json"), { path, type }); };
let online = false;
/** Bills paid here with no internet, by tab, so the till can print the receipt and a second copy. */
const paidBills = new Map();

// ---- the cloud ------------------------------------------------------------------------------------------------------

async function cloud(path, init = {}) {
  return fetch(new URL(path, CLOUD), { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${cfg.key}` }, signal: AbortSignal.timeout(init.timeout ?? 6000) });
}

let refreshing = false, onDisk = null;
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    // What the cloud had answered before this copy was made is in it; anything answered later is still laid on top.
    const answered = journal.entries.filter((e) => journal.done.has(e.ref)).map((e) => e.ref);
    const r = await cloud("/api/hub/board");
    if (r.status === 401) { log("The cloud refused the hub key. Check config.json, or ask the owner for a new key."); online = true; return; }
    if (!r.ok) throw new Error(`board ${r.status}`);
    let fresh = await r.json(), applied = answered;
    // The tills go back to the cloud only once it has every step taken without it. Until then its board is neither before
    // nor after those steps, and mixing the two bills a round twice or not at all: the hub's own copy and list go on.
    let failed = null;
    const sent = await sync().catch((e) => { failed = e; });
    if (failed && state) {
      log("Could not send the offline steps yet:", failed.message ?? failed);
      online = false;
      printNewRounds(fresh.kitchen);
      printNotices(fresh.kitchen);
      return;
    }
    if (sent) {
      applied = journal.entries.filter((e) => journal.done.has(e.ref)).map((e) => e.ref);
      const again = await cloud("/api/hub/board");
      if (!again.ok) throw new Error(`board ${again.status}`);
      fresh = await again.json();
    }
    state = { ...fresh, applied, at: new Date().toISOString() };
    // Last: a line that drops again before this leaves the tills on the copy they had.
    if (!online) log("Internet is back.");
    online = true;
    const same = JSON.stringify({ ...state, at: 0, board: { ...state.board, now: 0 } });
    // Only now: a copy that has every step is on disk. The same board is not written again every few seconds.
    if (same === onDisk || writeJson("snapshot.json", state)) { onDisk = same; journal.compact(); }
    printNewRounds();
    printNotices();
  } catch (e) {
    if (online) log("Internet is down: the hub is taking over.", e?.message ?? "");
    online = false;
  } finally {
    refreshing = false;
  }
}

/** Sends the journal to the cloud, oldest first, in batches. Stops at the first failure and tries again later. How many steps it answered. */
async function sync() {
  let size = 10, sent = 0;
  for (;;) {
    const batch = journal.pending().slice(0, size);
    if (!batch.length) return sent;
    const entries = batch.map(({ localId, localOrderId, lines, ...e }) => {
      void localId; void lines;
      // A round the hub took itself is served by its reference; the cloud finds the round by it.
      if (e.kind === "serve" && localOrderId) return { ...e, orderRef: journal.entries.find((x) => x.localId === localOrderId)?.ref };
      return e;
    });
    const r = await cloud("/api/hub/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ entries }), timeout: 20000 });
    let results;
    // One step the cloud cannot read answers 400 for the whole batch: sent one by one, only the bad one is given up.
    // The cloud's 400 says why; any other (a Wi-Fi sign-in page, a proxy) must not cost an order.
    if (r.status === 400 && (await r.json().catch(() => null))?.error) {
      if (batch.length > 1) { size = 1; continue; }
      results = [{ ref: batch[0].ref, result: "refused: the cloud could not read this step" }];
    } else {
      if (!r.ok) throw new Error(`sync ${r.status}`);
      ({ results } = await r.json());
    }
    for (const x of results) {
      journal.ack(x.ref, x.result);
      const round = batch.find((e) => e.ref === x.ref && e.kind === "round");
      if (round && String(x.result).startsWith("refused")) cancelRound(x.ref, round.tableId, round.lines);
      if (String(x.result).startsWith("refused") || String(x.result).includes("check it")) {
        const e = batch.find((s) => s.ref === x.ref);
        log("Needs a look:", x.ref, x.result);
        toCheck.push({ kind: e?.kind, at: e?.at, table: tableLabel(e?.tableId), totalFils: e?.totalFils, result: x.result });
        writeJson("tocheck.json", toCheck.slice(-50));
      }
    }
    sent += results.length;
    log(`Sent ${results.length} offline steps to the cloud.`);
  }
}

// ---- printing -------------------------------------------------------------------------------------------------------

function sendToPrinter(p, bytes) {
  return new Promise((resolve) => {
    let over = false;
    const s = connect({ host: p.host, port: Number(p.port ?? 9100) });
    let reached = false;
    const done = (ok, why) => { if (over) return; over = true; s.destroy(); if (!ok) log(`Printer "${p.name}" failed: ${why}`); resolve(ok || (reached && "broke")); };
    s.setTimeout(5000, () => done(false, "no answer"));
    s.on("error", (e) => done(false, e.message));
    // Handed over is not printed: a printer that hangs up on the data (jammed, restarting) resets the line just after.
    // Some never close the line themselves, so half a second of quiet counts as taken.
    s.on("close", (bad) => done(!bad, "it hung up"));
    s.on("connect", () => { reached = true; s.end(bytes, () => setTimeout(() => done(true), 500)); });
  });
}

const paper = new Paper(file("unprinted.json"), sendToPrinter, log);
setInterval(() => void paper.retry(), 5000);

const sectionNames = () => new Map([...(state?.kitchen?.sections ?? []).map((s) => [s.id, s.name]), ...(state?.board?.menu ?? []).map((s) => [s.id, s.name])]);

const routed = (lines) => { const names = sectionNames(); return routeRound(lines, cfg.printers ?? [], (cat) => names.get(cat) ?? ""); };
// Always after the tickets themselves are saved: a crash in between prints twice rather than not at all.
const savePrinted = () => writeJson("printed.json", [...printed].slice(-3000));

// Not waited for: the paper keeps each ticket on disk itself, and a printer that is off must not hold up a till.
function printRound({ table, no, at, lines, offline }) {
  for (const { printer, lines: mine } of routed(lines)) {
    void paper.print(printer, kitchenTicket({ printer: printer.name, venue: state?.venue ?? "", table, no, at, lines: mine, offline, width: cfg.printWidth ?? 42 }));
  }
}

/** A handheld that took a round prints it itself and marks the round's reference: that paper is never the hub's. */
const handheldPrints = (ref) => typeof ref === "string" && ref.startsWith("dp-");

/**
 * Every round the kitchens have not had on paper yet (guest QR orders and till orders alike). A held round waits until
 * staff fire it. With no printers set another program prints: its rounds count as done, so the day the printers are
 * added here the open ones do not all print a second time.
 */
function printNewRounds(kitchen = state?.kitchen) {
  const before = printed.size;
  for (const o of kitchen?.orders ?? []) {
    // No dishes = read between the round and its dishes being written: it is complete at the next look.
    if (o.status !== "new" || o.held || !o.lines?.length || handheldPrints(o.ref) || printed.has(o.id) || (o.ref && printed.has(o.ref))) continue;
    printed.add(o.id);
    if (o.ref) printed.add(o.ref);
    printRound({ table: o.table, no: o.no, at: o.at, lines: o.lines });
  }
  if (printed.size !== before) savePrinted();
}

const REF = /^[A-Za-z0-9-]{8,64}$/;
const tableLabel = (id) => [...(state?.board?.tables ?? []), ...(state?.board?.away ?? [])].find((t) => t.id === id)?.label;

/** The kitchen's lines the till sent along with a round (held ones already left out), or null when there are none to trust. */
function ticketLines(body) {
  const lines = body?.ticket?.lines;
  const ok = Array.isArray(lines) && lines.length <= 200 && lines.every((l) => l && typeof l.name === "string" && Number.isInteger(l.qty)
    && (l.options == null || (Array.isArray(l.options) && l.options.every((o) => o && typeof o.en === "string"))));
  return ok ? lines : null;
}

/** With the internet up: the ticket is on paper at the tap, before the cloud answers. Only for a till the cloud let in before. */
function printAtTap(req, body) {
  const ref = body?.clientRef, lines = ticketLines(body), table = tableLabel(body?.tableId), who = staffCookie(req);
  if (!lines?.length || !table || !REF.test(ref ?? "") || handheldPrints(ref) || printed.has(ref) || !who || !devices.has(sha(who)) || !routed(lines).length) return;
  printed.add(ref);
  printRound({ table, no: Number.isInteger(body.ticket.no) ? body.ticket.no : null, at: new Date().toISOString(), lines });
  savePrinted();
}

/**
 * A round that is on paper here but was refused: tell the same printers to stop. The reference is forgotten, so if the
 * till sends the round again and it is placed, the kitchen gets a new ticket for it.
 */
function cancelRound(ref, tableId, lines) {
  if (!lines?.length || !printed.delete(ref)) return;
  const notice = { kind: "changed", table: tableLabel(tableId) ?? "?", at: new Date().toISOString() };
  for (const { printer, lines: removed } of routed(lines)) {
    void paper.print(printer, noticeTicket({ printer: printer.name, venue: state?.venue ?? "", notice: { ...notice, removed }, width: cfg.printWidth ?? 42 }));
  }
  savePrinted();
}

/** Changed orders and moved tables (only the last few minutes, so a restart never reprints old slips). */
function printNotices(kitchen = state?.kitchen) {
  const kitchens = (cfg.printers ?? []).filter((p) => p.role !== "receipt");
  if (!kitchens.length) return;
  const before = printed.size;
  for (const n of kitchen?.notices ?? []) {
    const key = `n:${n.id}`;
    if (printed.has(key) || Date.now() - Date.parse(n.at) > 5 * 60_000) continue;
    printed.add(key);
    for (const printer of kitchens) void paper.print(printer, noticeTicket({ printer: printer.name, venue: state?.venue ?? "", notice: n, width: cfg.printWidth ?? 42 }));
  }
  if (printed.size !== before) savePrinted();
}

// ---- answering the till with no internet ----------------------------------------------------------------------------

/** What was done here and is not in the copy of the board yet, sent or not. A step the cloud refused did not happen. */
const steps = () => journal.entries.filter((e) => !state?.applied?.includes(e.ref) && !String(journal.done.get(e.ref) ?? "").startsWith("refused"));
/** Rounds the copy already has: a handheld may have sent one to the cloud itself while it still waits here. */
const known = () => new Set((state?.kitchen?.orders ?? []).map((o) => o.ref).filter(Boolean));
const board = () => overlay(state?.board, steps(), new Date().toISOString(), state?.receipt, known());
/** The held half of a round has a reference of its own (web/src/lib/table/db.ts, heldRef). */
const bothHalves = (ref) => [ref, `h-${ref}`.slice(0, 64)];
/** The rounds on a table's bill now: those taken here since it was last paid. */
function roundsOnBill(tableId) {
  let refs = [];
  for (const e of journal.entries) if (e.tableId === tableId) refs = e.kind === "close" ? [] : e.kind === "round" ? [...refs, ...bothHalves(e.ref)] : refs;
  return refs;
}
const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
const staffCookie = (req) => /(?:^|;\s*)loyalty_staff=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? null;

/** Writes a round down for the cloud, once per reference, and prints it unless a handheld does. */
function takeRound(ref, at, table, body) {
  const menu = menuIndex(state.board);
  const lines = ticketLines(body) ?? body.items.filter((i) => !i.hold && menu.has(i.id)).map((i) => priceLine(menu.get(i.id), i));
  if (journal.add({ kind: "round", ref, at, tableId: body.tableId, items: body.items, localId: randomUUID(), lines }) && lines.length && !handheldPrints(ref) && !printed.has(ref)) {
    printed.add(ref);
    printRound({ table, no: null, at, lines, offline: !online });
    savePrinted();
  }
}

/**
 * A handheld's round the internet has not taken, over the venue Wi-Fi (sunmi-app, Lan.java), so this till can bill it.
 * The handheld sends it to the cloud as well: whichever gets there first places it, and the reference makes it one order.
 */
function lanRound(req, res, raw) {
  const mine = createHmac("sha256", cfg.lanCode).update(raw).digest(), theirs = Buffer.from(String(req.headers["x-orbyn-sign"] ?? ""), "hex");
  if (theirs.length !== mine.length || !timingSafeEqual(theirs, mine)) return json(res, 401, { error: "Wrong till code." });
  let q = null;
  try { q = JSON.parse(raw.toString("utf8")); } catch { /* answered below */ }
  if (q?.ping === true) return json(res, 200, { ok: true });
  const b = q?.body, items = b?.items, at = new Date(q?.at ?? NaN);
  if (!REF.test(q?.ref ?? "") || isNaN(at) || !Array.isArray(items) || !items.length || items.length > 200 || !items.every((i) => typeof i?.id === "string" && Number.isInteger(i.qty) && i.qty > 0)) return json(res, 400, { error: "Not a round." });
  // The cloud has it already and only the answer was lost, or it was billed here in an earlier outage and the handheld was
  // off since: a second copy would double the bill.
  if (known().has(q.ref) || printed.has(`r:${q.ref}`)) return json(res, 200, { ok: true });
  const table = tableLabel(b.tableId);
  if (!table) return json(res, 503, { error: "This till does not know that table yet." });
  takeRound(q.ref, at.toISOString(), table, b);
  printed.add(`r:${q.ref}`);
  savePrinted();
  return json(res, 200, { ok: true });
}

async function offlineApi(req, res, path, body) {
  // Only a till or handheld that was signed in while the internet was up may use the hub with no internet.
  const who = staffCookie(req);
  if (!who || !devices.has(sha(who))) return json(res, 401, { error: "Please sign in again." });
  if (!state?.board) return json(res, 503, { error: "The hub has no copy of the tables yet. It needs the internet once." });
  const at = new Date().toISOString();
  if (req.method === "GET" && path === "/api/staff/board") return json(res, 200, board());

  if (req.method === "POST" && path === "/api/staff/board/add") {
    if (!body?.tableId || !Array.isArray(body.items) || !body.items.length) return json(res, 400, { error: "Pick a table and at least one item." });
    const table = tableLabel(body.tableId);
    // Opened after the hub's last copy: not "404", which the till takes as refused and drops. 503 = it keeps the round.
    if (!table) return json(res, 503, { error: "The hub does not know this order yet. The round is kept on this till." });
    const ref = REF.test(body.clientRef ?? "") ? body.clientRef : randomUUID();
    // Already on paper from the tap, and the cloud may have placed it before the line went: only the cloud can refuse it.
    const problem = printed.has(ref) ? null : roundProblem(state.board, body.items);
    if (problem) return json(res, 409, { error: problem });
    takeRound(ref, at, table, body);
    return json(res, 200, board());
  }

  if (req.method === "POST" && path === "/api/staff/board/order") {
    if (body?.action !== "serve") return json(res, 503, { error: "That needs the internet. Only Served works offline." });
    const local = steps().find((e) => e.localId === body.orderId);
    journal.add({ kind: "serve", ref: randomUUID(), at, ...(local ? { localOrderId: local.localId } : { orderId: body.orderId }) });
    return json(res, 200, board());
  }

  if (req.method === "POST" && (path === "/api/staff/board/close" || path === "/api/staff/board/pay")) {
    const b = board();
    const tab = b.tabs.find((t) => t.id === body?.tabId);
    if (!tab) return json(res, 404, { error: "Bill not found." });
    if (path.endsWith("/pay") && Number(body.amountFils) !== tab.balanceFils) return json(res, 503, { error: "Part payments need the internet. Take the whole bill, or wait for the connection." });
    const tableId = [...b.tables, ...(b.away ?? [])].find((t) => t.label === tab.table)?.id;
    const method = body.method ?? "cash";
    const tendered = method === "cash" && body.tenderedFils ? Number(body.tenderedFils) : undefined;
    if (tendered !== undefined && tendered < tab.balanceFils) return json(res, 400, { error: "The cash handed over is less than the amount." });
    const ref = randomUUID();
    journal.add({ kind: "close", ref, at, tableId, method, ...(tendered ? { tenderedFils: tendered } : {}), totalFils: tab.totalFils, seenAt: state.board.now, orderIds: (state.board.orders ?? []).filter((o) => o.table === tab.table).map((o) => o.id), refs: roundsOnBill(tableId) });
    paidBills.set(tab.id, { ref, tab, at, paid: { method, tenderedFils: tendered } });
    if (paidBills.size > 200) paidBills.delete(paidBills.keys().next().value);
    const rp = receiptPrinter(cfg.printers ?? []);
    if (rp) {
      const r = state.receipt ?? {};
      void paper.print(rp, receiptTicket({ venue: state.venue, header: r.header, footer: r.footer, vatNumber: r.vatNumber, table: tab.table, lines: tab.lines ?? [], totalFils: tab.totalFils, vatFils: vatOf(tab.totalFils, r.rateBp, true), rateBp: r.rateBp, paid: true, method, tenderedFils: tendered, at, width: cfg.printWidth ?? 42 }));
    }
    // Without a receipt printer of the hub's own, the till opens the receipt and prints it (offlineBill).
    return json(res, 200, { ...board(), changeFils: tendered ? tendered - tab.balanceFils : 0 });
  }

  return json(res, 503, { error: "That needs the internet. The hub keeps orders, served and paid bills until it is back." });
}

// ---- the server -----------------------------------------------------------------------------------------------------

function readBody(req, max = Infinity) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on("data", (c) => { size += c.length; if (size > max) { req.destroy(); reject(new Error("too large")); } else parts.push(c); });
    req.on("end", () => resolve(Buffer.concat(parts)));
  });
}
const thisPc = (req) => /^(::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress ?? "");

async function passOn(req, res, path, raw) {
  const r = await fetch(new URL(req.url, CLOUD), { method: req.method, headers: forwardHeaders(req.headers, `${CLOUD.protocol}//${CLOUD.host}`), body: ["GET", "HEAD"].includes(req.method) ? undefined : raw, redirect: "manual",
    // The board is asked for every few seconds and the hub has a copy: a slow line gets the copy sooner.
    signal: AbortSignal.timeout(req.method === "GET" && path === "/api/staff/board" ? 6000 : 15000) });
  const headers = {};
  r.headers.forEach((v, k) => { if (!["content-encoding", "content-length", "transfer-encoding", "set-cookie", "strict-transport-security"].includes(k)) headers[k] = v; });
  const cookies = r.headers.getSetCookie?.() ?? [];
  if (cookies.length) headers["set-cookie"] = cookies.map(rewriteSetCookie);
  if (headers["content-security-policy"]) headers["content-security-policy"] = plainCsp(headers["content-security-policy"]);
  if (headers.location) headers.location = headers.location.replace(`${CLOUD.protocol}//${CLOUD.host}`, "");
  const body = Buffer.from(await r.arrayBuffer());
  // A till that the cloud just let see the board is one the hub trusts while the internet is down.
  const who = staffCookie(req);
  if (who && path === "/api/staff/board" && r.ok && !devices.has(sha(who))) { devices.add(sha(who)); writeJson("devices.json", [...devices].slice(-200)); }
  // Signed out or removed there: no longer trusted here either, for a ticket at the tap or for the board.
  if (who && r.status === 401 && path.startsWith("/api/staff/board") && devices.delete(sha(who))) writeJson("devices.json", [...devices]);
  if (req.method === "GET" && r.ok && keepable(path) && (path.includes(".") || isScreen(headers["content-type"], body))) keepPage(path, headers["content-type"] ?? "text/html", body);
  res.writeHead(r.status, headers);
  res.end(body);
}

/** The bill or receipt the cloud cannot show: it is out of reach, or has not heard yet that this bill exists or is paid. */
function offlineBill(req, path) {
  const id = /^\/staff\/receipt\/([0-9a-f-]{36})$/.exec(path)?.[1], who = staffCookie(req);
  if (!id || req.method !== "GET" || !who || !devices.has(sha(who)) || !state?.board) return null;
  const done = paidBills.get(id), waits = (ref) => journal.pending().some((e) => e.ref === ref);
  if (online && !isLocalTab(id) && !(done && waits(done.ref))) return null;
  const open = board().tabs.find((t) => t.id === id);
  const tab = open ?? done?.tab;
  if (!tab) return null;
  const q = new URL(req.url, "http://hub").searchParams;
  // The hub's own receipt printer already gave the paper when the bill was paid: no second one.
  return billPage({ venue: state.venue, receipt: state.receipt ?? {}, tab, paid: open ? null : done.paid, at: open ? new Date().toISOString() : done.at, gift: q.get("gift") === "1", print: q.get("print") === "1" && (!!open || !receiptPrinter(cfg.printers ?? [])) });
}

async function answer(req, res, path, raw, body) {
  const page = () => { const html = offlineBill(req, path); if (html) { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); res.end(html); } return !!html; };
  if (page()) return;
  if (online) {
    try { return await passOn(req, res, path, raw); } catch (e) { online = false; log("Cloud did not answer; the hub takes over.", e?.message ?? ""); }
  }
  if (path.startsWith("/api/")) return await offlineApi(req, res, path, body);
  if (page()) return; // the line went while the cloud was being asked
  const kept = keepable(path) ? keptPage(path) : null;
  if (kept) { res.writeHead(200, { "content-type": kept.type }); return res.end(kept.body); }
  res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
  res.end("No internet, and this page was not kept on the hub. Open /staff/till or /staff/waiter.");
}

const HOST = cfg.host ?? "0.0.0.0"; // 127.0.0.1 = only this PC
const server = createServer(async (req, res) => {
  try {
    // Inside the try, and only this host: any device on the network can send "//", which is no address at all.
    const url = new URL(req.url, "http://hub");
    if (url.host !== "hub") return json(res, 400, { error: "Bad address." });
    const path = url.pathname;
    if (cfg.lanCode && path === "/lan/round" && req.method === "POST") return lanRound(req, res, await readBody(req, 32 * 1024));
    // With a till code the screens are for this PC only: the network may hand in a round and nothing else.
    if (cfg.lanCode && !thisPc(req)) return json(res, 403, { error: "Open Orbyn on the till itself." });
    if (path === "/hub/status") {
      return json(res, 200, { online, snapshotAt: state?.at ?? null, waiting: journal.pending().length, unprinted: paper.waiting.length, refused: toCheck.slice(-50), printers: (cfg.printers ?? []).map((p) => p.name) });
    }
    const raw = await readBody(req);
    let body = null;
    try { body = raw.length && path.startsWith("/api/") ? JSON.parse(raw.toString("utf8")) : null; } catch { /* not JSON */ }
    if (req.method !== "POST" || path !== "/api/staff/board/add") return await answer(req, res, path, raw, body);
    if (online) printAtTap(req, body);
    await answer(req, res, path, raw, body);
    // The till drops a round on any 4xx but these two, which it sends again after signing in (outbox.ts, Till.tsx).
    if (res.statusCode >= 400 && res.statusCode < 500 && ![401, 423].includes(res.statusCode)) cancelRound(body?.clientRef, body?.tableId, ticketLines(body));
    else if (res.statusCode < 300 && online && !printed.has(body?.clientRef)) void refresh(); // not printed at the tap: fetch it now
  } catch (e) {
    log("error", e?.message ?? e);
    if (!res.headersSent) json(res, 500, { error: "The hub had a problem. Try again." });
  }
});
server.on("error", (e) => {
  console.error(e.code === "EADDRINUSE" ? `Port ${PORT} is already in use by another program (or the hub is already running). Close that program, or set another "port" in ${cfgFile}.` : `The hub could not open port ${PORT}: ${e.message}`);
  process.exit(1);
});
await new Promise((ready) => server.listen(PORT, HOST, ready)); // nothing is printed or sent before the port is ours
log(`Venue hub on port ${PORT}. Tills open http://${HOST === "127.0.0.1" || cfg.lanCode ? "localhost" : "<this PC's address>"}:${PORT}/staff/till`);

await refresh();
setInterval(() => void refresh(), Number(cfg.pollSeconds ?? 3) * 1000);
