"use client";

import { useState } from "react";
import { filsText, type DayPart, type StaffRow, type WaitMeasure } from "@/lib/table/rules";
import { LoadError, Loading, PageHead, useGet } from "./ui";
import type { Call } from "./types";
import { filsMoney } from "@/lib/format";
import { useT } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";
import MenuEditor from "./menu/MenuEditor";
import TablesPanel, { type Ordering } from "./menu/TablesPanel";

type Avg = { count: number; avgMinutes: number | null };
type Report = {
  range: string;
  rounds: number;
  waits: ({ part: DayPart } & Record<WaitMeasure, Avg>)[];
  /** Response times per staff member (0035). Missing from an older server's answer. */
  staff?: StaffRow[];
  sales: { totalFils: number; perHour: { hour: number; fils: number }[]; items: { name: string; qty: number; fils: number }[] };
};
type View = "report" | "menu" | "tables";

const money = filsMoney;
const PARTS: Record<DayPart, string> = { morning: tx("Morning (6 to 12)"), afternoon: tx("Afternoon (12 to 18)"), evening: tx("Evening (18 to 24)"), late: tx("Late (0 to 6)") };
const MEASURES: [WaitMeasure, string][] = [["accept", tx("Round accepted")], ["ready", tx("Round ready")], ["coal", tx("Coal")], ["waiter", tx("Waiter")], ["bill", tx("Bill")]];

/**
 * menuOnly: a venue whose guests do not order from the table code (a visit-card venue: the table code opens the
 * guest page). Its owner gets the menu and the table codes; the wait and sales report would stay empty, so it is left out.
 */
export default function Service({ call, menuOnly: visitVenue = false, isOwner = false }: { call: Call; menuOnly?: boolean; isOwner?: boolean }) {
  const [view, setView] = useState<View>(visitVenue ? "menu" : "report");
  const t = useT();
  // A visit-card venue chooses whether guests order from the table (0030). Until it does, there is nothing to report.
  const ordering = useGet<Ordering>(call, "/api/owner/ordering");
  const [busy, setBusy] = useState(false);
  const menuOnly = visitVenue && !ordering.data?.on;
  // A visit-card venue's ordering and call switches live with its tables, behind their own tab, so the menu comes first.
  const switches = visitVenue && ordering.data ? ordering.data : null;
  const views = ([["report", tx("Wait times and sales")], ["menu", tx("Menu")], ["tables", visitVenue ? tx("Tables and switches") : tx("Tables")]] as [View, string][]).filter(([v]) => !(menuOnly && v === "report"));
  const help = view === "menu"
    ? t("Open a category to see its dishes. Press Add photo on a dish, or Edit to change its name, price or photo.")
    : view === "tables"
      ? t("Each table's QR code and print card, and the switches for ordering and calling the waiter.")
      : menuOnly ? t("Your menu as guests see it, and the QR code for each table.") : t("How long each table waited, what sold, your menu, and the QR code for each table.");
  async function flipCalls() {
    if (!ordering.data) return;
    setBusy(true);
    await call("/api/owner/ordering", "POST", { calls: !ordering.data.calls });
    setBusy(false);
    ordering.reload();
  }
  async function flip() {
    if (!ordering.data) return;
    setBusy(true);
    await call("/api/owner/ordering", "POST", { on: !ordering.data.on });
    setBusy(false);
    ordering.reload();
  }
  return (
    <>
      <PageHead eyebrow={t("Table service")} title={t("Tables and menu")}>{help}</PageHead>
      <div className="me-seg" role="group" aria-label={t("Table service sections")}>
        {views.map(([v, label]) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{t(label)}</button>
        ))}
      </div>
      {view === "report" && <ReportView call={call} />}
      {view === "menu" && <MenuEditor call={call} />}
      {view === "tables" && <TablesPanel call={call} ordering={switches} isOwner={isOwner} busy={busy} onFlip={flip} onFlipCalls={flipCalls} />}
    </>
  );
}

function ReportView({ call }: { call: Call }) {
  const [range, setRange] = useState("7d");
  const t = useT();
  const report = useGet<Report>(call, `/api/owner/service?range=${range}`);
  const r = report.data;
  const busiest = r ? Math.max(...r.sales.perHour.map((h) => h.fils), 1) : 1;
  const hours = r ? r.sales.perHour.filter((h) => h.fils > 0) : [];
  const timed = r ? r.waits.filter((w) => MEASURES.some(([m]) => w[m].count > 0)) : [];
  const people = r?.staff ?? [];

  return (
    <>
      <div className="ow-actions" role="group" aria-label={t("Period")} style={{ marginBottom: 16 }}>
        {[["today", tx("Today")], ["7d", tx("7 days")], ["30d", tx("30 days")]].map(([v, label]) => (
          <button key={v} type="button" className={`ow-btn small${range === v ? " primary" : ""}`} aria-pressed={range === v} onClick={() => setRange(v)}>{t(label)}</button>
        ))}
      </div>
      {report.error && <LoadError text={report.error} onRetry={report.reload} />}
      {!r && !report.error && <Loading />}
      {r && (
        <div className="ow-grid">
          <section className="ow-panel" aria-labelledby="ow-h-wait">
            <h2 className="ow-h" id="ow-h-wait">{t("Average wait, in minutes")}</h2>
            {timed.length === 0 ? <p className="ow-note">{t("Nothing timed in this period yet.")}</p> : (
              <div className="ow-grid">
                {timed.map((w) => (
                  <div key={w.part}>
                    <h3 className="ow-lbl">{t(PARTS[w.part])}</h3>
                    <ul className="ow-list">
                      {MEASURES.filter(([m]) => w[m].count > 0).map(([m, label]) => (
                        <li key={m} className="ow-item">
                          <span className="ow-item-main">{t(label)}<small> ({t("{n} timed", { n: w[m].count })})</small></span>
                          <span className="ow-item-side ow-fig">{t("{n} min", { n: w[m].avgMinutes ?? 0 })}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            <p className="ow-note">{t("A low count means the average can mislead. Times are from the guest's tap to staff pressing the button, so they rely on staff pressing it on time.")}</p>
          </section>

          <section className="ow-panel" aria-labelledby="ow-h-staff">
            <h2 className="ow-h" id="ow-h-staff">{t("By staff member")}</h2>
            {people.length === 0 ? <p className="ow-note">{t("Nobody's answers are timed in this period yet.")}</p> : (
              <div className="ow-grid">
                {people.map((p) => (
                  <div key={p.staffId}>
                    <h3 className="ow-lbl">{p.name ?? t("No longer on the team")}</h3>
                    <ul className="ow-list">
                      {([["accept", tx("Rounds accepted")], ["calls", tx("Calls answered")]] as ["accept" | "calls", string][]).filter(([m]) => p[m].count > 0).map(([m, label]) => (
                        <li key={m} className="ow-item">
                          <span className="ow-item-main">{t(label)}<small>{t("{n} timed, longest {max} min", { n: p[m].count, max: p[m].longestMinutes ?? 0 })}</small></span>
                          <span className="ow-item-side ow-fig">{t("{n} min", { n: p[m].avgMinutes ?? 0 })}</span>
                        </li>
                      ))}
                      {p.taken > 0 && (
                        <li className="ow-item">
                          <span className="ow-item-main">{t("Rounds entered for guests")}</span>
                          <span className="ow-item-side ow-fig">{p.taken}</span>
                        </li>
                      )}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            <p className="ow-note">{t("Each person is timed under their own PIN, so every waiter needs their own sign-in. Older rounds that carry no name are left out.")}</p>
          </section>

          <div className="ow-grid ow-c2">
            <section className="ow-panel" aria-labelledby="ow-h-items">
              <h2 className="ow-h" id="ow-h-items">{t("Sales by item")}</h2>
              <p className="ow-note">{t("{money} ordered in {n} rounds, cancelled rounds left out. This is ordered value, not money received.", { money: money(r.sales.totalFils), n: r.rounds })}</p>
              {r.sales.items.length === 0 ? <p className="ow-note">{t("No orders in this period.")}</p> : (
                <ul className="ow-list">
                  {r.sales.items.map((i) => <li key={i.name} className="ow-item"><span className="ow-item-main">{i.qty}× {i.name}</span><span className="ow-item-side ow-fig">{filsText(i.fils)}</span></li>)}
                </ul>
              )}
            </section>
            <section className="ow-panel" aria-labelledby="ow-h-hours">
              <h2 className="ow-h" id="ow-h-hours">{t("Sales by hour")}</h2>
              {hours.length === 0 ? <p className="ow-note">{t("No orders in this period.")}</p> : (
                <ul className="ow-list">
                  {hours.map((h) => (
                    <li key={h.hour} className="ow-item">
                      <span className="ow-item-main">{String(h.hour).padStart(2, "0")}:00</span>
                      <span aria-hidden="true" style={{ flex: 1, height: 8, borderRadius: "var(--r-xs)", background: "var(--surface2)" }}><i style={{ display: "block", height: 8, borderRadius: "var(--r-xs)", width: `${(h.fils / busiest) * 100}%`, background: "var(--gold)" }} /></span>
                      <span className="ow-item-side ow-fig">{filsText(h.fils)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </>
  );
}
