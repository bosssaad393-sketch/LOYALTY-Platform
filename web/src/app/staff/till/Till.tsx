"use client";

import TabGuests from "./TabGuests";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DishPhotos, keepPhotos, photoMap, Thumb } from "./DishPhoto";
import PracticeBar from "../PracticeBar";
import { bahrainTime, filsMoney } from "@/lib/format";
import { minutesBetween } from "@/lib/table/rules";
import { tx } from "@/lib/uiArabic";
import { LangToggle, UiLangProvider, useT, type T, type UiLang } from "@/lib/uiLang";
import PhoneBar from "@/components/PhoneBar";
import OrderSheet from "./OrderSheet";
import BillTools from "./BillTools";
import PaySheet from "./PaySheet";
import FloorPlan from "./FloorPlan";
import TabName from "./TabName";
import Reservations from "./Reservations";
import { tableHolds, type Reservation } from "@/lib/table/reservations";
import { hasZones, openMinutes, zonesOf } from "@/lib/table/floor";
import ScanSheet from "./ScanSheet";
import { useUpsell } from "./useUpsell";
import { canQueue, enqueue, flush, newRef, readOutbox, type Queued } from "./outbox";
import { alertIds, filterCounts, freshIds, matchesFilter, tileFor, tillGroups, type BoardData, type BoardLine, type BoardTable, type Tile, type TillFilter } from "./tillState";
import { boardHeaders, keepScreen, keptBoard, loadBoard, sendKept, wholeBoard } from "../boardWire";
import { restoreKept, sendRef, unprinted } from "@/lib/table/localPrint";
import "./till.css";
import "../console.css";
import TablesLock, { lockTables } from "../TablesLock";
import MoveForm, { type MoveTarget } from "../MoveForm";
import { awayLine, awayOf, isApp, placeName, CHANNEL } from "../away";
import { waNumber } from "@/lib/receipt/phone";

const POLL_MS = 4000;
/** In the background it still checks, less often, so the alert can reach a screen that is switched away. Same as the board. */
const HIDDEN_EVERY = 4;
const money = filsMoney;
/** A dish name in the screen's language: Arabic when the screen is Arabic and the dish has an Arabic name. */
const dish = (t: T, x: { name: string; nameAr?: string | null }) => (t.lang === "ar" && x.nameAr) || x.name;
/** One card per table with something open: rounds not served yet (oldest first), what was served, the bill so far. */
function orderCards(data: BoardData, now: string) {
  const labels = new Set([...data.orders.map((o) => o.table), ...data.tabs.map((x) => x.table)]);
  return [...labels].map((table) => {
    const rounds = data.orders.filter((o) => o.table === table).sort((a, b) => a.at.localeCompare(b.at));
    const tab = data.tabs.find((x) => x.table === table);
    // Served = what is on the bill minus what is still waiting.
    const left = new Map<string, number>();
    for (const r of rounds) for (const l of r.lines) left.set(l.name, (left.get(l.name) ?? 0) + l.qty);
    const served = (tab?.lines ?? []).map((l) => { const w = Math.min(l.qty, left.get(l.name) ?? 0); left.set(l.name, (left.get(l.name) ?? 0) - w); return { ...l, qty: l.qty - w }; }).filter((l) => l.qty > 0);
    return { table, rounds, served, totalFils: tab ? tab.totalFils : null, wait: rounds.length ? waited(rounds[0].at, now) : 0 };
  }).sort((a, b) => b.wait - a.wait || a.table.localeCompare(b.table, undefined, { numeric: true }));
}
const waited = (from: string, now: string) => Math.max(0, Math.floor(minutesBetween(from, now)));
/** A round waiting this long is marked late, as on the board. */
const LATE_MIN = 15;

/** What each call asks for, as the board words it. */
const CALL: Record<string, string> = { coal: tx("Coal"), waiter: tx("Waiter"), bill: tx("Bill"), cash: tx("Pay cash: bring the bill"), machine: tx("Pay by card: bring the card machine"), reward: tx("Reward: paid with points") };
/** The short word on a tile's marker. */
const MARK: Record<string, string> = { coal: tx("Coal"), waiter: tx("Waiter"), bill: tx("Bill"), cash: tx("Bill"), machine: tx("Card machine"), reward: tx("Reward") };
const GROUP: Record<"inside" | "outside" | "all" | "away", string> = { inside: tx("Inside"), outside: tx("Outside"), all: tx("Tables"), away: tx("Pick-up and delivery") };
const FILTERS: [TillFilter, string][] = [["all", tx("All")], ["attention", tx("Needs attention")], ["open", tx("Open bills")]];

/** The board's two-note chime, made in the browser so there is no sound file to load. */
function chime(ctx: AudioContext) {
  const t = ctx.currentTime;
  for (const [i, f] of [880, 1320].entries()) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.18);
    g.gain.exponentialRampToValueAtTime(0.35, t + i * 0.18 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.5);
    o.connect(g).connect(ctx.destination);
    o.start(t + i * 0.18);
    o.stop(t + i * 0.18 + 0.55);
  }
}

/** A button for something that cannot be taken back: the first tap asks, a second within eight seconds does it (as on the board). */
function Sure({ label, again, className, disabled, onSure }: { label: string; again: string; className: string; disabled?: boolean; onSure: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 8000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button type="button" className={`${className}${armed ? " armed" : ""}`} disabled={disabled} aria-live="polite" onBlur={() => setArmed(false)} onClick={() => { if (armed) { setArmed(false); onSure(); } else setArmed(true); }}>
      {armed ? again : label}
    </button>
  );
}

/** "1 h 20" or "45 min", as the old POS showed how long each table has been sitting. */
function openText(t: T, m: number): string {
  return m < 60 ? t("{n} min", { n: m }).replace(" ", "\u00a0") : t("{h} h {m}", { h: Math.floor(m / 60), m: String(m % 60).padStart(2, "0") });
}

/** The state of a tile in words, so it never rests on colour alone. */
function stateWord(tile: Tile, t: T): string {
  if (tile.state === "new") return t("{n} new", { n: tile.newRounds });
  if (tile.state === "open") return t("Bill open");
  return t("Free");
}

export default function Till({ lang = "en", sample = null, ...props }: { venue: string; lang?: UiLang; role: string; /** The server says this browser has not unlocked the tables (lib/boardLock.ts). */ locked?: boolean; /** Practice or demo deployment (lib/practice.ts). */ sample?: "practice" | "demo" | null }) {
  return <UiLangProvider lang={lang}>{sample && <PracticeBar kind={sample} />}<TillScreen {...props} /></UiLangProvider>;
}

function TillScreen({ venue, role, locked: startLocked = false }: { venue: string; role: string; locked?: boolean }) {
  const t = useT();
  // Locked = the PIN screen shows and nothing is fetched until a PIN opens it again (the server refuses anyway).
  const [locked, setLockedState] = useState(startLocked);
  const lockedRef = useRef(startLocked);
  const setLocked = useCallback((on: boolean) => { lockedRef.current = on; setLockedState(on); }, []);
  const [data, setData] = useState<BoardData | null>(null);
  // Empty until the page is running in the browser, so the clock never differs between the server and the browser.
  const [now, setNow] = useState("");
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<TillFilter>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [scan, setScan] = useState(false);
  /** The reservations diary (0050): undefined = closed, null = open, a table id = open on a new booking for that table. */
  const [diary, setDiary] = useState<string | null | undefined>(undefined);
  /** Taking an order: undefined = closed, null = open with no table yet, else the table it is for. */
  const [taking, setTaking] = useState<string | null | undefined>(undefined);
  // Alerts are always on at the till and cannot be switched off (Saad, 2026-12-01). A browser only lets a page play
  // sound after the screen has been touched once, so the first touch anywhere unlocks it; `sound` says whether it has.
  const [sound, setSound] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<Set<string> | null>(null);

  // The offline till (0052): rounds and "served" taps kept on this tablet while the internet is down.
  const [outbox, setOutbox] = useState<Queued[]>([]);
  const upsell = useUpsell(!locked);
  const [refused, setRefused] = useState<Queued[]>([]);
  const flushing = useRef(false);
  const store = () => (typeof window === "undefined" ? null : window.localStorage);

  // Rounds and "served" go onto this tablet first and to the server behind the screen, so a tap never waits for the
  // network (Saad, 23 Dec 2026). The offline till's own queue: sent in order, once, kept across a reload.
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
    if (r.left) { setOffline(true); return; }
    const board = (fresh as BoardData | null) ?? (r.sent || r.refused.length ? (await loadBoard<BoardData>())?.board ?? null : null);
    if (board) { setData(board); setNow(new Date().toISOString()); }
  }, [venue]);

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
    if (res.status === 401) { window.location.assign("/staff"); return; }
    if (res.status === 423) { setLocked(true); setData(null); return; }
    const d = res.board;
    if (!d) { setOffline(true); return; }
    setOffline(false);
    setData(d);
    if (!d.offline) void keepPhotos(d.menu);
    await pushOutbox();
  }, [setLocked, pushOutbox]);

  useEffect(() => {
    const first = setTimeout(() => { const st = store(); if (st) setOutbox(restoreKept(st, venue)); }, 0);
    const back = () => void load();
    window.addEventListener("online", back);
    // The page itself is kept by the staff worker, so a reload without internet still opens the till.
    keepScreen();
    return () => { clearTimeout(first); window.removeEventListener("online", back); };
  }, [load, venue]);

  useEffect(() => {
    const first = setTimeout(() => { setNow(new Date().toISOString()); void load(); }, 0);
    let tick = 0;
    const poll = setInterval(() => { tick++; if (!document.hidden || tick % HIDDEN_EVERY === 0) void load(); }, POLL_MS);
    const clock = setInterval(() => setNow(new Date().toISOString()), 15_000);
    return () => { clearTimeout(first); clearInterval(poll); clearInterval(clock); };
  }, [load]);

  // A new round, a new call, a card payment or a round a guest took back rings once (the board's rule).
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

  // The first touch or key press anywhere on the screen switches the sound on, and every later one keeps it awake
  // (a tablet may put the sound to sleep after a while).
  useEffect(() => {
    const wake = () => {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const first = !audio.current;
      audio.current ??= new Ctx();
      void audio.current.resume().then(() => { if (first && audio.current) chime(audio.current); setSound(true); }).catch(() => {});
    };
    // On the finished tap ("click"), never on the press: the label gets shorter when sound comes on, and if that
    // happened mid-press the buttons would slide from under the finger and the first tap would be lost (2026-12-08).
    // Tried once on open too: where the browser allows sound without a touch, alerts are on from the start (2026-12-21).
    wake();
    window.addEventListener("click", wake);
    window.addEventListener("keydown", wake);
    return () => { window.removeEventListener("click", wake); window.removeEventListener("keydown", wake); };
  }, []);

  // An error stays on screen for a few seconds, then goes, so an old message is never mistaken for a new one.
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 6000);
    return () => clearTimeout(timer);
  }, [error]);

  // One action at a time: a double tap on Served, Done or Close sends once, not twice (the second would fail).
  const pending = useRef(false);
  async function act(path: string, body: unknown): Promise<boolean> {
    if (pending.current) return false;
    pending.current = true;
    try { return await send(path, body); } finally { pending.current = false; }
  }
  /** Like act, for a new pick-up or delivery order: answers the id of the order it made, so the till can open it. */
  async function actMade(path: string, body: unknown): Promise<string | null> {
    made.current = null;
    const ok = await act(path, body);
    return ok ? made.current : null;
  }
  const made = useRef<string | null>(null);
  const [lastClosed, setLastClosed] = useState<{ id: string; changeFils: number } | null>(null);
  async function send(path: string, rawBody: unknown): Promise<boolean> {
    setError(null);
    // Every round carries the tablet's own reference, so a retry or the offline queue never places it twice (0052).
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
    if (res.status === 401) { window.location.assign("/staff"); return false; }
    if (res.status === 423) { setLocked(true); setData(null); return false; }
    if (!res.ok) { setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); void load(); return false; }
    if (!d || !Array.isArray(d.tables)) { void load(); return true; }
    if (typeof d.madeId === "string") made.current = d.madeId;
    // A bill just closed: offer its receipt (printing needs a tap, so the browser lets the print window open).
    const closedId = path === "close" ? (body as { tabId?: string }).tabId : typeof d.closed === "string" ? d.closed : null;
    if (closedId) setLastClosed({ id: closedId, changeFils: typeof d.changeFils === "number" ? d.changeFils : 0 });
    setData(d);
    setNow(new Date().toISOString());
    return true;
  }

  // The floor plan (0049): zones like the old POS (Lounge, Outdoor, Room, VIP), a plan view, and arranging it.
  const floorOn = !!data?.till?.features.floor;
  const zoned = floorOn && !!data && hasZones(data.tables);
  const zones = useMemo(() => (data ? zonesOf(data.tables) : []), [data]);
  const [zone, setZone] = useState<string | null>(null);
  const [view, setView] = useState<"grid" | "plan">("grid");
  // Saad, 22 Dec 2026: the till iPad opens on order cards (like the owner's "Being ordered now"); Tables is one tap away.
  const [board, setBoard] = useState<"cards" | "tables">("cards");
  const [arranging, setArranging] = useState(false);
  const inZone = useCallback((tb: { zone?: string | null }) => !zone || (tb.zone ?? "").toLowerCase() === zone.toLowerCase(), [zone]);
  const groups = useMemo(() => {
    if (!data) return [];
    if (zoned) {
      const byZone = [...zones, ""].map((z) => ({ key: z, tables: data.tables.filter((tb) => (tb.zone?.trim() ?? "") .toLowerCase() === z.toLowerCase()) }))
        .filter((g) => g.tables.length && (!zone || g.key.toLowerCase() === zone.toLowerCase()));
      const away = tillGroups<BoardTable & { no: number }>([], data.away ?? []);
      return [...byZone.map((g) => ({ key: g.key || "other", label: g.key || null, tiles: g.tables.map((tb) => tileFor(tb, data)) })), ...away.map((g) => ({ key: g.key, label: null, tiles: g.tables.map((tb) => tileFor(tb, data)) }))];
    }
    return tillGroups(data.tables, data.away ?? []).map((g) => ({ key: g.key, label: null as string | null, tiles: g.tables.map((tb) => tileFor(tb, data)) }));
  }, [data, zoned, zones, zone]);
  const tiles = useMemo(() => groups.flatMap((g) => g.tiles), [groups]);
  // Dish name -> its photo, for the small pictures on the order cards (Saad, 22 Dec 2026).
  const photoOf = useMemo(() => photoMap(data?.menu), [data?.menu]);
  const counts = filterCounts(tiles);
  const closeScan = useCallback(() => setScan(false), []);
  const closePanel = useCallback(() => setSelected(null), []);

  // Escape closes the table panel (the scan sheet handles its own).
  useEffect(() => {
    if (!selected || scan) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closePanel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, scan, closePanel]);

  const isManager = role === "manager" || role === "owner";
  // Tables held for a booking now ("Reserved 20:00"), and guest requests still waiting for an answer.
  const bookingsOn = !!data?.till?.features.reservations;
  const holds = useMemo(() => (bookingsOn && data && now ? tableHolds(data.reservations ?? [], Date.parse(now)) : new Map<string, Reservation>()), [bookingsOn, data, now]);
  const requests = bookingsOn ? (data?.reservations ?? []).filter((r) => r.status === "pending").length : 0;
  const closeDiary = useCallback(() => setDiary(undefined), []);
  const tileButton = (x: Tile, extra = "", onArrangePick?: () => void, arrangePicked = false) => {
    const held = x.state === "free" ? holds.get(x.id) : undefined;
    return (
    <button key={x.id} type="button" className={`tl-tile ${x.state}${held ? " held" : ""}${selected === x.id ? " picked" : ""}${arrangePicked ? " moving" : ""} ${extra}`} aria-pressed={onArrangePick ? arrangePicked : selected === x.id}
      onClick={() => (onArrangePick ? onArrangePick() : setSelected(selected === x.id ? null : x.id))}>
      <span className="tl-tname">{data && awayOf(data.away, x.label) ? placeName(t, x.label, data.away) : x.label}</span>
      {x.calls.length > 0 && <span className="tl-mark">{t(MARK[x.calls[0]] ?? tx("Call"))}{x.calls.length > 1 ? ` +${x.calls.length - 1}` : ""}</span>}
      <span className="tl-tstate">{held ? t("Reserved") : x.name ? x.name : stateWord(x, t)}</span>
      <span className="tl-ttotal">{held ? `${bahrainTime(held.at)} · ${held.name}` : <>{x.totalFils !== null ? money(x.totalFils) : " "}{x.openedAt && now ? ` · ${openText(t, openMinutes(x.openedAt, now))}` : ""}{x.covers ? ` · ${t("{n} guests", { n: x.covers })}` : ""}</>}</span>
    </button>
    );
  };

  const pickedTable = data ? [...data.tables, ...(data.away ?? [])].find((x) => x.id === selected) ?? null : null;
  const picked = pickedTable ? tiles.find((x) => x.id === pickedTable.id) ?? null : null;

  if (locked) return <TablesLock venue={venue} onOpen={(off) => { setLocked(false); if (off) { setOffline(true); setData(keptBoard<BoardData>()); } void load(); }} />;

  return (
    <DishPhotos value={photoOf}>
    <main className="tl" dir={t.dir} lang={t.lang}>
      <header className="tl-top">
        <div className="tl-id">
          <p className="tl-venue">{venue}</p>
          <p className="tl-clock" aria-label={t("Time now")}>{now && <time dateTime={now}>{bahrainTime(now)}</time>}</p>
        </div>
        <div className="tl-tools">
          <span className="tl-boardsw" role="group" aria-label={t("Show")}>
            <button type="button" className={board === "cards" ? "on" : ""} aria-pressed={board === "cards"} onClick={() => setBoard("cards")}>{t("Orders")}</button>
            <button type="button" className={board === "tables" ? "on" : ""} aria-pressed={board === "tables"} onClick={() => setBoard("tables")}>{t("Tables")}</button>
          </span>
          <button type="button" className="tl-btn tl-ordernew" onClick={() => setTaking(selected)}>{t("Take order")}</button>
          <button type="button" className="tl-btn tl-scanbtn" onClick={() => setScan(true)}>{t("Scan card")}</button>
          {bookingsOn && <button type="button" className="tl-btn tl-link rv-open" onClick={() => setDiary(null)}>{t("Reservations")}{requests > 0 && <b className="rv-badge" aria-label={t("{n} requests to answer", { n: requests })}>{requests}</b>}</button>}
          {upsell.on && upsell.wait && (upsell.wait.minutes != null || upsell.wait.queue > 0) && (
            <span className="tl-btn tl-wait" role="status" title={t("Typical time from order to ready, last 3 hours")}>
              {upsell.wait.minutes != null ? t("Kitchen ~{n} min", { n: upsell.wait.minutes }) : t("Kitchen")}{upsell.wait.queue > 0 ? ` · ${t("{n} waiting", { n: upsell.wait.queue })}` : ""}
            </span>
          )}
          <details className="tl-more">
            <summary className="tl-btn tl-link">{t("More")}</summary>
            <div className="tl-morelist">
              <span className={`tl-btn tl-alerts${sound ? " on" : ""}`} role="status">{sound ? t("Alerts on") : t("Touch the screen once for sound")}</span>
              {data?.till?.features.shifts && <a className="tl-btn tl-link" href="/staff/shift">{data.till.shift ? t("Shift Z{n}", { n: data.till.shift.zNo }) : t("Open shift")}</a>}
              <LangToggle className="tl-btn tl-link" staff />
            </div>
          </details>
          <button type="button" className="tl-btn tl-link" aria-label={t("Lock the tables on this screen")} onClick={() => { setLocked(true); setData(null); void lockTables(); }}>{t("Lock")}</button>
        </div>
      </header>

      {!offline && data?.offline && <p className="tl-banner bad" role="alert">{t("No internet. The venue hub is keeping orders and paid bills, and prints them. Discounts, voids and part payments wait for the internet.")}</p>}
      {offline && <p className="tl-banner bad" role="alert">{t("No internet. Keep taking orders: they are kept on this tablet and sent when it is back.")}</p>}
      {outbox.length > 0 && offline && (
        <div className="tl-banner ob-wait" role="status">
          <b>{t("Waiting to send: {n}", { n: outbox.length })}</b>
          <ul>{outbox.map((q) => <li key={q.ref}>{bahrainTime(q.at)} · {q.label}</li>)}</ul>
        </div>
      )}
      {noPaper > 0 && <p className="tl-banner bad" role="alert">{t("{n} tickets have not printed. Tell the kitchen.", { n: noPaper })}</p>}
      {refused.length > 0 && (
        <div className="tl-banner bad" role="alert">
          <b>{t("Not placed (sold out or changed). Tell the guests:")}</b>
          <ul>{refused.map((q) => <li key={q.ref}>{bahrainTime(q.at)} · {q.label}</li>)}</ul>
          <button type="button" className="tl-btn" onClick={() => setRefused([])}>{t("Dismiss")}</button>
        </div>
      )}
      <div role="alert">{error && <p className="tl-banner bad">{error}</p>}</div>
      {/* Saad, 22 Dec 2026: a guest calling for the waiter or the bill gets its own message, not only a badge on the tile. */}
      {board === "tables" && data && now && data.calls.length > 0 && (
        <ul className="tl-calls" aria-label={t("Guests calling")}>
          {[...data.calls].sort((x, y) => x.at.localeCompare(y.at)).map((c) => {
            const tb = tiles.find((x) => x.label === c.table);
            return (
              <li key={c.id} className={`tl-callmsg k-${c.kind}${waited(c.at, now) >= 5 ? " late" : ""}`}>
                <button type="button" className="tl-callopen" disabled={!tb} onClick={() => tb && setSelected(tb.id)}>
                  <b>{data.away && awayOf(data.away, c.table) ? placeName(t, c.table, data.away) : c.table}</b>
                  <span>{t(MARK[c.kind] ?? CALL[c.kind] ?? c.kind)}</span>
                  <small>{t("{n} min", { n: waited(c.at, now) })}</small>
                </button>
                <button type="button" className="tl-calldone" onClick={() => act("request", { requestId: c.id })}>{t("Done")}</button>
              </li>
            );
          })}
        </ul>
      )}
      {/* Saad, 22 Dec 2026: no "Bill closed / Print receipt" box for now. Only cash change to hand back is still shown. */}
      {lastClosed && lastClosed.changeFils > 0 && (
        <div className="tl-banner bt-closed" role="status">
          <span>{t("Bill closed. Give change {money}.", { money: money(lastClosed.changeFils) })}</span>
          <button type="button" className="tl-btn" onClick={() => setLastClosed(null)}>{t("Dismiss")}</button>
        </div>
      )}

      {!data || !now ? <p className="tl-loading" role="status">{offline ? t("No connection. Trying again…") : t("Loading…")}</p> : (
        <div className={`tl-body${picked ? " has-panel" : ""}${board === "cards" ? " is-cards" : ""}`}>
          {/* Saad, 22 Dec 2026: tables that sent orders stand in a list on the left, oldest first; tap one to see it on the right. */}
          {board === "tables" && <aside className="tl-queue" aria-label={t("Incoming orders")}>
            <h2 className="tl-gh">{t("Incoming orders")} <b>{data.orders.length}</b></h2>
            {data.orders.length === 0 ? <p className="tl-qnone">{t("No orders waiting.")}</p> : (
              <ul>
                {[...data.orders].sort((x, y) => x.at.localeCompare(y.at)).map((o) => {
                  const tb = tiles.find((x) => x.label === o.table);
                  return (
                    <li key={o.id}>
                      <button type="button" className={`tl-qrow s-${o.status}${tb && selected === tb.id ? " picked" : ""}`} disabled={!tb} onClick={() => tb && setSelected(tb.id)}>
                        <span className="tl-qhead"><b>{data.away && awayOf(data.away, o.table) ? placeName(t, o.table, data.away) : o.table}</b><small>{o.source === "guest" ? t("From the table QR") : t("From the till")} · {t("{n} min", { n: waited(o.at, now) })}</small></span>
                        <span className="tl-thumbs">{o.lines.slice(0, 6).map((l, i) => <Thumb key={i} name={l.name} />)}</span><span className="tl-qlines">{o.lines.map((l) => `${l.qty}× ${dish(t, l)}`).join(" · ")}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>}
          {board === "cards" && (
            <section className="tl-cards" aria-label={t("Orders")}>
              <ul className="oo-live tl-cardgrid">
                {[...data.calls].sort((x, y) => x.at.localeCompare(y.at)).map((c) => {
                  const tb = tiles.find((x) => x.label === c.table);
                  return (
                    <li key={c.id} className={`tl-callmsg k-${c.kind}${waited(c.at, now) >= 5 ? " late" : ""}`}>
                      <button type="button" className="tl-callopen" disabled={!tb} onClick={() => tb && setSelected(tb.id)}>
                        <b>{data.away && awayOf(data.away, c.table) ? placeName(t, c.table, data.away) : c.table}</b>
                        <span>{t(MARK[c.kind] ?? CALL[c.kind] ?? c.kind)}</span>
                        <small>{t("{n} min", { n: waited(c.at, now) })}</small>
                      </button>
                      <button type="button" className="tl-calldone" onClick={() => act("request", { requestId: c.id })}>{t("Done")}</button>
                    </li>
                  );
                })}
                {orderCards(data, now).map((c) => {
                  const tb = tiles.find((x) => x.label === c.table);
                  const late = c.wait >= 20;
                  return (
                    <li key={c.table} className={`oo-card tl-ocard${c.rounds.length ? "" : " oo-calm"}${late ? " oo-late" : ""}${tb && selected === tb.id ? " picked" : ""}`} role="button" tabIndex={tb ? 0 : -1}
                      onClick={() => tb && setSelected(tb.id)} onKeyDown={(e) => { if (tb && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setSelected(tb.id); } }}>
                      <div className="oo-card-head">
                        <b className="oo-table">{data.away && awayOf(data.away, c.table) ? placeName(t, c.table, data.away) : t("Table {label}", { label: c.table })}</b>
                        <span className="oo-state">{c.rounds.length ? t("Waiting {n} min", { n: c.wait }) : t("All served")}</span>
                      </div>
                      {c.rounds.map((r) => (
                        <div key={r.id} className={`oo-round${waited(r.at, now) >= 20 ? " oo-round-late" : ""}`}>
                          <p className="oo-round-meta"><span>{t("New")}{r.source === "guest" ? ` · ${t("QR")}` : ""}</span><span>{t("sent {n} min ago", { n: waited(r.at, now) })}</span></p>
                          <ul className="oo-dishes">{r.lines.map((l, i) => <li key={i}><Thumb name={l.name} /><b dir="ltr">{l.qty} ×</b> <span>{dish(t, l)}{l.note ? ` · ${l.note}` : ""}</span></li>)}</ul>
                        </div>
                      ))}
                      {c.served.length > 0 && (
                        <div className="oo-round oo-served">
                          <p className="oo-round-meta"><span>{t("Served")}</span></p>
                          <ul className="oo-dishes">{c.served.map((l, i) => <li key={i}><Thumb name={l.name} /><b dir="ltr">{l.qty} ×</b> <span>{dish(t, l)}</span></li>)}</ul>
                        </div>
                      )}
                      {c.totalFils !== null && <p className="oo-total"><span>{t("Bill so far")}</span><b>{money(c.totalFils)}</b></p>}
                    </li>
                  );
                })}
              </ul>
              {data.calls.length === 0 && orderCards(data, now).length === 0 && <p className="tl-none">{t("No table has an order open right now.")}</p>}
            </section>
          )}
          {board === "tables" && <section className="tl-floor" aria-label={t("Tables")}>
            <div className="tl-filters" role="group" aria-label={t("Show tables")}>
              {FILTERS.map(([f, label]) => (
                <button key={f} type="button" className={filter === f ? "on" : ""} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {t(label)} <b>{counts[f]}</b>
                </button>
              ))}
            </div>
            {data.tables.length === 0 && <p className="tl-none">{t("No tables are set up for this venue yet.")}</p>}
            {data.tables.length > 0 && filter !== "all" && counts[filter] === 0 && (
              <p className="tl-none">{filter === "attention" ? t("Nothing needs attention right now.") : t("No open bills.")}</p>
            )}
            {floorOn && (
              <div className="tl-filters fp-bar" role="group" aria-label={t("Floor")}>
                {zoned && (
                  <>
                    <button type="button" className={!zone ? "on" : ""} aria-pressed={!zone} onClick={() => setZone(null)}>{t("All zones")}</button>
                    {zones.map((z) => <button key={z} type="button" className={zone === z ? "on" : ""} aria-pressed={zone === z} onClick={() => setZone(z)}>{z}</button>)}
                  </>
                )}
                <span className="fp-gap" />
                <button type="button" className={view === "grid" ? "on" : ""} aria-pressed={view === "grid"} onClick={() => { setView("grid"); setArranging(false); }}>{t("List")}</button>
                <button type="button" className={view === "plan" ? "on" : ""} aria-pressed={view === "plan"} onClick={() => setView("plan")}>{t("Floor plan")}</button>
                {view === "plan" && <button type="button" className={arranging ? "on" : ""} aria-pressed={arranging} onClick={() => { if (!arranging && zoned && !zone) setZone(zones[0] ?? null); setArranging(!arranging); }}>{arranging ? t("Done arranging") : t("Arrange")}</button>}
              </div>
            )}
            {floorOn && view === "plan" ? (
              // Each zone is its own room with its own plan; "All zones" shows them one under the other.
              (zoned && !zone ? [...zones, ""] : [zone ?? ""]).map((z) => {
                const here = zoned && !zone ? data.tables.filter((tb) => (tb.zone?.trim() ?? "").toLowerCase() === z.toLowerCase()) : data.tables.filter(inZone);
                if (!here.length) return null;
                return (
                  <section key={z || "all"} className="fp-zone" aria-label={z || t("Tables")}>
                    {zoned && !zone && <h2 className="tl-gh">{z || t("Other tables")}</h2>}
                    <FloorPlan tables={here} zones={zones} arranging={arranging} act={act} isManager={isManager}
                      renderTile={(tb, extra, onArrangePick, arrangePicked) => {
                        const x = tiles.find((y) => y.id === tb.id) ?? tileFor(tb, data);
                        return tileButton(x, `${extra}${!arranging && !matchesFilter(x, filter) ? " dim" : ""}`, onArrangePick, arrangePicked);
                      }} />
                  </section>
                );
              })
            ) : null}
            {groups.map((g) => {
              if (floorOn && view === "plan" && g.key !== "away") return null;
              const shown = g.tiles.filter((x) => matchesFilter(x, filter));
              if (!shown.length) return null;
              const heading = g.label ?? (g.key === "other" ? t("Other tables") : GROUP[g.key as keyof typeof GROUP] ? t(GROUP[g.key as keyof typeof GROUP]) : null);
              return (
                <div key={g.key} className="tl-group">
                  {heading && (groups.length > 1 || g.key !== "all") && <h2 className="tl-gh">{heading}</h2>}
                  <div className="tl-tiles">
                    {shown.map((x) => tileButton(x))}
                  </div>
                </div>
              );
            })}
          </section>}

          {picked && pickedTable && (
            <>
              <div className="tl-panelscrim" aria-hidden="true" onClick={closePanel} />
              <TablePanel key={pickedTable.id} label={pickedTable.label} tile={picked} data={data} now={now} act={act} onClose={closePanel}
                targets={tiles.filter((x) => x.id !== pickedTable.id && !awayOf(data.away, x.label)).map((x) => ({ id: x.id, label: x.label, busy: x.state !== "free" || x.calls.length > 0 }))}
                onMoved={(toId) => setSelected(toId)} onTake={() => setTaking(pickedTable.id)} isManager={isManager} error={error} refresh={() => void load()}
                hold={holds.get(pickedTable.id) ?? null} onReserve={bookingsOn && !awayOf(data.away, pickedTable.label) ? () => setDiary(pickedTable.id) : null} />
            </>
          )}
          {!picked && board === "tables" && <aside className="tl-hint"><p>{t("Tap a table to see its rounds and bill.")}</p></aside>}
        </div>
      )}

      <PhoneBar items={[
        { label: t("Orders"), icon: "list", on: board === "cards", badge: data?.orders.length, onPress: () => setBoard("cards") },
        { label: t("Tables"), icon: "grid", on: board === "tables", badge: data?.calls.length, onPress: () => setBoard("tables") },
        { label: t("Take order"), icon: "plus", main: true, off: !data, onPress: () => setTaking(selected) },
        { label: t("Scan card"), icon: "scan", onPress: () => setScan(true) },
      ]}>
        {bookingsOn && <button type="button" onClick={() => setDiary(null)}>{t("Reservations")}{requests > 0 && <b>{requests}</b>}</button>}
        {data?.till?.features.shifts && <a href="/staff/shift">{data.till.shift ? t("Shift Z{n}", { n: data.till.shift.zNo }) : t("Open shift")}</a>}
        <LangToggle className="" staff />
        <button type="button" onClick={() => { setLocked(true); setData(null); void lockTables(); }}>{t("Lock")}</button>
      </PhoneBar>
      {scan && <ScanSheet role={role} onClose={closeScan} />}
      {diary !== undefined && data && <Reservations tables={data.tables} forTable={diary} onClose={closeDiary} onChanged={() => void load()} onLocked={() => { setDiary(undefined); setLocked(true); setData(null); }} />}
      {taking !== undefined && data && (
        <OrderSheet data={data} tableId={taking} error={error} pairs={upsell.pairs} onClose={() => { setTaking(undefined); setError(null); }}
          send={async (tableId, items) => { const ok = await act("add", { tableId, items }); if (ok) setSelected(tableId); return ok; }}
          sendAway={async (details, items) => { const made = await actMade("away", { details, items }); if (made) setSelected(made); return Boolean(made); }} />
      )}
    </main>
    </DishPhotos>
  );
}


function Lines({ lines }: { lines: BoardLine[] }) {
  const t = useT();
  return (
    <ul className="tl-lines">
      {lines.map((l, i) => <li key={i} className="tl-pline"><Thumb name={l.name} /><b>{l.qty}×</b> <span>{dish(t, l)}{l.pos && <small className="pos">Invo: {l.posGroup ? `${l.posGroup} › ` : ""}{l.pos}</small>}{l.note && <small>{l.note}</small>}</span></li>)}
    </ul>
  );
}

/** One table: its calls, every round on the open tab with what to do next, and the bill. The board's actions, unchanged. */
/** Why a round is cancelled: the usual reasons as one tap, or the cashier's own words. The owner reads it in the activity log. */
const CANCEL_REASONS = [tx("Guest changed their mind"), tx("Sold out"), tx("Entered by mistake"), tx("Guest left")];

export function TablePanel({ label, tile, data, now, act, onClose, targets, onMoved, onTake, isManager, hold, onReserve, error, refresh }: { /** The till's last error and a reload, for the payment screen. */ error: string | null; refresh: () => void; /** The booking holding this table now (0050). */ hold: Reservation | null; /** Opens the diary on a new booking for this table; null when reservations are off. */ onReserve: (() => void) | null; isManager: boolean; label: string; tile: Tile; data: BoardData; now: string; act: (path: string, body: unknown) => Promise<boolean>; onClose: () => void; /** The other tables, to move this bill to. `busy` = it has its own bill: moving there joins the two. */ targets: MoveTarget[]; onMoved: (toTableId: string) => void; /** Opens Take order for this table. */ onTake: () => void }) {
  const t = useT();
  // Cancelling asks for a reason first (Saad, 2026-12-01). `cancelling` is the round being cancelled.
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [changing, setChanging] = useState<{ orderId: string; qty: Record<string, number> } | null>(null);
  const [reason, setReason] = useState("");
  const [moving, setMoving] = useState(false);
  const [moveTo, setMoveTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [paySheet, setPaySheet] = useState(false);
  const why = reason.trim();
  async function cancelRound(orderId: string) {
    if (why.length < 3 || busy) return;
    setBusy(true);
    const ok = await act("order", { orderId, action: "cancel", reason: why });
    setBusy(false);
    if (ok) { setCancelling(null); setReason(""); }
  }
  const calls = data.calls.filter((c) => c.table === label);
  const rounds = data.orders.filter((o) => o.table === label);
  const served = (data.served ?? []).filter((o) => o.table === label);
  const tab = data.tabs.find((x) => x.table === label);
  // A pick-up or delivery-app order (0046): no table to move to, and an app's order is closed as paid through the app.
  const away = awayOf(data.away, label);
  const paid = (data.cardPaid ?? []).filter((p) => p.table === label);
  const gone = (data.guestCancelled ?? []).filter((c) => c.table === label);
  const empty = !tab && calls.length === 0 && rounds.length === 0 && paid.length === 0 && gone.length === 0;
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, []);

  return (
    <aside className="tl-panel" aria-labelledby="tl-panel-h">
      <header className="tl-phead">
        <div>
          <h2 id="tl-panel-h" ref={head} tabIndex={-1}>{placeName(t, label, data.away)}</h2>
          <p className="tl-pstate">{stateWord(tile, t)}</p>
          {away && awayLine(t, away) && <p className="tl-sub">{awayLine(t, away)}</p>}
          {away?.phone && <p className="tl-sub"><a href={`tel:${away.phone}`} dir="ltr">{away.phone}</a></p>}
          {away?.note && <p className="tl-sub">{away.note}</p>}
        </div>
        <button type="button" className="tl-btn" onClick={onClose}>{t("Close")}</button>
      </header>

      <div className="tl-pbody">
        <button type="button" className="tl-btn tl-ordernew tl-paneltake" onClick={onTake}>{away ? t("Add to this order") : t("Take order for this table")}</button>
        {hold && (
          <article className="tl-call rv-hold">
            <div className="tl-row"><strong>{t("Reserved {time}", { time: bahrainTime(hold.at) })}</strong><span className="tl-min">{t("{n} guests", { n: hold.party })}</span></div>
            <p className="tl-sub" dir="auto">{hold.name} · <a href={`tel:${hold.phone}`} dir="ltr">{hold.phone}</a>{hold.status === "pending" ? ` · ${t("Request: answer it")}` : ""}</p>
            {hold.note && <p className="tl-sub" dir="auto">{hold.note}</p>}
            <button type="button" className="tl-btn tl-do" onClick={() => act("reservations", { action: "seat", id: hold.id })}>{t("Guests arrived: seat")}</button>
          </article>
        )}
        {onReserve && !hold && <button type="button" className="tl-quiet" onClick={onReserve}>{t("Reserve this table")}</button>}
        {empty && <p className="tl-none">{t("Nothing open on this table.")}</p>}

        {calls.map((c) => {
          const m = waited(c.at, now);
          return (
            <article key={c.id} className={`tl-call${m >= 5 ? " late" : ""}`}>
              <div className="tl-row"><strong>{t(CALL[c.kind] ?? c.kind)}</strong><span className="tl-min">{t("{n} min", { n: m })}</span></div>
              {(c.kind === "cash" || c.kind === "machine") && tab && <p className="tl-sub">{t("To collect {money}", { money: money(tab.balanceFils) })}</p>}
              {c.kind === "reward" && <p className="tl-sub">{c.guest ? t("{name} used their points. Bring: {reward}", { name: c.guest, reward: c.reward || t("the reward") }) : t("Points already taken. Bring: {reward}", { reward: c.reward || t("the reward") })}</p>}
              <button type="button" className="tl-btn tl-do" onClick={() => act("request", { requestId: c.id })}>{c.kind === "reward" ? t("Served") : t("Done")}</button>
            </article>
          );
        })}

        {paid.map((p) => (
          <p key={p.id} className="tl-note ok">{t("Paid {money} by card.", { money: money(p.amountFils) })} {p.closed ? t("Tab closed. The table can be cleared.") : t("Part paid. The rest is still open on the tab.")}</p>
        ))}
        {gone.map((c) => (
          <p key={c.id} className="tl-note">{t("The guest took back a round: {items}", { items: c.lines.map((l) => `${l.qty}× ${dish(t, l)}`).join(", ") })}</p>
        ))}

        {/* One step (owner, 2026-12-01): a round is new until it is served. No time promise, no accept or ready. */}
        {rounds.map((o) => {
          const m = waited(o.at, now);
          return (
            <article key={o.id} className={`tl-round new${m >= LATE_MIN ? " late" : ""}`}>
              <div className="tl-row">
                <span className="tl-status">{t("Not served yet")}</span>
                <span className="tl-min">{t("{n} min", { n: m })}</span>
              </div>
              {changing?.orderId === o.id ? (
                <form className="tl-why tl-change" onSubmit={(e) => {
                  e.preventDefault();
                  const edits = o.lines.filter((l) => l.id && (changing.qty[l.id] ?? l.qty) !== l.qty).map((l) => ({ lineId: l.id as string, qty: changing.qty[l.id as string] }));
                  if (!edits.length) { setChanging(null); return; }
                  void act("order-edit", { orderId: o.id, edits }).then((ok) => { if (ok) setChanging(null); });
                }}>
                  <p className="tl-sub">{t("Add or take off. The kitchen gets a CHANGED slip.")}</p>
                  <ul className="tl-lines">
                    {o.lines.map((l) => {
                      const q = l.id ? changing.qty[l.id] ?? l.qty : l.qty;
                      return (
                        <li key={l.id ?? l.name} className={`tl-pline${q === 0 ? " tl-gone" : ""}`}>
                          <Thumb name={l.name} /><span>{dish(t, l)}</span>
                          {l.id && <span className="tl-stepper">
                            <button type="button" className="tl-btn" aria-label={t("One less")} disabled={q <= 0} onClick={() => setChanging({ ...changing, qty: { ...changing.qty, [l.id as string]: q - 1 } })}>−</button>
                            <b>{q}</b>
                            <button type="button" className="tl-btn" aria-label={t("One more")} disabled={q >= 20} onClick={() => setChanging({ ...changing, qty: { ...changing.qty, [l.id as string]: q + 1 } })}>+</button>
                            <button type="button" className="tl-btn tl-quiet" onClick={() => setChanging({ ...changing, qty: { ...changing.qty, [l.id as string]: 0 } })}>{t("Remove")}</button>
                          </span>}
                        </li>
                      );
                    })}
                  </ul>
                  <div className="tl-whyacts">
                    <button type="submit" className="tl-btn tl-do" disabled={busy}>{t("Save")}</button>
                    <button type="button" className="tl-btn" onClick={() => setChanging(null)}>{t("Keep it")}</button>
                  </div>
                  <button type="button" className="tl-btn tl-paneltake" onClick={() => { setChanging(null); onTake(); }}>{t("Add other dishes")}</button>
                </form>
              ) : (
                <>
                  <Lines lines={o.lines} />
                  {o.lines.some((l) => l.id) && <button type="button" className="tl-btn" onClick={() => setChanging({ orderId: o.id, qty: {} })}>{t("Add or change")}</button>}
                </>
              )}
              <button type="button" className="tl-btn tl-do tl-serve" onClick={() => act("order", { orderId: o.id, action: "serve" })}>{t("Served")}</button>
              {data.till?.features.receipts !== false && <a className="tl-quiet" href={`/staff/ticket/${o.id}?print=1`} target="_blank" rel="noopener">{t("Print kitchen ticket")}</a>}
              {o.status !== "ready" && cancelling !== o.id && <button type="button" className="tl-quiet" onClick={() => { setCancelling(o.id); setReason(""); }}>{t("Cancel this round")}</button>}
              {cancelling === o.id && (
                <form className="tl-why" onSubmit={(e) => { e.preventDefault(); void cancelRound(o.id); }}>
                  <p className="tl-sub">{t("Why is it cancelled? The owner sees this.")}</p>
                  <div className="tl-whychips">
                    {CANCEL_REASONS.map((r) => <button key={r} type="button" className={`tl-chip${why === t(r) ? " on" : ""}`} aria-pressed={why === t(r)} onClick={() => setReason(t(r))}>{t(r)}</button>)}
                  </div>
                  <label className="tl-whyfield">
                    <span className="tl-sr">{t("Reason")}</span>
                    <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder={t("Or write the reason")} autoComplete="off" dir="auto" />
                  </label>
                  <div className="tl-whyacts">
                    <button type="submit" className="tl-btn tl-danger" disabled={why.length < 3 || busy}>{t("Cancel the round")}</button>
                    <button type="button" className="tl-btn" onClick={() => { setCancelling(null); setReason(""); }}>{t("Keep it")}</button>
                  </div>
                </form>
              )}
            </article>
          );
        })}

        {served.length > 0 && (
          <details className="tl-served">
            <summary>{t("Served rounds: {n}", { n: served.length })}</summary>
            {served.map((o) => (
              <article key={o.id} className="tl-round served">
                <div className="tl-row"><span className="tl-status">{t("Served")}</span><span className="tl-min">{bahrainTime(o.at)}</span></div>
                <Lines lines={o.lines} />
              </article>
            ))}
          </details>
        )}

        {tab && (
          <section className="tl-bill" aria-label={t("Bill")}>
            <div className="tl-row tl-billtop"><span>{t("Tab total")}</span><b>{money(tab.totalFils)}</b></div>
            {(tab.lines ?? []).length > 0 && (
              <ul className="tl-billlines">
                {tab.lines!.map((l) => <li key={`${l.name}|${l.priceFils}`} className="tl-pline"><Thumb name={l.name} /><span>{l.qty}× {dish(t, l)}</span><span>{money(l.priceFils * l.qty)}</span></li>)}
              </ul>
            )}
            {data.till?.features.floor && <TabName tab={tab} act={act} />}
            {data.till && <BillTools tab={tab} till={data.till} act={act} isManager={isManager} payDisabled={!tab.canClose} />}
            {tab.paidFils > 0 && <p className="tl-sub">{(tab.onlineFils ?? tab.paidFils) === tab.paidFils ? t("Paid by card {paid} · Left {left}", { paid: money(tab.paidFils), left: money(tab.balanceFils) }) : t("Paid {paid} · Left {left}", { paid: money(tab.paidFils), left: money(tab.balanceFils) })}</p>}
            <p className="tl-sub">{t("Open {n} min", { n: waited(tab.openedAt, now) })}{tab.paying ? ` · ${t("The guest has the card payment page open")}` : ""}</p>
            {!away && <TabGuests tabId={tab.id} guests={tab.guests ?? []} act={act} />}
            {/* The cashier says how it was paid (Saad, 2026-12-01). Tap twice: closing a bill cannot be undone here. */}
            <p className="tl-sub tl-paylabel">{tab.paidFils > 0 ? t("The rest was paid by") : t("Paid by")}</p>
            {away && isApp(away.channel) ? (
            <div className="tl-pay one">
              <Sure className="tl-btn tl-close" disabled={!tab.canClose} label={t("Paid through {app}", { app: t(CHANNEL[away.channel]) })} again={t("Tap again to close the tab")} onSure={() => act("close", { tabId: tab.id, method: away.channel })} />
            </div>
            ) : (
            <div className="tl-pay one">
              {/* The payment screen (PaySheet.tsx): ways to pay, split, change, tips, and a clear confirm. */}
              {tab.canClose && tab.balanceFils <= 0
                ? <Sure className="tl-btn tl-close" label={t("Nothing to pay: close the bill")} again={t("Tap again to close the tab")} onSure={() => act("close", { tabId: tab.id })} />
                : <button type="button" className="tl-btn tl-close tl-do" disabled={!tab.canClose} onClick={() => setPaySheet(true)}>{t("Pay {money}", { money: money(tab.balanceFils) })}</button>}
            </div>
            )}
            {paySheet && data.till && <PaySheet key={tab.balanceFils} tab={tab} till={data.till} act={act} isManager={isManager} error={error} refresh={refresh} onClose={() => setPaySheet(false)} />}
            {!away && data.till?.benefitQr && (
              <button type="button" className="tl-quiet tl-movebtn" onClick={() => setShowQr(true)}>{t("Show BenefitPay QR")}</button>
            )}
            {showQr && data.till?.benefitQr && (
              <BenefitQrSheet url={data.till.benefitQr} amountFils={tab.balanceFils} canClose={tab.canClose}
                onClose={() => setShowQr(false)}
                onPaid={async () => { const ok = await act("close", { tabId: tab.id, method: "benefit" }); if (ok) setShowQr(false); }} />
            )}
            {!tab.canClose && <p className="tl-sub">{t("A round is still open on this tab.")}</p>}

            {/* The guests changed tables: the bill, its rounds and its calls go with them (or join the bill already there). */}
            {away ? null : !moving ? (
              <button type="button" className="tl-quiet tl-movebtn" onClick={() => { setMoving(true); setMoveTo(""); }}>{t("Move to another table")}</button>
            ) : (
              <MoveForm targets={targets} value={moveTo} onChange={setMoveTo} busy={busy} formClass="tl-why" fieldClass="tl-whyfield" noteClass="tl-sub" actsClass="tl-whyacts" goClass="tl-btn tl-do" keepClass="tl-btn"
                onCancel={() => setMoving(false)}
                onMove={async (join) => { setBusy(true); const ok = await act("move", { tabId: tab.id, toTableId: moveTo, join }); setBusy(false); if (ok) { setMoving(false); onMoved(moveTo); } }} />
            )}
          </section>
        )}
      </div>
    </aside>
  );
}

/** BenefitPay without an API (Saad, 18 Dec 2026): the venue's own merchant QR, shown big to the guest.
 * The cashier checks the payment arrived in the BenefitPay merchant app, then taps Paid. */
function BenefitQrSheet({ url, amountFils, canClose, onClose, onPaid }: { url: string; amountFils: number; canClose: boolean; onClose: () => void; onPaid: () => void }) {
  const t = useT();
  return (
    <div className="tl-scrim tl-scrim-scan" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="tl-scan tl-bqr" role="dialog" aria-modal="true" aria-labelledby="tl-bqr-h">
        <header className="tl-sheethead">
          <h2 id="tl-bqr-h">{t("Pay by BenefitPay")}</h2>
          <button type="button" className="tl-btn" onClick={onClose}>{t("Close")}</button>
        </header>
        <div className="tl-bqrbody">
          <p className="tl-bqramount">{money(amountFils)}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={t("BenefitPay QR")} className="tl-bqrimg" />
          <p className="tl-sub">{t("The guest scans with their bank app and types the amount. Check the payment arrived in your BenefitPay merchant app, then tap Paid by BenefitPay.")}</p>
          <Sure className="tl-btn tl-close tl-do" disabled={!canClose} label={t("Paid by BenefitPay")} again={t("Tap again to close the tab")} onSure={onPaid} />
        </div>
      </section>
    </div>
  );
}

/**
 * The guest's receipt on WhatsApp (Saad, 18 Dec 2026). The cashier types the guest's mobile and the venue's own
 * WhatsApp opens with the message ready: the cashier presses send. Nothing is sent by the system itself.
 * The link opens the receipt with a 1 to 5 rating that lands in the owner's feedback.
 */
function WhatsAppReceipt({ tabId }: { tabId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const number = waNumber(phone);
  async function go() {
    if (!number) return;
    setMsg(null);
    const res = await fetch("/api/staff/board/receipt-link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tabId }) }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok || !d.url) { setMsg(res ? t(d.error ?? "Something went wrong. Please try again.") : t("No connection. Try again.")); return; }
    // Both languages: the guest reads it, whatever language the till is in.
    const text = `Thank you for your visit. Your receipt and a quick rating:\nشكراً لزيارتكم. إيصالك وتقييم سريع:\n${d.url}`;
    window.open(`https://wa.me/${number}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    setOpen(false); setPhone("");
  }
  if (!open) return <button type="button" className="tl-btn" onClick={() => setOpen(true)}>{t("WhatsApp receipt")}</button>;
  return (
    <span className="tl-wa">
      <input className="tl-whyfield" dir="ltr" inputMode="tel" autoFocus placeholder={t("Guest mobile")} aria-label={t("Guest mobile")} value={phone} onChange={(e) => setPhone(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void go(); }} />
      <button type="button" className="tl-btn tl-do" disabled={!number} onClick={go}>{t("Open WhatsApp")}</button>
      {msg && <span role="alert">{msg}</span>}
    </span>
  );
}
