"use client";

import { useState, type FormEvent } from "react";
import { Msg, useGet } from "./ui";
import type { Call, Note } from "./types";
import { useT } from "@/lib/uiLang";

type Stats = { ready: boolean; scans30: number; joined: number; cameBack: number; offer: string | null };

/**
 * The delivery-bag card (0058): a QR card for every Talabat and Keeta bag, to turn delivery guests into the venue's own.
 * The owner prints it from the QR kit, may add one line in their own words, and sees what it brings.
 */
export default function BagCard({ call, isOwner }: { call: Call; isOwner: boolean }) {
  const s = useGet<Stats>(call, "/api/owner/bag");
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const offer = String(new FormData(e.currentTarget).get("offer") ?? "");
    setBusy(true); setNote(null);
    const r = await call<Stats>("/api/owner/bag", "POST", { offer });
    setBusy(false);
    if (r.ok) { s.setData(r.data); setNote({ kind: "ok", text: t("Saved.") }); }
    else if (r.status !== 401) setNote({ kind: "bad", text: t(r.error) });
  }

  return (
    <form className="ow-panel" style={{ marginTop: 16 }} onSubmit={save} aria-labelledby="ow-h-bag">
      <h2 className="ow-h" id="ow-h-bag">{t("Delivery bag card")}</h2>
      <p className="ow-note">{t("Put one card in every Talabat and Keeta bag. Its QR opens your own card page, so delivery guests become your own guests.")}</p>
      {s.data && !s.data.ready && <p className="ow-note">{t("The bag card needs the database update first (migration 0058).")}</p>}
      {s.data?.ready && (
        <>
          <dl className="ow-stats" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, margin: "8px 0" }}>
            <div><dt className="ow-lbl">{t("Scans, last 30 days")}</dt><dd style={{ font: "600 24px/1.2 var(--serif)", margin: 0 }}>{s.data.scans30}</dd></div>
            <div><dt className="ow-lbl">{t("Joined from a bag")}</dt><dd style={{ font: "600 24px/1.2 var(--serif)", margin: 0 }}>{s.data.joined}</dd></div>
            <div><dt className="ow-lbl">{t("Came back to visit")}</dt><dd style={{ font: "600 24px/1.2 var(--serif)", margin: 0 }}>{s.data.cameBack}</dd></div>
          </dl>
          <label className="ow-field">
            <span className="ow-lbl">{t("Your line on the card (optional, your own offer in your words)")}</span>
            <input className="ow-in" name="offer" maxLength={120} defaultValue={s.data.offer ?? ""} disabled={!isOwner} dir="auto" />
          </label>
          <div className="ow-actions">
            {isOwner && <button className="ow-btn" type="submit" disabled={busy}>{busy ? t("Saving…") : t("Save")}</button>}
            <a className="ow-btn primary" href="/owner/qr-kit?kind=bag" target="_blank" rel="noreferrer">{t("Print bag cards")}</a>
          </div>
        </>
      )}
      <Msg note={note} />
    </form>
  );
}
