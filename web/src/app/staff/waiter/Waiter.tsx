"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PracticeBar from "../PracticeBar";
import { suggestFor } from "@/lib/till/upsell";
import { useUpsell } from "../till/useUpsell";
import { filsMoney } from "@/lib/format";
import { LangToggle, UiLangProvider, useT, type UiLang } from "@/lib/uiLang";
import { chosenOptions, choiceGroup } from "@/lib/table/rules";
import { addLine, bumpLine, groupsOf, lineKey, ticketItems, ticketTotal, toggleOpt, unanswered, type TicketLine } from "@/lib/table/ticket";
import { canQueue, enqueue, flush, newRef, readOutbox, type Queued } from "../till/outbox";
import type { BoardData, BoardMenuItem } from "../till/tillState";
import TablesLock, { lockTables } from "../TablesLock";
import { needsMe, waiterAreas, waiterTile, type WaiterTile } from "./waiterState";
import "./waiter.css";
import "../console.css";

const POLL_MS = 5000;
const MAX = 20;
type Named = { name: string; nameAr?: string | null };

/**
 * Waiter mode for small handhelds (Saad, 2026-12-18), laid out like the INVO handheld Al Roshinah's waiters know: pick a
 * table, tap a category, tap dishes, Send. The round goes straight to the kitchen screens and printers like any till
 * order (POST /api/staff/board/add). Food that is ready and guest calls show on the table tiles. With no internet the
 * round is kept on the device and sent when the connection is back (the same outbox as the till, 0052). Paying and
 * closing stay at the till.
 */
export default function Waiter({ lang = "en", sample = null, ...props }: { venue: string; lang?: UiLang; locked?: boolean; /** Practice or demo deployment (lib/practice.ts). */ sample?: "practice" | "demo" | null }) {
  return <UiLangProvider lang={lang}>{sample && <PracticeBar kind={sample} />}<WaiterScreen {...props} /></UiLangProvider>;
}

function WaiterScreen({ venue, locked: startLocked = false }: { venue: string; locked?: boolean }) {
  const t = useT();
  const nm = (x: Named) => (t.lang === "ar" && x.nameAr) || x.name;
  const [locked, setLockedState] = useState(startLocked);
  const lockedRef = useRef(startLocked);
  const setLocked = useCallback((on: boolean) => { lockedRef.current = on; setLockedState(on); }, []);
  const [data, setData] = useState<BoardData | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [area, setArea] = useState<string>("mine");
  const [tableId, setTableId] = useState<string | null>(null);
  const [cat, setCat] = useState("");
  const [ticket, setTicket] = useState<TicketLine[]>([]);
  const [showTicket, setShowTicket] = useState(false);
  const [showBill, setShowBill] = useState(false);
  const [choosing, setChoosing] = useState<{ item: BoardMenuItem; opts: number[]; qty?: number; note?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [outbox, setOutbox] = useState<Queued[]>([]);
  const flushing = useRef(false);
  const store = () => (typeof window === "undefined" ? null : window.localStorage);

  const load = useCallback(async () => {
    if (lockedRef.current) return;
    const res = await fetch("/api/staff/board").catch(() => null);
    if (!res || !res.ok) {
      if (res?.status === 401) { window.location.assign("/staff"); return; }
      if (res?.status === 423) { setLocked(true); setData(null); return; }
      setOffline(true);
      setData((d) => d ?? (() => { try { return JSON.parse(sessionStorage.getItem("waiter-board") ?? "null"); } catch { return null; } })());
      return;
    }
    const d = await res.json().catch(() => null);
    if (!d) { setOffline(true); return; }
    setOffline(false);
    setData(d);
    try { sessionStorage.setItem("waiter-board", JSON.stringify(d)); } catch { /* no room: no copy */ }
    const st = store();
    if (st && !flushing.current && readOutbox(st, venue).length) {
      flushing.current = true;
      const r = await flush(st, venue, async (q) => {
        const sent = await fetch(`/api/staff/board/${q.path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(q.body) }).catch(() => null);
        if (!sent || sent.status >= 500 || sent.status === 423 || sent.status === 401) return "offline";
        return sent.ok ? "sent" : "refused";
      }).finally(() => { flushing.current = false; });
      setOutbox(readOutbox(st, venue));
      if (r.refused.length) setError(t("Not sent: {what}. Something in it is sold out or the table is gone.", { what: r.refused.map((q) => q.label).join(", ") }));
      else if (r.sent) setNotice(t("Sent to the kitchen: {n} kept orders.", { n: r.sent }));
      if (r.sent || r.refused.length) {
        const again = await fetch("/api/staff/board").catch(() => null);
        if (again?.ok) setData(await again.json());
      }
    }
  }, [setLocked, venue, t]);

  useEffect(() => {
    const first = setTimeout(() => { const st = store(); if (st) setOutbox(readOutbox(st, venue)); void load(); }, 0);
    const every = setInterval(() => { if (!document.hidden) void load(); }, POLL_MS);
    const back = () => void load();
    window.addEventListener("online", back);
    void navigator.serviceWorker?.register("/staff-sw.js").catch(() => {});
    return () => { clearTimeout(first); clearInterval(every); window.removeEventListener("online", back); };
  }, [load, venue]);

  useEffect(() => {
    if (!notice) return;
    const x = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(x);
  }, [notice]);

  const tiles = useMemo(() => (data ? data.tables.map((tb) => waiterTile(tb, data)) : []), [data]);
  const areas = useMemo(() => (data ? waiterAreas(data.tables) : []), [data]);
  const urgent = needsMe(tiles);

  // Prints the bill on the handheld's own 58 mm printer (Sunmi V2s) through the free RawBT print service; with no
  // RawBT, or on another phone, the browser's print page opens instead (the same bill, sized for the paper).
  async function printBill(tabId: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/staff/board/bill-print", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tabId }) }).catch(() => null);
      const j = res && res.ok ? await res.json().catch(() => null) : null;
      if (j?.b64 && /Android/i.test(navigator.userAgent)) window.location.href = `rawbt:base64,${j.b64}`;
      else window.open(`/staff/receipt/${tabId}?print=1`, "_blank");
    } finally { setBusy(false); }
  }
  const menu = useMemo(() => (data?.menu ?? []).filter((c) => c.items.length), [data]);
  const dishes = useMemo(() => new Map(menu.flatMap((c) => c.items).map((i) => [i.id, i])), [menu]);
  const upsell = useUpsell(!locked);
  const suggest = useMemo(() => {
    const available = new Set([...dishes.values()].filter((i) => i.available).map((i) => i.id));
    return suggestFor(ticket.map((l) => l.id), upsell.pairs, available, 2).map((id) => dishes.get(id)!).filter(Boolean);
  }, [ticket, upsell.pairs, dishes]);
  const table = data?.tables.find((x) => x.id === tableId) ?? null;
  const tab = table ? data?.tabs.find((x) => x.table === table.label) : undefined;
  const tile = tiles.find((x) => x.id === tableId);
  const count = ticket.reduce((n, l) => n + l.qty, 0);
  const total = ticketTotal(ticket, dishes);
  const onTicket = (id: string) => ticket.filter((l) => l.id === id).reduce((n, l) => n + l.qty, 0);
  const shownCat = cat && menu.some((c) => c.id === cat) ? cat : menu[0]?.id ?? "";

  async function post(path: string, body: Record<string, unknown>, label: string): Promise<"sent" | "kept" | false> {
    setError(null);
    const res = await fetch(`/api/staff/board/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!res) {
      const st = store();
      if (st && canQueue(path, body)) {
        setOutbox(enqueue(st, venue, { ref: String(body.clientRef ?? newRef()), path: path as Queued["path"], body, at: new Date().toISOString(), label }));
        setOffline(true);
        setNotice(t("No internet: kept on this device, it goes to the kitchen when the connection is back."));
        return "kept";
      }
      setError(t("No connection. Try again."));
      return false;
    }
    if (res.status === 401) { window.location.assign("/staff"); return false; }
    if (res.status === 423) { setLocked(true); setData(null); return false; }
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); return false; }
    if (d && Array.isArray(d.tables)) setData(d);
    return "sent";
  }

  async function sendRound() {
    if (!tableId || !count || busy || !table) return;
    setBusy(true);
    const ok = await post("add", { clientRef: newRef(), tableId, items: ticketItems(ticket) }, t("Table {label}: {n} items", { label: table.label, n: count }));
    setBusy(false);
    if (!ok) return;
    setTicket([]);
    setShowTicket(false);
    if (ok === "sent") setNotice(t("Sent to the kitchen."));
    setTableId(null);
  }

  // The dish price with the options picked (extras and paid choices add their price), as on the guest menu.
  const choiceUnit = (i: BoardMenuItem, opts: readonly number[]) => i.priceFils + opts.reduce((n, k) => n + (i.choices?.[k]?.fils ?? 0), 0);
  const tapDish = (i: BoardMenuItem) => {
    if (!i.available) return;
    if (i.choices?.length) setChoosing({ item: i, opts: [] });
    else setTicket((x) => addLine(x, i.id, [], 1, MAX));
  };
  const leaveTable = () => {
    if (count && !window.confirm(t("Leave this table? The {n} items not sent yet will be dropped.", { n: count }))) return;
    setTicket([]); setShowTicket(false); setShowBill(false); setTableId(null);
  };

  if (locked) return <TablesLock venue={venue} onOpen={() => { setLocked(false); void load(); }} />;

  const bar = (
    <header className="wt-bar">
      {table ? (
        <button type="button" className="wt-back" onClick={leaveTable} aria-label={t("Back to tables")}>‹</button>
      ) : (
        !offline && !outbox.length && <span className="wt-venue">{venue}</span>
      )}
      <h1 className="wt-title">{table ? t("Table {label}", { label: table.label }) : t("Tables")}</h1>
      {(offline || data?.offline) && <span className="wt-off" role="status">{data?.offline && !offline ? t("Hub only") : t("Offline")}</span>}
      {outbox.length > 0 && <span className="wt-kept" title={outbox.map((q) => q.label).join("\n")}>{t("{n} kept", { n: outbox.length })}</span>}
      {!table && <LangToggle className="wt-tool" staff />}
      {!table && <button type="button" className="wt-tool" onClick={async () => { await lockTables(); setLocked(true); setData(null); }}>{t("Lock")}</button>}
    </header>
  );

  const messages = (
    <div aria-live="polite">
      {error && <p className="wt-msg wt-err" role="alert" onClick={() => setError(null)}>{error}</p>}
      {notice && <p className="wt-msg wt-ok">{notice}</p>}
    </div>
  );

  if (!data) {
    return <main className="wt" dir={t.dir} lang={t.lang}>{bar}<p className="wt-empty">{offline ? t("No connection. Try again.") : t("Loading…")}</p></main>;
  }

  if (!table) {
    // Nothing waiting on "Needs me": show every table straight away, so the waiter never lands on an empty screen.
    const quiet = area === "mine" && urgent.length === 0;
    const list: WaiterTile[] = area === "mine" && !quiet ? urgent : (areas.find((a) => a.key === area)?.tables ?? data.tables).map((tb) => tiles.find((x) => x.id === tb.id)!).filter(Boolean);
    return (
      <main className="wt" dir={t.dir} lang={t.lang}>
        {bar}
        {messages}
        <nav className="wt-areas" aria-label={t("Areas")}>
          <button type="button" className={`wt-area${area === "mine" ? " on" : ""}`} aria-pressed={area === "mine"} onClick={() => setArea("mine")}>
            {t("Needs me")}{urgent.length > 0 && <b className="wt-dot">{urgent.length}</b>}
          </button>
          {areas.map((a) => (
            <button key={a.key} type="button" className={`wt-area${area === a.key ? " on" : ""}`} aria-pressed={area === a.key} onClick={() => setArea(a.key)}>{t(a.label)}</button>
          ))}
        </nav>
        {quiet && <p className="wt-hint">{t("Nothing waiting. All tables:")}</p>}
        {list.length === 0 ? (
          <p className="wt-empty">{t("No tables here.")}</p>
        ) : (
          <ul className="wt-tables">
            {list.map((x) => (
              <li key={x.id}>
                <button type="button" className={`wt-table s-${x.state}`} onClick={() => { setTableId(x.id); setCat(""); setShowBill(false); }}>
                  <span className="wt-tlabel">{x.label}</span>
                  <span className="wt-tstate">
                    {x.state === "call" ? t("Calling") : x.state === "ready" ? t("Food ready") : x.state === "busy" ? t("In kitchen") : x.state === "open" ? filsMoney(x.totalFils ?? 0) : t("Free")}
                  </span>
                  {x.name && <span className="wt-tname">{x.name}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>
    );
  }

  const ready = data.orders.filter((o) => o.table === table.label && o.status === "ready");
  const calls = data.calls.filter((c) => c.table === table.label);
  const section = menu.find((c) => c.id === shownCat);

  return (
    <main className="wt wt-ordering" dir={t.dir} lang={t.lang}>
      {bar}
      {messages}
      <div className="wt-tabline">
        <span>{tab ? t("Bill {total}", { total: filsMoney(tab.totalFils) }) : t("No bill yet")}</span>
        {tile && tile.cooking > 0 && <span className="wt-pill">{t("{n} in kitchen", { n: tile.cooking })}</span>}
        {tab && <button type="button" className="wt-tool" onClick={() => setShowBill((s) => !s)} aria-expanded={showBill}>{showBill ? t("Menu") : t("Bill")}</button>}
      </div>

      {(ready.length > 0 || calls.length > 0) && (
        <section className="wt-todo" aria-label={t("To do")}>
          {calls.map((c) => (
            <div key={c.id} className="wt-todoline call">
              <span>{c.kind === "bill" ? t("Wants the bill") : c.kind === "waiter" ? t("Called a waiter") : t(c.kind)}</span>
              <button type="button" onClick={() => void post("request", { requestId: c.id }, "")}>{t("Done")}</button>
            </div>
          ))}
          {ready.map((o) => (
            <div key={o.id} className="wt-todoline ready">
              <span>{t("Ready")}: {o.lines.map((l) => `${l.qty}× ${nm(l)}`).join(", ")}</span>
              <button type="button" onClick={() => void post("order", { orderId: o.id, action: "serve" }, t("Table {label}: served", { label: table.label }))}>{t("Served")}</button>
            </div>
          ))}
        </section>
      )}

      {showBill && tab ? (
        <section className="wt-bill" aria-label={t("Bill")}>
          <ul>
            {(tab.lines ?? []).map((l, i) => (
              <li key={i}><span>{l.qty}× {nm(l)}</span><span>{filsMoney(l.priceFils * l.qty)}</span></li>
            ))}
          </ul>
          {tab.bill && tab.bill.voidFils + tab.bill.discountFils > 0 && <p className="wt-billrow"><span>{t("Voids and discounts")}</span><span>−{filsMoney(tab.bill.voidFils + tab.bill.discountFils)}</span></p>}
          <p className="wt-billrow total"><span>{t("Total")}</span><span>{filsMoney(tab.totalFils)}</span></p>
          {tab.paidFils > 0 && <p className="wt-billrow"><span>{t("Still to pay")}</span><span>{filsMoney(tab.balanceFils)}</span></p>}
          <button type="button" className="wt-print" disabled={busy} onClick={() => void printBill(tab.id)}>{t("Print bill")}</button>
          <p className="wt-hint">{t("Payment is taken at the till.")}</p>
        </section>
      ) : (
        <>
          <nav className="wt-cats" aria-label={t("Menu sections")}>
            {menu.map((c) => (
              <button key={c.id} type="button" className={`wt-cat${c.id === shownCat ? " on" : ""}`} aria-pressed={c.id === shownCat} onClick={() => setCat(c.id)}>{nm(c)}</button>
            ))}
          </nav>
          <ul className="wt-dishes">
            {(section?.items ?? []).map((i) => (
              <li key={i.id}>
                <button type="button" className="wt-dish" disabled={!i.available} onClick={() => tapDish(i)}>
                  <span className="wt-dname">{nm(i)}</span>
                  <span className="wt-dprice">{i.available ? filsMoney(i.priceFils) : t("Sold out")}{i.available && i.choices?.length ? <em className="wt-hasopts">{t("Options")}</em> : null}</span>
                  {onTicket(i.id) > 0 && <b className="wt-count">{onTicket(i.id)}</b>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {showTicket && count > 0 && (
        <section className="wt-ticket" aria-label={t("Not sent yet")}>
          <ul>
            {ticket.map((l) => {
              const d = dishes.get(l.id);
              const opts = chosenOptions(d?.choices, l.opts).map((c) => (t.lang === "ar" && c.ar) || c.en).join(" · ");
              return (
                <li key={l.key}>
                  <span className="wt-lname">{d ? nm(d) : "?"}{opts && <small>{opts}</small>}{l.note && <small>“{l.note}”</small>}</span>
                  <span className="wt-step">
                    <button type="button" aria-label={t("One less")} onClick={() => setTicket((x) => bumpLine(x, l.key, -1, MAX))}>−</button>
                    <b>{l.qty}</b>
                    <button type="button" aria-label={t("One more")} onClick={() => setTicket((x) => bumpLine(x, l.key, 1, MAX))}>+</button>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {suggest.length > 0 && !showTicket && (
        <div className="wt-upsell" aria-label={t("Often ordered with this")}>
          {suggest.map((i) => <button key={i.id} type="button" onClick={() => tapDish(i)}>+ {nm(i)}</button>)}
        </div>
      )}
      <footer className="wt-send">
        <button type="button" className="wt-sum" disabled={!count} onClick={() => setShowTicket((s) => !s)} aria-expanded={showTicket}>
          {count ? t("{n} items · {total}", { n: count, total: filsMoney(total) }) : t("Tap dishes to add")}
        </button>
        <button type="button" className="wt-go" disabled={!count || busy} onClick={() => void sendRound()}>{busy ? t("Sending…") : t("Send")}</button>
      </footer>

      {choosing && (
        <div className="wt-scrim" onClick={(e) => { if (e.target === e.currentTarget) setChoosing(null); }}>
          <form className="wt-sheet" role="dialog" aria-modal="true" aria-label={nm(choosing.item)}
            onSubmit={(e) => {
              e.preventDefault();
              if (unanswered(choosing.item.choices, choosing.opts).length) return;
              const n = choosing.qty ?? 1, note = (choosing.note ?? "").trim();
              setTicket((x) => {
                const next = addLine(x, choosing.item.id, choosing.opts, n, MAX);
                const key = lineKey(choosing.item.id, choosing.opts);
                return note ? next.map((l) => (l.key === key ? { ...l, note } : l)) : next;
              });
              setChoosing(null);
            }}>
            <h2>{nm(choosing.item)}</h2>
            <p className="wt-sheetprice">{filsMoney(choiceUnit(choosing.item, choosing.opts))}</p>
            {groupsOf(choosing.item.choices).map((g) => (
              <fieldset key={g}>
                <legend>{t("Pick one")}</legend>
                {(choosing.item.choices ?? []).map((c, k) => !c.extra && choiceGroup(c) === g && (
                  <button key={k} type="button" className={`wt-opt${choosing.opts.includes(k) ? " on" : ""}`} aria-pressed={choosing.opts.includes(k)} onClick={() => setChoosing({ ...choosing, opts: toggleOpt(choosing.item.choices, choosing.opts, k) })}>
                    {(t.lang === "ar" && c.ar) || c.en}{c.fils ? ` +${filsMoney(c.fils)}` : ""}
                  </button>
                ))}
              </fieldset>
            ))}
            {(choosing.item.choices ?? []).some((c) => c.extra) && (
              <fieldset>
                <legend>{t("Extras (any)")}</legend>
                {(choosing.item.choices ?? []).map((c, k) => c.extra && (
                  <button key={k} type="button" className={`wt-opt${choosing.opts.includes(k) ? " on" : ""}`} aria-pressed={choosing.opts.includes(k)} onClick={() => setChoosing({ ...choosing, opts: toggleOpt(choosing.item.choices, choosing.opts, k) })}>
                    {(t.lang === "ar" && c.ar) || c.en}{c.fils ? ` +${filsMoney(c.fils)}` : ""}
                  </button>
                ))}
              </fieldset>
            )}
            <input className="wt-note" type="text" dir="auto" maxLength={120} placeholder={t("Note for the kitchen")} aria-label={t("Note for the kitchen")} value={choosing.note ?? ""} onChange={(e) => setChoosing({ ...choosing, note: e.target.value })} />
            <div className="wt-sheetgo">
              <button type="button" onClick={() => setChoosing(null)}>{t("Close")}</button>
              <span className="wt-step wt-sheetqty">
                <button type="button" aria-label={t("One less")} disabled={(choosing.qty ?? 1) <= 1} onClick={() => setChoosing({ ...choosing, qty: Math.max(1, (choosing.qty ?? 1) - 1) })}>−</button>
                <b>{choosing.qty ?? 1}</b>
                <button type="button" aria-label={t("One more")} disabled={(choosing.qty ?? 1) >= MAX} onClick={() => setChoosing({ ...choosing, qty: Math.min(MAX, (choosing.qty ?? 1) + 1) })}>+</button>
              </span>
              <button type="submit" className="wt-go" disabled={unanswered(choosing.item.choices, choosing.opts).length > 0}>{t("Add")} · {filsMoney(choiceUnit(choosing.item, choosing.opts) * (choosing.qty ?? 1))}</button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
