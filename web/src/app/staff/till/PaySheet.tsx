"use client";

import { useEffect, useState } from "react";
import { filsMoney } from "@/lib/format";
import { useT } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";
import { payPreview, fromBalance, splitEven } from "@/lib/till/money";
import { cleanCode, SCREEN_METHODS, TIP_METHODS, type ScreenMethod } from "@/lib/till/payMethods";
import type { BoardData, BoardTab } from "./tillState";
import "./paysheet.css";

// The payment screen (Al Roshinah, 22 Dec 2026, after the Hamster till): ways to pay on the left, what is due and the
// change in the middle, a keypad on the right, Pay and Print & Pay always at the bottom. Part pay and split, tips
// (kept apart from sales), voucher and gift card codes, debt on a guest's account, a gift receipt with no prices.
// No money is taken while the shift is closed: it would be on no X or Z report.

const money = filsMoney;
const toFils = (s: string) => {
  const v = Number(s.replace(",", "."));
  return Number.isFinite(v) && v > 0 ? Math.round(v * 1000) : 0;
};
const asText = (fils: number) => (fils / 1000).toFixed(3);
export const PAY_LABEL: Record<ScreenMethod, string> = {
  cash: tx("Cash"), card: tx("Card"), benefit: tx("Benefit"), voucher: tx("Voucher"), gift: tx("Gift card"), debt: tx("Debt"), cheque: tx("Cheque"), wallet: tx("Wallet"),
};
const NOTES = [1000, 5000, 10000, 20000];
const QUICK_NOTES = [tx("Paid at the counter"), tx("Guest will come back"), tx("Regular guest")];
type Field = "amount" | "given" | "tip";
type Act = (path: string, body: unknown) => Promise<boolean>;
type Account = { id: string; name: string; balanceFils: number; limitFils: number | null };

export default function PaySheet({ tab, till, act, isManager, error, refresh, onClose }: {
  tab: BoardTab; till: NonNullable<BoardData["till"]>; act: Act; isManager: boolean; error: string | null; refresh: () => void; onClose: () => void;
}) {
  const t = useT();
  const on = till.payMethods ?? { cash: true, card: true };
  const methods = SCREEN_METHODS.filter((m) => on[m]);
  const [method, setMethod] = useState<ScreenMethod>(methods[0] ?? "cash");
  const [amount, setAmount] = useState(asText(tab.balanceFils));
  const [given, setGiven] = useState("");
  const [tip, setTip] = useState("");
  const [field, setField] = useState<Field>("amount");
  const [note, setNote] = useState("");
  const [gift, setGift] = useState(false);
  const [code, setCode] = useState("");
  const [card, setCard] = useState<{ code: string; balanceFils: number } | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [account, setAccount] = useState("");
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | { print: boolean }>(null);
  const [busy, setBusy] = useState(false);
  const [float, setFloat] = useState("");

  const noShift = till.features.shifts && !till.shift;
  const splitOn = till.features.split;
  const cash = method === "cash";
  const amountFils = splitOn ? toFils(amount) : tab.balanceFils;
  const tipFils = TIP_METHODS.includes(method) ? toFils(tip) : 0;
  const givenFils = cash && given ? toFils(given) : null;
  const p = payPreview({ balanceFils: tab.balanceFils, amountFils, tipFils, tenderedFils: givenFils, cash });
  const needsCode = method === "voucher" || method === "gift";
  const codeShort = needsCode && (!card || card.balanceFils < amountFils);
  const debtReady = method !== "debt" || (!!account && (isManager || pin.length >= 4));
  const ready = !noShift && !busy && p.error == null && tab.canClose && !codeShort && debtReady;
  const closes = p.leftFils === 0;

  // The guests' accounts, the first time Debt is picked.
  useEffect(() => {
    if (method !== "debt" || accounts) return;
    let live = true;
    fetch("/api/staff/board/tender").then((r) => r.json()).then((d) => { if (live) setAccounts(Array.isArray(d.accounts) ? d.accounts : []); }).catch(() => { if (live) setAccounts([]); });
    return () => { live = false; };
  }, [method, accounts]);

  // Escape closes, as the other sheets do.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { if (confirm) setConfirm(null); else onClose(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [confirm, onClose]);

  const value = { amount, given, tip }[field];
  const setValue = (v: string) => { setConfirm(null); if (field === "amount") setAmount(v); else if (field === "given") setGiven(v); else setTip(v); };
  function key(k: string) {
    if (k === "C") return setValue("");
    if (k === "⌫") return setValue(value.slice(0, -1));
    if (k === "." && value.includes(".")) return;
    if (/\.\d{3}$/.test(value)) return;
    setValue(value + k);
  }
  function pick(m: ScreenMethod) {
    setMethod(m); setConfirm(null); setMsg(null);
    if (m !== "cash" && field === "given") setField("amount");
  }

  async function check() {
    setMsg(null); setCard(null);
    const res = await fetch("/api/staff/board/tender", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "check", kind: method, code: cleanCode(code) }) }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) { setMsg(t(d.error ?? "No connection. Try again.")); return; }
    setCard({ code: d.code, balanceFils: d.balanceFils });
    // The card pays what it can: all of the bill, or what is on it (the rest by another way).
    setAmount(asText(fromBalance(d.balanceFils, tab.balanceFils)));
  }

  async function openShift() {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/staff/shift", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "open", floatFils: float ? Math.max(0, toFils(float)) : 0 }) }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res || !res.ok) { setMsg(t(d.error ?? "No connection. Try again.")); return; }
    refresh();
  }

  async function pay(print: boolean) {
    // The print window opens on the tap itself (a browser blocks one opened later), then shows the receipt.
    const w = print ? window.open("", "_blank") : null;
    setBusy(true); setMsg(null);
    const ok = await act("pay", {
      tabId: tab.id, method, amountFils,
      ...(givenFils ? { tenderedFils: givenFils } : {}),
      ...(tipFils ? { tipFils } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(needsCode ? { code: card?.code ?? cleanCode(code) } : {}),
      ...(method === "debt" ? { accountId: account, ...(isManager ? {} : { pin }) } : {}),
    });
    setBusy(false); setConfirm(null);
    if (!ok) { w?.close(); return; }
    if (w) w.location.href = `/staff/receipt/${tab.id}?print=1${gift ? "&gift=1" : ""}`;
    if (closes) onClose();
  }

  const methodWord = t(PAY_LABEL[method]);
  return (
    <div className="tl-scrim ps-scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="ps" role="dialog" aria-modal="true" aria-labelledby="ps-h">
        <header className="tl-sheethead">
          <h2 id="ps-h">{t("Pay: table {label}", { label: tab.table })}</h2>
          <button type="button" className="tl-btn" onClick={onClose}>{t("Close")}</button>
        </header>

        <div className="ps-body">
          {noShift && (
            <div className="ps-shift" role="alert">
              <p><b>{t("No shift is open.")}</b> {t("Money taken now would be on no X or Z report. Open the shift first.")}</p>
              <div className="ps-row">
                <label className="tl-whyfield ps-float"><span>{t("Cash float (BHD)")}</span><input inputMode="decimal" value={float} placeholder="0.000" onChange={(e) => setFloat(e.target.value)} /></label>
                <button type="button" className="tl-btn tl-do" disabled={busy} onClick={openShift}>{t("Open shift")}</button>
              </div>
            </div>
          )}

          <nav className="ps-methods" aria-label={t("Paid by")}>
            {methods.map((m) => <button key={m} type="button" className={`ps-method${method === m ? " on" : ""}`} aria-pressed={method === m} onClick={() => pick(m)}>{t(PAY_LABEL[m])}</button>)}
          </nav>

          <div className="ps-mid">
            <dl className="ps-due">
              <dt>{t("Left to pay")}</dt><dd className="ps-big">{money(tab.balanceFils)}</dd>
              {tab.paidFils > 0 && <><dt>{t("Paid already")}</dt><dd>{money(tab.paidFils)}</dd></>}
            </dl>

            {splitOn && (
              <>
                <label className={`ps-field${field === "amount" ? " on" : ""}`}>
                  <span>{t("Take now (BHD)")}</span>
                  <input inputMode="decimal" value={amount} onFocus={() => setField("amount")} onChange={(e) => { setConfirm(null); setAmount(e.target.value); }} />
                </label>
                <div className="tl-whychips" role="group" aria-label={t("Split the bill")}>
                  <button type="button" className={`bt-chip${amountFils === tab.balanceFils ? " on" : ""}`} onClick={() => { setAmount(asText(tab.balanceFils)); setConfirm(null); }}>{t("All")}</button>
                  {[2, 3, 4, 5, 6].map((n) => { const s = splitEven(tab.balanceFils, n)[0]; return <button key={n} type="button" className={`bt-chip${amountFils === s && n > 1 && amountFils !== tab.balanceFils ? " on" : ""}`} onClick={() => { setAmount(asText(s)); setConfirm(null); }}>{t("{n} ways", { n })}</button>; })}
                </div>
              </>
            )}

            {cash && (
              <>
                <label className={`ps-field${field === "given" ? " on" : ""}`}>
                  <span>{t("Cash given (BHD)")}</span>
                  <input inputMode="decimal" value={given} onFocus={() => setField("given")} onChange={(e) => { setConfirm(null); setGiven(e.target.value); }} />
                </label>
                <div className="tl-whychips" role="group" aria-label={t("Notes")}>
                  <button type="button" className={`bt-chip${givenFils === amountFils + tipFils ? " on" : ""}`} onClick={() => { setGiven(asText(amountFils + tipFils)); setConfirm(null); }}>{t("Exact")}</button>
                  {NOTES.map((n) => <button key={n} type="button" className={`bt-chip${givenFils === n ? " on" : ""}`} onClick={() => { setGiven(asText(n)); setConfirm(null); }}>{money(n)}</button>)}
                </div>
                <p className={`ps-change${p.error === "short" ? " bad" : ""}`} aria-live="polite">
                  {p.error === "short" ? t("Less than the amount") : <>{t("Change")} <b>{money(p.changeFils)}</b></>}
                </p>
              </>
            )}

            {needsCode && (
              <div className="ps-row">
                <label className="tl-whyfield ps-grow"><span>{method === "gift" ? t("Gift card code") : t("Voucher code")}</span><input dir="ltr" autoCapitalize="characters" value={code} onChange={(e) => { setCode(e.target.value); setCard(null); }} /></label>
                <button type="button" className="tl-btn" disabled={cleanCode(code).length < 4} onClick={check}>{t("Check")}</button>
              </div>
            )}
            {needsCode && card && <p className="tl-sub">{t("On the card: {money}", { money: money(card.balanceFils) })}{card.balanceFils < tab.balanceFils ? ` · ${t("The rest is paid another way.")}` : ""}</p>}

            {method === "debt" && (
              <>
                <label className="tl-whyfield">
                  <span>{t("Guest's account")}</span>
                  <select value={account} onChange={(e) => setAccount(e.target.value)}>
                    <option value="">{accounts == null ? t("Loading…") : accounts.length ? t("Pick the guest") : t("No accounts yet. The owner adds them.")}</option>
                    {(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name} · {t("owes {money}", { money: money(a.balanceFils) })}</option>)}
                  </select>
                </label>
                {!isManager && <label className="tl-whyfield"><span>{t("Manager's PIN")}</span><input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} /></label>}
              </>
            )}

            {TIP_METHODS.includes(method) && (
              <label className={`ps-field small${field === "tip" ? " on" : ""}`}>
                <span>{t("Tip (BHD), not part of the sale")}</span>
                <input inputMode="decimal" value={tip} placeholder="0.000" onFocus={() => setField("tip")} onChange={(e) => { setConfirm(null); setTip(e.target.value); }} />
              </label>
            )}

            <label className="tl-whyfield">
              <span>{method === "cheque" ? t("Cheque number or note") : t("Note")}</span>
              <input maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} dir="auto" />
            </label>
            <div className="tl-whychips">
              {QUICK_NOTES.map((n) => <button key={n} type="button" className={`bt-chip${note === t(n) ? " on" : ""}`} onClick={() => setNote(note === t(n) ? "" : t(n))}>{t(n)}</button>)}
            </div>
            <label className="ps-check"><input type="checkbox" checked={gift} onChange={(e) => setGift(e.target.checked)} /> <span>{t("Gift receipt (no prices)")}</span></label>
          </div>

          <div className="ps-pad" role="group" aria-label={t("Keypad")}>
            {["7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "⌫"].map((k) => <button key={k} type="button" className="ps-key" aria-label={k === "⌫" ? t("Delete") : k} onClick={() => key(k)}>{k}</button>)}
            <button type="button" className="ps-key wide" onClick={() => key("C")}>{t("Clear")}</button>
          </div>
        </div>

        <footer className="ps-foot">
          {(msg || error) && <p className="tl-msg bad" role="alert">{msg ?? error}</p>}
          {!tab.canClose && <p className="tl-sub">{t("A round is still open on this tab.")}</p>}
          {confirm ? (
            <div className="ps-confirm">
              <p>
                {t("Take {money} by {method}", { money: money(amountFils), method: methodWord })}
                {tipFils > 0 ? ` + ${t("tip {money}", { money: money(tipFils) })}` : ""}
                {cash && givenFils ? ` · ${t("Change {money}", { money: money(p.changeFils) })}` : ""}
                {" · "}{closes ? t("This closes the bill.") : t("{money} stays on the bill.", { money: money(p.leftFils) })}
              </p>
              <div className="ps-acts">
                <button type="button" className="tl-btn" onClick={() => setConfirm(null)}>{t("Back")}</button>
                <button type="button" className="tl-btn tl-do ps-go" disabled={!ready} onClick={() => void pay(confirm.print)}>{busy ? t("Paying…") : confirm.print ? t("Confirm, print and pay") : t("Confirm pay")}</button>
              </div>
            </div>
          ) : (
            <div className="ps-acts">
              <span className="ps-sum">{closes ? t("Pay {money}", { money: money(amountFils) }) : t("Take {money}, {left} left", { money: money(amountFils), left: money(Math.max(0, p.leftFils)) })}</span>
              <button type="button" className="tl-btn ps-go" disabled={!ready} onClick={() => setConfirm({ print: false })}>{t("Pay")}</button>
              {till.features.receipts && <button type="button" className="tl-btn tl-do ps-go" disabled={!ready} onClick={() => setConfirm({ print: true })}>{t("Print & Pay")}</button>}
            </div>
          )}
        </footer>
      </section>
    </div>
  );
}
