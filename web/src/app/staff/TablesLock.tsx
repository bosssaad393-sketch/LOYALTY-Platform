"use client";

import { useState } from "react";
import { useT } from "@/lib/uiLang";
import "./tablesLock.css";

/**
 * The PIN screen in front of the tables board and the till (lib/boardLock.ts). Any PIN of this venue's team opens it
 * for 15 minutes, renewed while the screen stays open. The server decides; this only asks.
 */
export default function TablesLock({ venue, onOpen }: { venue: string; onOpen: () => void }) {
  const t = useT();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    const res = await fetch("/api/staff/board/unlock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin }) }).catch(() => null);
    setBusy(false);
    setPin("");
    if (!res) { setError(t("No connection. Try again.")); return; }
    if (res.status === 401) { window.location.assign("/staff"); return; }
    if (!res.ok) { const d = await res.json().catch(() => ({})); setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); return; }
    onOpen();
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
  await fetch("/api/staff/board/lock", { method: "POST" }).catch(() => null);
}
