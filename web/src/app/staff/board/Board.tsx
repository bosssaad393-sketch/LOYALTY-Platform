"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { minutesBetween, READY_MINUTES } from "@/lib/table/rules";
import "./board.css";
import { filsMoney } from "@/lib/format";

type Line = { name: string; qty: number; note: string | null };
type Order = { id: string; table: string; status: "new" | "accepted" | "ready"; source: string; at: string; acceptedAt: string | null; readyMinutes: number | null; lines: Line[] };
type Call = { id: string; table: string; kind: string; at: string; reward?: string; guest?: string | null };
type TabRow = { id: string; table: string; openedAt: string; totalFils: number; paidFils: number; balanceFils: number; paying: boolean; pointsTo: string | null; canClose: boolean; lines?: { name: string; qty: number; priceFils: number }[] };
type CardPaid = { id: string; table: string; amountFils: number; method: string | null; at: string; closed: boolean };
type GuestCancelled = { id: string; table: string; at: string; lines: { name: string; qty: number }[] };
type MenuCat = { id: string; name: string; items: { id: string; name: string; priceFils: number; available: boolean }[] };
type BoardData = { now: string; tables: { id: string; label: string }[]; calls: Call[]; orders: Order[]; tabs: TabRow[]; cardPaid: CardPaid[]; guestCancelled?: GuestCancelled[]; menu: MenuCat[] };
type View = "live" | "tabs" | "add" | "soldout";

const POLL_MS = 4000;
/** While the board is in the background it still checks, less often, so the alert can reach a locked or switched-away screen. */
const HIDDEN_EVERY = 4;
const KIND: Record<string, string> = { coal: "Coal", waiter: "Waiter", bill: "Bill", cash: "Pay cash: bring the bill", reward: "Reward: paid with points" };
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

export default function Board({ venue }: { venue: string }) {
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
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  const [alerts, setAlerts] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/staff/board").catch(() => null);
    if (!res) { setOffline(true); return; }
    if (res.status === 401) { window.location.assign("/staff"); return; }
    setOffline(!res.ok);
    if (res.ok) setData(await res.json());
  }, []);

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
      ...data.calls.map((c): [string, string] => [c.id, `Table ${c.table}: ${KIND[c.kind] ?? c.kind}`]),
      ...data.orders.filter((o) => o.status === "new").map((o): [string, string] => [o.id, `Table ${o.table}: new round`]),
      ...(data.cardPaid ?? []).map((p): [string, string] => [p.id, `Table ${p.table}: paid ${money(p.amountFils)} by card`]),
      ...(data.guestCancelled ?? []).map((c): [string, string] => [`x:${c.id}`, `Table ${c.table}: guest cancelled a round`]),
    ];
    if (!seen.current) { seen.current = new Set(items.map(([id]) => id)); return; }
    const fresh = items.filter(([id]) => !seen.current!.has(id));
    for (const [id] of fresh) seen.current.add(id);
    if (!fresh.length || !alerts) return;
    if (audio.current) chime(audio.current);
    navigator.vibrate?.([200, 100, 200]);
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      new Notification(fresh.map(([, text]) => text).join(" · "), { tag: "orbyn-board" });
    }
  }, [data, alerts]);

  async function turnOnAlerts() {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      audio.current ??= new Ctx();
      await audio.current.resume().catch(() => {});
      chime(audio.current);
    }
    if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission().catch(() => {});
    setAlerts(true);
  }

  async function act(path: string, body: unknown): Promise<boolean> {
    setError(null);
    const res = await fetch(`/api/staff/board/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!res) { setError("No connection. Try again."); return false; }
    const d = await res.json().catch(() => ({}));
    if (res.status === 401) { window.location.assign("/staff"); return false; }
    if (!res.ok) { setError(d.error ?? "Something went wrong."); void load(); return false; }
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
    if (ok) { setCart({}); setNotes({}); setNoteFor(null); setFind(""); setCat(""); setTableId(""); setNotice(`Sent for table ${label ?? ""}.`); setView("live"); }
  }
  const bump = (id: string, by: number) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(20, (c[id] ?? 0) + by)) }));

  if (!data) return <main className="app bd"><p className="bd-empty" role="status">{offline ? "No connection. Trying again…" : "Loading…"}</p></main>;

  const fresh = data.orders.filter((o) => o.status === "new");
  const making = data.orders.filter((o) => o.status === "accepted");
  const ready = data.orders.filter((o) => o.status === "ready");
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
    .map((c) => ({ ...c, items: c.items.filter((i) => i.available && (!q || i.name.toLowerCase().includes(q))) }))
    .filter((c) => c.items.length > 0);

  const lines = (o: Order) => (
    <ul className="bd-lines">
      {o.lines.map((l, i) => <li key={i}><b>{l.qty}×</b> {l.name}{l.note && <small>{l.note}</small>}</li>)}
    </ul>
  );

  return (
    <main className="app bd">
      <header className="bd-head">
        <div>
          <p className="bd-venue">{venue}</p>
          <h1 className="bd-title">Tables</h1>
        </div>
        <div className="bd-headlinks">
          <button type="button" className={`bd-alerts${alerts ? " on" : ""}`} aria-pressed={alerts} onClick={() => (alerts ? setAlerts(false) : void turnOnAlerts())}>{alerts ? "Alerts on" : "Turn on alerts"}</button>
          <a className="bd-link" href="/staff">Guest cards</a>
        </div>
      </header>

      {offline && <p className="bd-error" role="alert">No connection. This board may be out of date.</p>}
      <div role="alert">{error && <p className="bd-error">{error}</p>}</div>
      <div role="status">{notice && <p className="bd-note">{notice}</p>}</div>

      <input className="in bd-find" type="search" placeholder="Search the menu" aria-label="Search the menu to take an order" value={find}
        onChange={(e) => { setFind(e.target.value); if (e.target.value.trim()) { setView("add"); setError(null); } }} />

      <nav className="bd-tabs" aria-label="Board sections">
        {([["live", `Live${liveCount ? ` (${liveCount})` : ""}`], ["tabs", `Open tabs (${data.tabs.length})`], ["add", "Take order"], ["soldout", "Sold out"]] as [View, string][]).map(([v, label]) => (
          <button key={v} type="button" className={view === v ? "on" : ""} aria-current={view === v ? "page" : undefined} onClick={() => { setView(v); setError(null); }}>{label}</button>
        ))}
      </nav>

      {view === "live" && (
        <div className="bd-grid">
          <section aria-labelledby="bd-h-calls">
            <h2 className="bd-h" id="bd-h-calls">Calls</h2>
            {data.calls.length === 0 && <p className="bd-none">No calls waiting.</p>}
            {data.calls.map((c) => {
              const m = waited(c.at, now);
              return (
                <article key={c.id} className={`bd-card${m >= 5 ? " late" : ""}${c.kind === "cash" || c.kind === "reward" ? " cash" : ""}`}>
                  <div className="bd-row"><strong className="bd-table">Table {c.table}</strong><span className="bd-clock">{m} min</span></div>
                  <p className="bd-kind">{KIND[c.kind] ?? c.kind}</p>
                  {c.kind === "cash" && (() => {
                    const tab = data.tabs.find((x) => x.table === c.table);
                    return tab ? <p className="bd-due">To collect <b>{money(tab.balanceFils)}</b></p> : null;
                  })()}
                  {c.kind === "reward" && <p className="bd-due">{c.guest ? `${c.guest} used their points. Bring: ` : "Points already taken. Bring: "}<b>{c.reward || "the reward"}</b></p>}
                  <button type="button" className={`btn bd-act${c.kind === "reward" ? " primary" : ""}`} onClick={() => act("request", { requestId: c.id })}>{c.kind === "reward" ? "Served" : "Done"}</button>
                </article>
              );
            })}
          </section>

          {(data.cardPaid ?? []).length > 0 && (
            <section aria-labelledby="bd-h-paid">
              <h2 className="bd-h" id="bd-h-paid">Paid by card</h2>
              {data.cardPaid.map((p) => (
                <article key={p.id} className="bd-card paid">
                  <div className="bd-row"><strong className="bd-table">Table {p.table}</strong><span className="bd-clock">{waited(p.at, now)} min ago</span></div>
                  <p className="bd-kind">{money(p.amountFils)}{p.method ? ` · ${METHOD[p.method] ?? p.method}` : ""}</p>
                  <p className="bd-none">{p.closed ? "Tab closed. The table can be cleared." : "Part paid. The rest is still open on the tab."}</p>
                </article>
              ))}
            </section>
          )}

          {(data.guestCancelled ?? []).length > 0 && (
            <section aria-labelledby="bd-h-gone">
              <h2 className="bd-h" id="bd-h-gone">Cancelled by guest</h2>
              {data.guestCancelled!.map((c) => (
                <article key={c.id} className="bd-card gone">
                  <div className="bd-row"><strong className="bd-table">Table {c.table}</strong><span className="bd-clock">{waited(c.at, now)} min ago</span></div>
                  <p className="bd-kind">{c.lines.map((l) => `${l.qty}× ${l.name}`).join(", ")}</p>
                  <p className="bd-none">The guest took this round back before it was accepted. Nothing to make.</p>
                </article>
              ))}
            </section>
          )}

          <section aria-labelledby="bd-h-new">
            <h2 className="bd-h" id="bd-h-new">New rounds</h2>
            {fresh.length === 0 && <p className="bd-none">Nothing new.</p>}
            {fresh.map((o) => {
              const m = waited(o.at, now);
              return (
                <article key={o.id} className={`bd-card${m >= 5 ? " late" : ""}`}>
                  <div className="bd-row"><strong className="bd-table">Table {o.table}</strong><span className="bd-clock">{m} min</span></div>
                  {lines(o)}
                  <p className="bd-ask">Ready in</p>
                  <div className="bd-two">
                    {READY_MINUTES.map((min) => <button key={min} type="button" className="btn bd-act" onClick={() => act("order", { orderId: o.id, action: "accept", minutes: min })}>{min} min</button>)}
                  </div>
                  <Sure className="bd-quiet" label="Cancel this round" again="Tap again to cancel it" onSure={() => act("order", { orderId: o.id, action: "cancel" })} />
                </article>
              );
            })}
          </section>

          <section aria-labelledby="bd-h-making">
            <h2 className="bd-h" id="bd-h-making">Being made</h2>
            {making.length === 0 && <p className="bd-none">Nothing being made.</p>}
            {making.map((o) => {
              const m = waited(o.acceptedAt ?? o.at, now);
              const over = o.readyMinutes !== null && m > o.readyMinutes;
              return (
                <article key={o.id} className={`bd-card${over ? " late" : ""}`}>
                  <div className="bd-row"><strong className="bd-table">Table {o.table}</strong><span className="bd-clock">{m} of {o.readyMinutes} min</span></div>
                  {o.readyMinutes !== null && <div className="bd-prog" aria-hidden="true">{m > 0 && <i style={{ width: `${Math.min(100, Math.round((m / o.readyMinutes) * 100))}%` }} />}</div>}
                  {lines(o)}
                  <button type="button" className="btn bd-act" onClick={() => act("order", { orderId: o.id, action: "ready" })}>Ready</button>
                  <Sure className="bd-quiet" label="Cancel this round" again="Tap again to cancel it" onSure={() => act("order", { orderId: o.id, action: "cancel" })} />
                </article>
              );
            })}
          </section>

          <section aria-labelledby="bd-h-ready">
            <h2 className="bd-h" id="bd-h-ready">Ready to serve</h2>
            {ready.length === 0 && <p className="bd-none">Nothing waiting to go out.</p>}
            {ready.map((o) => (
              <article key={o.id} className="bd-card">
                <div className="bd-row"><strong className="bd-table">Table {o.table}</strong></div>
                {lines(o)}
                <button type="button" className="btn bd-act" onClick={() => act("order", { orderId: o.id, action: "serve" })}>Served</button>
              </article>
            ))}
          </section>
        </div>
      )}

      {view === "tabs" && (
        <section className="bd-list" aria-label="Open tabs">
          {data.tabs.length === 0 && <p className="bd-none">No open tabs.</p>}
          {data.tabs.map((t) => (
            <article key={t.id} className="bd-card">
              <div className="bd-row"><strong className="bd-table">Table {t.table}</strong><b className="bd-total">{money(t.totalFils)}</b></div>
              {t.paidFils > 0 && <p className="bd-due">Paid by card {money(t.paidFils)} · Left <b>{money(t.balanceFils)}</b></p>}
              <p className="bd-none">Open {waited(t.openedAt, now)} min{t.paying ? " · The guest has the card payment page open" : ""}</p>
              <p className="bd-none">{t.pointsTo ? `Points go to ${t.pointsTo}'s card when paid.` : "No guest card on this tab."}</p>
              <button type="button" className="btn primary" onClick={() => { const tb = data.tables.find((x) => x.label === t.table); if (tb) setTableId(tb.id); setError(null); setView("add"); }}>Add items</button>
              <Sure className="btn" disabled={!t.canClose} label={t.paidFils > 0 ? "Rest paid in cash, close tab" : "Cash paid, close tab"} again="Tap again to close the tab" onSure={() => act("close", { tabId: t.id })} />
              {!t.canClose && <p className="bd-none">A round is still open on this tab.</p>}
            </article>
          ))}
        </section>
      )}

      {view === "add" && (
        <section className="rg" aria-label="Take an order">
          <div className="rg-floor">
            <h2 className="bd-h" id="bd-h-table">Tables</h2>
            <div className="rg-tables" role="group" aria-labelledby="bd-h-table">
              {data.tables.map((t) => {
                const tab = data.tabs.find((x) => x.table === t.label);
                const waiting = data.orders.some((o) => o.table === t.label && o.status === "new") || data.calls.some((c) => c.table === t.label);
                return (
                  <button key={t.id} type="button" className={`rg-tbl${tableId === t.id ? " on" : ""}${tab ? " open" : ""}${waiting ? " wait" : ""}`} aria-pressed={tableId === t.id} onClick={() => setTableId(t.id)}>
                    <b>{t.label}</b>
                    <small>{tab ? money(tab.totalFils) : "Free"}{waiting && <span className="sr-only">, waiting for staff</span>}</small>
                  </button>
                );
              })}
            </div>
            <p className="rg-key"><span><i className="open" />Open tab</span><span><i className="wait" />Waiting for staff</span></p>
          </div>

          <div className="rg-menu">
            {!q && data.menu.length > 1 && (
              <div className="bd-tabs bd-cats" role="group" aria-label="Menu section">
                <button type="button" className={cat === "" ? "on" : ""} aria-pressed={cat === ""} onClick={() => setCat("")}>All</button>
                {data.menu.map((c) => <button key={c.id} type="button" className={cat === c.id ? "on" : ""} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>)}
              </div>
            )}
            {shown.length === 0 && <p className="bd-none">Nothing on the menu matches.</p>}
            {shown.map((c) => (
              <div key={c.id}>
                <h2 className="bd-h rg-sec">{c.name}</h2>
                <div className="rg-items">
                  {c.items.map((i) => {
                    const n = cart[i.id] ?? 0;
                    return (
                      <button key={i.id} type="button" className={`rg-item${n > 0 ? " has" : ""}`} aria-label={`Add one ${i.name}, ${money(i.priceFils)}${n ? `, ${n} in this round` : ""}`} disabled={n >= 20} onClick={() => bump(i.id, 1)}>
                        <span>{i.name}</span>
                        <small>{money(i.priceFils)}</small>
                        {n > 0 && <b aria-hidden="true">{n}</b>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <aside className="rg-ticket" aria-label="Order ticket">
            <div className="rg-thead">
              <strong>{picked ? `Table ${picked.label}` : "Choose a table"}</strong>
              {pickedTab?.pointsTo && <span>{pickedTab.pointsTo}</span>}
            </div>
            {pickedTab && (pickedTab.lines ?? []).length > 0 && (
              <div className="rg-on">
                <p className="rg-cap"><span>On the tab</span><b>{money(pickedTab.totalFils)}</b></p>
                <ul>
                  {pickedTab.lines!.map((l) => <li key={`${l.name}|${l.priceFils}`}><span>{l.qty}× {l.name}</span><span>{money(l.priceFils * l.qty)}</span></li>)}
                </ul>
              </div>
            )}
            <p className="rg-cap"><span>New round</span><span>{cartCount ? `${cartCount} ${cartCount === 1 ? "item" : "items"}` : ""}</span></p>
            {cartLines.length === 0 ? <p className="bd-none">Tap a dish to add it.</p> : (
              <ul className="rg-new">
                {cartLines.map((i) => {
                  const n = cart[i.id] ?? 0;
                  return (
                    <li key={i.id}>
                      <div className="rg-line">
                        <span className="rg-name">{i.name}</span>
                        <span className="bd-step">
                          <button type="button" aria-label={`One less ${i.name}`} onClick={() => bump(i.id, -1)}>−</button>
                          <b aria-live="polite">{n}</b>
                          <button type="button" aria-label={`One more ${i.name}`} disabled={n >= 20} onClick={() => bump(i.id, 1)}>+</button>
                        </span>
                        <span className="rg-amt">{money(i.priceFils * n)}</span>
                      </div>
                      {noteFor === i.id ? (
                        <input className="in rg-note" autoFocus maxLength={120} placeholder="Note for the kitchen" aria-label={`Note for the kitchen, ${i.name}`} value={notes[i.id] ?? ""}
                          onChange={(e) => setNotes((x) => ({ ...x, [i.id]: e.target.value }))} onBlur={() => setNoteFor(null)} onKeyDown={(e) => { if (e.key === "Enter") setNoteFor(null); }} />
                      ) : (
                        <button type="button" className={`rg-noteb${notes[i.id]?.trim() ? " set" : ""}`} onClick={() => setNoteFor(i.id)}>{notes[i.id]?.trim() || "Add a note"}</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="rg-totals">
              <p><span>This round</span><b>{money(cartTotal)}</b></p>
              {pickedTab && <p><span>Tab after this round</span><b>{money(pickedTab.totalFils + cartTotal)}</b></p>}
            </div>
            <div className="rg-actions">
              {cartCount > 0 && <button type="button" className="btn rg-clear" onClick={clearRound}>Clear</button>}
              <button type="button" className="btn primary" disabled={!tableId || cartCount === 0 || adding} onClick={addRound}>{adding ? "Sending…" : !tableId ? "Choose a table" : cartCount === 0 ? "Add a dish" : "Send the round"}</button>
            </div>
          </aside>

          {/* On a phone the ticket is below the menu, so the table, the total and Send stay in reach here. */}
          <div className="bd-addbar rg-bar">
            <p>
              <b>{picked ? `Table ${picked.label}` : "Choose a table"}</b>
              <span>{cartCount ? `${cartCount} ${cartCount === 1 ? "item" : "items"} · ${money(cartTotal)}` : "Tap a dish to add it"}</span>
            </p>
            <button type="button" className="btn primary" disabled={!tableId || cartCount === 0 || adding} onClick={addRound}>{adding ? "Sending…" : "Send"}</button>
          </div>
        </section>
      )}

      {view === "soldout" && (
        <section className="bd-list" aria-label="Sold out">
          <p className="bd-none">Guests see the change within a few seconds.</p>
          {data.menu.map((c) => (
            <div key={c.id}>
              <h2 className="bd-h">{c.name}</h2>
              <ul className="bd-menu">
                {c.items.map((i) => (
                  <li key={i.id}>
                    <span className={i.available ? "" : "bd-off"}>{i.name}</span>
                    <button type="button" className={`bd-toggle${i.available ? "" : " off"}`} aria-pressed={!i.available} onClick={() => act("item", { itemId: i.id, available: !i.available })}>{i.available ? "Mark sold out" : "Sold out, turn back on"}</button>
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
