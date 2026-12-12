"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { minutesBetween } from "@/lib/table/rules";
import "./board.css";
import { filsMoney } from "@/lib/format";
import { tx } from "@/lib/uiArabic";
import { LangToggle, UiLangProvider, useT, type T, type UiLang } from "@/lib/uiLang";
import TablesLock, { lockTables } from "../TablesLock";
import MoveForm from "../MoveForm";
import { awayLine, awayOf, isApp, placeName, CHANNEL, type AwayRow } from "../away";

type Line = { name: string; nameAr?: string | null; qty: number; note: string | null; pos?: string; posGroup?: string | null };
type Order = { id: string; table: string; status: "new" | "accepted" | "ready"; source: string; at: string; acceptedAt: string | null; readyMinutes: number | null; lines: Line[] };
type Call = { id: string; table: string; kind: string; at: string; reward?: string; guest?: string | null };
type TabRow = { id: string; table: string; openedAt: string; totalFils: number; paidFils: number; balanceFils: number; paying: boolean; pointsTo: string | null; canClose: boolean; lines?: { name: string; nameAr?: string | null; qty: number; priceFils: number }[] };
type CardPaid = { id: string; table: string; amountFils: number; method: string | null; at: string; closed: boolean };
type GuestCancelled = { id: string; table: string; at: string; lines: { name: string; nameAr?: string | null; qty: number }[] };
type MenuCat = { id: string; name: string; nameAr?: string | null; items: { id: string; name: string; nameAr?: string | null; priceFils: number; available: boolean }[] };
type BoardData = { now: string; tables: { id: string; label: string }[]; /** Pick-up and delivery-app orders (0046). */ away?: AwayRow[]; calls: Call[]; orders: Order[]; tabs: TabRow[]; cardPaid: CardPaid[]; guestCancelled?: GuestCancelled[]; menu: MenuCat[] };
type View = "live" | "tabs" | "add" | "soldout";

const POLL_MS = 4000;
/** While the board is in the background it still checks, less often, so the alert can reach a locked or switched-away screen. */
const HIDDEN_EVERY = 4;
const KIND: Record<string, string> = { coal: tx("Coal"), waiter: tx("Waiter"), bill: tx("Bill"), cash: tx("Pay cash: bring the bill"), machine: tx("Pay by card: bring the card machine"), reward: tx("Reward: paid with points") };
const METHOD: Record<string, string> = { BENEFIT: "BENEFIT", APPLE_PAY: "Apple Pay", VISA: "Visa", MASTERCARD: "Mastercard", MADA: "mada", AMEX: "Amex" };

/** A short two-note chime made in the browser, so there is no sound file to load. */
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
const money = filsMoney;
/** A dish name in the board's language. */
const dish = (t: T, x: { name: string; nameAr?: string | null }) => (t.lang === "ar" && x.nameAr) || x.name;

/** Whole minutes waited. Red once a call has waited 5 minutes, or a round is past its promised time. */
const waited = (from: string, now: string) => Math.max(0, Math.floor(minutesBetween(from, now)));

/** A button for something that cannot be taken back: the first tap asks, a second within four seconds does it. */
function Sure({ label, again, className, disabled, onSure }: { label: string; again: string; className: string; disabled?: boolean; onSure: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className={className} disabled={disabled} aria-live="polite" onBlur={() => setArmed(false)} onClick={() => { if (armed) { setArmed(false); onSure(); } else setArmed(true); }}>
      {armed ? again : label}
    </button>
  );
}

export default function Board({ lang = "en", venue, locked = false }: { venue: string; lang?: UiLang; /** The server says this browser has not unlocked the tables (lib/boardLock.ts). */ locked?: boolean }) {
  return <UiLangProvider lang={lang}><BoardScreen venue={venue} startLocked={locked} /></UiLangProvider>;
}

function BoardScreen({ venue, startLocked }: { venue: string; startLocked: boolean }) {
  const t = useT();
  // Locked = the PIN screen shows and nothing is fetched until a PIN opens it again (the server refuses anyway).
  const [locked, setLockedState] = useState(startLocked);
  const lockedRef = useRef(startLocked);
  const setLocked = useCallback((on: boolean) => { lockedRef.current = on; setLockedState(on); }, []);
  const [data, setData] = useState<BoardData | null>(null);
  const [now, setNow] = useState(() => new Date().toISOString());
  const [view, setView] = useState<View>("live");
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [cart, setCart] = useState<Record<string, number>>({});
  // A short note for the kitchen per dish ("no onions"), and which dish's note is being typed.
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [tableId, setTableId] = useState("");
  const [find, setFind] = useState("");
  const [cat, setCat] = useState("");
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // "Move to another table" on an open bill: which bill is being moved, and to where.
  const [moving, setMoving] = useState<string | null>(null);
  const [moveTo, setMoveTo] = useState("");
  const [moveBusy, setMoveBusy] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  // Alerts are always on and cannot be switched off (Saad, 2026-12-01). The first touch anywhere lets the browser play sound.
  const [sound, setSound] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    if (lockedRef.current) return;
    const res = await fetch("/api/staff/board").catch(() => null);
    if (!res) { setOffline(true); return; }
    if (res.status === 401) { window.location.assign("/staff"); return; }
    if (res.status === 423) { setLocked(true); setData(null); return; }
    setOffline(!res.ok);
    if (res.ok) setData(await res.json());
  }, [setLocked]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    let tick = 0;
    const poll = setInterval(() => { tick++; if (!document.hidden || tick % HIDDEN_EVERY === 0) void load(); }, POLL_MS);
    const clock = setInterval(() => setNow(new Date().toISOString()), 15_000);
    return () => { clearTimeout(first); clearInterval(poll); clearInterval(clock); };
  }, [load]);

  // Every new call, new round and card payment rings once: chime, a buzz on phones, and a system notice when the board is not in front.
  useEffect(() => {
    if (!data) return;
    const items: [string, string][] = [
      ...data.calls.map((c): [string, string] => [c.id, `${t("Table {label}", { label: c.table })}: ${t(KIND[c.kind] ?? c.kind)}`]),
      ...data.orders.filter((o) => o.status === "new").map((o): [string, string] => [o.id, t("{place}: new round", { place: placeName(t, o.table, data.away) })]),
      ...(data.cardPaid ?? []).map((p): [string, string] => [p.id, t("Table {label}: paid {money} by card", { label: p.table, money: money(p.amountFils) })]),
      ...(data.guestCancelled ?? []).map((c): [string, string] => [`x:${c.id}`, t("Table {label}: guest cancelled a round", { label: c.table })]),
    ];
    if (!seen.current) { seen.current = new Set(items.map(([id]) => id)); return; }
    const fresh = items.filter(([id]) => !seen.current!.has(id));
    for (const [id] of fresh) seen.current.add(id);
    if (!fresh.length) return;
    if (audio.current) chime(audio.current);
    navigator.vibrate?.([200, 100, 200]);
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      new Notification(fresh.map(([, text]) => text).join(" · "), { tag: "orbyn-board" });
    }
  }, [data, t]);

  useEffect(() => {
    const wake = () => {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const first = !audio.current;
      audio.current ??= new Ctx();
      void audio.current.resume().then(() => { if (first && audio.current) chime(audio.current); setSound(true); }).catch(() => {});
      if (first && "Notification" in window && Notification.permission === "default") void Notification.requestPermission().catch(() => {});
    };
    window.addEventListener("click", wake);
    window.addEventListener("keydown", wake);
    return () => { window.removeEventListener("click", wake); window.removeEventListener("keydown", wake); };
  }, []);


  async function act(path: string, body: unknown): Promise<boolean> {
    setError(null);
    const res = await fetch(`/api/staff/board/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!res) { setError(t("No connection. Try again.")); return false; }
    const d = await res.json().catch(() => ({}));
    if (res.status === 401) { window.location.assign("/staff"); return false; }
    if (res.status === 423) { setLocked(true); setData(null); return false; }
    if (!res.ok) { setError(t(d.error ?? "Something went wrong.")); void load(); return false; }
    setData(d);
    setNow(new Date().toISOString());
    return true;
  }

  async function addRound() {
    const items = Object.entries(cart).filter(([, q]) => q > 0).map(([id, qty]) => ({ id, qty, ...(notes[id]?.trim() ? { note: notes[id].trim() } : {}) }));
    const label = data?.tables.find((t) => t.id === tableId)?.label;
    setAdding(true);
    const ok = await act("add", { tableId, items });
    setAdding(false);
    if (ok) { setCart({}); setNotes({}); setNoteFor(null); setFind(""); setCat(""); setTableId(""); setNotice(t("Sent for table {label}.", { label: label ?? "" })); setView("live"); }
  }
  const bump = (id: string, by: number) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(20, (c[id] ?? 0) + by)) }));

  if (locked) return <TablesLock venue={venue} onOpen={() => { setLocked(false); void load(); }} />;
  if (!data) return <main className="app bd" dir={t.dir} lang={t.lang}><p className="bd-empty" role="status">{offline ? t("No connection. Trying again…") : t("Loading…")}</p></main>;

  const liveCount = data.calls.length + data.orders.length;
  const allItems = data.menu.flatMap((c) => c.items);
  const cartCount = Object.values(cart).reduce((a, b) => a + b, 0);
  const cartTotal = allItems.reduce((sum, i) => sum + i.priceFils * (cart[i.id] ?? 0), 0);

  const picked = data.tables.find((t) => t.id === tableId);
  const pickedTab = picked ? data.tabs.find((x) => x.table === picked.label) : undefined;
  const cartLines = allItems.filter((i) => (cart[i.id] ?? 0) > 0);
  const clearRound = () => { setCart({}); setNotes({}); setNoteFor(null); };
  const q = find.trim().toLowerCase();
  const shown = data.menu
    .filter((c) => q || !cat || c.id === cat)
    .map((c) => ({ ...c, items: c.items.filter((i) => i.available && (!q || i.name.toLowerCase().includes(q) || (i.nameAr ?? "").includes(find.trim()))) }))
    .filter((c) => c.items.length > 0);

  const lines = (o: Order) => (
    <ul className="bd-lines">
      {o.lines.map((l, i) => <li key={i}><b>{l.qty}×</b> {dish(t, l)}{l.pos && <small className="pos">Invo: {l.posGroup ? `${l.posGroup} › ` : ""}{l.pos}</small>}{l.note && <small>{l.note}</small>}</li>)}
    </ul>
  );

  return (
    <main className="app bd" dir={t.dir} lang={t.lang}>
      <header className="bd-head">
        <div>
          <p className="bd-venue">{venue}</p>
          <h1 className="bd-title">{t("Tables")}</h1>
        </div>
        <div className="bd-headlinks">
          <span className={`bd-alerts${sound ? " on" : ""}`} role="status">{sound ? t("Alerts on") : t("Touch the screen once for sound")}</span>
          <a className="bd-link" href="/staff/till">{t("Till screen")}</a>
          <a className="bd-link" href="/staff">{t("Guest cards")}</a>
          <LangToggle className="bd-link" staff />
          <button type="button" className="bd-link" aria-label={t("Lock the tables on this screen")} onClick={() => { setLocked(true); setData(null); void lockTables(); }}>{t("Lock")}</button>
        </div>
      </header>

      {offline && <p className="bd-error" role="alert">{t("No connection. This board may be out of date.")}</p>}
      <div role="alert">{error && <p className="bd-error">{error}</p>}</div>
      <div role="status">{notice && <p className="bd-note">{notice}</p>}</div>

      <input className="in bd-find" type="search" placeholder={t("Search the menu")} aria-label={t("Search the menu to take an order")} value={find}
        onChange={(e) => { setFind(e.target.value); if (e.target.value.trim()) { setView("add"); setError(null); } }} />

      <nav className="bd-tabs" aria-label={t("Board sections")}>
        {([["live", `${t("Live")}${liveCount ? ` (${liveCount})` : ""}`], ["tabs", `${t("Open tabs")} (${data.tabs.length})`], ["add", t("Take order")], ["soldout", t("Sold out")]] as [View, string][]).map(([v, label]) => (
          <button key={v} type="button" className={view === v ? "on" : ""} aria-current={view === v ? "page" : undefined} onClick={() => { setView(v); setError(null); }}>{label}</button>
        ))}
      </nav>

      {view === "live" && (
        <div className="bd-grid">
          <section aria-labelledby="bd-h-calls">
            <h2 className="bd-h" id="bd-h-calls">{t("Calls")}</h2>
            {data.calls.length === 0 && <p className="bd-none">{t("No calls waiting.")}</p>}
            {data.calls.map((c) => {
              const m = waited(c.at, now);
              return (
                <article key={c.id} className={`bd-card${m >= 5 ? " late" : ""}${c.kind === "cash" || c.kind === "machine" || c.kind === "reward" ? " cash" : ""}`}>
                  <div className="bd-row"><strong className="bd-table">{placeName(t, c.table, data.away)}</strong><span className="bd-clock">{t("{n} min", { n: m })}</span></div>
                  <p className="bd-kind">{t(KIND[c.kind] ?? c.kind)}</p>
                  {(c.kind === "cash" || c.kind === "machine") && (() => {
                    const tab = data.tabs.find((x) => x.table === c.table);
                    return tab ? <p className="bd-due">{t("To collect")} <b>{money(tab.balanceFils)}</b></p> : null;
                  })()}
                  {c.kind === "reward" && <p className="bd-due">{c.guest ? t("{name} used their points. Bring:", { name: c.guest }) : t("Points already taken. Bring:")} <b>{c.reward || t("the reward")}</b></p>}
                  <button type="button" className={`btn bd-act${c.kind === "reward" ? " primary" : ""}`} onClick={() => act("request", { requestId: c.id })}>{c.kind === "reward" ? t("Served") : t("Done")}</button>
                </article>
              );
            })}
          </section>

          {(data.cardPaid ?? []).length > 0 && (
            <section aria-labelledby="bd-h-paid">
              <h2 className="bd-h" id="bd-h-paid">{t("Paid by card")}</h2>
              {data.cardPaid.map((p) => (
                <article key={p.id} className="bd-card paid">
                  <div className="bd-row"><strong className="bd-table">{placeName(t, p.table, data.away)}</strong><span className="bd-clock">{t("{n} min ago", { n: waited(p.at, now) })}</span></div>
                  <p className="bd-kind">{money(p.amountFils)}{p.method ? ` · ${METHOD[p.method] ?? p.method}` : ""}</p>
                  <p className="bd-none">{p.closed ? t("Tab closed. The table can be cleared.") : t("Part paid. The rest is still open on the tab.")}</p>
                </article>
              ))}
            </section>
          )}

          {(data.guestCancelled ?? []).length > 0 && (
            <section aria-labelledby="bd-h-gone">
              <h2 className="bd-h" id="bd-h-gone">{t("Cancelled by guest")}</h2>
              {data.guestCancelled!.map((c) => (
                <article key={c.id} className="bd-card gone">
                  <div className="bd-row"><strong className="bd-table">{placeName(t, c.table, data.away)}</strong><span className="bd-clock">{t("{n} min ago", { n: waited(c.at, now) })}</span></div>
                  <p className="bd-kind">{c.lines.map((l) => `${l.qty}× ${dish(t, l)}`).join(", ")}</p>
                  <p className="bd-none">{t("The guest took this round back before it was accepted. Nothing to make.")}</p>
                </article>
              ))}
            </section>
          )}

          {/* One step (Saad, 2026-12-01): a round is new until staff mark it Served. No time promise, no "being made". */}
          <section aria-labelledby="bd-h-new">
            <h2 className="bd-h" id="bd-h-new">{t("Orders")}</h2>
            {data.orders.length === 0 && <p className="bd-none">{t("Nothing new.")}</p>}
            {data.orders.map((o) => {
              const m = waited(o.at, now);
              return (
                <article key={o.id} className={`bd-card${m >= 15 ? " late" : ""}`}>
                  <div className="bd-row"><strong className="bd-table">{placeName(t, o.table, data.away)}</strong><span className="bd-clock">{t("{n} min", { n: m })}</span></div>
                  {(() => { const a = awayOf(data.away, o.table); return a ? <p className="bd-none">{[awayLine(t, a), a.note].filter(Boolean).join(" · ")}</p> : null; })()}
                  {lines(o)}
                  <button type="button" className="btn bd-act primary" onClick={() => act("order", { orderId: o.id, action: "serve" })}>{t("Served")}</button>
                  {o.status !== "ready" && <button type="button" className="bd-quiet" onClick={() => { const reason = (window.prompt(t("Why is it cancelled? The owner sees this.")) ?? "").trim(); if (reason.length >= 3) void act("order", { orderId: o.id, action: "cancel", reason }); }}>{t("Cancel this round")}</button>}
                </article>
              );
            })}
          </section>
        </div>
      )}

      {view === "tabs" && (
        <section className="bd-list" aria-label={t("Open tabs")}>
          {data.tabs.length === 0 && <p className="bd-none">{t("No open tabs.")}</p>}
          {data.tabs.map((tb) => { const away = awayOf(data.away, tb.table); return (
            <article key={tb.id} className="bd-card">
              <div className="bd-row"><strong className="bd-table">{placeName(t, tb.table, data.away)}</strong><b className="bd-total">{money(tb.totalFils)}</b></div>
              {tb.paidFils > 0 && <p className="bd-due">{t("Paid by card {paid} · Left {left}", { paid: money(tb.paidFils), left: money(tb.balanceFils) })}</p>}
              <p className="bd-none">{t("Open {n} min", { n: waited(tb.openedAt, now) })}{tb.paying ? ` · ${t("The guest has the card payment page open")}` : ""}</p>
              {away ? (awayLine(t, away) && <p className="bd-none">{awayLine(t, away)}</p>) : <p className="bd-none">{tb.pointsTo ? t("Points go to {name}'s card when paid.", { name: tb.pointsTo }) : t("No guest card on this tab.")}</p>}
              {!away && <button type="button" className="btn primary" onClick={() => { const row = data.tables.find((x) => x.label === tb.table); if (row) setTableId(row.id); setError(null); setView("add"); }}>{t("Add items")}</button>}
              {away && isApp(away.channel)
                ? <Sure className="btn" disabled={!tb.canClose} label={t("Paid through {app}, close", { app: t(CHANNEL[away.channel]) })} again={t("Tap again to close the tab")} onSure={() => act("close", { tabId: tb.id, method: away.channel })} />
                : <Sure className="btn" disabled={!tb.canClose} label={tb.paidFils > 0 ? t("Rest paid in cash, close tab") : t("Cash paid, close tab")} again={t("Tap again to close the tab")} onSure={() => act("close", { tabId: tb.id })} />}
              {!tb.canClose && <p className="bd-none">{t("A round is still open on this tab.")}</p>}
              {/* The guests changed tables: the bill goes with them, or joins the bill already on the new table. */}
              {away ? null : moving !== tb.id ? (
                <button type="button" className="bd-quiet" onClick={() => { setMoving(tb.id); setMoveTo(""); setError(null); }}>{t("Move to another table")}</button>
              ) : (
                <MoveForm value={moveTo} onChange={setMoveTo} busy={moveBusy} formClass="bd-move" fieldClass="bd-movefield" noteClass="bd-none" actsClass="bd-moveacts" goClass="btn primary" keepClass="btn"
                  targets={data.tables.filter((x) => x.label !== tb.table).map((x) => ({ id: x.id, label: x.label, busy: data.tabs.some((o) => o.table === x.label) }))}
                  onCancel={() => setMoving(null)}
                  onMove={async (join) => { setMoveBusy(true); const ok = await act("move", { tabId: tb.id, toTableId: moveTo, join }); setMoveBusy(false); if (ok) { setMoving(null); setNotice(t("Moved to table {label}.", { label: data.tables.find((x) => x.id === moveTo)?.label ?? "" })); } }} />
              )}
            </article>
          ); })}
        </section>
      )}

      {view === "add" && (
        <section className="rg" aria-label={t("Take order")}>
          <div className="rg-floor">
            <h2 className="bd-h" id="bd-h-table">{t("Tables")}</h2>
            <div className="rg-tables" role="group" aria-labelledby="bd-h-table">
              {data.tables.map((tbl) => {
                const tab = data.tabs.find((x) => x.table === tbl.label);
                const waiting = data.orders.some((o) => o.table === tbl.label && o.status === "new") || data.calls.some((c) => c.table === tbl.label);
                return (
                  <button key={tbl.id} type="button" className={`rg-tbl${tableId === tbl.id ? " on" : ""}${tab ? " open" : ""}${waiting ? " wait" : ""}`} aria-pressed={tableId === tbl.id} onClick={() => setTableId(tbl.id)}>
                    <b>{tbl.label}</b>
                    <small>{tab ? money(tab.totalFils) : t("Free")}{waiting && <span className="sr-only">, {t("Waiting for staff")}</span>}</small>
                  </button>
                );
              })}
            </div>
            <p className="rg-key"><span><i className="open" />{t("Open tab")}</span><span><i className="wait" />{t("Waiting for staff")}</span></p>
          </div>

          <div className="rg-menu">
            {!q && data.menu.length > 1 && (
              <div className="bd-tabs bd-cats" role="group" aria-label={t("Menu section")}>
                <button type="button" className={cat === "" ? "on" : ""} aria-pressed={cat === ""} onClick={() => setCat("")}>{t("All")}</button>
                {data.menu.map((c) => <button key={c.id} type="button" className={cat === c.id ? "on" : ""} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{dish(t, c)}</button>)}
              </div>
            )}
            {shown.length === 0 && <p className="bd-none">{t("Nothing on the menu matches.")}</p>}
            {shown.map((c) => (
              <div key={c.id}>
                <h2 className="bd-h rg-sec">{dish(t, c)}</h2>
                <div className="rg-items">
                  {c.items.map((i) => {
                    const n = cart[i.id] ?? 0;
                    return (
                      <button key={i.id} type="button" className={`rg-item${n > 0 ? " has" : ""}`} aria-label={`${t("Add one {name}", { name: dish(t, i) })}, ${money(i.priceFils)}`} disabled={n >= 20} onClick={() => bump(i.id, 1)}>
                        <span>{dish(t, i)}</span>
                        <small>{money(i.priceFils)}</small>
                        {n > 0 && <b aria-hidden="true">{n}</b>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <aside className="rg-ticket" aria-label={t("New round")}>
            <div className="rg-thead">
              <strong>{picked ? t("Table {label}", { label: picked.label }) : t("Choose a table")}</strong>
              {pickedTab?.pointsTo && <span>{pickedTab.pointsTo}</span>}
            </div>
            {pickedTab && (pickedTab.lines ?? []).length > 0 && (
              <div className="rg-on">
                <p className="rg-cap"><span>{t("Already on the bill")}</span><b>{money(pickedTab.totalFils)}</b></p>
                <ul>
                  {pickedTab.lines!.map((l) => <li key={`${l.name}|${l.priceFils}`}><span>{l.qty}× {dish(t, l)}</span><span>{money(l.priceFils * l.qty)}</span></li>)}
                </ul>
              </div>
            )}
            <p className="rg-cap"><span>{t("New round")}</span><span>{cartCount ? t("{n} items", { n: cartCount }) : ""}</span></p>
            {cartLines.length === 0 ? <p className="bd-none">{t("Tap a dish to add it.")}</p> : (
              <ul className="rg-new">
                {cartLines.map((i) => {
                  const n = cart[i.id] ?? 0;
                  return (
                    <li key={i.id}>
                      <div className="rg-line">
                        <span className="rg-name">{dish(t, i)}</span>
                        <span className="bd-step">
                          <button type="button" aria-label={t("One less {name}", { name: dish(t, i) })} onClick={() => bump(i.id, -1)}>−</button>
                          <b aria-live="polite">{n}</b>
                          <button type="button" aria-label={t("One more {name}", { name: dish(t, i) })} disabled={n >= 20} onClick={() => bump(i.id, 1)}>+</button>
                        </span>
                        <span className="rg-amt">{money(i.priceFils * n)}</span>
                      </div>
                      {noteFor === i.id ? (
                        <input className="in rg-note" autoFocus maxLength={120} placeholder={t("Note for the kitchen")} aria-label={`${t("Note for the kitchen")}, ${dish(t, i)}`} value={notes[i.id] ?? ""}
                          onChange={(e) => setNotes((x) => ({ ...x, [i.id]: e.target.value }))} onBlur={() => setNoteFor(null)} onKeyDown={(e) => { if (e.key === "Enter") setNoteFor(null); }} />
                      ) : (
                        <button type="button" className={`rg-noteb${notes[i.id]?.trim() ? " set" : ""}`} onClick={() => setNoteFor(i.id)}>{notes[i.id]?.trim() || t("Add a note")}</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="rg-totals">
              <p><span>{t("This round")}</span><b>{money(cartTotal)}</b></p>
              {pickedTab && <p><span>{t("Bill after this round")}</span><b>{money(pickedTab.totalFils + cartTotal)}</b></p>}
            </div>
            <div className="rg-actions">
              {cartCount > 0 && <button type="button" className="btn rg-clear" onClick={clearRound}>{t("Clear")}</button>}
              <button type="button" className="btn primary" disabled={!tableId || cartCount === 0 || adding} onClick={addRound}>{adding ? t("Sending…") : !tableId ? t("Choose a table") : cartCount === 0 ? t("Add a dish") : t("Send the round")}</button>
            </div>
          </aside>

          {/* On a phone the ticket is below the menu, so the table, the total and Send stay in reach here. */}
          <div className="bd-addbar rg-bar">
            <p>
              <b>{picked ? t("Table {label}", { label: picked.label }) : t("Choose a table")}</b>
              <span>{cartCount ? `${t("{n} items", { n: cartCount })} · ${money(cartTotal)}` : t("Tap a dish to add it.")}</span>
            </p>
            <button type="button" className="btn primary" disabled={!tableId || cartCount === 0 || adding} onClick={addRound}>{adding ? t("Sending…") : t("Send")}</button>
          </div>
        </section>
      )}

      {view === "soldout" && (
        <section className="bd-list" aria-label={t("Sold out")}>
          <p className="bd-none">{t("Guests see the change within a few seconds.")}</p>
          {data.menu.map((c) => (
            <div key={c.id}>
              <h2 className="bd-h">{dish(t, c)}</h2>
              <ul className="bd-menu">
                {c.items.map((i) => (
                  <li key={i.id}>
                    <span className={i.available ? "" : "bd-off"}>{dish(t, i)}</span>
                    <button type="button" className={`bd-toggle${i.available ? "" : " off"}`} aria-pressed={!i.available} onClick={() => act("item", { itemId: i.id, available: !i.available })}>{i.available ? t("Mark sold out") : t("Sold out, turn back on")}</button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
    </main>
  );
}
