"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import "@/components/door.css";

type State = { kind: "idle" | "busy" | "done" } | { kind: "bad"; text: string };

/** Members only (the page shows it only to a phone that remembers this venue's card; the route checks again). */
export default function FeedbackForm({ venue, reviewUrl = null, table, member = false }: { venue: string; reviewUrl?: string | null; /** The table's code, when sent from a table's page. */ table?: string; /** This phone holds the venue's card: its name is known, so no contact boxes. */ member?: boolean }) {
  const t = useTranslations("door");
  const [rating, setRating] = useState(0);
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  // The review filter: 4 or 5 stars go on to the venue's Google review page; 1 to 3 stay private, for the owner only.
  const toGoogle = rating >= 4 && !!reviewUrl;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!rating) return setState({ kind: "bad", text: t("fbPick") });
    setState({ kind: "busy" });
    // Copy their words now, while the tap still counts, so they can paste them on Google.
    if (toGoogle && message.trim()) navigator.clipboard?.writeText(message.trim()).catch(() => {});
    try {
      const r = await fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ venue, rating, message, ...(table ? { table } : {}), ...(!member && name.trim() ? { name: name.trim() } : {}), ...(!member && phone.trim() ? { phone: phone.trim() } : {}) }) });
      if (r.ok) {
        setState({ kind: "done" });
        if (toGoogle) setTimeout(() => window.location.assign(reviewUrl!), 1200);
        return;
      }
      setState({ kind: "bad", text: r.status === 429 ? t("fbLimit") : r.status === 400 && phone.trim() ? t("fbPhoneBad") : r.status === 403 ? t("fbMembers") : t("fbError") });
    } catch {
      setState({ kind: "bad", text: t("fbError") });
    }
  }

  if (state.kind === "done") {
    // 4-5 stars: on to Google (the page opens by itself; the button is there if it does not). 1-3: private, owner only.
    return (
      <div className="panel">
        <p className="door-msg ok" role="status">{toGoogle ? t("fbOpening") : t("fbThanks")}</p>
        {toGoogle && message.trim() && <p className="door-msg">{t("fbCopied")}</p>}
        {toGoogle && <a className="btn primary" href={reviewUrl!}>{t("fbReview")}</a>}
      </div>
    );
  }

  return (
    <form className="panel" onSubmit={send}>
      <fieldset className="door-stars" role="radiogroup">
        <legend>{t("fbRate")}</legend>
        {[1, 2, 3, 4, 5].map((i) => (
          <button key={i} type="button" className="door-star" role="radio" aria-checked={i <= rating} aria-label={t("fbStar", { n: i })} onClick={() => setRating(i)}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill={i <= rating ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8L12 3.6z" /></svg>
          </button>
        ))}
      </fieldset>
      <textarea className="door-text" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={600} placeholder={t("fbPlaceholder")} aria-label={t("fbPlaceholder")} />
      {!member && (
        <div className="door-contact">
          <p className="door-msg">{t("fbContact")}</p>
          <input className="door-text door-line" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" dir="auto" placeholder={t("fbName")} aria-label={t("fbName")} />
          <input className="door-text door-line" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={24} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" placeholder={t("fbPhone")} aria-label={t("fbPhone")} />
        </div>
      )}
      <button className="btn primary" type="submit" disabled={state.kind === "busy"}>{state.kind === "busy" ? t("fbSending") : toGoogle ? t("fbSendGoogle") : t("fbSend")}</button>
      <div role="alert">{state.kind === "bad" && <p className="door-msg bad">{state.text}</p>}</div>
    </form>
  );
}
