"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PracticeBar from "../PracticeBar";
import "./kitchen.css";
import "../console.css";
import { LangToggle, UiLangProvider, useT, type T, type UiLang } from "@/lib/uiLang";
import type { LineOption } from "@/lib/table/rules";
import { cleanStation, clockText, freshRounds, kitchenView, minutesSince, waitTone, type KitchenOrder, type KitchenTicket } from "@/lib/table/kitchen";
import PhoneBar from "@/components/PhoneBar";
import TablesLock, { lockTables } from "../TablesLock";
import { chime } from "../chime";

type Section = { id: string; name: string; nameAr?: string | null };
type Notice = { id: string; at: string; kind: "changed" | "moved"; table?: string; from?: string; to?: string; removed?: { name: string; qty: number }[]; changed?: { name: string; from: number; to: number }[] };
type KitchenData = { now: string; marks: boolean; orders: KitchenOrder[]; sections: Section[]; notices?: Notice[] };

const POLL_MS = 4000;
const STATION_KEY = "orbyn-kitchen-station";
const named = (t: T, x: { name: string; nameAr?: string | null }) => (t.lang === "ar" && x.nameAr) || x.name;
/** One option under its dish (0063): "2× Halloumi", removals as "NO onion" (drawn in red). */
const optLine = (t: T, o: LineOption) => {
  const name = (t.lang === "ar" && o.ar) || o.en;
  return `${o.qty > 1 ? `${o.qty}× ` : ""}${o.no ? t("NO {name}", { name }) : name}`;
};

export default function Kitchen({ lang = "en", venue, locked = false, sample = null }: { venue: string; lang?: UiLang; locked?: boolean; /** Practice or demo deployment (lib/practice.ts). */ sample?: "practice" | "demo" | null }) {
  return <UiLangProvider lang={lang}>{sample && <PracticeBar kind={sample} />}<KitchenScreen venue={venue} startLocked={locked} /></UiLangProvider>;
}

const PRINT_KEY = "kitchen-autoprint";

/**
 * Prints one round's kitchen ticket (only this station's dishes) through a hidden frame, so the screen never leaves the
 * kitchen view. On a tablet set up with Chrome's kiosk printing it goes straight to the printer; otherwise the print
 * box opens once per ticket.
 */
function printTicket(orderId: string, sections: string[]) {
  const f = document.createElement("iframe");
  f.setAttribute("aria-hidden", "true");
  f.style.cssText = "position:fixed;width:0;height:0;border:0;inset-inline-start:-9999px";
  f.src = `/staff/ticket/${orderId}?print=1${sections.length ? `&sections=${sections.join(",")}` : ""}`;
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 60_000);
}

/** A CHANGED or TABLE MOVED slip, the same way as a round's ticket. */
function printNotice(id: string) {
  const f = document.createElement("iframe");
  f.setAttribute("aria-hidden", "true");
  f.style.cssText = "position:fixed;width:0;height:0;border:0;inset-inline-start:-9999px";
  f.src = `/staff/notice/${id}?print=1`;
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 60_000);
}

function KitchenScreen({ venue, startLocked }: { venue: string; startLocked: boolean }) {
  const t = useT();
  const [locked, setLockedState] = useState(startLocked);
  const lockedRef = useRef(startLocked);
  const setLocked = useCallback((on: boolean) => { lockedRef.current = on; setLockedState(on); }, []);
  const [data, setData] = useState<KitchenData | null>(null);
  const [now, setNow] = useState(() => new Date().toISOString());
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<unknown>(() => {
    if (typeof window === "undefined") return [];
    try { return JSON.parse(localStorage.getItem(STATION_KEY) ?? "[]"); } catch { return []; }
  });
  const [picking, setPicking] = useState(false);
  // On a phone the rounds just done are a screen of their own, not the end of a long page.
  const [part, setPart] = useState<"make" | "done">("make");
  // Kitchen printer (2026-12-13): print each new round for this station on the printer this tablet prints to.
  // On by default (Saad, 2026-12-21: "keep this automatically open"): only a screen someone switched off stays off.
  const [autoPrint, setAutoPrint] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    // Off in the showcase: a visitor's own phone must not open its print box by itself.
    try { return (localStorage.getItem(PRINT_KEY) ?? (document.documentElement.classList.contains("show") ? "0" : "1")) !== "0"; } catch { return true; }
  });
  const [sound, setSound] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<Set<string> | null>(null);
  // The server's clock minus this screen's, so a tablet set to the wrong time still shows true waits.
  const skew = useRef(0);

  const take = useCallback((d: KitchenData) => {
    skew.current = Date.parse(d.now) - Date.now();
    setData(d);
    setNow(d.now);
  }, []);

  const load = useCallback(async () => {
    if (lockedRef.current) return;
    const res = await fetch("/api/staff/kitchen", { cache: "no-store" }).catch(() => null);
    if (!res) { setOffline(true); return; }
    if (res.status === 401) { window.location.assign("/staff"); return; }
    if (res.status === 423) { setLocked(true); setData(null); return; }
    setOffline(!res.ok);
    if (res.ok) take(await res.json());
  }, [setLocked, take]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const poll = setInterval(() => void load(), POLL_MS);
    const clock = setInterval(() => setNow(new Date(Date.now() + skew.current).toISOString()), 1000);
    return () => { clearTimeout(first); clearInterval(poll); clearInterval(clock); };
  }, [load]);

  const catOrder = useMemo(() => data?.sections.map((s) => s.id) ?? [], [data]);
  // The station this screen was set to, kept on this tablet only; sections the menu no longer has are dropped.
  const station = useMemo(() => cleanStation(saved, catOrder), [saved, catOrder]);
  const saveStation = (next: string[]) => {
    setSaved(next);
    try { localStorage.setItem(STATION_KEY, JSON.stringify(next)); } catch { /* private mode: this visit only */ }
    seen.current = null; // a new station does not ring for what was already waiting
  };

  const view = useMemo(() => (data ? kitchenView(data.orders, catOrder, station, now) : { active: [], done: [], held: [] }), [data, catOrder, station, now]);

  // A new round for this station rings: chime, a buzz, and the ticket flashes.
  useEffect(() => {
    if (!data) return;
    if (!seen.current) { seen.current = new Set(view.active.map((x) => x.id)); return; }
    const fresh = freshRounds(seen.current, view.active);
    for (const id of fresh) seen.current.add(id);
    if (fresh.length && audio.current) chime(audio.current, [660, 880, 1320]);
    if (fresh.length) navigator.vibrate?.([200, 100, 200]);
    if (autoPrint) for (const id of fresh) printTicket(id, station);
  }, [data, view.active, autoPrint, station]);

  // A changed order or a moved table: a banner on the screen and, with auto-print on, a slip. Each is shown once per device.
  const noticesSeen = useRef<Set<string> | null>(null);
  const [alerts, setAlerts] = useState<Notice[]>([]);
  useEffect(() => {
    if (!data?.notices) return;
    if (!noticesSeen.current) { noticesSeen.current = new Set(data.notices.map((n) => n.id)); return; }
    const fresh = data.notices.filter((n) => !noticesSeen.current!.has(n.id));
    if (!fresh.length) return;
    for (const n of fresh) noticesSeen.current.add(n.id);
    setAlerts((a) => [...a, ...fresh]);
    if (audio.current) chime(audio.current, [880, 660, 880]);
    navigator.vibrate?.([300, 100, 300]);
    if (autoPrint) for (const n of fresh) printNotice(n.id);
  }, [data, autoPrint]);

  // The first touch lets the browser play sound; the screen is also asked to stay awake while it is open.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const wake = () => {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const first = !audio.current;
        audio.current ??= new Ctx();
        void audio.current.resume().then(() => { if (first && audio.current) chime(audio.current); setSound(true); }).catch(() => {});
      }
      const wl = (navigator as unknown as { wakeLock?: { request: (k: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      if (wl && !lock) void wl.request("screen").then((l) => { lock = l; }).catch(() => {});
    };
    // Sound on from the start where the browser allows it (a kiosk Chrome with the autoplay flag, or the site's sound
    // set to Allow); otherwise the first touch switches it on.
    wake();
    window.addEventListener("click", wake);
    window.addEventListener("keydown", wake);
    return () => { window.removeEventListener("click", wake); window.removeEventListener("keydown", wake); void lock?.release().catch(() => {}); };
  }, []);

  async function send(body: unknown, key: string) {
    setBusy(key); setError(null);
    const res = await fetch("/api/staff/kitchen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(null);
    if (!res) { setError(t("No connection. Try again.")); return; }
    if (res.status === 401) { window.location.assign("/staff"); return; }
    if (res.status === 423) { setLocked(true); setData(null); return; }
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); void load(); return; }
    take(d);
  }
  const start = (tk: KitchenTicket) => send({ action: "start", orderId: tk.id }, tk.id);
  const fire = (tk: KitchenTicket) => send({ action: "fire", orderId: tk.id }, tk.id);
  const mark = (tk: KitchenTicket, lineIds: string[], done: boolean) => lineIds.length && send({ action: "mark", orderId: tk.id, lineIds, done }, tk.id);

  const togglePrint = () => { const on = !autoPrint; setAutoPrint(on); try { localStorage.setItem(PRINT_KEY, on ? "1" : "0"); } catch { /* this visit only */ } };

  if (locked) return <TablesLock venue={venue} onOpen={() => { setLocked(false); void load(); }} />;
  if (!data) return <main className="kd" dir={t.dir} lang={t.lang}><p className="kd-empty" role="status">{offline ? t("No connection. Trying again…") : t("Loading…")}</p></main>;

  const stationName = station.length === 0 ? t("Whole menu") : data.sections.filter((s) => station.includes(s.id)).map((s) => named(t, s)).join(" · ");
  const left = view.active.reduce((n, x) => n + x.left, 0);
  const catName = new Map(data.sections.map((s) => [s.id, s]));

  const showDone = part === "done" && view.done.length > 0;

  return (
    <main className={`kd${showDone ? " kd-ph-done" : ""}`} dir={t.dir} lang={t.lang}>
      <PhoneBar items={[
        { label: t("To make"), icon: "list", on: !showDone && !picking, badge: view.active.length, onPress: () => { setPart("make"); setPicking(false); } },
        { label: t("Just done"), icon: "check", on: showDone && !picking, off: view.done.length === 0, onPress: () => { setPart("done"); setPicking(false); } },
        { label: t("Station"), icon: "tune", on: picking, onPress: () => { setPicking((p) => !p); window.scrollTo({ top: 0 }); } },
      ]}>
        <button type="button" aria-pressed={autoPrint} onClick={togglePrint}>{autoPrint ? t("Printing new rounds") : t("Print new rounds")}</button>
        <LangToggle className="" staff />
        <button type="button" onClick={() => { setLocked(true); setData(null); void lockTables(); }}>{t("Lock")}</button>
      </PhoneBar>
      <header className="kd-head">
        <div className="kd-titles">
          <p className="kd-venue">{venue}</p>
          <h1 className="kd-title">{t("Kitchen")}</h1>
        </div>
        <p className="kd-count" role="status">
          <b>{view.active.length}</b> {t(view.active.length === 1 ? "round" : "rounds")} <span aria-hidden="true">·</span> <b>{left}</b> {t(left === 1 ? "dish to make" : "dishes to make")}
        </p>
        <div className="kd-tools">
          <button type="button" className={`kd-btn kd-station${station.length ? " on" : ""}`} aria-expanded={picking} onClick={() => setPicking((p) => !p)}>
            <span className="kd-small">{t("Station")}</span> {stationName}
          </button>
          <button type="button" className={`kd-btn${autoPrint ? " on" : ""}`} aria-pressed={autoPrint} onClick={togglePrint}>
            {autoPrint ? t("Printing new rounds") : t("Print new rounds")}
          </button>
          <span className={`kd-btn kd-sound${sound ? " on" : ""}`} role="status">{sound ? t("Sound on") : t("Touch once for sound")}</span>
          <LangToggle className="kd-btn" staff />
          <button type="button" className="kd-btn" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => {}); }}>{t("Full screen")}</button>
          <button type="button" className="kd-btn" aria-label={t("Lock the tables on this screen")} onClick={() => { setLocked(true); setData(null); void lockTables(); }}>{t("Lock")}</button>
        </div>
      </header>
      {alerts.length > 0 && (
        <div className="kd-alerts" role="alert">
          {alerts.map((n) => (
            <div key={n.id} className="kd-alert">
              <b>{n.kind === "moved" ? t("TABLE MOVED: {a} to {b}", { a: n.from ?? "", b: n.to ?? "" }) : t("ORDER CHANGED: table {a}", { a: n.table ?? "" })}</b>
              {n.kind === "changed" && <span>{[...(n.removed ?? []).map((l) => `${t("cancel")} ${l.qty}× ${l.name}`), ...(n.changed ?? []).map((l) => `${l.name} ${l.from}→${l.to}`)].join(" · ")}</span>}
              <button type="button" className="kd-btn" onClick={() => printNotice(n.id)}>{t("Print")}</button>
              <button type="button" className="kd-btn" onClick={() => setAlerts((a) => a.filter((x) => x.id !== n.id))}>{t("Got it")}</button>
            </div>
          ))}
        </div>
      )}

      {picking && (
        <div className="kd-pick" role="group" aria-label={t("Which sections does this screen make?")}>
          <p className="kd-pickh">{t("Which sections does this screen make?")}</p>
          <div className="kd-chips">
            <button type="button" className={station.length === 0 ? "on" : ""} aria-pressed={station.length === 0} onClick={() => saveStation([])}>{t("Whole menu")}</button>
            {data.sections.map((s) => {
              const on = station.includes(s.id);
              return <button key={s.id} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => saveStation(on ? station.filter((x) => x !== s.id) : [...station, s.id])}>{named(t, s)}</button>;
            })}
          </div>
          <button type="button" className="kd-btn kd-pickdone" onClick={() => setPicking(false)}>{t("Done")}</button>
        </div>
      )}

      {offline && <p className="kd-alert" role="alert">{t("No connection. This screen may be out of date.")}</p>}
      <div role="alert">{error && <p className="kd-alert">{error}</p>}</div>
      {!data.marks && <p className="kd-hint">{t("Dish ticks switch on after the next update. Until then, Ready marks the whole round.")}</p>}

      {view.active.length === 0 ? (
        <div className="kd-calm"><p className="kd-calmh">{t("All caught up")}</p><p>{t("New rounds appear here with a chime.")}</p></div>
      ) : (
        <section className="kd-grid" aria-label={t("Rounds to make")}>
          {view.active.map((tk) => {
            const m = minutesSince(tk.at, now);
            const tone = waitTone(m);
            const isNew = tk.status === "new";
            return (
              <article key={tk.id} className={`kd-ticket ${tone}${isNew ? " new" : ""}`} aria-label={`${t("Table {label}", { label: tk.table })}, ${t("Round {n}", { n: tk.no })}`} aria-busy={busy === tk.id}>
                <div className="kd-thead">
                  <div>
                    <strong className="kd-table">{tk.table}</strong>
                    <span className="kd-round">{t("Round {n}", { n: tk.no })}{tk.source === "guest" ? ` · ${t("from the table")}` : ""}</span>
                  </div>
                  <div className="kd-timebox">
                    <span className="kd-time">{clockText(tk.at, now)}</span>
                    <span className={`kd-state ${tk.status}`}>{isNew ? t("New") : t("Preparing")}</span>
                  </div>
                </div>
                <div className="kd-body">
                  {tk.sections.map((s) => (
                    <div key={s.cat ?? "-"} className="kd-sec">
                      <p className="kd-sech">{s.cat && catName.get(s.cat) ? named(t, catName.get(s.cat)!) : t("Other")}</p>
                      <ul className="kd-dishes">
                        {s.dishes.map((d) => (
                          <li key={d.ids.join()}>
                            <button type="button" className={`kd-dish${d.done ? " done" : ""}`} disabled={!data.marks || busy === tk.id} aria-pressed={d.done}
                              aria-label={`${d.qty} ${named(t, d)}${d.note ? `, ${d.note}` : ""}: ${d.done ? t("made, tap to undo") : t("tap when made")}`}
                              onClick={() => mark(tk, d.ids, !d.done)}>
                              <b className={`kd-qty${d.qty > 1 ? " many" : ""}`}>{d.qty}</b>
                              <span className="kd-name">
                                {d.seat ? <em className="kd-seat">{t("Seat {n}", { n: d.seat })}</em> : null}{named(t, d)}
                                {d.options?.length ? (
                                  <ul className="kd-opts">{d.options.map((o, k) => <li key={k} className={o.no ? "no" : ""}>{optLine(t, o)}</li>)}</ul>
                                ) : null}
                                {d.note && <small className="kd-note">{d.note}</small>}
                              </span>
                              <span className="kd-tick" aria-hidden="true">{d.done ? "✓" : ""}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
                <div className="kd-foot">
                  {isNew
                    ? <button type="button" className="kd-go start" disabled={busy === tk.id} onClick={() => start(tk)}>{t("Start")}</button>
                    : <button type="button" className="kd-go ready" disabled={busy === tk.id} onClick={() => mark(tk, tk.open, true)}>{t("Ready")} <span className="kd-small">{t("{n} left", { n: tk.left })}</span></button>}
                  {isNew && <button type="button" className="kd-go quiet" disabled={busy === tk.id} onClick={() => mark(tk, tk.open, true)}>{t("Ready")}</button>}
                  <button type="button" className="kd-go quiet" onClick={() => printTicket(tk.id, station)}>{t("Print")}</button>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {view.held.length > 0 && (
        <section className="kd-done kd-held" aria-label={t("Held")}>
          <p className="kd-doneh">{t("Held: not to cook yet")}</p>
          <ul>
            {view.held.map((tk) => (
              <li key={tk.id}>
                <span><b>{t("Table {label}", { label: tk.table })}</b> · {tk.sections.flatMap((x) => x.dishes).map((d) => `${d.qty}× ${named(t, d)}`).join(", ")}</span>
                <button type="button" className="kd-undo" disabled={busy === tk.id} onClick={() => fire(tk)}>{t("Fire")}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {view.done.length > 0 && (
        <section className="kd-done" aria-label={t("Just done")}>
          <p className="kd-doneh">{t("Just done")}</p>
          <ul>
            {view.done.map((tk) => (
              <li key={tk.id}>
                <span><b>{t("Table {label}", { label: tk.table })}</b> · {t("Round {n}", { n: tk.no })}</span>
                <button type="button" className="kd-undo" disabled={busy === tk.id} onClick={() => mark(tk, tk.mine, false)}>{t("Undo")}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
