"use client";

import { menuThumb } from "@/lib/menuPhoto";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { suggestFor } from "@/lib/till/upsell";
import { filsMoney } from "@/lib/format";
import { useT } from "@/lib/uiLang";
import { smallPhoto, Thumb } from "./DishPhoto";
import type { BoardData, BoardMenuItem } from "./tillState";
import { chosenOptions, optionWords } from "@/lib/table/rules";
import { addLine, bumpLine, fromFils, ticketItems, ticketTotal, unitFils, type TicketLine } from "@/lib/table/ticket";
import ExtrasSheet from "../ExtrasSheet";
import OrderTools, { HeldRounds, QuickRow, SeatPicker, useQuick, usePhotoTiles } from "./OrderTools";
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
export default function OrderSheet({ data, tableId: startTable, error, send, sendAway, onClose, pairs = {}, lite = false }: {
  /** The Sunmi and phones (/device): small dish pictures, so the menu scrolls without stutter. */
  lite?: boolean;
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
  /** POS ideas 2.6 / 2.3 / 7: a quantity typed before the dish, the seat new dishes go to, the "add a drink?" prompt. */
  const [pad, setPad] = useState("");
  const [seat, setSeat] = useState(0);
  const [prompt, setPrompt] = useState<BoardMenuItem | null>(null);
  const quick = useQuick();
  const [photos, setPhotos] = usePhotoTiles();
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [cat, setCat] = useState("");
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  /** Phones and the Sunmi: the round is a cart behind a bar at the bottom, not a list under the whole menu (Saad, 22 Dec 2026). */
  const [cart, setCart] = useState(false);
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
  // Weak handhelds (Saad, 23 Dec 2026): the whole menu (90 dishes and photos) used to be drawn in one long freeze when a
  // table was picked. Now the first group is on the screen at once and the rest is drawn behind it in slices a tap can
  // interrupt. One group or a search is small, so that is drawn directly.
  const menuOn = Boolean(table) || going;
  const shownNow = useMemo(() => {
    const all = menu
      .filter((c) => q || !cat || c.id === cat)
      .map((c) => ({ ...c, items: c.items.filter((i) => !q || i.name.toLowerCase().includes(q) || (i.nameAr ?? "").includes(find.trim())) }))
      .filter((c) => c.items.length > 0);
    return menuOn ? all : all.slice(0, 1);
  }, [menu, q, cat, find, menuOn]);
  const late = useDeferredValue(shownNow);
  const shown = cat || q ? shownNow : late;
  const dishes = useMemo(() => new Map(allItems.map((i) => [i.id, i])), [allItems]);
  const suggest = useMemo(() => {
    const available = new Set(allItems.filter((i) => i.available).map((i) => i.id));
    return suggestFor(ticket.map((l) => l.id), pairs, available).map((id) => dishes.get(id)!).filter(Boolean);
  }, [ticket, pairs, allItems, dishes]);
  const count = ticket.reduce((n, l) => n + l.qty, 0);
  const total = ticketTotal(ticket, dishes);
  const onTicket = (id: string) => ticket.filter((l) => l.id === id).reduce((n, l) => n + l.qty, 0);
  const takeQty = () => { const n = Math.max(1, Math.min(MAX, Number(pad) || 1)); setPad(""); return n; };
  /** On the ticket, then the dish's own "add a drink?" prompt when it has one with something still available. */
  const added = (i: BoardMenuItem, opts: number[], n: number) => {
    setTicket((x) => addLine(x, i.id, opts, n, MAX, seat || undefined));
    quick.tapped(i.id);
    setPrompt(i.prompt?.ids.some((id) => dishes.get(id)?.available) ? i : null);
  };
  /** A plain dish goes straight on; one with options opens the extras sheet first. */
  const tapDish = (i: BoardMenuItem) => { const n = takeQty(); if (i.choices?.length || ((i.note || i.noteAr) && window.matchMedia("(max-width: 759.98px)").matches)) setChoosing({ item: i, opts: [], qty: n }); else added(i, [], n); };
  const optText = (i: BoardMenuItem | undefined, opts: number[]) => optionWords(chosenOptions(i?.choices, opts), t.lang === "ar").join(" · ");

  /** Send (back to the floor), or Send & stay (POS idea 2.5): the round goes, the sheet stays open for the next one. */
  async function submit(stay = false) {
    if ((!tableId && !going) || !count || busy) return;
    setBusy(true);
    const items = ticketItems(ticket);
    const ok = tableId ? await send(tableId, items) : sendAway && draft ? await sendAway(draft, items) : false;
    setBusy(false);
    if (ok && stay && tableId) { setTicket([]); setPrompt(null); setCart(false); return; }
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
          <>
          <div className={`tl-orderbody${cart ? " cart" : ""}`}>
            <div className="tl-ordermenu">
              <label className="tl-whyfield tl-find">
                <span className="tl-sr">{t("Search the menu")}</span>
                <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("Search the menu")} autoComplete="off" dir="auto" />
              </label>
              <OrderTools pad={pad} setPad={setPad} photos={photos || lite} setPhotos={lite ? undefined : setPhotos} />
              {!q && <QuickRow ids={quick.top} dishes={dishes} name={nm} onTap={tapDish} />}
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
                  <div className={`tl-dishes${photos || lite ? " photos" : ""}`}>
                    {c.items.map((i) => {
                      const n = onTicket(i.id);
                      return (
                        <button key={i.id} type="button" className={`tl-dish${n ? " has" : ""}`} disabled={!i.available || n >= MAX}
                          aria-label={i.available ? t("Add one {name}", { name: nm(i) }) : `${nm(i)}, ${t("Sold out")}`} onClick={() => tapDish(i)}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- the venue's own dish photo */}
                          {(photos || lite) && i.imageUrl && <img className="tl-dphoto" src={lite ? menuThumb(i.imageUrl) ?? i.imageUrl : i.imageUrl} alt="" loading={lite ? undefined : "lazy"} decoding="async" onError={smallPhoto} />}
                          <span className="tl-dname">{nm(i)}</span>
                          <small>{i.available ? `${i.choices?.some((c) => c.size) ? `${t("from")} ` : ""}${filsMoney(fromFils(i))}` : t("Sold out")}{i.available && i.choices?.length ? ` · ${t("options")}` : ""}{i.allergens?.length ? ` · ${t("allergens")}` : ""}</small>
                          {n > 0 && <b aria-hidden="true">{n}</b>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <aside className="tl-ticket" aria-label={t("New round")}>
              <button type="button" className="tl-btn tl-cartback" onClick={() => setCart(false)}>{t("Back to the menu")}</button>
              {tab && (tab.lines ?? []).length > 0 && (
                <details className="tl-ontab">
                  <summary><span>{t("Already on the bill")}</span><b>{filsMoney(tab.totalFils)}</b></summary>
                  <ul className="tl-billlines">
                    {tab.lines!.map((l) => <li key={`${l.name}|${l.priceFils}`} className="tl-pline"><Thumb name={l.name} /><span>{l.qty}× {nm(l)}</span><span>{filsMoney(l.priceFils * l.qty)}</span></li>)}
                  </ul>
                </details>
              )}
              <HeldRounds data={data} table={table?.label ?? null} />
              <p className="tl-row tl-ticketcap"><span>{t("New round")}</span>{count > 0 && <button type="button" className="tl-quiet" onClick={() => setTicket([])}>{t("Clear")}</button>}</p>
              {table && <SeatPicker seat={seat} setSeat={setSeat} />}
              {prompt?.prompt && (
                <div className="tl-upsell tl-combo" role="group" aria-label={(t.lang === "ar" && prompt.prompt.ar) || prompt.prompt.en}>
                  <small>{(t.lang === "ar" && prompt.prompt.ar) || prompt.prompt.en}</small>
                  {prompt.prompt.ids.map((id) => dishes.get(id)).filter((d): d is BoardMenuItem => Boolean(d?.available)).map((d) => (
                    <button key={d.id} type="button" className="tl-chip" onClick={() => { setPrompt(null); tapDish(d); }}>+ {nm(d)} <span dir="ltr">{filsMoney(fromFils(d))}</span></button>
                  ))}
                  <button type="button" className="tl-quiet" onClick={() => setPrompt(null)}>{t("No, thanks")}</button>
                </div>
              )}
              {ticket.length === 0 ? <p className="tl-none">{t("Tap a dish to add it.")}</p> : (
                <ul className="tl-tlines">
                  {ticket.map((l) => {
                    const i = dishes.get(l.id);
                    if (!i) return null;
                    const opts = optText(i, l.opts);
                    return (
                      <li key={l.key}>
                        <div className="tl-tline">
                          {i.imageUrl ? <img className="tl-othumb" src={menuThumb(i.imageUrl) ?? i.imageUrl} alt="" loading="lazy" /> : <i className="tl-othumb" aria-hidden="true" />}
                          <span className="tl-dname">{l.seat ? <em className="tl-seat">{t("S{n}", { n: l.seat })}</em> : null}{nm(i)}{opts && <small className="tl-topts">{opts}</small>}</span>
                          <span className="tl-step">
                            <button type="button" aria-label={t("One less {name}", { name: nm(i) })} onClick={() => setTicket((x) => bumpLine(x, l.key, -1, MAX))}>−</button>
                            <b aria-live="polite">{l.qty}</b>
                            <button type="button" aria-label={t("One more {name}", { name: nm(i) })} disabled={l.qty >= MAX} onClick={() => setTicket((x) => bumpLine(x, l.key, 1, MAX))}>+</button>
                          </span>
                          <span className="tl-amt">{filsMoney(unitFils(i, l.opts) * l.qty)}</span>
                        </div>
                        <button type="button" className={`tl-quiet tl-hold${l.hold ? " on" : ""}`} aria-pressed={Boolean(l.hold)} onClick={() => setTicket((x) => x.map((y) => (y.key === l.key ? { ...y, hold: !y.hold } : y)))}>
                          {l.hold ? t("Held: sent when you fire") : t("Hold (course 2)")}
                        </button>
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
                {table && <button type="button" className="tl-btn tl-stay" disabled={!count || busy} onClick={() => void submit(true)}>{t("Send & stay")}</button>}
                <button type="button" className="tl-btn tl-scanbtn tl-send" disabled={!count || busy} onClick={() => void submit()}>
                  {busy ? t("Sending…") : table ? ((data.away ?? []).some((a) => a.id === table.id) ? t("Send") : t("Send to table {label}", { label: table.label })) : t("Send")}
                </button>
              </div>
            </aside>
          </div>
          {!cart && (
            <button type="button" className="tl-cartbar" disabled={!count} onClick={() => setCart(true)}>
              <b className="tl-cartn">{count}</b><span>{t("View the order")}</span><span dir="ltr">{filsMoney(total)}</span>
            </button>
          )}
          </>
        )}
        {choosing && (
          <ExtrasSheet dish={choosing.item} max={MAX} start={{ opts: choosing.opts, qty: choosing.qty }} addLabel={t("Add to the round")}
            onClose={() => setChoosing(null)} onAdd={(opts, n) => { added(choosing.item, opts, n); setChoosing(null); }} />
        )}
      </section>
    </div>
  );
}
