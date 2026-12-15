"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { filsMoney } from "@/lib/format";
import { useT } from "@/lib/uiLang";
import type { BoardData } from "./tillState";

const MAX = 20;
type Named = { name: string; nameAr?: string | null };

/**
 * Taking an order at the till (Saad, 2026-12-03): pick the table, tap dishes onto the ticket, send. The round goes to
 * the table's tab like a guest's own, marked as taken by staff, through the board's existing POST /api/staff/board/add.
 * Wide screens: menu and ticket side by side. Phones: the ticket follows the menu and a bar at the bottom sends it.
 */
export default function OrderSheet({ data, tableId: startTable, error, send, onClose }: {
  data: BoardData;
  tableId: string | null;
  error: string | null;
  send: (tableId: string, items: { id: string; qty: number; note?: string }[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useT();
  const nm = (x: Named) => (t.lang === "ar" && x.nameAr) || x.name;
  const [tableId, setTableId] = useState<string | null>(startTable);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [cat, setCat] = useState("");
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);

  useEffect(() => { head.current?.focus({ preventScroll: true }); }, [tableId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const menu = useMemo(() => data.menu ?? [], [data.menu]);
  const allItems = useMemo(() => menu.flatMap((c) => c.items), [menu]);
  const table = data.tables.find((x) => x.id === tableId) ?? null;
  const tab = table ? data.tabs.find((x) => x.table === table.label) : undefined;
  const q = find.trim().toLowerCase();
  const shown = menu
    .filter((c) => q || !cat || c.id === cat)
    .map((c) => ({ ...c, items: c.items.filter((i) => !q || i.name.toLowerCase().includes(q) || (i.nameAr ?? "").includes(find.trim())) }))
    .filter((c) => c.items.length > 0);
  const lines = allItems.filter((i) => (cart[i.id] ?? 0) > 0);
  const count = lines.reduce((n, i) => n + cart[i.id], 0);
  const total = lines.reduce((sum, i) => sum + i.priceFils * cart[i.id], 0);
  const bump = (id: string, by: number) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(MAX, (c[id] ?? 0) + by)) }));

  async function submit() {
    if (!tableId || !count || busy) return;
    setBusy(true);
    const items = lines.map((i) => ({ id: i.id, qty: cart[i.id], ...(notes[i.id]?.trim() ? { note: notes[i.id].trim() } : {}) }));
    const ok = await send(tableId, items);
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <div className="tl-scrim tl-orderscrim">
      <section className="tl-order" role="dialog" aria-modal="true" aria-labelledby="tl-order-h">
        <header className="tl-sheethead">
          <h2 id="tl-order-h" ref={head} tabIndex={-1}>{table ? t("Order for table {label}", { label: table.label }) : t("Take order")}</h2>
          <div className="tl-tools">
            {table && <button type="button" className="tl-btn tl-link" onClick={() => setTableId(null)}>{t("Change table")}</button>}
            <button type="button" className="tl-btn" onClick={onClose}>{t("Close")}</button>
          </div>
        </header>

        {!table ? (
          <div className="tl-orderpick">
            <p className="tl-sub">{t("Which table is it for?")}</p>
            <div className="tl-tiles">
              {data.tables.map((x) => {
                const open = data.tabs.find((tb) => tb.table === x.label);
                return (
                  <button key={x.id} type="button" className={`tl-tile ${open ? "open" : "free"}`} onClick={() => setTableId(x.id)}>
                    <span className="tl-tname">{x.label}</span>
                    <span className="tl-tstate">{open ? t("Bill open") : t("Free")}</span>
                    <span className="tl-ttotal">{open ? filsMoney(open.totalFils) : " "}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="tl-orderbody">
            <div className="tl-ordermenu">
              <label className="tl-whyfield tl-find">
                <span className="tl-sr">{t("Search the menu")}</span>
                <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("Search the menu")} autoComplete="off" dir="auto" />
              </label>
              {!q && menu.length > 1 && (
                <div className="tl-cats" role="group" aria-label={t("Menu section")}>
                  <button type="button" className={`tl-chip${cat === "" ? " on" : ""}`} aria-pressed={cat === ""} onClick={() => setCat("")}>{t("All")}</button>
                  {menu.map((c) => <button key={c.id} type="button" className={`tl-chip${cat === c.id ? " on" : ""}`} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{nm(c)}</button>)}
                </div>
              )}
              {shown.length === 0 && <p className="tl-none">{t("Nothing on the menu matches.")}</p>}
              {shown.map((c) => (
                <div key={c.id} className="tl-osec">
                  <h3 className="tl-gh">{nm(c)}</h3>
                  <div className="tl-dishes">
                    {c.items.map((i) => {
                      const n = cart[i.id] ?? 0;
                      return (
                        <button key={i.id} type="button" className={`tl-dish${n ? " has" : ""}`} disabled={!i.available || n >= MAX}
                          aria-label={i.available ? t("Add one {name}", { name: nm(i) }) : `${nm(i)}, ${t("Sold out")}`} onClick={() => bump(i.id, 1)}>
                          <span className="tl-dname">{nm(i)}</span>
                          <small>{i.available ? filsMoney(i.priceFils) : t("Sold out")}</small>
                          {n > 0 && <b aria-hidden="true">{n}</b>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <aside className="tl-ticket" aria-label={t("New round")}>
              {tab && (tab.lines ?? []).length > 0 && (
                <details className="tl-ontab">
                  <summary><span>{t("Already on the bill")}</span><b>{filsMoney(tab.totalFils)}</b></summary>
                  <ul className="tl-billlines">
                    {tab.lines!.map((l) => <li key={`${l.name}|${l.priceFils}`}><span>{l.qty}× {nm(l)}</span><span>{filsMoney(l.priceFils * l.qty)}</span></li>)}
                  </ul>
                </details>
              )}
              <p className="tl-row tl-ticketcap"><span>{t("New round")}</span>{count > 0 && <button type="button" className="tl-quiet" onClick={() => { setCart({}); setNotes({}); }}>{t("Clear")}</button>}</p>
              {lines.length === 0 ? <p className="tl-none">{t("Tap a dish to add it.")}</p> : (
                <ul className="tl-tlines">
                  {lines.map((i) => {
                    const n = cart[i.id];
                    return (
                      <li key={i.id}>
                        <div className="tl-tline">
                          <span className="tl-dname">{nm(i)}</span>
                          <span className="tl-step">
                            <button type="button" aria-label={t("One less {name}", { name: nm(i) })} onClick={() => bump(i.id, -1)}>−</button>
                            <b aria-live="polite">{n}</b>
                            <button type="button" aria-label={t("One more {name}", { name: nm(i) })} disabled={n >= MAX} onClick={() => bump(i.id, 1)}>+</button>
                          </span>
                          <span className="tl-amt">{filsMoney(i.priceFils * n)}</span>
                        </div>
                        {noteFor === i.id || notes[i.id] ? (
                          <input className="tl-tnote" autoFocus={noteFor === i.id} maxLength={120} dir="auto" placeholder={t("Note for the kitchen")} aria-label={t("Note for the kitchen")} value={notes[i.id] ?? ""} onChange={(e) => setNotes((x) => ({ ...x, [i.id]: e.target.value }))} />
                        ) : (
                          <button type="button" className="tl-quiet" onClick={() => setNoteFor(i.id)}>{t("Add a note")}</button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <div role="alert">{error && <p className="tl-msg bad">{error}</p>}</div>
              <div className="tl-sendbar">
                <div className="tl-sendsum"><small>{t("{n} items", { n: count })}</small><b>{filsMoney(total)}</b></div>
                <button type="button" className="tl-btn tl-scanbtn tl-send" disabled={!count || busy} onClick={() => void submit()}>
                  {busy ? t("Sending…") : t("Send to table {label}", { label: table.label })}
                </button>
              </div>
            </aside>
          </div>
        )}
      </section>
    </div>
  );
}
