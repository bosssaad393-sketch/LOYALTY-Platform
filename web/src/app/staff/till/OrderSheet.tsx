"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { suggestFor } from "@/lib/till/upsell";
import { filsMoney } from "@/lib/format";
import { useT } from "@/lib/uiLang";
import type { BoardData, BoardMenuItem } from "./tillState";
import { chosenOptions, choiceGroup } from "@/lib/table/rules";
import { addLine, bumpLine, groupsOf, ticketItems, ticketTotal, toggleOpt, unanswered, unitFils, type TicketLine } from "@/lib/table/ticket";
import { CHANNEL, CHANNELS, isApp, placeName, type AwayChannel } from "../away";

const MAX = 20;
type Named = { name: string; nameAr?: string | null };
/** A new pick-up or delivery-app order (0046), as staff type it before the dishes. */
export type AwayDraft = { channel: AwayChannel; ref: string; name: string; phone: string; note: string };

/**
 * Taking an order at the till (Saad, 2026-12-03): pick the table, tap dishes onto the ticket, send. The round goes to
 * the table's tab like a guest's own, marked as taken by staff, through the board's existing POST /api/staff/board/add.
 * Wide screens: menu and ticket side by side. Phones: the ticket follows the menu and a bar at the bottom sends it.
 * Pick-up, Talabat and Keeta (0046): instead of a table, staff choose where the order came from and type its details;
 * the order gets its own number and is sent through POST /api/staff/board/away.
 */
export default function OrderSheet({ data, tableId: startTable, error, send, sendAway, onClose, pairs = {} }: {
  /** Dishes guests often order together (useUpsell): suggested under the ticket. */
  pairs?: Record<string, string[]>;
  data: BoardData;
  tableId: string | null;
  error: string | null;
  send: (tableId: string, items: { id: string; qty: number; note?: string; opts?: number[] }[]) => Promise<boolean>;
  sendAway?: (details: AwayDraft, items: { id: string; qty: number; note?: string; opts?: number[] }[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useT();
  const nm = (x: Named) => (t.lang === "ar" && x.nameAr) || x.name;
  const [tableId, setTableId] = useState<string | null>(startTable);
  const [ticket, setTicket] = useState<TicketLine[]>([]);
  /** A dish with options or combo picks, open for staff to choose before it goes on the ticket. */
  const [choosing, setChoosing] = useState<{ item: BoardMenuItem; opts: number[]; qty: number } | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [cat, setCat] = useState("");
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  /** A new pick-up or delivery order: its details, then `ready` once staff go on to the dishes. */
  const [draft, setDraft] = useState<AwayDraft | null>(null);
  const [ready, setReady] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);

  useEffect(() => { head.current?.focus({ preventScroll: true }); }, [tableId, draft?.channel, ready]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const menu = useMemo(() => data.menu ?? [], [data.menu]);
  const allItems = useMemo(() => menu.flatMap((c) => c.items), [menu]);
  const table = [...data.tables, ...(data.away ?? [])].find((x) => x.id === tableId) ?? null;
  const going = Boolean(draft && ready && !table);
  const draftOk = Boolean(draft && (draft.channel === "pickup" || draft.ref.trim()));
  const tab = table ? data.tabs.find((x) => x.table === table.label) : undefined;
  const q = find.trim().toLowerCase();
  const shown = menu
    .filter((c) => q || !cat || c.id === cat)
    .map((c) => ({ ...c, items: c.items.filter((i) => !q || i.name.toLowerCase().includes(q) || (i.nameAr ?? "").includes(find.trim())) }))
    .filter((c) => c.items.length > 0);
  const dishes = useMemo(() => new Map(allItems.map((i) => [i.id, i])), [allItems]);
  const suggest = useMemo(() => {
    const available = new Set(allItems.filter((i) => i.available).map((i) => i.id));
    return suggestFor(ticket.map((l) => l.id), pairs, available).map((id) => dishes.get(id)!).filter(Boolean);
  }, [ticket, pairs, allItems, dishes]);
  const count = ticket.reduce((n, l) => n + l.qty, 0);
  const total = ticketTotal(ticket, dishes);
  const onTicket = (id: string) => ticket.filter((l) => l.id === id).reduce((n, l) => n + l.qty, 0);
  /** A plain dish goes straight on; one with options opens its picker first. */
  const tapDish = (i: BoardMenuItem) => (i.choices?.length ? setChoosing({ item: i, opts: [], qty: 1 }) : setTicket((x) => addLine(x, i.id, [], 1, MAX)));
  const optText = (i: BoardMenuItem | undefined, opts: number[]) => chosenOptions(i?.choices, opts).map((c) => (t.lang === "ar" && c.ar) || c.en).join(" · ");

  async function submit() {
    if ((!tableId && !going) || !count || busy) return;
    setBusy(true);
    const items = ticketItems(ticket);
    const ok = tableId ? await send(tableId, items) : sendAway && draft ? await sendAway(draft, items) : false;
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <div className="tl-scrim tl-orderscrim">
      <section className="tl-order" role="dialog" aria-modal="true" aria-labelledby="tl-order-h">
        <header className="tl-sheethead">
          <h2 id="tl-order-h" ref={head} tabIndex={-1}>{table ? (data.away ?? []).some((a) => a.id === table.id) ? t("Add to {name}", { name: placeName(t, table.label, data.away) }) : t("Order for table {label}", { label: table.label }) : draft ? t("New {channel} order", { channel: t(CHANNEL[draft.channel]) }) : t("Take order")}</h2>
          <div className="tl-tools">
            {(table || draft) && <button type="button" className="tl-btn tl-link" onClick={() => { setTableId(null); setDraft(null); setReady(false); }}>{draft && !table ? t("Back") : t("Change table")}</button>}
            <button type="button" className="tl-btn" onClick={onClose}>{t("Close")}</button>
          </div>
        </header>

        {!table && draft && !ready ? (
          <form className="tl-orderpick tl-awayform" onSubmit={(e) => { e.preventDefault(); if (draftOk) setReady(true); }}>
            <p className="tl-sub">{isApp(draft.channel) ? t("Type the order number from the {app} device.", { app: t(CHANNEL[draft.channel]) }) : t("The guest's name helps when they come to collect. Everything here is optional.")}</p>
            {isApp(draft.channel) && (
              <label className="tl-whyfield">
                <span>{t("Order number")}</span>
                <input value={draft.ref} required maxLength={30} autoFocus autoComplete="off" dir="ltr" inputMode="text" onChange={(e) => setDraft({ ...draft, ref: e.target.value })} />
              </label>
            )}
            <label className="tl-whyfield">
              <span>{t("Guest's name")}</span>
              <input value={draft.name} maxLength={60} autoFocus={!isApp(draft.channel)} autoComplete="off" dir="auto" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            {!isApp(draft.channel) && (
              <label className="tl-whyfield">
                <span>{t("Phone")}</span>
                <input value={draft.phone} maxLength={24} type="tel" autoComplete="off" dir="ltr" onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
              </label>
            )}
            <label className="tl-whyfield">
              <span>{t("Note")}</span>
              <input value={draft.note} maxLength={200} autoComplete="off" dir="auto" onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
            </label>
            <div className="tl-whyacts"><button type="submit" className="tl-btn tl-do" disabled={!draftOk}>{t("Next: the dishes")}</button></div>
          </form>
        ) : !table && !going ? (
          <div className="tl-orderpick">
            {sendAway && (
              <>
                <p className="tl-sub">{t("Pick-up or a delivery app?")}</p>
                <div className="tl-tiles tl-awaypick">
                  {CHANNELS.map((c) => (
                    <button key={c} type="button" className="tl-tile free" onClick={() => { setDraft({ channel: c, ref: "", name: "", phone: "", note: "" }); setReady(false); }}>
                      <span className="tl-tname">{t(CHANNEL[c])}</span>
                      <span className="tl-tstate">{t("New order")}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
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
                      const n = onTicket(i.id);
                      return (
                        <button key={i.id} type="button" className={`tl-dish${n ? " has" : ""}`} disabled={!i.available || n >= MAX}
                          aria-label={i.available ? t("Add one {name}", { name: nm(i) }) : `${nm(i)}, ${t("Sold out")}`} onClick={() => tapDish(i)}>
                          <span className="tl-dname">{nm(i)}</span>
                          <small>{i.available ? filsMoney(i.priceFils) : t("Sold out")}{i.available && i.choices?.length ? ` · ${t("options")}` : ""}</small>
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
              <p className="tl-row tl-ticketcap"><span>{t("New round")}</span>{count > 0 && <button type="button" className="tl-quiet" onClick={() => setTicket([])}>{t("Clear")}</button>}</p>
              {ticket.length === 0 ? <p className="tl-none">{t("Tap a dish to add it.")}</p> : (
                <ul className="tl-tlines">
                  {ticket.map((l) => {
                    const i = dishes.get(l.id);
                    if (!i) return null;
                    const opts = optText(i, l.opts);
                    return (
                      <li key={l.key}>
                        <div className="tl-tline">
                          <span className="tl-dname">{nm(i)}{opts && <small className="tl-topts">{opts}</small>}</span>
                          <span className="tl-step">
                            <button type="button" aria-label={t("One less {name}", { name: nm(i) })} onClick={() => setTicket((x) => bumpLine(x, l.key, -1, MAX))}>−</button>
                            <b aria-live="polite">{l.qty}</b>
                            <button type="button" aria-label={t("One more {name}", { name: nm(i) })} disabled={l.qty >= MAX} onClick={() => setTicket((x) => bumpLine(x, l.key, 1, MAX))}>+</button>
                          </span>
                          <span className="tl-amt">{filsMoney(unitFils(i, l.opts) * l.qty)}</span>
                        </div>
                        {noteFor === l.key || l.note ? (
                          <input className="tl-tnote" autoFocus={noteFor === l.key} maxLength={120} dir="auto" placeholder={t("Note for the kitchen")} aria-label={t("Note for the kitchen")} value={l.note} onChange={(e) => setTicket((x) => x.map((y) => (y.key === l.key ? { ...y, note: e.target.value } : y)))} />
                        ) : (
                          <button type="button" className="tl-quiet" onClick={() => setNoteFor(l.key)}>{t("Add a note")}</button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {suggest.length > 0 && (
                <div className="tl-upsell" aria-label={t("Often ordered with this")}>
                  <small>{t("Often ordered with this")}</small>
                  {suggest.map((i) => <button key={i.id} type="button" className="tl-chip" onClick={() => tapDish(i)}>+ {nm(i)}</button>)}
                </div>
              )}
              <div role="alert">{error && <p className="tl-msg bad">{error}</p>}</div>
              <div className="tl-sendbar">
                <div className="tl-sendsum"><small>{t("{n} items", { n: count })}</small><b>{filsMoney(total)}</b></div>
                <button type="button" className="tl-btn tl-scanbtn tl-send" disabled={!count || busy} onClick={() => void submit()}>
                  {busy ? t("Sending…") : table ? ((data.away ?? []).some((a) => a.id === table.id) ? t("Send") : t("Send to table {label}", { label: table.label })) : t("Send")}
                </button>
              </div>
            </aside>
          </div>
        )}
        {choosing && (
          <div className="tl-scrim op-scrim" onClick={(e) => { if (e.target === e.currentTarget) setChoosing(null); }}>
            <form className="tl-scan op" role="dialog" aria-modal="true" aria-labelledby="op-h"
              onSubmit={(e) => { e.preventDefault(); if (unanswered(choosing.item.choices, choosing.opts).length) return; setTicket((x) => addLine(x, choosing.item.id, choosing.opts, choosing.qty, MAX)); setChoosing(null); }}>
              <header className="tl-sheethead">
                <h2 id="op-h">{nm(choosing.item)}</h2>
                <button type="button" className="tl-btn" onClick={() => setChoosing(null)}>{t("Close")}</button>
              </header>
              <div className="tl-scanbody">
                {groupsOf(choosing.item.choices).map((g, n) => {
                  const open = unanswered(choosing.item.choices, choosing.opts).includes(g);
                  return (
                    <fieldset key={g} className={`op-group${open ? " open" : ""}`}>
                      <legend>{groupsOf(choosing.item.choices).length > 1 ? t("Choice {n}: pick one", { n: n + 1 }) : t("Pick one")}</legend>
                      <div className="tl-whychips">
                        {(choosing.item.choices ?? []).map((c, k) => !c.extra && choiceGroup(c) === g && (
                          <button key={k} type="button" className={`tl-chip${choosing.opts.includes(k) ? " on" : ""}`} aria-pressed={choosing.opts.includes(k)} onClick={() => setChoosing({ ...choosing, opts: toggleOpt(choosing.item.choices, choosing.opts, k) })}>
                            {(t.lang === "ar" && c.ar) || c.en}{c.fils ? ` +${filsMoney(c.fils)}` : ""}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  );
                })}
                {(choosing.item.choices ?? []).some((c) => c.extra) && (
                  <fieldset className="op-group">
                    <legend>{t("Extras (any)")}</legend>
                    <div className="tl-whychips">
                      {(choosing.item.choices ?? []).map((c, k) => c.extra && (
                        <button key={k} type="button" className={`tl-chip${choosing.opts.includes(k) ? " on" : ""}`} aria-pressed={choosing.opts.includes(k)} onClick={() => setChoosing({ ...choosing, opts: toggleOpt(choosing.item.choices, choosing.opts, k) })}>
                          {(t.lang === "ar" && c.ar) || c.en}{c.fils ? ` +${filsMoney(c.fils)}` : ""}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}
                <div className="tl-tline op-qty">
                  <span>{t("How many")}</span>
                  <span className="tl-step">
                    <button type="button" aria-label={t("One less")} disabled={choosing.qty <= 1} onClick={() => setChoosing({ ...choosing, qty: choosing.qty - 1 })}>−</button>
                    <b aria-live="polite">{choosing.qty}</b>
                    <button type="button" aria-label={t("One more")} disabled={choosing.qty >= MAX} onClick={() => setChoosing({ ...choosing, qty: choosing.qty + 1 })}>+</button>
                  </span>
                  <span className="tl-amt">{filsMoney(unitFils(choosing.item, choosing.opts) * choosing.qty)}</span>
                </div>
                <button type="submit" className="tl-btn tl-scanbtn op-add" disabled={unanswered(choosing.item.choices, choosing.opts).length > 0}>
                  {unanswered(choosing.item.choices, choosing.opts).length ? t("Pick an answer to each choice") : t("Add to the round")}
                </button>
              </div>
            </form>
          </div>
        )}
      </section>
    </div>
  );
}
