"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { bahrainTime, bahrainDay, filsMoney } from "@/lib/format";
import { tx } from "@/lib/uiArabic";
import { LangToggle, UiLangProvider, useT, type UiLang } from "@/lib/uiLang";
import "../till/till.css";
import "./shift.css";
import "../console.css";

const money = filsMoney;
const toFils = (s: string) => {
  const v = Number(s.replace(",", "."));
  return Number.isFinite(v) && v >= 0 ? Math.round(v * 1000) : -1;
};
const METHOD: [string, string][] = [["cash", tx("Cash")], ["card", tx("Card")], ["benefit", tx("Benefit")], ["online", tx("Paid online")], ["talabat", tx("Talabat")], ["keeta", tx("Keeta")]];

type Totals = { floatFils: number; byMethod: Record<string, number>; cashInFils: number; cashOutFils: number; expectedCashFils: number; countedCashFils: number | null; overShortFils: number | null; bills: number; salesFils: number; discountFils: number; voidFils: number; vatFils: number };
type Report = { shift: { id: string; zNo: number; openedAt: string; closedAt: string | null; note: string | null }; totals: Totals; moves: { kind: "in" | "out"; amountFils: number; reason: string; at: string }[] };
type Data = { ready: boolean; open: string | null; report: Report | null; past: { id: string; zNo: number; openedAt: string; closedAt: string | null }[]; settled: { id: string; table: string; closedAt: string; method: string | null; receiptNo: number | null; totalFils: number | null }[] };

export default function Shift({ lang = "en", ...props }: { lang?: UiLang; venue: string; isManager: boolean }) {
  return <UiLangProvider lang={lang}><ShiftScreen {...props} /></UiLangProvider>;
}

function ShiftScreen({ venue, isManager }: { venue: string; isManager: boolean }) {
  const t = useT();
  const [data, setData] = useState<Data | null>(null);
  const [view, setView] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (id: string | null = view) => {
    const res = await fetch(`/api/staff/shift${id ? `?id=${id}` : ""}`).catch(() => null);
    if (!res) return setError(t("No connection. Try again."));
    if (res.status === 401 || res.status === 423) return window.location.assign("/staff/till");
    setData(await res.json());
  }, [t, view]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  async function post(body: unknown): Promise<boolean> {
    setBusy(true); setError(null);
    const res = await fetch("/api/staff/shift", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    if (!res) { setError(t("No connection. Try again.")); return false; }
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); return false; }
    await load(view);
    return true;
  }

  const r = data?.report;
  const open = !!r && !r.shift.closedAt;
  return (
    <div className="tl sh">
      <header className="tl-top">
        <span className="tl-venue">{venue} · {t("Shift")}</span>
        <nav className="sh-nav">
          <a className="tl-btn tl-link" href="/staff/till">{t("Back to the till")}</a>
          <LangToggle className="tl-btn tl-link" staff />
        </nav>
      </header>
      <div role="alert">{error && <p className="tl-banner bad">{error}</p>}</div>
      {!data ? <p className="tl-loading">{t("Loading…")}</p> : !data.ready ? (
        <p className="tl-banner">{t("Shifts need the till update on the database first (migration 0048).")}</p>
      ) : (
        <main className="sh-body">
          <section className="sh-main">
            {!data.open && !view && <OpenForm busy={busy} onOpen={(floatFils) => post({ action: "open", floatFils })} />}
            {r && <ReportView report={r} />}
            {open && !view && <CashForm busy={busy} onSave={(kind, amountFils, reason) => post({ action: "cash", kind, amountFils, reason })} />}
            {open && !view && <CloseForm busy={busy} isManager={isManager} expected={r.totals.expectedCashFils} onClose={(countedCashFils, note, pin) => post({ action: "close", countedCashFils, note, ...(pin ? { pin } : {}) })} />}
            {r && <button type="button" className="tl-btn sh-print" onClick={() => window.print()}>{r.shift.closedAt ? t("Print Z report") : t("Print X report")}</button>}
          </section>
          <aside className="sh-side">
            <h2 className="tl-gh">{t("Shifts")}</h2>
            <ul className="sh-list">
              {data.past.map((s) => (
                <li key={s.id}>
                  <button type="button" className={`tl-btn${(view ?? data.open) === s.id ? " on" : ""}`} onClick={() => { const v = s.id === data.open ? null : s.id; setView(v); void load(v); }}>
                    Z{s.zNo} · {bahrainDay(s.openedAt)} {bahrainTime(s.openedAt)}{s.closedAt ? "" : ` · ${t("open")}`}
                  </button>
                </li>
              ))}
            </ul>
            <h2 className="tl-gh">{t("Settled bills (24 h)")}</h2>
            <ul className="sh-list">
              {data.settled.length === 0 && <li className="tl-sub">{t("No bills closed yet.")}</li>}
              {data.settled.map((b) => (
                <li key={b.id} className="sh-bill">
                  <span>{b.receiptNo != null ? `#${b.receiptNo} · ` : ""}{b.table} · {bahrainTime(b.closedAt)}{b.totalFils != null ? ` · ${money(b.totalFils)}` : ""}</span>
                  <a className="tl-quiet" href={`/staff/receipt/${b.id}?print=1`} target="_blank" rel="noopener">{t("Reprint")}</a>
                </li>
              ))}
            </ul>
          </aside>
        </main>
      )}
    </div>
  );
}

function ReportView({ report }: { report: Report }) {
  const t = useT();
  const x = report.totals;
  const closed = !!report.shift.closedAt;
  return (
    <section className="sh-report" aria-label={closed ? t("Z report") : t("X report")}>
      <h2>{closed ? t("Z report {n}", { n: report.shift.zNo }) : t("Shift Z{n} (open) · X report", { n: report.shift.zNo })}</h2>
      <p className="tl-sub">{t("Opened {time}", { time: `${bahrainDay(report.shift.openedAt)} ${bahrainTime(report.shift.openedAt)}` })}{closed ? ` · ${t("Closed {time}", { time: `${bahrainDay(report.shift.closedAt!)} ${bahrainTime(report.shift.closedAt!)}` })}` : ""}</p>
      <dl className="sh-grid">
        <dt>{t("Bills closed")}</dt><dd>{x.bills}</dd>
        <dt>{t("Sales")}</dt><dd>{money(x.salesFils)}</dd>
        <dt>{t("VAT in sales")}</dt><dd>{money(x.vatFils)}</dd>
        <dt>{t("Discounts")}</dt><dd>{money(x.discountFils)}</dd>
        <dt>{t("Voided")}</dt><dd>{money(x.voidFils)}</dd>
      </dl>
      <h3 className="tl-gh">{t("Taken by")}</h3>
      <dl className="sh-grid">
        {METHOD.filter(([k]) => (x.byMethod[k] ?? 0) > 0 || k === "cash").map(([k, label]) => <Fragment key={k}><dt>{t(label)}</dt><dd>{money(x.byMethod[k] ?? 0)}</dd></Fragment>)}
      </dl>
      <h3 className="tl-gh">{t("Cash drawer")}</h3>
      <dl className="sh-grid">
        <dt>{t("Float")}</dt><dd>{money(x.floatFils)}</dd>
        <dt>{t("Cash in")}</dt><dd>{money(x.cashInFils)}</dd>
        <dt>{t("Cash out")}</dt><dd>{x.cashOutFils ? `−${money(x.cashOutFils)}` : money(0)}</dd>
        <dt><b>{t("Cash expected")}</b></dt><dd><b>{money(x.expectedCashFils)}</b></dd>
        {x.countedCashFils != null && <><dt>{t("Cash counted")}</dt><dd>{money(x.countedCashFils)}</dd></>}
        {x.overShortFils != null && <><dt>{x.overShortFils < 0 ? t("Short") : t("Over")}</dt><dd className={x.overShortFils < 0 ? "bad" : "ok"}>{money(Math.abs(x.overShortFils))}</dd></>}
      </dl>
      {report.moves.length > 0 && (
        <ul className="sh-moves">
          {report.moves.map((m, i) => <li key={i}>{bahrainTime(m.at)} · {m.kind === "in" ? t("In") : t("Out")} {money(m.amountFils)} · {m.reason}</li>)}
        </ul>
      )}
      {report.shift.note && <p className="tl-sub">{report.shift.note}</p>}
    </section>
  );
}

function OpenForm({ busy, onOpen }: { busy: boolean; onOpen: (floatFils: number) => Promise<boolean> }) {
  const t = useT();
  const [float, setFloat] = useState("");
  const fils = toFils(float || "0");
  return (
    <form className="tl-why" onSubmit={(e) => { e.preventDefault(); if (fils >= 0) void onOpen(fils); }}>
      <h2>{t("Open the shift")}</h2>
      <label className="tl-whyfield"><span>{t("Cash in the drawer to start (float, BHD)")}</span><input inputMode="decimal" value={float} onChange={(e) => setFloat(e.target.value)} placeholder="20.000" /></label>
      <button type="submit" className="tl-btn tl-do" disabled={busy || fils < 0}>{t("Open shift")}</button>
    </form>
  );
}

function CashForm({ busy, onSave }: { busy: boolean; onSave: (kind: "in" | "out", amountFils: number, reason: string) => Promise<boolean> }) {
  const t = useT();
  const [kind, setKind] = useState<"in" | "out">("out");
  const [amount, setAmount] = useState("");
  const [why, setWhy] = useState("");
  const fils = toFils(amount);
  const ready = fils > 0 && why.trim().length >= 3;
  return (
    <form className="tl-why" onSubmit={async (e) => { e.preventDefault(); if (ready && (await onSave(kind, fils, why.trim()))) { setAmount(""); setWhy(""); } }}>
      <h2>{t("Cash in or out")}</h2>
      <div className="tl-whychips">
        <button type="button" className={`bt-chip${kind === "out" ? " on" : ""}`} onClick={() => setKind("out")}>{t("Take cash out")}</button>
        <button type="button" className={`bt-chip${kind === "in" ? " on" : ""}`} onClick={() => setKind("in")}>{t("Put cash in")}</button>
      </div>
      <label className="tl-whyfield"><span>{t("Amount (BHD)")}</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <label className="tl-whyfield"><span>{t("Reason")}</span><input value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} placeholder={t("Supplier paid in cash")} /></label>
      <button type="submit" className="tl-btn tl-do" disabled={busy || !ready}>{t("Save")}</button>
    </form>
  );
}

function CloseForm({ busy, isManager, expected, onClose }: { busy: boolean; isManager: boolean; expected: number; onClose: (counted: number, note: string, pin: string) => Promise<boolean> }) {
  const t = useT();
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [pin, setPin] = useState("");
  const fils = counted ? toFils(counted) : -1;
  const diff = fils >= 0 ? fils - expected : null;
  const ready = fils >= 0 && (isManager || pin.length >= 4);
  return (
    <form className="tl-why" onSubmit={(e) => { e.preventDefault(); if (ready) void onClose(fils, note.trim(), isManager ? "" : pin); }}>
      <h2>{t("Close the shift (Z)")}</h2>
      <p className="tl-sub">{t("Count the cash in the drawer and type it. The till compares it with what should be there.")}</p>
      <label className="tl-whyfield"><span>{t("Cash counted (BHD)")}</span><input inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} /></label>
      {diff != null && <p className={`bt-change${diff < 0 ? " bad" : ""}`}>{diff === 0 ? t("Cash matches.") : diff < 0 ? t("Short {money}", { money: money(-diff) }) : t("Over {money}", { money: money(diff) })}</p>}
      <label className="tl-whyfield"><span>{t("Note (optional)")}</span><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      {!isManager && <label className="tl-whyfield"><span>{t("Manager's PIN")}</span><input type="password" inputMode="numeric" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} /></label>}
      <button type="submit" className="tl-btn tl-do" disabled={busy || !ready}>{t("Close shift and print Z")}</button>
    </form>
  );
}
