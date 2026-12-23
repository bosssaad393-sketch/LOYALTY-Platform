"use client";

import { useState } from "react";
import { bhd } from "@/lib/format";
import type { HrRow } from "@/lib/ownerReports";
import { useT, type T } from "@/lib/uiLang";
import { ROLE } from "./Reports";
import { Loading, LoadError, PageHead, useGet } from "./ui";
import type { Call } from "./types";
import "./dash.css";

const money = (fils: number) => `BHD ${bhd(fils / 1000)}`;
const key = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10);
const when = (iso: string, t: T) => new Date(iso).toLocaleString(t.locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bahrain" });
const date = (iso: string, t: T) => new Date(iso).toLocaleDateString(t.locale, { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bahrain" });

/** HR: the team and what the till saw each person do. Hours are not shown: the till has no clock-in yet. */
export default function Hr({ call }: { call: Call }) {
  const t = useT();
  const [from, setFrom] = useState(() => key(Date.now() - 29 * 86_400_000));
  const [today] = useState(() => key(Date.now()));
  const [to, setTo] = useState(today);
  const [showOff, setShowOff] = useState(false);
  const res = useGet<{ from: string; to: string; rows: HrRow[] }>(call, `/api/owner/hr?from=${from}&to=${to}`);
  const rows = res.data?.rows ?? [];
  const active = rows.filter((r) => r.active);
  const shown = showOff ? rows : active;
  const tiles: [string, string][] = [
    [t("Team"), String(active.length)],
    [t("Managers"), String(active.filter((r) => r.role === "manager" || r.role === "owner").length)],
    [t("Staff"), String(active.filter((r) => r.role === "staff").length)],
    [t("Worked in this period"), String(active.filter((r) => r.daysActive > 0).length)],
    [t("Orders entered"), String(rows.reduce((n, r) => n + r.ordersTaken, 0))],
    [t("Waiter and bill calls answered"), String(rows.reduce((n, r) => n + r.callsHandled, 0))],
    [t("Bills closed"), String(rows.reduce((n, r) => n + r.billsClosed, 0))],
  ];
  return (
    <>
      <PageHead eyebrow={t("Team")} title={t("HR")}>{t("Each person's position and what the till recorded them doing: days worked, orders, serving, calls answered, bills and shifts.")}</PageHead>
      <div className="sd-filters rp-filters">
        <div className="sd-custom">
          <label><span>{t("From")}</span><input className="ow-in" type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label><span>{t("To")}</span><input className="ow-in" type="date" value={to} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        </div>
        <label className="rp-check"><input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} /> {t("Show deactivated")}</label>
        <button type="button" className="ow-btn ow-ghost rp-print" onClick={() => window.print()}>{t("Print")}</button>
      </div>
      {res.error && !res.data && <LoadError text={res.error} onRetry={res.reload} />}
      {!res.data && !res.error && <Loading />}
      {res.data && (
        <>
          <ul className="rp-tiles">{tiles.map(([k, val]) => <li key={k}><small>{k}</small><b dir="ltr">{val}</b></li>)}</ul>
          <ul className="oo-live rp-groups">
            {shown.map((r) => (
              <li key={r.id} className={`oo-card rp-card${r.daysActive ? "" : " oo-calm"}${r.active ? "" : " rp-off"}`}>
                <div className="oo-card-head">
                  <span className="oo-table">{r.name}</span>
                  <span className="oo-state">{t(ROLE[r.role] ?? r.role)}{r.active ? "" : ` · ${t("deactivated")}`}</span>
                </div>
                <p className="rp-who">{[Number.isNaN(Date.parse(r.joinedAt)) ? null : t("Joined {d}", { d: date(r.joinedAt, t) }), r.lastActive ? t("Last seen {d}", { d: when(r.lastActive, t) }) : t("Not seen in this period")].filter(Boolean).join(" · ")}</p>
                <dl className="rp-sum">
                  <div><dt>{t("Days worked")}</dt><dd>{r.daysActive}</dd></div>
                  <div><dt>{t("Orders entered")}</dt><dd dir="ltr">{r.ordersTaken ? `${r.ordersTaken} · ${money(r.takenFils)}` : "—"}</dd></div>
                  <div><dt>{t("Rounds served")}</dt><dd dir="ltr">{r.roundsServed ? `${r.roundsServed}${r.avgServeMinutes != null ? ` · ${t("{n} min avg", { n: r.avgServeMinutes })}` : ""}` : "—"}</dd></div>
                  <div><dt>{t("Calls answered")}</dt><dd dir="ltr">{r.callsHandled ? `${r.callsHandled}${r.avgCallMinutes != null ? ` · ${t("{n} min avg", { n: r.avgCallMinutes })}` : ""}` : "—"}</dd></div>
                  <div><dt>{t("Bills closed")}</dt><dd dir="ltr">{r.billsClosed ? `${r.billsClosed} · ${money(r.closedFils)}` : "—"}</dd></div>
                  <div><dt>{t("Shifts opened / closed")}</dt><dd dir="ltr">{r.shiftsOpened || r.shiftsClosed ? `${r.shiftsOpened} / ${r.shiftsClosed}` : "—"}</dd></div>
                  <div><dt>{t("PIN set")}</dt><dd>{r.pinSetAt ? date(r.pinSetAt, t) : t("No PIN")}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
          <p className="ow-note rp-note">{t("Hours worked are not shown: the till has no clock-in and clock-out yet.")}</p>
        </>
      )}
    </>
  );
}
