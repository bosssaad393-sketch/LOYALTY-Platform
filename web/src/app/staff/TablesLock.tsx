"use client";

import { useState } from "react";
import { useT } from "@/lib/uiLang";
import { closeBoard, markOpen, unlockTables } from "./boardWire";
import { openOffline, STAFF_DIGITS } from "./offlinePin";
import "./tablesLock.css";

/**
 * The PIN screen in front of the tables board and the till (lib/boardLock.ts). Any PIN of this venue's team opens it
 * for 15 minutes, renewed while the screen stays open. The server decides; this only asks. Only when no server answers
 * does the device decide itself, from the PINs the server took on it before (offlinePin.ts).
 */
export default function TablesLock({ venue, onOpen }: { venue: string; onOpen: (/** Opened with no server to ask. */ offline: boolean) => void }) {
  const t = useT();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    const res = await unlockTables(pin);
    const offline = !res || res.status >= 500;
    const local = offline ? await openOffline(pin) : null;
    setBusy(false);
    setPin("");
    if (local && local !== "ok") { setError(local === "locked" ? t("Too many tries. Please wait a few minutes and try again.") : pin.length > STAFF_DIGITS ? t("With no internet, use a 4-digit staff PIN.") : t("That PIN is not right, or it has not been used on this device yet.")); return; }
    if (res?.status === 401) { window.location.assign("/staff"); return; }
    if (!offline && !res.ok) { const d = await res.json().catch(() => ({})); setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); return; }
    markOpen(pin);
    onOpen(offline);
  }

  return (
    <main className="app tlock" dir={t.dir} lang={t.lang}>
      <form className="tlock-box" onSubmit={open}>
        <p className="tlock-venue">{venue}</p>
        <h1 className="tlock-title">{t("Tables are locked")}</h1>
        <p className="tlock-hint">{t("Enter your PIN to open them.")}</p>
        <input className="in tlock-pin" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{4,6}" maxLength={6} required autoFocus
          aria-label={t("PIN")} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
        <div role="alert">{error && <p className="tlock-error">{error}</p>}</div>
        <button className="btn primary" type="submit" disabled={busy || pin.length < 4}>{busy ? t("Checking…") : t("Open")}</button>
        <a className="tlock-back" href="/staff">{t("Guest cards")}</a>
      </form>
    </main>
  );
}

/** Locks the tables on this browser now. */
export async function lockTables() {
  closeBoard();
  await fetch("/api/staff/board/lock", { method: "POST" }).catch(() => null);
}
