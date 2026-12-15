"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";
import type { CardVoucher } from "@/lib/vouchers";
import QrScanner from "../QrScanner";
import { BRANCH_KEY } from "../StaffApp";
import { BranchPicker, newVouchers, VisitResult, VisitSheet, type StaffBranch, type VisitGuestData } from "../VisitGuest";

/** What GET /api/staff/card returns, as far as this sheet needs it (the full flow for points and stamps stays on /staff). */
type Guest = VisitGuestData & { visitMode?: boolean; stampMode?: boolean; verified?: boolean; points?: number };
type Res<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

async function api<T>(path: string, body?: unknown): Promise<Res<T>> {
  const res = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return { ok: false, error: tx("No connection. Try again."), status: 0 };
  const data = await res.json().catch(() => ({}));
  return res.ok ? { ok: true, data } : { ok: false, error: data.error ?? tx("Something went wrong."), status: res.status };
}

const readSaved = () => { try { return localStorage.getItem(BRANCH_KEY); } catch { return null; } };
const save = (id: string | null) => { try { if (id) localStorage.setItem(BRANCH_KEY, id); else localStorage.removeItem(BRANCH_KEY); } catch { /* private mode */ } };

/**
 * The guest card flow of /staff, over the till screen: scan the card (or type the 4-digit code), then the guest with
 * Record visit and their gifts. Same API calls and the same components as the staff app.
 */
export default function ScanSheet({ role, onClose }: { role: string; onClose: () => void }) {
  const t = useT();
  const [scanning, setScanning] = useState(true);
  const [guest, setGuest] = useState<Guest | null>(null);
  const [scanned, setScanned] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  const [places, setPlaces] = useState<{ fixed: boolean; branches: StaffBranch[] } | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [visitDone, setVisitDone] = useState<{ first: string; visits: number; unlocked: string[] } | null>(null);
  const [justUsed, setJustUsed] = useState<string | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  const signedOut = useCallback(() => window.location.assign("/staff"), []);

  // Which counter this tablet is at, exactly as the staff app decides it (and shares the choice saved on this device).
  useEffect(() => {
    let live = true;
    api<{ fixed: boolean; branches: StaffBranch[] }>("/api/staff/branches").then((r) => {
      if (!live || !r.ok) return;
      setPlaces(r.data);
      const ids = r.data.branches.map((b) => b.id);
      const saved = readSaved();
      setBranchId(r.data.fixed || ids.length === 1 ? ids[0] ?? null : saved && ids.includes(saved) ? saved : null);
    });
    return () => { live = false; };
  }, []);

  // Escape closes the sheet; focus starts on Close so a keyboard or screen reader lands inside it.
  useEffect(() => {
    closeBtn.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const find = useCallback(async (code: string) => {
    setScanning(false); setMsg(null); setBusy(true);
    const r = await api<Guest>(`/api/staff/card?code=${encodeURIComponent(code)}`);
    setBusy(false);
    if (r.ok) { setGuest(r.data); setScanned(code.startsWith("LOYALTY:") ? code : null); setVisitDone(null); setJustUsed(null); }
    else if (r.status === 401) signedOut();
    else setMsg({ kind: "bad", text: t(r.error) });
  }, [signedOut, t]);

  const here = places?.branches.find((b) => b.id === branchId) ?? null;
  const partner = here?.kind === "partner";
  const mustPick = places !== null && places.branches.length > 1 && !places.fixed && !branchId;
  const next = () => { setGuest(null); setVisitDone(null); setJustUsed(null); setMsg(null); setScanning(true); };
  function pick(id: string | null) { setBranchId(id); save(id); setGuest(null); setVisitDone(null); setMsg(null); }

  async function recordVisit() {
    if (!guest || busy) return;
    setBusy(true); setMsg(null);
    const r = await api<{ visits: number; vouchersIssued: number; guest: Guest }>("/api/staff/visit", { cardId: guest.cardId, branchId });
    setBusy(false);
    if (!r.ok) { if (r.status === 401) signedOut(); else setMsg({ kind: "bad", text: t(r.error) }); return; }
    const unlocked = newVouchers(guest.vouchers, r.data.guest.vouchers).map((v) => (t.lang === "ar" && v.titleAr) || v.title);
    setGuest({ ...r.data.guest, verified: guest.verified });
    setVisitDone({ first: r.data.guest.firstName, visits: r.data.visits, unlocked });
    setMsg({ kind: "ok", text: t("Visit recorded for {name}.", { name: r.data.guest.firstName }) });
  }

  async function redeemGift(v: CardVoucher) {
    if (!guest || busy) return;
    setBusy(true); setMsg(null);
    const r = await api<{ redeemedAt: string; guest: Guest }>("/api/staff/voucher/redeem", { cardId: guest.cardId, cardVoucherId: v.id, branchId, ...(scanned ? { qr: scanned } : {}) });
    setBusy(false);
    if (!r.ok) { if (r.status === 401) signedOut(); else setMsg({ kind: "bad", text: t(r.error) }); return; }
    setGuest({ ...r.data.guest, verified: guest.verified });
    setJustUsed(v.id);
    setMsg({ kind: "ok", text: t("Gift used. It is now marked as used on {name}'s card.", { name: r.data.guest.firstName }) });
  }

  return (
    <div className="tl-scrim tl-scrim-scan" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="tl-scan" role="dialog" aria-modal="true" aria-labelledby="tl-scan-h">
        <header className="tl-sheethead">
          <h2 id="tl-scan-h">{t("Scan card")}</h2>
          <button ref={closeBtn} type="button" className="tl-btn" onClick={onClose}>{t("Close")}</button>
        </header>
        <div className="tl-scanbody staff">
          {msg && <p className={`tl-msg ${msg.kind}`} role={msg.kind === "bad" ? "alert" : "status"}>{msg.text}</p>}
          {mustPick && places ? <BranchPicker branches={places.branches} onPick={pick} /> : !guest ? (
            <>
              <p className="sub">{partner ? t("Scan the guest's card to use their gift.") : t("Scan the QR on the guest's Wallet card, or type the 4-digit code under it.")}</p>
              {scanning ? <div className="panel"><QrScanner onCode={find} onClose={() => setScanning(false)} /></div> : (
                <button className="btn primary st-big tl-camera" type="button" onClick={() => { setMsg(null); setScanning(true); }}>{t("Scan the QR")}</button>
              )}
              <div className="panel st-or">
                <form className="row" onSubmit={(e) => { e.preventDefault(); const c = new FormData(e.currentTarget).get("code"); if (c) void find(String(c)); }}>
                  <label className="field"><span className="lbl">{t("Card code (4 digits)")}</span><input className="in st-code" name="code" inputMode="numeric" pattern="[0-9]{4}|LOYALTY:.+" maxLength={120} placeholder="4827" autoComplete="off" required onChange={(e) => { const v = e.target.value; if (v.startsWith("LOYALTY:")) return; /* a handheld scanner types the QR text, then Enter */ const c = v.replace(/\D/g, ""); if (c.length === 4 && !busy) void find(c); }} /></label>
                  <button className="btn" type="submit" disabled={busy}>{t("Find")}</button>
                </form>
              </div>
            </>
          ) : visitDone ? (
            <VisitResult first={visitDone.first} visits={visitDone.visits} unlocked={visitDone.unlocked} onNext={next} onBack={() => setVisitDone(null)} />
          ) : guest.visitMode ? (
            <VisitSheet guest={guest} branchId={branchId} partner={partner} busy={busy} justUsed={justUsed} canRedeem={Boolean(guest.verified && scanned) || role === "owner" || role === "manager"} onScan={() => { setGuest(null); setMsg(null); setScanning(true); }} onVisit={recordVisit} onRedeem={redeemGift} onDone={next} />
          ) : (
            // Points and stamp cards have their own steps (bill amount, undo) on the staff app; the till only finds the guest.
            <section className="panel st-guest st-sheet">
              <h2 className="st-name">{guest.firstName}</h2>
              <p className="note st-left">{t("Card {code}", { code: guest.code })}</p>
              <a className="btn primary st-big" href="/staff">{t("Open the staff app")}</a>
              <button className="btn" type="button" onClick={next}>{t("Done, next guest")}</button>
            </section>
          )}
        </div>
      </section>
    </div>
  );
}
