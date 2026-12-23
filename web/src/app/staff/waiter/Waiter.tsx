"use client";

import { menuThumb } from "@/lib/menuPhoto";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PracticeBar from "../PracticeBar";
import { suggestFor } from "@/lib/till/upsell";
import { useUpsell } from "../till/useUpsell";
import { filsMoney } from "@/lib/format";
import { LangToggle, UiLangProvider, useT, type UiLang } from "@/lib/uiLang";
import { chosenOptions, optionWords } from "@/lib/table/rules";
import { addLine, bumpLine, fromFils, lineKey, ticketItems, ticketTotal, type TicketLine } from "@/lib/table/ticket";
import ExtrasSheet from "../ExtrasSheet";
import { canQueue, enqueue, flush, newRef, readOutbox, type Queued } from "../till/outbox";
import type { BoardData, BoardMenuItem } from "../till/tillState";
import { boardHeaders, keepScreen, keptBoard, loadBoard, sendKept, wholeBoard } from "../boardWire";
import { restoreKept, sendRef, unprinted } from "@/lib/table/localPrint";
import TablesLock, { lockTables } from "../TablesLock";
import { needsMe, waiterAreas, waiterTile, type WaiterTile } from "./waiterState";
import { printBill as printOnDevice } from "../printBill";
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
  /** POS idea 2.2: search the menu on the handheld; idea 7: the dish's "add a drink?" prompt. */
  const [find, setFind] = useState("");
  const [prompt, setPrompt] = useState<BoardMenuItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [outbox, setOutbox] = useState<Queued[]>([]);
  const flushing = useRef(false);
  const store = () => (typeof window === "undefined" ? null : window.localStorage);

  // Dishes not sent yet: a lock or a sign-out waits until they are sent or dropped.
  const taken = useRef(false);
  useEffect(() => { taken.current = ticket.length > 0; }, [ticket]);
  /** Tickets the Orbyn app could not print yet. */
  const [noPaper, setNoPaper] = useState(0);

  // A round goes onto this device first and to the server behind the screen, like the till and the Staff Device: a
  // handheld that dies while it is being sent does not lose the order.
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
    if (r.refused.length) setError(t("Not sent: {what}. Something in it is sold out or the table is gone.", { what: r.refused.map((q) => q.label).join(", ") }));
    if (r.left) { setOffline(true); setNotice(t("No internet: kept on this device, it goes to the kitchen when the connection is back.")); return; }
    if (r.sent) setNotice(t("Sent to the kitchen."));
    const board = (fresh as BoardData | null) ?? (r.sent || r.refused.length ? (await loadBoard<BoardData>())?.board ?? null : null);
    if (board) setData(board);
  }, [venue, t]);

  const load = useCallback(async () => {
    setNoPaper(unprinted());
    if (lockedRef.current) return;
    const res = await loadBoard<BoardData>();
    if ((res?.status === 401 || res?.status === 423) && taken.current) return;
    if (res?.status === 401) { window.location.assign("/staff"); return; }
    if (res?.status === 423) { setLocked(true); setData(null); return; }
    const d = res?.board;
    if (!d) {
      setOffline(true);
      if (!res) setData((x) => x ?? keptBoard<BoardData>());
      return;
    }
    setOffline(false);
    setData(d);
    await pushOutbox();
  }, [setLocked, pushOutbox]);

  useEffect(() => {
    const first = setTimeout(() => { const st = store(); if (st) setOutbox(restoreKept(st, venue)); void load(); }, 0);
    const every = setInterval(() => { if (!document.hidden) void load(); }, POLL_MS);
    const back = () => void load();
    window.addEventListener("online", back);
    keepScreen();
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

  async function printBill(tabId: string) {
    setBusy(true);
    try { await printOnDevice(tabId); } finally { setBusy(false); }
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
  const q = find.trim().toLowerCase();
  const found = q ? menu.flatMap((c) => c.items).filter((i) => i.name.toLowerCase().includes(q) || (i.nameAr ?? "").includes(find.trim())) : null;

  async function post(path: string, body: Record<string, unknown>, label: string): Promise<"sent" | "kept" | false> {
    setError(null);
    const res = await fetch(`/api/staff/board/${path}`, { method: "POST", headers: { "content-type": "application/json", ...boardHeaders() }, body: JSON.stringify(body) }).catch(() => null);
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
    const d = wholeBoard(await res.json().catch(() => ({})));
    if ((res.status === 401 || res.status === 423) && taken.current) { setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); return false; }
    if (res.status === 401) { window.location.assign("/staff"); return false; }
    if (res.status === 423) { setLocked(true); setData(null); return false; }
    if (!res.ok) { setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); return false; }
    if (d && Array.isArray(d.tables)) setData(d);
    return "sent";
  }

  function sendRound() {
    const st = store();
    if (!st || !tableId || !count || !table) return;
    setError(null);
    setOutbox(enqueue(st, venue, sendRef({ body: { tableId, items: ticketItems(ticket) }, label: t("Table {label}: {n} items", { label: table.label, n: count }), table: table.label, menu, venue, offline })));
    setNotice(t("Sending to the kitchen…"));
    void pushOutbox();
    setTicket([]);
    setShowTicket(false);
    setTableId(null);
  }

  const added = (i: BoardMenuItem, opts: number[], n: number, note = "") => {
    setTicket((x) => {
      const next = addLine(x, i.id, opts, n, MAX);
      const key = lineKey(i.id, opts);
      return note ? next.map((l) => (l.key === key ? { ...l, note } : l)) : next;
    });
    setPrompt(i.prompt?.ids.some((id) => dishes.get(id)?.available) ? i : null);
  };
  const tapDish = (i: BoardMenuItem) => {
    if (!i.available) return;
    if (i.choices?.length || i.note || i.noteAr) setChoosing({ item: i, opts: [] });
    else added(i, [], 1);
  };
  const leaveTable = () => {
    if (count && !window.confirm(t("Leave this table? The {n} items not sent yet will be dropped.", { n: count }))) return;
    setTicket([]); setShowTicket(false); setShowBill(false); setTableId(null);
  };

  if (locked) return <TablesLock venue={venue} onOpen={(off) => { setLocked(false); if (off) { setOffline(true); setData(keptBoard<BoardData>()); } void load(); }} />;

  const bar = (
    <header className="wt-bar">
      {table ? (
        <button type="button" className="wt-back" onClick={leaveTable} aria-label={t("Back to tables")}>‹</button>
      ) : (
        !offline && <span className="wt-venue">{venue}</span>
      )}
      <h1 className="wt-title">{table ? t("Table {label}", { label: table.label }) : t("Tables")}</h1>
      {(offline || data?.offline) && <span className="wt-off" role="status">{data?.offline && !offline ? t("Hub only") : t("Offline")}</span>}
      {outbox.length > 0 && offline && <span className="wt-kept" title={outbox.map((q) => q.label).join("\n")}>{t("{n} kept", { n: outbox.length })}</span>}
      {!table && <LangToggle className="wt-tool" staff />}
      {!table && <button type="button" className="wt-tool" onClick={() => { setLocked(true); setData(null); void lockTables(); }}>{t("Lock")}</button>}
    </header>
  );

  const messages = (
    <div aria-live="polite">
      {noPaper > 0 && <p className="wt-msg wt-err" role="alert">{t("{n} tickets have not printed. Tell the kitchen.", { n: noPaper })}</p>}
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
          <label className="wt-find">
            <span className="wt-sr">{t("Search the menu")}</span>
            <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("Search the menu")} autoComplete="off" dir="auto" />
          </label>
          {!found && <nav className="wt-cats" aria-label={t("Menu sections")}>
            {menu.map((c) => (
              <button key={c.id} type="button" className={`wt-cat${c.id === shownCat ? " on" : ""}`} aria-pressed={c.id === shownCat} onClick={() => setCat(c.id)}>{nm(c)}</button>
            ))}
          </nav>}
          {found && found.length === 0 && <p className="wt-empty">{t("Nothing on the menu matches.")}</p>}
          <ul className="wt-dishes">
            {(found ?? section?.items ?? []).map((i) => (
              <li key={i.id}>
                <button type="button" className="wt-dish" disabled={!i.available} onClick={() => tapDish(i)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- the venue's own dish photo, small version */}
                  {i.imageUrl && <img className="wt-dphoto" src={menuThumb(i.imageUrl) ?? i.imageUrl} alt="" decoding="async" />}
                  <span className="wt-dname">{nm(i)}</span>
                  <span className="wt-dprice">{i.available ? filsMoney(fromFils(i)) : t("Sold out")}{i.available && i.choices?.length ? <em className="wt-hasopts">{t("Options")}</em> : null}</span>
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
              const opts = optionWords(chosenOptions(d?.choices, l.opts), t.lang === "ar").join(" · ");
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

      {prompt?.prompt && !showTicket && (
        <div className="wt-upsell wt-combo" aria-label={(t.lang === "ar" && prompt.prompt.ar) || prompt.prompt.en}>
          <small>{(t.lang === "ar" && prompt.prompt.ar) || prompt.prompt.en}</small>
          {prompt.prompt.ids.map((id) => dishes.get(id)).filter((d): d is BoardMenuItem => Boolean(d?.available)).map((d) => <button key={d.id} type="button" onClick={() => { setPrompt(null); tapDish(d); }}>+ {nm(d)}</button>)}
          <button type="button" onClick={() => setPrompt(null)}>{t("No, thanks")}</button>
        </div>
      )}
      {suggest.length > 0 && !showTicket && !prompt && (
        <div className="wt-upsell" aria-label={t("Often ordered with this")}>
          {suggest.map((i) => <button key={i.id} type="button" onClick={() => tapDish(i)}>+ {nm(i)}</button>)}
        </div>
      )}
      <footer className="wt-send">
        <button type="button" className="wt-sum" disabled={!count} onClick={() => setShowTicket((s) => !s)} aria-expanded={showTicket}>
          {count ? t("{n} items · {total}", { n: count, total: filsMoney(total) }) : t("Tap dishes to add")}
        </button>
        <button type="button" className="wt-go" disabled={!count || busy} onClick={sendRound}>{t("Send")}</button>
      </footer>

      {choosing && (
        <ExtrasSheet dish={choosing.item} max={MAX} withNote onClose={() => setChoosing(null)}
          onAdd={(opts, n, note) => { added(choosing.item, opts, n, note); setChoosing(null); }} />
      )}
    </main>
  );
}
