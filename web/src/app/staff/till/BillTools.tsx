"use client";

import { useState } from "react";
import { filsMoney } from "@/lib/format";
import { useT, type T } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";
import { changeFor, splitEven } from "@/lib/till/money";
import type { BoardData, BoardTab } from "./tillState";

// The bill's tools on the till (migration 0048), one module so it can grow or be taken out on its own:
// the bill with VAT, discounts and voids (manager PIN), split and part payments with cash change, and print.
// Each tool shows only when the venue has it switched on (lib/till/features.ts).

const money = filsMoney;
const toFils = (s: string) => {
  const v = Number(s.replace(",", "."));
  return Number.isFinite(v) && v > 0 ? Math.round(v * 1000) : 0;
};
const DISCOUNT_WHY = [tx("Regular guest"), tx("Staff meal"), tx("Complaint"), tx("Manager's choice")];
const VOID_WHY = [tx("Wrong order"), tx("Guest changed mind"), tx("Quality problem"), tx("Sold out")];
const PERCENTS = [5, 10, 15, 20, 50];
type Tool = "discount" | "void" | "split" | null;
type Act = (path: string, body: unknown) => Promise<boolean>;

const dish = (t: T, x: { name: string; nameAr?: string | null }) => (t.lang === "ar" && x.nameAr) || x.name;

export default function BillTools({ tab, till, act, isManager, payDisabled }: { tab: BoardTab; till: NonNullable<BoardData["till"]>; act: Act; isManager: boolean; payDisabled: boolean }) {
  const t = useT();
  const [tool, setTool] = useState<Tool>(null);
  const f = till.features;
  const bill = tab.bill;
  const adj = tab.adjustments ?? [];
  const showSum = bill && (bill.voidFils > 0 || bill.discountFils > 0 || bill.rateBp != null);

  return (
    <div className="bt">
      {showSum && bill && (
        <dl className="bt-sum">
          {(bill.voidFils > 0 || bill.discountFils > 0) && <><dt>{t("Subtotal")}</dt><dd>{money(bill.subtotalFils)}</dd></>}
          {bill.voidFils > 0 && <><dt>{t("Voided")}</dt><dd>−{money(bill.voidFils)}</dd></>}
          {bill.discountFils > 0 && <><dt>{t("Discount")}</dt><dd>−{money(bill.discountFils)}</dd></>}
          {bill.rateBp != null && <><dt>{bill.inclusive ? t("VAT {p}% included", { p: bill.rateBp / 100 }) : t("VAT {p}% added", { p: bill.rateBp / 100 })}</dt><dd>{money(bill.vatFils)}</dd></>}
        </dl>
      )}
      {adj.length > 0 && (
        <ul className="bt-adj">
          {adj.map((a) => (
            <li key={a.id}>
              <span>
                {a.kind === "void" ? t("Void: {n}× {dish}", { n: a.qty ?? 1, dish: a.itemName ?? "" }) : a.percentBp ? t("Discount {p}%", { p: a.percentBp / 100 }) : t("Discount {money}", { money: money(a.amountFils ?? 0) })}
                <small>{t(a.reason)}</small>
              </span>
              <RemoveAdj id={a.id} act={act} isManager={isManager} />
            </li>
          ))}
        </ul>
      )}
      {tab.tillPaid && tab.tillPaid.length > 0 && (
        <ul className="bt-adj">
          {tab.tillPaid.map((p) => <li key={p.id}><span>{t("Paid {money} by {method}", { money: money(p.amountFils), method: t(METHOD[p.method] ?? p.method) })}</span></li>)}
        </ul>
      )}

      <div className="bt-tools" role="group" aria-label={t("Bill tools")}>
        {f.discounts && <button type="button" className={`bt-chip${tool === "discount" ? " on" : ""}`} onClick={() => setTool(tool === "discount" ? null : "discount")}>{t("Discount")}</button>}
        {f.voids && (tab.lines ?? []).length > 0 && <button type="button" className={`bt-chip${tool === "void" ? " on" : ""}`} onClick={() => setTool(tool === "void" ? null : "void")}>{t("Void dish")}</button>}
        {f.split && <button type="button" className={`bt-chip${tool === "split" ? " on" : ""}`} disabled={payDisabled || tab.balanceFils <= 0} onClick={() => setTool(tool === "split" ? null : "split")}>{t("Split or part pay")}</button>}
        {f.receipts && <a className="bt-chip" href={`/staff/receipt/${tab.id}?print=1`} target="_blank" rel="noopener">{t("Print bill")}</a>}
      </div>

      {tool === "discount" && <DiscountForm tab={tab} act={act} isManager={isManager} done={() => setTool(null)} />}
      {tool === "void" && <VoidForm tab={tab} act={act} isManager={isManager} done={() => setTool(null)} />}
      {tool === "split" && <SplitForm tab={tab} act={act} done={() => setTool(null)} />}
    </div>
  );
}

const METHOD: Record<string, string> = { cash: tx("Cash"), card: tx("Card"), benefit: tx("Benefit"), talabat: tx("Talabat"), keeta: tx("Keeta") };

/** A manager's PIN box, only for staff who are not managers themselves. */
function PinField({ isManager, value, onChange }: { isManager: boolean; value: string; onChange: (v: string) => void }) {
  const t = useT();
  if (isManager) return null;
  return (
    <label className="tl-whyfield">
      <span>{t("Manager's PIN")}</span>
      <input type="password" inputMode="numeric" autoComplete="off" pattern="\d*" maxLength={8} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))} />
    </label>
  );
}

function Reasons({ list, value, onChange }: { list: string[]; value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <div className="tl-whychips">
      {list.map((r) => <button key={r} type="button" className={`bt-chip${value === r ? " on" : ""}`} onClick={() => onChange(r)}>{t(r)}</button>)}
    </div>
  );
}

function DiscountForm({ tab, act, isManager, done }: { tab: BoardTab; act: Act; isManager: boolean; done: () => void }) {
  const t = useT();
  const [percent, setPercent] = useState<number | null>(10);
  const [amount, setAmount] = useState("");
  const [why, setWhy] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const amountFils = toFils(amount);
  const ready = (percent != null || amountFils > 0) && why.trim().length >= 3 && (isManager || pin.length >= 4);
  async function go() {
    setBusy(true);
    const ok = await act("adjust", { kind: "discount", tabId: tab.id, ...(percent != null ? { percentBp: percent * 100 } : { amountFils }), reason: why.trim(), ...(isManager ? {} : { pin }) });
    setBusy(false);
    if (ok) done();
  }
  return (
    <form className="tl-why" onSubmit={(e) => { e.preventDefault(); if (ready) void go(); }}>
      <div className="tl-whychips">
        {PERCENTS.map((p) => <button key={p} type="button" className={`bt-chip${percent === p ? " on" : ""}`} onClick={() => { setPercent(p); setAmount(""); }}>{p}%</button>)}
      </div>
      <label className="tl-whyfield">
        <span>{t("Or an amount (BHD)")}</span>
        <input inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setPercent(null); }} placeholder="1.000" />
      </label>
      <Reasons list={DISCOUNT_WHY} value={why} onChange={setWhy} />
      <label className="tl-whyfield"><span>{t("Reason")}</span><input value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} /></label>
      <PinField isManager={isManager} value={pin} onChange={setPin} />
      <div className="tl-whyacts">
        <button type="button" className="tl-btn" onClick={done}>{t("Keep")}</button>
        <button type="submit" className="tl-btn tl-do" disabled={!ready || busy}>{t("Give discount")}</button>
      </div>
    </form>
  );
}

function VoidForm({ tab, act, isManager, done }: { tab: BoardTab; act: Act; isManager: boolean; done: () => void }) {
  const t = useT();
  const lines = tab.lines ?? [];
  const [pick, setPick] = useState(0);
  const [qty, setQty] = useState(1);
  const [why, setWhy] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const line = lines[pick];
  const ready = !!line && why.trim().length >= 3 && (isManager || pin.length >= 4);
  async function go() {
    if (!line) return;
    setBusy(true);
    const ok = await act("adjust", { kind: "void", tabId: tab.id, itemName: line.name, priceFils: line.priceFils, qty, reason: why.trim(), ...(isManager ? {} : { pin }) });
    setBusy(false);
    if (ok) done();
  }
  return (
    <form className="tl-why" onSubmit={(e) => { e.preventDefault(); if (ready) void go(); }}>
      <label className="tl-whyfield">
        <span>{t("Dish")}</span>
        <select value={pick} onChange={(e) => { setPick(Number(e.target.value)); setQty(1); }}>
          {lines.map((l, i) => <option key={`${l.name}|${l.priceFils}`} value={i}>{l.qty}× {dish(t, l)} · {money(l.priceFils)}</option>)}
        </select>
      </label>
      {line && line.qty > 1 && (
        <div className="tl-whychips">
          {Array.from({ length: Math.min(line.qty, 6) }, (_, i) => i + 1).map((n) => <button key={n} type="button" className={`bt-chip${qty === n ? " on" : ""}`} onClick={() => setQty(n)}>{n}×</button>)}
        </div>
      )}
      <Reasons list={VOID_WHY} value={why} onChange={setWhy} />
      <label className="tl-whyfield"><span>{t("Reason")}</span><input value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} /></label>
      <PinField isManager={isManager} value={pin} onChange={setPin} />
      <div className="tl-whyacts">
        <button type="button" className="tl-btn" onClick={done}>{t("Keep")}</button>
        <button type="submit" className="tl-btn tl-do" disabled={!ready || busy}>{line ? t("Void {money}", { money: money(line.priceFils * qty) }) : t("Void dish")}</button>
      </div>
    </form>
  );
}

/** Take part of the bill now: an even share, or any amount. Cash shows the change to give back. */
function SplitForm({ tab, act, done }: { tab: BoardTab; act: Act; done: () => void }) {
  const t = useT();
  const [method, setMethod] = useState<"cash" | "card" | "benefit">("cash");
  const [ways, setWays] = useState(2);
  const [custom, setCustom] = useState("");
  const [given, setGiven] = useState("");
  const [busy, setBusy] = useState(false);
  const share = splitEven(tab.balanceFils, ways)[0];
  const amountFils = custom ? toFils(custom) : share;
  const givenFils = method === "cash" && given ? toFils(given) : null;
  const change = changeFor(amountFils, givenFils);
  const ready = amountFils > 0 && amountFils <= tab.balanceFils && change != null;
  const notes = [amountFils, ...[1000, 5000, 10000, 20000].filter((n) => n > amountFils).slice(0, 3)];
  async function go() {
    setBusy(true);
    const ok = await act("pay", { tabId: tab.id, method, amountFils, ...(givenFils ? { tenderedFils: givenFils } : {}) });
    setBusy(false);
    if (ok) done();
  }
  return (
    <form className="tl-why" onSubmit={(e) => { e.preventDefault(); if (ready) void go(); }}>
      <p className="tl-sub">{t("Left to pay {money}", { money: money(tab.balanceFils) })}</p>
      <div className="tl-whychips">
        {[2, 3, 4, 5, 6].map((n) => <button key={n} type="button" className={`bt-chip${!custom && ways === n ? " on" : ""}`} onClick={() => { setWays(n); setCustom(""); }}>{t("{n} ways", { n })}</button>)}
      </div>
      <label className="tl-whyfield">
        <span>{t("Or this amount (BHD)")}</span>
        <input inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={money(share)} />
      </label>
      <div className="tl-whychips" role="group" aria-label={t("Paid by")}>
        {(["cash", "card", "benefit"] as const).map((m) => <button key={m} type="button" className={`bt-chip${method === m ? " on" : ""}`} onClick={() => setMethod(m)}>{t(METHOD[m])}</button>)}
      </div>
      {method === "cash" && (
        <>
          <div className="tl-whychips">
            {notes.map((n) => <button key={n} type="button" className={`bt-chip${givenFils === n ? " on" : ""}`} onClick={() => setGiven(String(n / 1000))}>{n === amountFils ? t("Exact") : money(n)}</button>)}
          </div>
          <label className="tl-whyfield"><span>{t("Cash given (BHD)")}</span><input inputMode="decimal" value={given} onChange={(e) => setGiven(e.target.value)} /></label>
          {givenFils != null && <p className={`bt-change${change == null ? " bad" : ""}`}>{change == null ? t("Less than the amount") : t("Change {money}", { money: money(change) })}</p>}
        </>
      )}
      <div className="tl-whyacts">
        <button type="button" className="tl-btn" onClick={done}>{t("Keep")}</button>
        <button type="submit" className="tl-btn tl-do" disabled={!ready || busy}>{amountFils === tab.balanceFils ? t("Take {money} and close", { money: money(amountFils) }) : t("Take {money}", { money: money(amountFils) })}</button>
      </div>
    </form>
  );
}

function RemoveAdj({ id, act, isManager }: { id: string; act: Act; isManager: boolean }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [pin, setPin] = useState("");
  if (isManager) return <button type="button" className="tl-quiet" onClick={() => void act("adjust/remove", { id })}>{t("Undo")}</button>;
  if (!asking) return <button type="button" className="tl-quiet" onClick={() => setAsking(true)}>{t("Undo")}</button>;
  return (
    <span className="bt-pin">
      <input aria-label={t("Manager's PIN")} type="password" inputMode="numeric" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
      <button type="button" className="tl-quiet" disabled={pin.length < 4} onClick={async () => { if (await act("adjust/remove", { id, pin })) setAsking(false); }}>{t("Undo")}</button>
    </span>
  );
}
