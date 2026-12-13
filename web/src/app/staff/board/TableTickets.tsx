"use client";

import { useState } from "react";
import { minutesBetween } from "@/lib/table/rules";
import { servedCounts, tableTickets, type TicketRound } from "@/lib/table/boardTickets";
import type { T } from "@/lib/uiLang";

type Named = { name: string; nameAr?: string | null };
const dish = (t: T, x: Named) => (t.lang === "ar" && x.nameAr) || x.name;
const waited = (from: string, now: string) => Math.max(0, Math.floor(minutesBetween(from, now)));
/** What the kitchen screen says about a round (/staff/kitchen): being made, or ready to take to the table. */
const Stage = ({ t, status }: { t: T; status: string }) =>
  status === "ready" ? <span className="bd-stage ready">{t("Ready to serve")}</span> : status === "accepted" ? <span className="bd-stage">{t("Preparing")}</span> : null;

/**
 * The board's Orders: one ticket per table, longest wait first (Saad, 2026-12-12). Each round still waiting is a
 * numbered block on the ticket; its dishes sit under their menu section with the quantity first. A round is served
 * on its own (drinks often go out first), or the whole table at once.
 */
export default function TableTickets({ t, now, rounds, served, menu, place, sub, act }: {
  t: T;
  now: string;
  rounds: TicketRound[];
  served?: { table: string }[];
  menu: (Named & { id: string })[];
  /** The ticket's heading for a table label ("Table O-14"). */
  place: (table: string) => string;
  /** A line under the heading, e.g. a Talabat order's number and the guest's name. */
  sub?: (table: string) => string | null;
  act: (path: string, body: unknown) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const catName = new Map(menu.map((c) => [c.id, c]));
  const tickets = tableTickets(rounds, menu.map((c) => c.id), servedCounts(served));

  async function serve(table: string, ids: string[]) {
    setBusy(table);
    for (const id of ids) if (!(await act("order", { orderId: id, action: "serve" }))) break;
    setBusy(null);
  }
  const cancel = (id: string) => {
    const reason = (window.prompt(t("Why is it cancelled? The owner sees this.")) ?? "").trim();
    if (reason.length >= 3) void act("order", { orderId: id, action: "cancel", reason });
  };

  return (
    <div className="bd-tickets">
      {tickets.map((tk) => {
        const m = waited(tk.since, now);
        const many = tk.rounds.length > 1;
        return (
          <article key={tk.table} className={`bd-card bd-ticket${m >= 15 ? " late" : ""}${tk.rounds.some((r) => r.status === "ready") ? " ready" : ""}`} aria-label={place(tk.table)}>
            <div className="bd-row">
              <strong className="bd-table">{place(tk.table)}</strong>
              {!many && <Stage t={t} status={tk.rounds[0].status} />}
              <span className="bd-clock">{t("{n} min", { n: m })}</span>
            </div>
            {(() => { const line = sub?.(tk.table); return line ? <p className="bd-none">{line}</p> : null; })()}
            {tk.rounds.map((r, i) => (
              <section key={r.id} className={`bd-round${i > 0 ? " later" : ""}`} aria-label={t("Round {n}", { n: r.no })}>
                {(many || r.no > 1) && (
                  <div className="bd-rhead">
                    <b>{t("Round {n}", { n: r.no })}</b>
                    <Stage t={t} status={r.status} />
                    <span className="bd-clock">{t("{n} min", { n: waited(r.at, now) })}</span>
                  </div>
                )}
                {r.sections.map((s) => (
                  <div key={s.cat ?? "-"} className="bd-sec">
                    <p className="bd-sech">{s.cat && catName.get(s.cat) ? dish(t, catName.get(s.cat)!) : t("Other")}</p>
                    <ul className="bd-lines">
                      {s.lines.map((l, k) => (
                        <li key={k}>
                          <b className={`bd-qty${l.qty > 1 ? " many" : ""}`}>{l.qty}</b>
                          <span>{dish(t, l)}{l.note && <small className="bd-lnote">{l.note}</small>}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {many && (
                  <div className="bd-racts">
                    <button type="button" className="btn bd-rserve" disabled={busy === tk.table} onClick={() => serve(tk.table, [r.id])}>{t("Served")}</button>
                    {r.status !== "ready" && <button type="button" className="bd-quiet" onClick={() => cancel(r.id)}>{t("Cancel this round")}</button>}
                  </div>
                )}
              </section>
            ))}
            <button type="button" className="btn bd-act primary" disabled={busy === tk.table} onClick={() => serve(tk.table, tk.rounds.map((r) => r.id))}>{many ? t("All served") : t("Served")}</button>
            {!many && tk.rounds[0].status !== "ready" && <button type="button" className="bd-quiet" onClick={() => cancel(tk.rounds[0].id)}>{t("Cancel this round")}</button>}
          </article>
        );
      })}
    </div>
  );
}
