"use client";

import { useId, useState, type FormEvent } from "react";
import { MAX_SCHEDULES, SCHEDULE_MAX_CHARS, type OfferSchedule } from "@/lib/offerSchedules";
import { n } from "./format";
import { Confirm, Msg, useGet } from "./ui";
import type { Call, Note, Segment } from "./types";
import { tx } from "@/lib/uiArabic";
import { useT, type T } from "@/lib/uiLang";

const DAYS = [tx("Sunday"), tx("Monday"), tx("Tuesday"), tx("Wednesday"), tx("Thursday"), tx("Friday"), tx("Saturday")];
const GROUPS: Segment[] = ["all", "quiet", "regulars", "new"];
const GROUP_LABEL: Record<Segment, string> = {
  all: tx("Everyone who agreed"),
  quiet: tx("Not seen for 30 days or more"),
  regulars: tx("Regulars: 5 visits or more"),
  new: tx("New: joined in the last 30 days"),
};

const dayList = (days: number[], t: T) => (days.length === 7 ? t("Every day") : days.map((d) => t(DAYS[d])).join(t.lang === "ar" ? "، " : ", "));

function lastLine(s: OfferSchedule, t: T): string {
  if (!s.lastSentOn) return t("Not sent yet");
  const date = new Date(`${s.lastSentOn}T00:00:00Z`).toLocaleDateString(t.locale, { day: "numeric", month: "short", timeZone: "UTC" });
  return t("Last sent {date} to {n} guests", { date, n: n(s.lastRecipients) });
}

/** Offers: an offer that goes out by itself on the weekdays the owner picks (the quiet-day offer). */
export default function RepeatingOffers({ call, isOwner }: { call: Call; isOwner: boolean }) {
  const t = useT();
  const loaded = useGet<{ schedules: OfferSchedule[] }>(call, "/api/owner/offer-schedules");
  const [message, setMessage] = useState("");
  const [days, setDays] = useState<number[]>([]);
  const [group, setGroup] = useState<Segment>("all");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [target, setTarget] = useState<OfferSchedule | null>(null);
  const ids = { text: useId(), group: useId(), count: useId() };

  const list = loaded.data?.schedules ?? [];
  const full = list.length >= MAX_SCHEDULES;
  const text = message.trim();

  const toggleDay = (d: number) => setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b)));

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setNote(null);
    if (!text) return setNote({ kind: "bad", text: t("Write the offer first.") });
    if (days.length === 0) return setNote({ kind: "bad", text: t("Choose at least one day.") });
    setBusy(true);
    const r = await call<OfferSchedule>("/api/owner/offer-schedules", "POST", { message: text, segment: group, weekdays: days });
    setBusy(false);
    if (!r.ok) {
      if (r.status !== 401) setNote({ kind: "bad", text: t(r.error) });
      return;
    }
    setMessage("");
    setDays([]);
    setGroup("all");
    setNote({ kind: "ok", text: t("Saved. It goes out in the morning on the days you chose.") });
    loaded.reload();
  }

  async function flip(s: OfferSchedule) {
    setNote(null);
    const r = await call<OfferSchedule>(`/api/owner/offer-schedules/${encodeURIComponent(s.id)}`, "PATCH", { enabled: !s.enabled });
    if (r.ok) loaded.setData((prev) => (prev ? { schedules: prev.schedules.map((x) => (x.id === s.id ? r.data : x)) } : prev));
    else if (r.status !== 401) setNote({ kind: "bad", text: t(r.error) });
  }

  async function remove() {
    if (!target) return;
    const s = target;
    setBusy(true);
    const r = await call(`/api/owner/offer-schedules/${encodeURIComponent(s.id)}`, "DELETE");
    setBusy(false);
    setTarget(null);
    if (r.ok) loaded.setData((prev) => (prev ? { schedules: prev.schedules.filter((x) => x.id !== s.id) } : prev));
    else if (r.status !== 401) setNote({ kind: "bad", text: t(r.error) });
  }

  if (!loaded.data || (!isOwner && list.length === 0)) return null;

  return (
    <section className="ow-panel ow-gap-top" aria-labelledby="ow-h-repeat">
      <h2 className="ow-h" id="ow-h-repeat">{t("Repeating offers")}</h2>
      <p className="ow-note">{t("An offer for your quiet days. Write it once, choose the days, and it goes out by itself in the morning to guests who agreed to notifications.")}</p>

      {list.length > 0 && (
        <ul className="ow-list">
          {list.map((s) => (
            <li key={s.id} className={`ow-item ow-offer${s.enabled ? "" : " ow-done"}`}>
              <span className="ow-item-main">
                <b className="ow-wrap" dir="auto">{s.message}</b>
                <small>{dayList(s.weekdays, t)} · {t(GROUP_LABEL[s.segment])}</small>
                <small>{lastLine(s, t)}</small>
              </span>
              {isOwner ? (
                <span className="ow-item-acts">
                  <button type="button" className="ow-act" aria-pressed={s.enabled} onClick={() => flip(s)}>{s.enabled ? t("On") : t("Off")}</button>
                  <button type="button" className="ow-act quiet" onClick={() => { setNote(null); setTarget(s); }}>{t("Remove")}</button>
                </span>
              ) : (
                <span className="ow-item-acts ow-item-state"><em className="ow-tag quiet">{s.enabled ? t("On") : t("Off")}</em></span>
              )}
            </li>
          ))}
        </ul>
      )}

      {isOwner && !full && (
        <form onSubmit={add}>
          <div className="ow-field">
            <label className="ow-lbl" htmlFor={ids.text}>{t("The offer")}</label>
            <textarea className="ow-in" dir="auto" id={ids.text} rows={3} maxLength={SCHEDULE_MAX_CHARS} value={message} placeholder={t("Monday lunch: a pot of tea with every main dish.")} aria-describedby={ids.count} autoComplete="off" onChange={(e) => { setNote(null); setMessage(e.target.value); }} />
            <p className="ow-note ow-count" id={ids.count}>{t("{n} of {limit} characters.", { n: text.length, limit: SCHEDULE_MAX_CHARS })}</p>
          </div>
          <div className="ow-field">
            <span className="ow-lbl">{t("Days it goes out")}</span>
            <div className="ow-chips" role="group" aria-label={t("Days it goes out")}>
              {DAYS.map((d, i) => (
                <button key={d} type="button" className="ow-pill" aria-pressed={days.includes(i)} onClick={() => { setNote(null); toggleDay(i); }}>{t(d)}</button>
              ))}
            </div>
          </div>
          <div className="ow-field">
            <label className="ow-lbl" htmlFor={ids.group}>{t("Who gets it")}</label>
            <select className="ow-in ow-select" id={ids.group} value={group} onChange={(e) => setGroup(e.target.value as Segment)}>
              {GROUPS.map((g) => <option key={g} value={g}>{t(GROUP_LABEL[g])}</option>)}
            </select>
          </div>
          <div className="ow-actions"><button type="submit" className="ow-btn primary" disabled={busy}>{busy ? t("Saving…") : t("Save repeating offer")}</button></div>
        </form>
      )}
      {isOwner && full && <p className="ow-note">{t("You have {n} repeating offers, the most a business can keep. Remove one to add another.", { n: MAX_SCHEDULES })}</p>}
      <Msg note={note} />
      <p className="ow-note">{t("Each one shows in Sent offers when it goes out, and you can withdraw it there. When the same words are still on the cards from last time, the date is added so guests are alerted again.")}</p>

      {target && (
        <Confirm title={t("Remove this repeating offer?")} confirmLabel={busy ? t("Removing…") : t("Remove it")} cancelLabel={t("Not yet")} danger busy={busy} onConfirm={remove} onClose={() => setTarget(null)}>
          <p className="ow-quote" dir="auto">{target.message}</p>
          <p className="ow-note ow-dialog-text">{t("It stops going out. Offers it already sent stay on the cards until they run out or you withdraw them.")}</p>
        </Confirm>
      )}
    </section>
  );
}
