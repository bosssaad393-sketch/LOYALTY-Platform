"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

// "Your number is your card" (2026-12-15): first name + mobile on the table's own page. The phone then remembers the card
// and every paid bill counts by itself. The Wallet card is still there from the card link for guests who want it.

type Props<T> = { token: string; venueSlug: string; shared: boolean; onJoined: (tab: T) => void };
const KNOWN = ["already_member", "bad_mobile", "incomplete", "full_form", "too_many"] as const;

export default function QuickJoin<T>({ token, venueSlug, shared, onJoined }: Props<T>) {
  const t = useTranslations("table.quick");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [terms, setTerms] = useState(false);
  const [news, setNews] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !mobile.trim() || !terms) { setError("incomplete"); return; }
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/table/${token}/join`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: name.trim(), mobile: mobile.trim(), dial: "+973", terms: true, news }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;
    setBusy(false);
    if (res?.ok && data?.tab) { onJoined(data.tab as T); return; }
    setError(KNOWN.includes(data?.error) ? data.error : "failed");
  }

  if (!open) {
    return (
      <button type="button" className="tb-card tb-quick" onClick={() => setOpen(true)}>
        <b>{t("title")}</b>
        <small>{shared ? t("shareSub") : t("sub")}</small>
      </button>
    );
  }
  return (
    <form className="tb-card tb-quickform" onSubmit={save} noValidate>
      <b>{t("title")}</b>
      <label>{t("name")}<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" maxLength={80} required /></label>
      <label>{t("mobile")}<span className="tb-dial"><span dir="ltr">+973</span><input value={mobile} onChange={(e) => setMobile(e.target.value)} inputMode="tel" autoComplete="tel-national" dir="ltr" maxLength={30} required /></span></label>
      <label className="tb-check"><input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} /> {t("terms")} · <a href={`/join/${venueSlug}/terms`} target="_blank" rel="noopener">{t("termsLink")}</a></label>
      <label className="tb-check"><input type="checkbox" checked={news} onChange={(e) => setNews(e.target.checked)} /> {t("news")}</label>
      {error && <p className="tb-quickerr" role="alert">{t(`errors.${error}` as "errors.failed")}</p>}
      <button type="submit" className="btn primary" disabled={busy}>{busy ? t("going") : t("go")}</button>
      <a className="tb-link" href={`/join/${venueSlug}`} target="_blank" rel="noopener">{t("full")}</a>
    </form>
  );
}
