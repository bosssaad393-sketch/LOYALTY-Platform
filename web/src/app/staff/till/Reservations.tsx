"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { bahrainTime } from "@/lib/format";
import { tx } from "@/lib/uiArabic";
import { useT, type T } from "@/lib/uiLang";
import { bahrainDay, dayTotals, expected, isLate, shiftDay, type Reservation } from "@/lib/table/reservations";
import type { BoardTable } from "./tillState";

/**
 * The reservations diary on the till (0050), as the old POS had it: one day at a time, take a phone booking, hold a
 * table, seat the guests when they arrive, mark a no-show. Guest requests from the guest page show here too.
 */
export default function Reservations({ tables, forTable, onClose, onChanged, onLocked }: {
  tables: BoardTable[];
  /** Opened from a table's "Reserve this table": the new booking form starts with that table. */
  forTable: string | null;
  onClose: () => void;
  /** Something changed: the till reloads its tiles. */
  onChanged: () => void;
  onLocked: () => void;
}) {
  const t = useT();
  const [today] = useState(() => bahrainDay());
  const [day, setDay] = useState(today);
  const [list, setList] = useState<Reservation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(forTable !== null);
  const [busy, setBusy] = useState(false);
  const closeBtn = useRef<HTMLButtonElement>(null);

  const load = useCallback(async (d: string) => {
    const res = await fetch(`/api/staff/board/reservations?day=${d}`).catch(() => null);
    if (!res) { setError(t("No connection. Try again.")); return; }
    if (res.status === 401) { window.location.assign("/staff"); return; }
    if (res.status === 423) { onLocked(); return; }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(t(typeof body.error === "string" ? body.error : "Something went wrong.")); return; }
    setList(body.reservations ?? []);
  }, [t, onLocked]);

  useEffect(() => {
    const timer = setTimeout(() => { setList(null); void load(day); }, 0);
    return () => clearTimeout(timer);
  }, [day, load]);

  useEffect(() => {
    closeBtn.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function post(body: Record<string, unknown>): Promise<boolean> {
    if (busy) return false;
    setBusy(true); setError(null);
    const res = await fetch(`/api/staff/board/reservations?day=${day}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    if (!res) { setError(t("No connection. Try again.")); return false; }
    if (res.status === 401) { window.location.assign("/staff"); return false; }
    if (res.status === 423) { onLocked(); return false; }
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); return false; }
    if (typeof d.day === "string") setDay(d.day);
    setList(d.reservations ?? []);
    onChanged();
    return true;
  }

  const label = (id: string | null) => tables.find((x) => x.id === id)?.label ?? null;
  const totals = list ? dayTotals(list) : null;
  const dayName = day === today ? t("Today") : day === shiftDay(today, 1) ? t("Tomorrow") : day === shiftDay(today, -1) ? t("Yesterday") : new Date(`${day}T12:00:00+03:00`).toLocaleDateString(t.lang === "ar" ? "ar-BH" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Bahrain" });

  return (
    <div className="tl-scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="tl-scan rv" role="dialog" aria-modal="true" aria-labelledby="rv-h">
        <header className="tl-sheethead">
          <h2 id="rv-h">{t("Reservations")}</h2>
          <button ref={closeBtn} type="button" className="tl-btn" onClick={onClose}>{t("Close")}</button>
        </header>
        <div className="tl-scanbody">
          <div className="rv-days" role="group" aria-label={t("Day")}>
            <button type="button" className="tl-btn" aria-label={t("Day before")} onClick={() => setDay(shiftDay(day, -1))}>‹</button>
            <label className="rv-day">
              <b>{dayName}</b>
              <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label={t("Pick a day")} />
            </label>
            <button type="button" className="tl-btn" aria-label={t("Day after")} onClick={() => setDay(shiftDay(day, 1))}>›</button>
            {day !== today && <button type="button" className="tl-btn" onClick={() => setDay(today)}>{t("Today")}</button>}
          </div>
          {totals && <p className="tl-sub">{t("{n} bookings · {g} guests · {s} seated", { n: totals.bookings, g: totals.guests, s: totals.seated })}</p>}
          <div role="alert">{error && <p className="tl-msg bad">{error}</p>}</div>

          {adding ? (
            <NewBooking t={t} day={day} tables={tables} forTable={forTable} busy={busy} onCancel={() => setAdding(false)}
              onSave={async (b) => { if (await post({ action: "create", ...b })) setAdding(false); }} />
          ) : (
            <button type="button" className="tl-btn tl-ordernew rv-new" onClick={() => setAdding(true)}>{t("New booking")}</button>
          )}

          {!list ? <p className="tl-sub" role="status">{t("Loading…")}</p> : list.length === 0 ? <p className="tl-none">{t("No bookings on this day.")}</p> : (
            <ol className="rv-list">
              {list.map((r) => <Row key={r.id} t={t} r={r} tables={tables} tableLabel={label(r.tableId)} busy={busy} post={post} />)}
            </ol>
          )}
        </div>
      </section>
    </div>
  );
}

const STATUS: Record<Reservation["status"], string> = {
  pending: tx("Request: answer it"), confirmed: tx("Confirmed"), seated: tx("Seated"), no_show: tx("No-show"), cancelled: tx("Cancelled"), declined: tx("Declined"),
};

function Row({ t, r, tables, tableLabel, busy, post }: { t: T; r: Reservation; tables: BoardTable[]; tableLabel: string | null; busy: boolean; post: (b: Record<string, unknown>) => Promise<boolean> }) {
  const live = expected(r);
  const late = isLate(r);
  return (
    <li className={`rv-row ${r.status}${late ? " late" : ""}`}>
      <div className="rv-top">
        <time className="rv-time" dateTime={r.at}>{bahrainTime(r.at)}</time>
        <div className="rv-who">
          <b dir="auto">{r.name}</b>
          <span>{t("{n} guests", { n: r.party })}{tableLabel ? ` · ${t("Table {t}", { t: tableLabel })}` : ""}{r.member ? ` · ${t("Card member")}` : ""}</span>
          <a href={`tel:${r.phone}`} dir="ltr">{r.phone}</a>
          {r.note && <small dir="auto">{r.note}</small>}
        </div>
        <span className="rv-state">{late ? t("Late") : t(STATUS[r.status])}</span>
      </div>
      {live && (
        <div className="rv-acts">
          <label className="tl-whyfield rv-table">
            <span className="tl-sr">{t("Table")}</span>
            <select value={r.tableId ?? ""} disabled={busy} onChange={(e) => void post({ action: "table", id: r.id, tableId: e.target.value || null })}>
              <option value="">{t("No table held")}</option>
              {tables.map((tb) => <option key={tb.id} value={tb.id}>{t("Table {t}", { t: tb.label })}{tb.zone ? ` · ${tb.zone}` : ""}</option>)}
            </select>
          </label>
          {r.status === "pending" ? (
            <>
              <button type="button" className="tl-btn tl-do" disabled={busy} onClick={() => void post({ action: "confirm", id: r.id })}>{t("Confirm")}</button>
              <button type="button" className="tl-btn" disabled={busy} onClick={() => void post({ action: "decline", id: r.id })}>{t("Decline")}</button>
            </>
          ) : (
            <>
              <button type="button" className="tl-btn tl-do" disabled={busy} onClick={() => void post({ action: "seat", id: r.id })}>{t("Guests arrived: seat")}</button>
              <button type="button" className="tl-btn" disabled={busy} onClick={() => void post({ action: "no_show", id: r.id })}>{t("No-show")}</button>
              <button type="button" className="tl-quiet" disabled={busy} onClick={() => void post({ action: "cancel", id: r.id })}>{t("Guest cancelled")}</button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

function NewBooking({ t, day, tables, forTable, busy, onCancel, onSave }: { t: T; day: string; tables: BoardTable[]; forTable: string | null; busy: boolean; onCancel: () => void; onSave: (b: { name: string; phone: string; party: number; date: string; time: string; note: string; tableId: string | null }) => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [party, setParty] = useState(2);
  const [date, setDate] = useState(day);
  const [time, setTime] = useState("20:00");
  const [note, setNote] = useState("");
  const [tableId, setTableId] = useState(forTable ?? "");
  const ok = name.trim().length > 0 && /^\+?[0-9 ()-]{7,20}$/.test(phone.trim()) && party >= 1 && /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time);
  return (
    <form className="tl-why rv-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSave({ name: name.trim(), phone: phone.trim(), party, date, time, note: note.trim(), tableId: tableId || null }); }}>
      <h3 className="rv-h3">{t("New booking")}</h3>
      <label className="tl-whyfield"><span>{t("Guest's name")}</span><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="off" dir="auto" required /></label>
      <label className="tl-whyfield"><span>{t("Mobile")}</span><input value={phone} maxLength={20} inputMode="tel" onChange={(e) => setPhone(e.target.value)} autoComplete="off" dir="ltr" placeholder="+973" required /></label>
      <div className="tl-whyfield">
        <span>{t("Guests")}</span>
        <div className="tl-whychips" role="group" aria-label={t("Guests")}>
          {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => <button key={n} type="button" className={`tl-chip${party === n ? " on" : ""}`} aria-pressed={party === n} onClick={() => setParty(n)}>{n}</button>)}
          <input className="rv-party" type="number" min={1} max={30} value={party} aria-label={t("Other number of guests")} onChange={(e) => setParty(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
        </div>
      </div>
      <div className="rv-when">
        <label className="tl-whyfield"><span>{t("Day")}</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
        <label className="tl-whyfield"><span>{t("Time")}</span><input type="time" value={time} step={900} onChange={(e) => setTime(e.target.value)} required /></label>
      </div>
      <label className="tl-whyfield">
        <span>{t("Hold a table (optional)")}</span>
        <select value={tableId} onChange={(e) => setTableId(e.target.value)}>
          <option value="">{t("No table held")}</option>
          {tables.map((tb) => <option key={tb.id} value={tb.id}>{t("Table {t}", { t: tb.label })}{tb.zone ? ` · ${tb.zone}` : ""}{tb.seats ? ` · ${t("{n} seats", { n: tb.seats })}` : ""}</option>)}
        </select>
      </label>
      <label className="tl-whyfield"><span>{t("Note (optional)")}</span><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={t("Birthday, high chair, smoking area…")} dir="auto" /></label>
      <div className="tl-whyacts">
        <button type="button" className="tl-btn" onClick={onCancel}>{t("Keep")}</button>
        <button type="submit" className="tl-btn tl-do" disabled={!ok || busy}>{t("Save booking")}</button>
      </div>
    </form>
  );
}
