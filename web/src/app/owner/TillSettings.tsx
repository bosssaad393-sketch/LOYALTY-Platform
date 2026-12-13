"use client";

import { useState, type FormEvent } from "react";
import { Msg, useGet } from "./ui";
import type { Call, Note } from "./types";
import { useT } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";

type Settings = { ready: boolean; vatRateBp: number | null; pricesIncludeVat: boolean; vatNumber: string | null; header: string | null; footer: string | null; features: Record<string, boolean> };

// Keep in step with lib/till/features.ts (a test checks the keys match).
export const FEATURE_LABELS: [string, string][] = [
  ["vat", tx("VAT on bills and tax-invoice receipts")],
  ["receipts", tx("Printed bills and receipts")],
  ["discounts", tx("Discounts (manager PIN)")],
  ["voids", tx("Void a dish (manager PIN)")],
  ["split", tx("Split and part payments, cash change")],
  ["shifts", tx("Shifts, cash in/out, X and Z reports")],
  ["floor", tx("Floor plan with zones, named bills and guests")],
  ["stock", tx("Stock and recipes: served dishes use stock, low-stock warning, auto sold out")],
  ["reservations", tx("Reservations: phone bookings, held tables, seat guests")],
];

/** The till: VAT, what the receipt says, and which till tools are on. Owner only to change. */
export default function TillSettings({ call, isOwner }: { call: Call; isOwner: boolean }) {
  const s = useGet<Settings>(call, "/api/owner/till");
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const rate = String(f.get("vat") ?? "").trim();
    const body = {
      vatRateBp: rate === "" ? null : Math.round(Number(rate) * 100),
      pricesIncludeVat: f.get("inclusive") === "yes",
      vatNumber: String(f.get("vatNumber") ?? ""),
      header: String(f.get("header") ?? ""),
      footer: String(f.get("footer") ?? ""),
      features: Object.fromEntries(FEATURE_LABELS.map(([k]) => [k, f.get(`f_${k}`) === "on"])),
    };
    setBusy(true); setNote(null);
    const r = await call<Settings>("/api/owner/till", "POST", body);
    setBusy(false);
    if (r.ok) { setNote({ kind: "ok", text: t("Saved. The till uses it from its next refresh.") }); s.reload(); }
    else if (r.status !== 401) setNote({ kind: "bad", text: t(r.error) });
  }

  return (
    <form className="ow-panel" style={{ marginTop: 16 }} onSubmit={save} aria-labelledby="ow-h-till">
      <h2 className="ow-h" id="ow-h-till">{t("Till: VAT, receipts and tools")}</h2>
      {s.data && !s.data.ready && <p className="ow-note">{t("The till update is not on the database yet (migration 0048).")}</p>}
      {s.data && s.data.ready && (
        <>
          <label className="ow-field">
            <span className="ow-lbl">{t("VAT rate (%) — empty = no VAT on bills")}</span>
            <input className="ow-in" dir="ltr" name="vat" inputMode="decimal" defaultValue={s.data.vatRateBp != null ? String(s.data.vatRateBp / 100) : ""} disabled={!isOwner} placeholder="10" />
          </label>
          <label className="ow-field">
            <span className="ow-lbl">{t("Menu prices")}</span>
            <select className="ow-in" name="inclusive" defaultValue={s.data.pricesIncludeVat ? "yes" : "no"} disabled={!isOwner}>
              <option value="yes">{t("Already include VAT")}</option>
              <option value="no">{t("VAT is added on top")}</option>
            </select>
          </label>
          <label className="ow-field">
            <span className="ow-lbl">{t("VAT registration number")}</span>
            <input className="ow-in" dir="ltr" name="vatNumber" maxLength={30} defaultValue={s.data.vatNumber ?? ""} disabled={!isOwner} />
          </label>
          <label className="ow-field">
            <span className="ow-lbl">{t("Top of the receipt (legal name, address, phone)")}</span>
            <textarea className="ow-in" name="header" rows={3} maxLength={300} defaultValue={s.data.header ?? ""} disabled={!isOwner} />
          </label>
          <label className="ow-field">
            <span className="ow-lbl">{t("Bottom of the receipt")}</span>
            <textarea className="ow-in" name="footer" rows={2} maxLength={300} defaultValue={s.data.footer ?? ""} disabled={!isOwner} />
          </label>
          <fieldset className="ow-field">
            <legend className="ow-lbl">{t("Till tools that are on")}</legend>
            {FEATURE_LABELS.map(([k, label]) => (
              <label key={k} style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 36 }}>
                <input type="checkbox" name={`f_${k}`} defaultChecked={s.data!.features[k] !== false} disabled={!isOwner} />
                <span>{t(label)}</span>
              </label>
            ))}
          </fieldset>
          <p className="ow-note">{t("With a VAT rate and number, closed bills print as simplified tax invoices.")}</p>
          {isOwner && <div className="ow-actions"><button className="ow-btn primary" type="submit" disabled={busy}>{busy ? t("Saving…") : t("Save till settings")}</button></div>}
        </>
      )}
      <Msg note={note} />
    </form>
  );
}
