"use client";

import { useState } from "react";
import { useT } from "@/lib/uiLang";
import { Msg, useGet } from "./ui";
import type { Call, Note } from "./types";
import "./dash.css";

/** HR attendance: the fingerprint clock. HR types its serial number once; the clock then sends every fingerprint here by itself. */
export default function HrDevice({ call }: { call: Call }) {
  const t = useT();
  const res = useGet<{ device: { serial: string; lastSeenAt: string | null } | null }>(call, "/api/owner/hr/device");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [host] = useState(() => (typeof window === "undefined" ? "" : window.location.hostname));
  if (!res.data) return null;
  const d = res.data.device;
  async function save(serial: string | null) {
    setBusy(true);
    const r = await call("/api/owner/hr/device", "POST", { serial });
    setBusy(false);
    if (r.ok) { setNote(null); res.reload(); } else setNote({ kind: "bad", text: t(r.error) });
  }
  return (
    <section className="oo-card rp-card oo-calm rp-wide">
      <div className="oo-card-head"><span className="oo-table">{t("Fingerprint clock")}</span><span className="oo-state">{d ? (d.lastSeenAt ? t("Connected") : t("Waiting for the clock")) : t("Not set up")}</span></div>
      {d ? (
        <>
          <dl className="rp-sum"><div><dt>{t("Serial number")}</dt><dd dir="ltr">{d.serial}</dd></div><div><dt>{t("Last heard from")}</dt><dd dir="ltr">{d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString("en-GB", { timeZone: "Asia/Bahrain", dateStyle: "medium", timeStyle: "short" }) : "—"}</dd></div></dl>
          <div className="ow-actions"><button type="button" className="ow-btn ow-ghost" disabled={busy} onClick={() => save(null)}>{t("Remove the clock")}</button></div>
        </>
      ) : (
        <form className="hr-form" onSubmit={(ev) => { ev.preventDefault(); save(String(new FormData(ev.currentTarget).get("serial") ?? "").trim()); }}>
          <label className="ow-field"><span className="ow-lbl">{t("Serial number (on the clock: Menu, System Info, Device Info)")}</span><input className="ow-in" name="serial" required maxLength={32} pattern="[A-Za-z0-9]{6,32}" dir="ltr" autoComplete="off" /></label>
          <div className="ow-actions"><button className="ow-btn" type="submit" disabled={busy}>{t("Save")}</button></div>
        </form>
      )}
      <Msg note={note} />
      <p className="rp-who">{t("On the clock: Menu, Comm., Cloud Server Setting. Turn Enable Domain Name on, type {host} as the server address, set the port to 443 and turn HTTPS on. Each person's user ID on the clock must be their employee ID number here.", { host })}</p>
    </section>
  );
}
