"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { DishPhotos, keepPhotos, photoMap, Thumb } from "../staff/till/DishPhoto";
import PracticeBar from "../staff/PracticeBar";
import { bahrainTime, filsMoney } from "@/lib/format";
import { tx } from "@/lib/uiArabic";
import { LangToggle, UiLangProvider, useT, type T, type UiLang } from "@/lib/uiLang";
import { tableHolds, type Reservation } from "@/lib/table/reservations";
import { chime } from "../staff/chime";
import OrderSheet from "../staff/till/OrderSheet";
import { TablePanel } from "../staff/till/Till";
import { useUpsell } from "../staff/till/useUpsell";
import { canQueue, enqueue, flush, newRef, readOutbox, type Queued } from "../staff/till/outbox";
import { alertIds, filterCounts, freshIds, matchesFilter, tileFor, tillGroups, type BoardData, type Tile, type TillFilter } from "../staff/till/tillState";
import TablesLock, { lockTables } from "../staff/TablesLock";
import { awayOf, placeName } from "../staff/away";
import { printBill } from "../staff/printBill";
import { AREA_KEY, forArea, fromQr, waiting, type Area } from "./deviceState";
import { isOutside } from "../staff/till/tillState";
import { boardHeaders, keepScreen, keptBoard, loadBoard, sendKept, wholeBoard } from "../staff/boardWire";
import { restoreKept, sendRef, unprinted } from "@/lib/table/localPrint";
import "../staff/till/till.css";
import "../staff/console.css";
import "./device.css";

const POLL_MS = 4000;
const HIDDEN_EVERY = 4;
const money = filsMoney;
const dish = (t: T, x: { name: string; nameAr?: string | null }) => (t.lang === "ar" && x.nameAr) || x.name;
const MARK: Record<string, string> = { coal: tx("Coal"), waiter: tx("Waiter"), bill: tx("Bill"), cash: tx("Bill"), machine: tx("Card machine"), reward: tx("Reward") };
const CALL: Record<string, string> = { coal: tx("Coal"), waiter: tx("Waiter"), bill: tx("Bill"), cash: tx("Pay cash: bring the bill"), machine: tx("Pay by card: bring the card machine"), reward: tx("Reward: paid with points") };
const GROUP: Record<string, string> = { inside: tx("Inside"), outside: tx("Outside"), all: tx("Tables"), away: tx("Pick-up and delivery") };
const FILTERS: [TillFilter, string][] = [["all", tx("All")], ["attention", tx("Needs attention")], ["open", tx("Open bills")]];
type View = "orders" | "tables" | "more";

/**
 * Staff Device (Saad, 22 Dec 2026): its own app for Al Roshinah's Sunmi V2s handhelds, not a tab of the staff home.
 * One hand, thumb at the bottom: Orders (what is waiting, oldest first), Tables, New order, More. A table opens full
 * screen with the till's own table panel (rounds, Add or change, Served, bill, pay), so the rules stay in one place.
 * Same sign-in, tables PIN, board API, offline outbox and alerts as the till.
 */
/** This handheld's area lives in localStorage; these let React read it and hear when it changes. */
const areaListeners = new Set<() => void>();
function subscribeArea(cb: () => void) {
  areaListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => { areaListeners.delete(cb); window.removeEventListener("storage", cb); };
}
function readArea(): Area | null {
  const v = window.localStorage.getItem(AREA_KEY);
  return v === "inside" || v === "outside" ? v : null;
}

const NONE: Set<string> = new Set();

export default function Device({ lang = "en", sample = null, ...props }: { venue: string; staffName: string; role: string; lang?: UiLang; locked?: boolean; sample?: "practice" | "demo" | null }) {
  return <UiLangProvider lang={lang}>{sample && <PracticeBar kind={sample} />}<DeviceScreen {...props} /></UiLangProvider>;
}

function DeviceScreen({ venue, staffName, role, locked: startLocked = false }: { venue: string; staffName: string; role: string; locked?: boolean }) {
  const t = useT();
  const [locked, setLockedState] = useState(startLocked);
  const lockedRef = useRef(startLocked);
  const setLocked = useCallback((on: boolean) => { lockedRef.current = on; setLockedState(on); }, []);
  const [board, setData] = useState<BoardData | null>(null);
  // This handheld's area, chosen once and kept on the device (Saad, 22 Dec 2026). Venues with no "O-" tables skip the choice.
  // Read from the device's storage without a setState in an effect: the server renders "not read yet", the browser reads it.
  const area = useSyncExternalStore(subscribeArea, readArea, () => null);
  const areaRead = useSyncExternalStore(subscribeArea, () => true, () => false);
  const setArea = (a: Area | null) => { if (a) window.localStorage.setItem(AREA_KEY, a); else window.localStorage.removeItem(AREA_KEY); areaListeners.forEach((f) => f()); };
  const hasOutside = !!board?.tables.some((tb) => isOutside(tb.label));
  const data = useMemo(() => (board && area && hasOutside ? forArea(board, area) : board), [board, area, hasOutside]);
  const [now, setNow] = useState("");
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<View>("orders");
  const [filter, setFilter] = useState<TillFilter>("all");
  /** The table open full screen. */
  const [open, setOpen] = useState<string | null>(null);
  /** Taking an order: undefined = closed, null = no table yet, else the table. */
  const [taking, setTaking] = useState<string | null | undefined>(undefined);
  const [lastClosed, setLastClosed] = useState<{ id: string; changeFils: number } | null>(null);
  const [sound, setSound] = useState(false);
  const [printing, setPrinting] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const [outbox, setOutbox] = useState<Queued[]>([]);
  const [refused, setRefused] = useState<Queued[]>([]);
  const flushing = useRef(false);
  /** Calls and rounds just tapped Done / Served: off the list at once, until the server's next board says so itself. */
  const [gone, setGone] = useState<Set<string>>(NONE);
  const upsell = useUpsell(!locked);
  const store = () => (typeof window === "undefined" ? null : window.localStorage);

  // Orders and "served" go onto this device first and to the server behind the screen, so a tap never waits for the
  // network (Saad, 23 Dec 2026: "still a little too slow"). The same queue as the offline till: sent in order, once.
  const pushOutbox = useCallback(async () => {
    const st = store();
    if (!st || flushing.current || !readOutbox(st, venue).length) return;
    flushing.current = true;
    let fresh: BoardData | null = null;
    const r = await flush(st, venue, async (q) => {
      const a = await sendKept<BoardData>(venue, q);
      if (a.result === "sent") fresh = a.board;
      return a.result;
    }).finally(() => { flushing.current = false; });
    setOutbox(readOutbox(st, venue));
    // A refused "served" was already served or cancelled: nothing to tell anyone.
    const lost = r.refused.filter((q) => q.path === "add");
    if (lost.length) setRefused((x) => [...x, ...lost]);
    if (r.left) { setOffline(true); setNotice(t("No internet: kept on this device, it goes to the kitchen when the connection is back.")); return; }
    if (r.sent) setNotice(t("Sent to the kitchen."));
    const board = (fresh as BoardData | null) ?? (r.sent || r.refused.length ? (await loadBoard<BoardData>())?.board ?? null : null);
    if (board) { setData(board); setGone(NONE); setNow(new Date().toISOString()); }
  }, [venue, t]);

  // An order being taken: a lock or a sign-out waits until it is sent or closed, so nothing typed is lost.
  const taken = useRef(false);
  useEffect(() => { taken.current = taking !== undefined; }, [taking]);
  /** Tickets the Orbyn app could not print yet. */
  const [noPaper, setNoPaper] = useState(0);

  const load = useCallback(async () => {
    setNoPaper(unprinted());
    if (lockedRef.current) return;
    const res = await loadBoard<BoardData>();
    if (!res) {
      setOffline(true);
      // A start with no internet: the last board this device saw, so staff can still see tables and take orders.
      setData((d) => d ?? keptBoard<BoardData>());
      return;
    }
    if ((res.status === 401 || res.status === 423) && taken.current) return;
    if (res.status === 401) { window.location.assign("/staff?go=device"); return; }
    if (res.status === 423) { setLocked(true); setData(null); return; }
    const d = res.board;
    if (!d) { setOffline(true); return; }
    setOffline(false);
    if (!res.same) {
      setData(d);
      setGone(NONE);
      setNow(new Date().toISOString());
      if (!d.offline) void keepPhotos(d.menu);
    }
    await pushOutbox();
  }, [setLocked, pushOutbox]);

  useEffect(() => {
    const first = setTimeout(() => { const st = store(); if (st) setOutbox(restoreKept(st, venue)); setNow(new Date().toISOString()); void load(); }, 0);
    let tick = 0;
    const poll = setInterval(() => { tick++; if (!document.hidden || tick % HIDDEN_EVERY === 0) void load(); }, POLL_MS);
    const clock = setInterval(() => setNow(new Date().toISOString()), 15_000);
    const back = () => void load();
    window.addEventListener("online", back);
    keepScreen();
    return () => { clearTimeout(first); clearInterval(poll); clearInterval(clock); window.removeEventListener("online", back); };
  }, [load, venue]);

  // A new round, call, card payment or a round a guest took back rings once and buzzes (the till's rule).
  useEffect(() => {
    if (!data) return;
    const ids = alertIds(data);
    if (!seen.current) { seen.current = new Set(ids); return; }
    const fresh = freshIds(seen.current, ids);
    for (const id of fresh) seen.current.add(id);
    if (!fresh.length) return;
    if (audio.current) { void audio.current.resume().catch(() => {}); chime(audio.current); }
    navigator.vibrate?.([200, 100, 200]);
  }, [data]);

  // Sound may only start after a touch: the first finished tap switches it on (see the till for why "click").
  useEffect(() => {
    const wake = () => {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      audio.current ??= new Ctx();
      void audio.current.resume().then(() => setSound(true)).catch(() => {});
    };
    wake();
    window.addEventListener("click", wake);
    return () => window.removeEventListener("click", wake);
  }, []);

  useEffect(() => {
    if (!error && !notice) return;
    const timer = setTimeout(() => { setError(null); setNotice(null); }, error ? 6000 : 3500);
    return () => clearTimeout(timer);
  }, [error, notice]);

  // One action at a time, so a double tap sends once.
  const pending = useRef(false);
  const made = useRef<string | null>(null);
  async function act(path: string, rawBody: unknown): Promise<boolean> {
    if (pending.current) return false;
    pending.current = true;
    try { return await send(path, rawBody); } finally { pending.current = false; }
  }
  async function send(path: string, rawBody: unknown): Promise<boolean> {
    setError(null);
    const body = path === "add" ? { clientRef: newRef(), ...(rawBody as Record<string, unknown>) } : rawBody;
    const st = store();
    if (st && canQueue(path, body)) {
      const b = body as Record<string, unknown>;
      const where = [...(data?.tables ?? []), ...(data?.away ?? [])].find((x) => x.id === b.tableId)?.label ?? data?.orders.find((o) => o.id === b.orderId)?.table ?? "";
      const label = path === "add" ? t("Table {label}: {n} items", { label: where, n: ((b.items as { qty: number }[]) ?? []).reduce((n, i) => n + i.qty, 0) }) : t("Table {label}: served", { label: where });
      // "served" keeps one entry per order, so a second tap before the board catches up adds nothing.
      setOutbox(enqueue(st, venue, path === "add"
        ? sendRef({ body: b as Parameters<typeof sendRef>[0]["body"], label, table: where, menu: data?.menu ?? [], venue, offline })
        : { ref: `serve-${String(b.orderId)}`, path: "order", body: b, at: new Date().toISOString(), label }));
      if (path === "add") setNotice(t("Sending to the kitchen…"));
      else setGone((g) => new Set(g).add(String(b.orderId)));
      void pushOutbox();
      return true;
    }
    const res = await fetch(`/api/staff/board/${path}`, { method: "POST", headers: { "content-type": "application/json", ...boardHeaders() }, body: JSON.stringify(body) }).catch(() => null);
    if (!res) {
      setError(path === "close" || path === "pay" ? t("Closing or paying a bill needs the internet. Try again when it is back.") : t("No connection. Try again."));
      return false;
    }
    const d = wholeBoard(await res.json().catch(() => ({})));
    if ((res.status === 401 || res.status === 423) && taken.current) { setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); return false; }
    if (res.status === 401) { window.location.assign("/staff?go=device"); return false; }
    if (res.status === 423) { setLocked(true); setData(null); return false; }
    if (!res.ok) { setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); void load(); return false; }
    if (!d || !Array.isArray(d.tables)) { void load(); return true; }
    if (typeof d.madeId === "string") made.current = d.madeId;
    const closedId = path === "close" ? (body as { tabId?: string }).tabId : typeof d.closed === "string" ? d.closed : null;
    if (closedId) { setLastClosed({ id: closedId, changeFils: typeof d.changeFils === "number" ? d.changeFils : 0 }); setOpen(null); }
    if (path === "away") setNotice(t("Sent to the kitchen."));
    if (path === "order-edit") setNotice(t("Saved. The kitchen has the change."));
    setData(d);
    setGone(NONE);
    setNow(new Date().toISOString());
    return true;
  }

  async function print(tabId: string) {
    if (printing) return;
    setPrinting(true);
    try { await printBill(tabId); } finally { setPrinting(false); }
  }

  const groups = useMemo(() => (data ? tillGroups(data.tables, data.away ?? []).map((g) => ({ key: g.key, tiles: g.tables.map((tb) => tileFor(tb, data)) })) : []), [data]);
  const tiles = useMemo(() => groups.flatMap((g) => g.tiles), [groups]);
  const counts = filterCounts(tiles);
  const list = useMemo(() => { const w = data && now ? waiting(data, now) : { calls: [], orders: [] }; return gone.size ? { calls: w.calls.filter((c) => !gone.has(c.id)), orders: w.orders.filter((o) => !gone.has(o.id)) } : w; }, [data, now, gone]);
  const bookingsOn = !!data?.till?.features.reservations;
  const holds = useMemo(() => (bookingsOn && data && now ? tableHolds(data.reservations ?? [], Date.parse(now)) : new Map<string, Reservation>()), [bookingsOn, data, now]);
  const isManager = role === "manager" || role === "owner";
  const closeTable = useCallback(() => setOpen(null), []);
  const pickedTable = data && open ? [...data.tables, ...(data.away ?? [])].find((x) => x.id === open) ?? null : null;
  const picked = pickedTable ? tiles.find((x) => x.id === pickedTable.id) ?? tileFor(pickedTable, data!) : null;
  const pickedTab = pickedTable ? data?.tabs.find((x) => x.table === pickedTable.label) : undefined;
  const waitingCount = list.calls.length + list.orders.length;
  const name = (label: string) => (data && awayOf(data.away, label) ? placeName(t, label, data.away) : label);

  // The phone's Back button closes what is open (order, then table) instead of leaving the app.
  useEffect(() => {
    if (!open && taking === undefined) return;
    history.pushState({ dv: 1 }, "");
    const onBack = () => { if (taking !== undefined) setTaking(undefined); else setOpen(null); };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [open, taking]);

  if (locked) return <TablesLock venue={venue} onOpen={(off) => { setLocked(false); if (off) { setOffline(true); setData(keptBoard<BoardData>()); } void load(); }} />;

  if (areaRead && board && hasOutside && !area) {
    return (
      <main className="tl dv dv-area" dir={t.dir} lang={t.lang}>
        <h1>{t("Which area is this device for?")}</h1>
        <p>{t("It will show only that area's tables and orders.")}</p>
        <button type="button" className="dv-areabtn" onClick={() => setArea("inside")}>{t("Inside")}</button>
        <button type="button" className="dv-areabtn" onClick={() => setArea("outside")}>{t("Outside")}</button>
      </main>
    );
  }

  const title = view === "orders" ? t("Orders") : view === "tables" ? t("Tables") : t("More");
  const tileButton = (x: Tile) => {
    const held = x.state === "free" ? holds.get(x.id) : undefined;
    return (
      <button key={x.id} type="button" className={`tl-tile dv-tile ${x.state}${held ? " held" : ""}`} onClick={() => setOpen(x.id)}>
        <span className="tl-tname">{name(x.label)}</span>
        {x.calls.length > 0 && <span className="tl-mark">{t(MARK[x.calls[0]] ?? tx("Call"))}</span>}
        <span className="tl-tstate">{held ? t("Reserved") : x.state === "new" ? t("{n} new", { n: x.newRounds }) : x.name ? x.name : x.state === "open" ? t("Bill open") : t("Free")}</span>
        <span className="tl-ttotal">{held ? bahrainTime(held.at) : x.totalFils !== null ? money(x.totalFils) : " "}</span>
      </button>
    );
  };

  return (
    <DishPhotos value={photoMap(data?.menu)}>
    <main className="tl dv" dir={t.dir} lang={t.lang}>
      <header className="dv-top">
        <div className="dv-id">
          <p className="dv-venue">{venue}</p>
          <h1 className="dv-title">{title}</h1>
        </div>
        {(offline || data?.offline) && <span className="dv-pill bad" role="status">{data?.offline && !offline ? t("Hub only") : t("Offline")}</span>}
        {outbox.length > 0 && offline && <span className="dv-pill gold">{t("{n} kept", { n: outbox.length })}</span>}
        {now && <time className="dv-clock" dateTime={now}>{bahrainTime(now)}</time>}
      </header>

      {/* Above everything (a table or an order open too), just over the thumb: the answer to what was just tapped. */}
      <div className="dv-toast" aria-live="polite">
        {error && <p className="dv-msg bad" role="alert" onClick={() => setError(null)}>{error}</p>}
        {notice && <p className="dv-msg ok">{notice}</p>}
      </div>
      <div className="dv-msgs">
        {offline && <p className="dv-msg bad">{t("No internet. Keep taking orders: they are kept on this device and sent when it is back.")}</p>}
        {noPaper > 0 && <p className="dv-msg bad" role="alert">{t("{n} tickets have not printed. Tell the kitchen.", { n: noPaper })}</p>}
        {refused.length > 0 && (
          <div className="dv-msg bad" role="alert">
            <b>{t("Not placed (sold out or changed). Tell the guests:")}</b>
            <ul>{refused.map((q) => <li key={q.ref}>{bahrainTime(q.at)} · {q.label}</li>)}</ul>
            <button type="button" className="tl-btn" onClick={() => setRefused([])}>{t("Dismiss")}</button>
          </div>
        )}
        {lastClosed && lastClosed.changeFils > 0 && (
          <div className="dv-msg ok dv-closed" role="status">
            <span>{t("Bill closed. Give change {money}.", { money: money(lastClosed.changeFils) })}</span>
            <div className="dv-row2">
              <button type="button" className="tl-btn" onClick={() => setLastClosed(null)}>{t("Dismiss")}</button>
            </div>
          </div>
        )}
      </div>

      {!data || !now ? <p className="dv-empty" role="status">{offline ? t("No connection. Trying again…") : t("Loading…")}</p> : (
        <div className="dv-body">
          {view === "orders" && (
            <section aria-label={t("Orders")}>
              {waitingCount === 0 && <p className="dv-empty">{t("No orders waiting.")}</p>}
              {list.calls.length > 0 && (
                <>
                  <h2 className="dv-h">{t("Guests calling")} <b>{list.calls.length}</b></h2>
                  <ul className="tl-calls dv-calls">
                    {list.calls.map((c) => (
                      <li key={c.id} className={`tl-callmsg k-${c.kind}${c.late ? " late" : ""}`}>
                        <button type="button" className="tl-callopen" disabled={!c.tableId} onClick={() => c.tableId && setOpen(c.tableId)}>
                          <b>{name(c.table)}</b>
                          <span>{t(MARK[c.kind] ?? CALL[c.kind] ?? c.kind)}</span>
                          <small>{t("{n} min", { n: c.minutes })}</small>
                        </button>
                        <button type="button" className="tl-calldone" onClick={() => { setGone((g) => new Set(g).add(c.id)); void act("request", { requestId: c.id }); }}>{t("Done")}</button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {list.orders.length > 0 && (
                <>
                  <h2 className="dv-h">{t("Not served yet")} <b>{list.orders.length}</b></h2>
                  <ul className="dv-list">
                    {list.orders.map((o) => (
                      <li key={o.id}>
                        <button type="button" className={`dv-row${o.late ? " late" : ""}`} disabled={!o.tableId} onClick={() => o.tableId && setOpen(o.tableId)}>
                          <span className="dv-rowhead">
                            <b>{name(o.table)}</b>
                            <span className={`dv-src${fromQr(o) ? " qr" : ""}`}>{fromQr(o) ? t("From the table QR") : t("From the till")}</span>
                            <small>{t("{n} min", { n: o.minutes })}</small>
                          </span>
                          <span className="tl-thumbs">{o.lines.slice(0, 6).map((l, i) => <Thumb key={i} name={l.name} />)}</span><span className="dv-rowtext">{o.lines.map((l) => `${l.qty}× ${dish(t, l)}`).join(" · ")}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}

          {view === "tables" && (
            <section aria-label={t("Tables")}>
              <div className="dv-filters" role="group" aria-label={t("Show tables")}>
                {FILTERS.map(([f, label]) => (
                  <button key={f} type="button" className={filter === f ? "on" : ""} aria-pressed={filter === f} onClick={() => setFilter(f)}>{t(label)} <b>{counts[f]}</b></button>
                ))}
              </div>
              {data.tables.length === 0 && <p className="dv-empty">{t("No tables are set up for this venue yet.")}</p>}
              {filter !== "all" && counts[filter] === 0 && <p className="dv-empty">{filter === "attention" ? t("Nothing needs attention right now.") : t("No open bills.")}</p>}
              {groups.map((g) => {
                const shown = g.tiles.filter((x) => matchesFilter(x, filter));
                if (!shown.length) return null;
                return (
                  <div key={g.key} className="dv-group">
                    {(groups.length > 1 || g.key !== "all") && <h2 className="dv-h">{t(GROUP[g.key] ?? g.key)}</h2>}
                    <div className="dv-tiles">{shown.map(tileButton)}</div>
                  </div>
                );
              })}
            </section>
          )}

          {view === "more" && (
            <section className="dv-more" aria-label={t("More")}>
              <p className="dv-who">{t("Signed in as {name}", { name: staffName })}</p>
              <p className={`dv-line${sound ? " ok" : ""}`}>{sound ? t("Alerts on") : t("Touch the screen once for sound")}</p>
              {upsell.on && upsell.wait && upsell.wait.minutes != null && <p className="dv-line">{t("Kitchen ~{n} min", { n: upsell.wait.minutes })}{upsell.wait.queue > 0 ? ` · ${t("{n} waiting", { n: upsell.wait.queue })}` : ""}</p>}
              {outbox.length > 0 && (
                <div className="dv-line">
                  <b>{t("Waiting to send: {n}", { n: outbox.length })}</b>
                  <ul>{outbox.map((q) => <li key={q.ref}>{bahrainTime(q.at)} · {q.label}</li>)}</ul>
                </div>
              )}
              {hasOutside && area && <p className="dv-line"><b>{t("This device: {area}", { area: area === "outside" ? t("Outside") : t("Inside") })}</b></p>}
              <div className="dv-moregrid">
                {hasOutside && <button type="button" className="tl-btn" onClick={() => { setOpen(null); setArea(null); }}>{t("Change area")}</button>}
                <LangToggle className="tl-btn" staff />
                {data.till?.features.shifts && <a className="tl-btn" href="/staff/shift">{data.till.shift ? t("Shift Z{n}", { n: data.till.shift.zNo }) : t("Open shift")}</a>}
                <a className="tl-btn" href="/staff/till">{t("Till screen")}</a>
                <button type="button" className="tl-btn" onClick={() => { setLocked(true); setData(null); void lockTables(); }}>{t("Lock")}</button>
              </div>
            </section>
          )}
        </div>
      )}

      <nav className="dv-tabs" aria-label={t("Screens")}>
        <button type="button" className={view === "orders" ? "on" : ""} aria-current={view === "orders" ? "page" : undefined} onClick={() => setView("orders")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></svg>
          <span>{t("Orders")}</span>{waitingCount > 0 && <b className="dv-badge">{waitingCount}</b>}
        </button>
        <button type="button" className={view === "tables" ? "on" : ""} aria-current={view === "tables" ? "page" : undefined} onClick={() => setView("tables")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" /></svg>
          <span>{t("Tables")}</span>
        </button>
        <button type="button" className="dv-new" disabled={!data} onClick={() => setTaking(null)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          <span>{t("New order")}</span>
        </button>
        <button type="button" className={view === "more" ? "on" : ""} aria-current={view === "more" ? "page" : undefined} onClick={() => setView("more")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
          <span>{t("More")}</span>
        </button>
      </nav>

      {picked && pickedTable && data && (
        <div className="dv-sheet" role="dialog" aria-modal="true" aria-label={t("Table {label}", { label: name(pickedTable.label) })}>
          <TablePanel key={pickedTable.id} label={pickedTable.label} tile={picked} data={data} now={now} act={act} onClose={closeTable} error={error} refresh={() => void load()}
            targets={tiles.filter((x) => x.id !== pickedTable.id && !awayOf(data.away, x.label)).map((x) => ({ id: x.id, label: x.label, busy: x.state !== "free" || x.calls.length > 0 }))}
            onMoved={(toId) => setOpen(toId)} onTake={() => setTaking(pickedTable.id)} isManager={isManager}
            hold={holds.get(pickedTable.id) ?? null} onReserve={null} />
          {pickedTab && data.till?.features.receipts !== false && (
            <footer className="dv-sheetbar">
              <span><small>{t("Tab total")}</small><b>{money(pickedTab.totalFils)}</b></span>
              <button type="button" className="tl-btn tl-ordernew" disabled={printing} onClick={() => void print(pickedTab.id)}>{printing ? t("Printing…") : t("Print bill")}</button>
            </footer>
          )}
        </div>
      )}

      {taking !== undefined && data && (
        <OrderSheet lite data={data} tableId={taking} error={error} pairs={upsell.pairs} onClose={() => { setTaking(undefined); setError(null); }}
          send={async (tableId, items) => { const ok = await act("add", { tableId, items }); if (ok) setOpen(tableId); return ok; }}
          sendAway={async (details, items) => { made.current = null; const ok = await act("away", { details, items }); if (ok && made.current) setOpen(made.current); return ok && Boolean(made.current); }} />
      )}
    </main>
    </DishPhotos>
  );
}
