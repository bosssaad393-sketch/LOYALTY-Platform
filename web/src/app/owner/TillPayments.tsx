"use client";

import { useState, type FormEvent } from "react";
import { Msg, useGet } from "./ui";
import type { Call, Note } from "./types";
import { useT } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";
import { filsMoney } from "@/lib/format";

// The till's ways to pay (0064): which methods the payment screen shows, vouchers and gift cards with a balance,
// and guests who pay later (debt accounts). Owner only to change.

const METHODS: [string, string][] = [
  ["cash", tx("Cash")], ["card", tx("Card")], ["benefit", tx("Benefit")], ["voucher", tx("Voucher")], ["gift", tx("Gift card")],
  ["debt", tx("Debt (pay later, on a named guest's account)")], ["cheque", tx("Cheque")], ["wallet", tx("Wallet or points")],
];
type Card = { id: string; kind: "voucher" | "gift"; code: string; issuedFils: number; balanceFils: number; note: string | null; active: boolean; createdAt: string };
type Account = { id: string; name: string; phone: string | null; balanceFils: number; limitFils: number | null; note: string | null; active: boolean };
type Data = { ready: boolean; methods: Record<string, boolean>; cards: Card[]; accounts: Account[] };
const toFils = (s: string) => { const v = Number(s.replace(",", ".")); return Number.isFinite(v) && v > 0 ? Math.round(v * 1000) : 0; };

export default function TillPayments({ call, isOwner }: { call: Call; isOwner: boolean }) {
  const q = useGet<Data>(call, "/api/owner/payments");
  const t = useT();
  const [note, setNote] = useState<Note | null>(null);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<Card | null>(null);

  async function post<T>(body: unknown): Promise<T | null> {
    setNote(null); setBusy(true);
    const r = await call<T>("/api/owner/payments", "POST", body);
    setBusy(false);
    if (r.ok) return r.data;
    if (r.status !== 401) setNote({ kind: "bad", text: t(r.error) });
    return null;
  }

  async function saveMethods(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const methods = Object.fromEntries(METHODS.map(([k]) => [k, k === "cash" || f.get(`m_${k}`) === "on"]));
    if (await post({ action: "methods", methods })) { setNote({ kind: "ok", text: t("Saved. The till uses it from its next refresh.") }); q.reload(); }
  }
  async function issue(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const amountFils = toFils(String(f.get("amount") ?? ""));
    if (!amountFils) { setNote({ kind: "bad", text: t("Check the amount.") }); return; }
    const r = await post<{ card: Card }>({ action: "issue", kind: f.get("kind") === "gift" ? "gift" : "voucher", amountFils, note: String(f.get("note") ?? "") });
    if (r) { setFresh(r.card); form.reset(); q.reload(); }
  }
  async function addAcc(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const limit = String(f.get("limit") ?? "").trim();
    const r = await post({ action: "account", name: String(f.get("name") ?? ""), phone: String(f.get("phone") ?? ""), limitFils: limit ? toFils(limit) : null, note: String(f.get("note") ?? "") });
    if (r) { form.reset(); setNote({ kind: "ok", text: t("Account added.") }); q.reload(); }
  }

  const d = q.data;
  return (
    <section className="ow-panel" style={{ marginTop: 16 }} aria-labelledby="ow-h-pay">
      <h2 className="ow-h" id="ow-h-pay">{t("Till: ways to pay")}</h2>
      {q.error && <p className="ow-note">{t(q.error)}</p>}
      {d && !d.ready && <p className="ow-note">{t("Payment methods need the till update on the database first (migration 0064).")}</p>}
      {d && (
        <form onSubmit={saveMethods}>
          <fieldset className="ow-field">
            <legend className="ow-lbl">{t("Ways to pay on the payment screen")}</legend>
            {METHODS.map(([k, label]) => (
              <label key={k} style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 44 }}>
                <input type="checkbox" name={`m_${k}`} defaultChecked={d.methods[k]} disabled={!isOwner || k === "cash"} />
                <span>{t(label)}</span>
              </label>
            ))}
          </fieldset>
          <p className="ow-note">{t("Cash is always on. Tips are kept apart from sales and shown on the X and Z reports.")}</p>
          {isOwner && <div className="ow-actions"><button className="ow-btn primary" type="submit" disabled={busy}>{t("Save ways to pay")}</button></div>}
        </form>
      )}

      {d?.ready && (
        <>
          <h3 className="ow-lbl" style={{ marginTop: 20 }}>{t("Vouchers and gift cards")}</h3>
          {isOwner && (
            <form className="ow-grid ow-c2" onSubmit={issue} style={{ alignItems: "end" }}>
              <label className="ow-field"><span className="ow-lbl">{t("Kind")}</span>
                <select className="ow-in" name="kind" defaultValue="voucher"><option value="voucher">{t("Voucher")}</option><option value="gift">{t("Gift card")}</option></select>
              </label>
              <label className="ow-field"><span className="ow-lbl">{t("Amount (BHD)")}</span><input className="ow-in" dir="ltr" name="amount" inputMode="decimal" required /></label>
              <label className="ow-field"><span className="ow-lbl">{t("Note (who it is for)")}</span><input className="ow-in" name="note" maxLength={120} /></label>
              <div className="ow-actions"><button className="ow-btn primary" type="submit" disabled={busy}>{t("Issue")}</button></div>
            </form>
          )}
          {fresh && <p className="ow-note" role="status">{t("New code {code} for {money}. Write it on the voucher or card.", { code: fresh.code, money: filsMoney(fresh.balanceFils) })}</p>}
          {d.cards.length === 0 ? <p className="ow-note">{t("None issued yet.")}</p> : (
            <ul className="ow-list">
              {d.cards.map((c) => (
                <li key={c.id} className="ow-item">
                  <span className="ow-item-main"><b dir="ltr">{c.code}</b> · {c.kind === "gift" ? t("Gift card") : t("Voucher")}{c.note ? ` · ${c.note}` : ""}{!c.active ? ` · ${t("Off")}` : ""}</span>
                  <span className="ow-item-side ow-fig">{t("{left} left of {issued}", { left: filsMoney(c.balanceFils), issued: filsMoney(c.issuedFils) })}</span>
                  {isOwner && <button type="button" className="ow-btn" disabled={busy} onClick={async () => { if (await post({ action: "card", id: c.id, active: !c.active })) q.reload(); }}>{c.active ? t("Switch off") : t("Switch on")}</button>}
                </li>
              ))}
            </ul>
          )}

          <h3 className="ow-lbl" style={{ marginTop: 20 }}>{t("Guests who pay later (debt)")}</h3>
          <p className="ow-note">{t("Putting a bill on an account needs a manager's PIN. The guest pays it back at the till, on the Shift screen.")}</p>
          {isOwner && (
            <form className="ow-grid ow-c2" onSubmit={addAcc} style={{ alignItems: "end" }}>
              <label className="ow-field"><span className="ow-lbl">{t("Guest name")}</span><input className="ow-in" name="name" minLength={2} maxLength={80} required /></label>
              <label className="ow-field"><span className="ow-lbl">{t("Mobile")}</span><input className="ow-in" dir="ltr" name="phone" inputMode="tel" maxLength={20} /></label>
              <label className="ow-field"><span className="ow-lbl">{t("Limit (BHD), empty = none")}</span><input className="ow-in" dir="ltr" name="limit" inputMode="decimal" /></label>
              <label className="ow-field"><span className="ow-lbl">{t("Note")}</span><input className="ow-in" name="note" maxLength={120} /></label>
              <div className="ow-actions"><button className="ow-btn primary" type="submit" disabled={busy}>{t("Add account")}</button></div>
            </form>
          )}
          {d.accounts.length === 0 ? <p className="ow-note">{t("No accounts yet.")}</p> : (
            <ul className="ow-list">
              {d.accounts.map((a) => (
                <li key={a.id} className="ow-item">
                  <span className="ow-item-main"><b>{a.name}</b>{a.phone ? <span dir="ltr"> · {a.phone}</span> : null}{a.limitFils != null ? ` · ${t("limit {money}", { money: filsMoney(a.limitFils) })}` : ""}{!a.active ? ` · ${t("Off")}` : ""}</span>
                  <span className="ow-item-side ow-fig">{t("Owes {money}", { money: filsMoney(a.balanceFils) })}</span>
                  {isOwner && <button type="button" className="ow-btn" disabled={busy} onClick={async () => { if (await post({ action: "accountActive", id: a.id, active: !a.active })) q.reload(); }}>{a.active ? t("Switch off") : t("Switch on")}</button>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <Msg note={note} />
    </section>
  );
}
