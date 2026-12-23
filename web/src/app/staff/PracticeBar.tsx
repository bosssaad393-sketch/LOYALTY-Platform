"use client";

import { useState } from "react";
import { useT } from "@/lib/uiLang";

/**
 * On a practice or demo deployment, across the top of the staff screens: nothing here is real, and Start again puts the
 * sample back as it was (two taps). Never shown on a real deployment.
 */
export default function PracticeBar({ kind }: { kind: "practice" | "demo" }) {
  const t = useT();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  async function reset() {
    if (!armed) { setArmed(true); return; }
    setBusy(true);
    const r = await fetch("/api/staff/practice/reset", { method: "POST" }).catch(() => null);
    setBusy(false); setArmed(false);
    if (r?.ok) window.location.reload();
  }
  return (
    <div className="practice-bar" role="note">
      <b>{kind === "practice" ? t("Practice") : t("Demo")}</b>
      <span>{t("Nothing here is real: orders, payments and prints are not kept.")}</span>
      <button type="button" onClick={reset} disabled={busy}>{armed ? t("Tap again to start over") : t("Start again")}</button>
    </div>
  );
}
