"use client";

import { useState, type FormEvent } from "react";
import QrSvg from "@/components/QrSvg";
import { useT } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";
import { Confirm, LoadError, Loading, Msg, Sheet, useGet } from "../ui";
import type { Call, Note } from "../types";

type Table = { id: string; label: string; token: string };
export type Ordering = { on: boolean; calls: boolean; payOnline: boolean };

/**
 * Tables and switches: ordering and calling the waiter from the table (visit-card venues), then the tables as a compact
 * grid of names. Pressing a table opens its QR code, its print card and Remove.
 */
export default function TablesPanel({ call, ordering, isOwner, busy, onFlip, onFlipCalls }: {
  call: Call;
  ordering: Ordering | null;
  isOwner: boolean;
  busy: boolean;
  onFlip: () => void;
  onFlipCalls: () => void;
}) {
  const t = useT();
  return (
    <div className="ow-grid">
      {ordering && (
        <section className="ow-panel" aria-labelledby="me-h-sw">
          <h2 className="ow-h" id="me-h-sw">{t("Switches")}</h2>
          <div className="me-sw">
            <div className="me-sw-text">
              <h3 className="me-sw-h">{ordering.on ? t("Ordering from the table is on") : t("Ordering from the table is off")}</h3>
              <p className="ow-note">{ordering.on
                ? t("A guest who scans a table's code can order from the menu. Each round shows on the staff's table board, and every order is kept under the guest's card (Guests, then Orders).")
                : t("A table's code opens your guest page and the menu to read. Your waiters take the order as they do now.")}</p>
              <p className="ow-note">{ordering.payOnline ? t("Guests can also pay by card from their phone.") : t("The bill is paid at the counter. Paying by card from the phone needs a payment account set up by Orbyn.")}</p>
              <p className="ow-note">{t("Switch it on only when someone watches the table board during service: an order nobody sees is a guest left waiting.")}</p>
            </div>
            {isOwner && <button type="button" className={`ow-btn${ordering.on ? "" : " primary"}`} disabled={busy} onClick={onFlip}>{ordering.on ? t("Switch off") : t("Switch on")}</button>}
          </div>
          <div className="me-sw">
            <div className="me-sw-text">
              <h3 className="me-sw-h">{ordering.calls ? t("Calling the waiter from the table is on") : t("Calling the waiter from the table is off")}</h3>
              <p className="ow-note">{ordering.calls
                ? t("A table's page shows “Call the waiter” and “Ask for the bill”. Each call shows on the staff's table board and buzzes the phones that switched alerts on.")
                : t("A table's page has no call buttons. Switch this on to let a guest call the waiter or ask for the bill from their phone.")}</p>
              <p className="ow-note">{t("For the buzz: each waiter opens the staff page on their phone, signs in and presses “Switch alerts on”. A watch paired with that phone buzzes too. An iPhone needs the staff page added to its Home Screen first.")}</p>
            </div>
            {isOwner && <button type="button" className={`ow-btn${ordering.calls ? "" : " primary"}`} disabled={busy} onClick={onFlipCalls}>{ordering.calls ? t("Switch off") : t("Switch on")}</button>}
          </div>
        </section>
      )}
      <Tables call={call} />
    </div>
  );
}

function Tables({ call }: { call: Call }) {
  const tables = useGet<{ tables: Table[] }>(call, "/api/owner/tables");
  const [note, setNote] = useState<Note | null>(null);
  const [shown, setShown] = useState<Table | null>(null);
  const [dropping, setDropping] = useState<Table | null>(null);
  const t = useT();

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setNote(null);
    const r = await call<{ tables: Table[] }>("/api/owner/tables", "POST", { label: String(new FormData(form).get("label") ?? "").trim() });
    if (r.ok) { tables.setData(r.data); form.reset(); } else if (r.status !== 401) setNote({ kind: "bad", text: r.error });
  }

  async function remove(id: string) {
    setNote(null);
    const r = await call<{ tables: Table[] }>("/api/owner/tables", "DELETE", { id });
    if (r.ok) { tables.setData(r.data); setNote({ kind: "ok", text: tx("Table removed. Its QR code no longer works.") }); } else if (r.status !== 401) setNote({ kind: "bad", text: r.error });
  }

  if (tables.error) return <LoadError text={tables.error} onRetry={tables.reload} />;
  if (!tables.data) return <Loading />;
  const list = tables.data.tables;

  return (
    <div className="ow-grid ow-c2">
      <section className="ow-panel" aria-labelledby="me-h-tables">
        <h2 className="ow-h" id="me-h-tables">{t("Tables")} <span className="me-h-n">{list.length}</span></h2>
        <Msg note={note} />
        {list.length === 0 ? <p className="ow-note">{t("No tables yet. Add the first one.")}</p> : (
          <>
            <p className="ow-note">{t("Press a table for its QR code, its print card or to remove it.")}</p>
            <ul className="me-tgrid">
              {list.map((tb) => (
                <li key={tb.id}>
                  <button type="button" className="me-tbl" onClick={() => { setNote(null); setShown(tb); }} aria-label={t("Table {name}", { name: tb.label })}>{tb.label}</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <form className="ow-panel" onSubmit={add} aria-labelledby="ow-h-addt">
        <h2 className="ow-h" id="ow-h-addt">{t("Add a table")}</h2>
        <label className="ow-field">
          <span className="ow-lbl">{t("Table name")}</span>
          <input className="ow-in" name="label" required autoComplete="off" />
        </label>
        <p className="ow-note">{t("A short name guests and staff both know, for example 4 or Terrace 2.")}</p>
        <div className="ow-actions"><button className="ow-btn primary" type="submit">{t("Add table")}</button></div>
        <h2 className="ow-h" style={{ marginTop: 24 }}>{t("QR kit")}</h2>
        <p className="ow-note">{t("A card for every table and one for the counter, four to an A4 sheet. Print it here or save it as a PDF for a print shop.")}</p>
        <div className="ow-actions"><a className="ow-btn" href="/owner/qr-kit" target="_blank" rel="noreferrer">{t("Open the QR kit")}</a></div>
      </form>

      {shown && (
        <Sheet eyebrow={t("Tables")} title={t("Table {name}", { name: shown.label })} onClose={() => setShown(null)}>
          <div className="ow-sheet-body">
            <TableQr token={shown.token} label={shown.label} />
            <div className="ow-actions">
              <a className="ow-btn primary" href={`/owner/qr-kit?table=${shown.id}`} target="_blank" rel="noreferrer" aria-label={t("Print the card for table {name}", { name: shown.label })}>{t("Print card")}</a>
              <button type="button" className="ow-btn danger" aria-label={t("Remove table {name}", { name: shown.label })} onClick={() => { const tb = shown; setShown(null); setDropping(tb); }}>{t("Remove")}</button>
            </div>
          </div>
        </Sheet>
      )}
      {dropping && (
        <Confirm title={t("Remove table {name}?", { name: dropping.label })} confirmLabel={t("Remove it")} danger onConfirm={() => { const d = dropping; setDropping(null); void remove(d.id); }} onClose={() => setDropping(null)}>
          <p className="ow-note ow-dialog-text">{t("The QR code printed for this table stops working. A new table gets a new code to print.")}</p>
        </Confirm>
      )}
    </div>
  );
}

function TableQr({ token, label }: { token: string; label: string }) {
  const [url] = useState(() => `${window.location.origin}/t/${token}`);
  const t = useT();
  return (
    <div style={{ display: "grid", gap: 10, justifyItems: "start" }}>
      <QrSvg text={url} label={t("QR code for table {name}", { name: label })} />
      <a className="ow-note" href={url} target="_blank" rel="noreferrer" style={{ overflowWrap: "anywhere" }}>{url}</a>
    </div>
  );
}
