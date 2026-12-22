"use client";

import { qtyText } from "@/lib/till/stock";
import type { StockOverview as View } from "@/lib/ownerStock";
import { tx } from "@/lib/uiArabic";
import { useT } from "@/lib/uiLang";
import { n } from "./format";
import { Loading, LoadError, PageHead, useGet } from "./ui";
import type { Call } from "./types";
import "./dash.css";

const KIND: Record<string, string> = { sale: tx("Sold"), receive: tx("Delivery"), waste: tx("Waste"), count: tx("Count") };

/** Stock at a glance for the owner: what is low or out, and the last changes. Changes are made on the stock screen. */
export default function StockOverview({ call }: { call: Call }) {
  const t = useT();
  const res = useGet<View>(call, "/api/owner/stock");
  const v = res.data;
  const when = (iso: string) => new Date(iso).toLocaleString(t.locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bahrain" });

  return (
    <>
      <PageHead eyebrow={t("Tables and menu")} title={t("Stock")}>{t("What is running low, what has run out, and the last changes. Staff count and receive stock on the stock screen.")}</PageHead>
      <div className="ow-actions ow-above"><a className="ow-btn" href="/staff/stock">{t("Open the stock screen")}</a></div>

      {res.error && !v && <LoadError text={res.error} onRetry={res.reload} />}
      {!v && !res.error && <Loading />}
      {v && !v.ready && <section className="ow-panel"><p className="ow-note">{t("Stock is not set up on this database yet.")}</p></section>}
      {v && v.ready && v.active === 0 && <section className="ow-panel"><p className="ow-note">{t("No stock items yet. Add them on the stock screen, with a low level for each.")}</p></section>}

      {v && v.ready && v.active > 0 && (
        <div className="sd">
          <section className="sd-kpis" aria-label={t("Key figures")}>
            <div className="sd-kpi"><span className="sd-kpi-l">{t("Stock value")}</span><b>–</b><small>{t("Add a cost to each item to see it")}</small></div>
            <div className="sd-kpi"><span className="sd-kpi-l">{t("Active items")}</span><b>{n(v.active)}</b><small>{t("Items the venue keeps")}</small></div>
            <div className="sd-kpi"><span className="sd-kpi-l">{t("Low stock")}</span><b>{n(v.low)}</b><small>{t("At or under their low level")}</small></div>
            <div className="sd-kpi"><span className="sd-kpi-l">{t("Out of stock")}</span><b className={v.out ? "sd-bad" : ""}>{n(v.out)}</b><small>{t("Nothing left")}</small></div>
          </section>

          <div className="sd-two">
            <section className="ow-panel" aria-labelledby="st-h-notes">
              <h2 className="ow-h" id="st-h-notes">{t("Notices")}</h2>
              {v.notices.length ? (
                <ul className="ow-list">
                  {v.notices.map((s) => (
                    <li key={s.id} className="ow-item">
                      <span className="ow-item-main"><b>{s.name}</b><small>{s.out ? t("Out of stock") : t("Below {n}", { n: qtyText(s.lowAt ?? 0, s.unit) })}</small></span>
                      <span className={`ow-item-side ow-fig${s.out ? " sd-bad" : ""}`} dir="ltr">{qtyText(s.onHand, s.unit)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="ow-note">{t("Nothing is low. Every item is above its low level.")}</p>}
            </section>
            <section className="ow-panel" aria-labelledby="st-h-moves">
              <h2 className="ow-h" id="st-h-moves">{t("Recent changes")}</h2>
              {v.moves.length ? (
                <ul className="ow-list">
                  {v.moves.map((m) => (
                    <li key={m.id} className="ow-item">
                      <span className="ow-item-main"><b>{m.name}</b><small>{t(KIND[m.kind] ?? m.kind)} · {when(m.at)}{m.note ? ` · ${m.note}` : ""}</small></span>
                      <span className="ow-item-side ow-fig" dir="ltr">{m.delta > 0 ? "+" : ""}{qtyText(m.delta, m.unit)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="ow-note">{t("No change recorded yet.")}</p>}
            </section>
          </div>
        </div>
      )}
    </>
  );
}
