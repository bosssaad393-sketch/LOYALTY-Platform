"use client";

import { useState, type FormEvent } from "react";
import { Msg, useGet } from "./ui";
import type { Call, Note } from "./types";
import { useT } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";
import { shrinkPhoto } from "./shrinkPhoto";
import TillPayments from "./TillPayments";

type Settings = { ready: boolean; vatRateBp: number | null; pricesIncludeVat: boolean; vatNumber: string | null; header: string | null; footer: string | null; features: Record<string, boolean>; /** The training till (PRACTICE_URL), if set. */ practiceUrl?: string | null };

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
  ["upsell", tx("Suggest dishes guests often order together, and show the kitchen wait")],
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
    <>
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
          {s.data.practiceUrl && <p className="ow-note">{t("New staff can practise on the training till first: same menu, nothing kept.")} <a href={`${s.data.practiceUrl}/staff`} target="_blank" rel="noreferrer">{t("Open the training till")}</a></p>}
          {isOwner && <div className="ow-actions"><button className="ow-btn primary" type="submit" disabled={busy}>{busy ? t("Saving…") : t("Save till settings")}</button></div>}
        </>
      )}
      <Msg note={note} />
    </form>
    <TillPayments call={call} isOwner={isOwner} />
    <BenefitQr call={call} isOwner={isOwner} />
    <VenueHubs call={call} isOwner={isOwner} />
    </>
  );
}

/** The venue's own BenefitPay merchant QR (0057): shown on the till and the printed bill. No API key, no bank link. */
function BenefitQr({ call, isOwner }: { call: Call; isOwner: boolean }) {
  const q = useGet<{ url: string | null }>(call, "/api/owner/till/benefit-qr");
  const t = useT();
  const [note, setNote] = useState<Note | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(file: File | undefined) {
    if (!file) return;
    setNote(null);
    const image = await shrinkPhoto(file, "fit").catch(() => null);
    if (!image) { setNote({ kind: "bad", text: t("That file could not be read. Please choose a JPEG, PNG or WebP photo.") }); return; }
    setBusy(true);
    const r = await call<{ url: string | null }>("/api/owner/till/benefit-qr", "POST", { image });
    setBusy(false);
    if (r.ok) { q.setData(r.data); setNote({ kind: "ok", text: t("Saved. The till uses it from its next refresh.") }); }
    else if (r.status !== 401) setNote({ kind: "bad", text: t(r.error) });
  }

  async function remove() {
    setNote(null); setBusy(true);
    const r = await call<{ url: string | null }>("/api/owner/till/benefit-qr", "DELETE");
    setBusy(false);
    if (r.ok) { q.setData(r.data); setNote({ kind: "ok", text: t("Removed.") }); }
    else if (r.status !== 401) setNote({ kind: "bad", text: t(r.error) });
  }

  return (
    <section className="ow-panel" style={{ marginTop: 16 }} aria-labelledby="ow-h-bqr">
      <h2 className="ow-h" id="ow-h-bqr">{t("BenefitPay QR")}</h2>
      <p className="ow-note">{t("Upload the QR from your BenefitPay merchant app or the sticker your bank gave you. The till shows it big for the guest and prints it on the bill. The cashier taps Paid by BenefitPay once the payment shows in your merchant app.")}</p>
      {q.data?.url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={q.data.url} alt={t("BenefitPay QR")} style={{ width: 180, height: "auto", background: "#fff", padding: 8, borderRadius: 8 }} />
      ) : q.data ? <p className="ow-note">{t("No QR yet.")}</p> : null}
      {isOwner && (
        <div className="ow-actions">
          <label className="ow-btn">
            {busy ? t("Saving…") : q.data?.url ? t("Change QR") : t("Upload QR")}
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy} onChange={(e) => { void upload(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }} />
          </label>
          {q.data?.url && <button type="button" className="ow-btn" disabled={busy} onClick={remove}>{t("Remove QR")}</button>}
        </div>
      )}
      <Msg note={note} />
    </section>
  );
}

type Hub = { id: string; name: string; createdAt: string; lastSeenAt: string | null; off: boolean };

/** Keys for the venue hub on the venue PC (hub/README.md). A new key is shown once and never again. Owner only. */
function VenueHubs({ call, isOwner }: { call: Call; isOwner: boolean }) {
  const q = useGet<{ hubs: Hub[]; log?: { ref: string; kind: string; result: string; happened_at: string }[] }>(call, "/api/owner/hub");
  const t = useT();
  const [note, setNote] = useState<Note | null>(null);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ name: string; key: string } | null>(null);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    setNote(null); setFresh(null); setBusy(true);
    const r = await call<{ id: string; key: string }>("/api/owner/hub", "POST", { action: "add", name });
    setBusy(false);
    if (r.ok) {
      setFresh({ name, key: r.data.key });
      form.reset();
      q.setData({ ...q.data, hubs: [...(q.data?.hubs ?? []), { id: r.data.id, name, createdAt: new Date().toISOString(), lastSeenAt: null, off: false }] });
    } else if (r.status !== 401) setNote({ kind: "bad", text: t(r.error) });
  }

  async function off(id: string) {
    setNote(null); setBusy(true);
    const r = await call<{ ok: boolean }>("/api/owner/hub", "POST", { action: "off", id });
    setBusy(false);
    if (r.ok) { q.setData({ ...q.data, hubs: (q.data?.hubs ?? []).map((h) => (h.id === id ? { ...h, off: true } : h)) }); setNote({ kind: "ok", text: t("Switched off. That PC can no longer send to the till.") }); }
    else if (r.status !== 401) setNote({ kind: "bad", text: t(r.error) });
  }

  // What the cloud did not take after an outage, or took at another amount.
  const look = (q.data?.log ?? []).filter((l) => l.result.startsWith("refused") || l.result.includes("check it")).slice(0, 10);

  if (!isOwner) return null;
  return (
    <section className="ow-panel" style={{ marginTop: 16 }} aria-labelledby="ow-h-hub">
      <h2 className="ow-h" id="ow-h-hub">{t("Venue hub")}</h2>
      <p className="ow-note">{t("The hub runs on the venue PC: it prints to the kitchen printers and keeps the till working without internet. Add one here, then paste its key into the hub on that PC.")}</p>
      {q.error && <p className="ow-note">{t(q.error)}</p>}
      {look.length > 0 && (
        <>
          <p role="alert"><b>{t("Check these: they were taken without internet and did not go through as they were.")}</b></p>
          <ul>{look.map((l) => <li key={l.ref} dir="ltr">{new Date(l.happened_at).toLocaleString()} · {l.kind === "close" ? "Payment" : l.kind === "round" ? "Order" : "Served"} · {l.result}</li>)}</ul>
        </>
      )}
      {q.data && (q.data.hubs.length ? (
        <ul style={{ listStyle: "none", padding: 0, margin: "8px 0", display: "grid", gap: 8 }}>
          {q.data.hubs.map((h) => (
            <li key={h.id} style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
              <span>
                <b>{h.name}</b>{" "}
                <span className="ow-note">{h.off ? t("Off") : h.lastSeenAt ? `${t("Last seen")} ${new Date(h.lastSeenAt).toLocaleString()}` : t("Not connected yet")}</span>
              </span>
              {!h.off && <button type="button" className="ow-btn" disabled={busy} onClick={() => off(h.id)}>{t("Switch off")}</button>}
            </li>
          ))}
        </ul>
      ) : <p className="ow-note">{t("No hub yet.")}</p>)}
      {fresh && (
        <div className="ow-field" role="status">
          <span className="ow-lbl">{t("Key for")} {fresh.name} — {t("copy it now, it is shown only once")}</span>
          <input className="ow-in" dir="ltr" readOnly value={fresh.key} onFocus={(e) => e.currentTarget.select()} />
          <div className="ow-actions">
            <button type="button" className="ow-btn primary" onClick={() => { void navigator.clipboard?.writeText(fresh.key).then(() => setNote({ kind: "ok", text: t("Copied.") }), () => undefined); }}>{t("Copy key")}</button>
          </div>
        </div>
      )}
      <form onSubmit={add} className="ow-actions" style={{ alignItems: "flex-end" }}>
        <label className="ow-field" style={{ flex: 1, margin: 0 }}>
          <span className="ow-lbl">{t("Hub name")}</span>
          <input className="ow-in" name="name" required maxLength={40} placeholder={t("Kitchen Mac")} />
        </label>
        <button className="ow-btn primary" type="submit" disabled={busy}>{busy ? t("Saving…") : t("Add hub")}</button>
      </form>
      <Msg note={note} />
    </section>
  );
}
