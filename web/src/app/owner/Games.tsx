"use client";

import { Loading, LoadError, PageHead, useGet } from "./ui";
import type { Call } from "./types";
import { useT } from "@/lib/uiLang";

type View = {
  days: number; opens: number; plays: number; finished: number; avgSeconds: number | null;
  perGame: { game: "xo" | "dom" | "bal" | "bj"; plays: number; finished: number; avgSeconds: number | null }[];
  perDay: { day: string; opens: number; plays: number }[];
};

const mins = (s: number | null) => (s === null ? "–" : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`);

/** Is anyone using the table games? Counts only: no guest is named, so there is nothing private here. */
export default function Games({ call }: { call: Call }) {
  const t = useT();
  const g = useGet<View>(call, "/api/owner/games");
  const v = g.data;
  const name = { xo: t("XO"), dom: t("Dominoes"), bal: t("Baloot"), bj: t("Blackjack") };
  const top = v ? Math.max(1, ...v.perDay.map((d) => d.plays)) : 1;
  return (
    <>
      <PageHead eyebrow={t("From your guests")} title={t("Games")}>{t("How often guests play the table games while they wait. Use this to decide whether to keep them.")}</PageHead>
      {g.error && <LoadError text={g.error} onRetry={g.reload} />}
      {!v && !g.error && <Loading />}
      {v && (
        <>
          <section className="ow-panel ow-fbtop" aria-label={t("Summary")}>
            <div><span className="ow-kpi-l">{t("Games played")}</span><b>{v.plays}</b><small>{t("last {n} days", { n: v.days })}</small></div>
            <div><span className="ow-kpi-l">{t("Menu opened")}</span><b>{v.opens}</b><small>{t("times guests looked")}</small></div>
            <div><span className="ow-kpi-l">{t("Average play")}</span><b>{mins(v.avgSeconds)}</b><small>{t("{n} played to the end", { n: v.finished })}</small></div>
          </section>
          <section className="ow-panel" aria-labelledby="ow-h-gg">
            <h2 className="ow-h" id="ow-h-gg">{t("By game")}</h2>
            <ul className="ow-list">
              {v.perGame.filter((x) => x.game !== "bj" || x.plays > 0 /* no longer on the guests' list */).map((x) => (
                <li key={x.game} className="ow-item">
                  <span className="ow-item-main"><b>{name[x.game]}</b><small>{t("{n} played to the end", { n: x.finished })} · {t("Average play")} {mins(x.avgSeconds)}</small></span>
                  <span className="ow-item-side"><b>{x.plays}</b></span>
                </li>
              ))}
            </ul>
          </section>
          <section className="ow-panel" aria-labelledby="ow-h-gd">
            <h2 className="ow-h" id="ow-h-gd">{t("By day")}</h2>
            <ul className="ow-list">
              {[...v.perDay].reverse().map((d) => (
                <li key={d.day} className="ow-item">
                  <span className="ow-item-main">
                    <b dir="ltr">{d.day}</b>
                    <small>{t("Menu opened")} {d.opens}</small>
                    <span aria-hidden="true" style={{ display: "block", height: 6, width: `${(d.plays / top) * 100}%`, minWidth: d.plays ? 4 : 0, background: "currentColor", opacity: 0.55, marginTop: 4 }} />
                  </span>
                  <span className="ow-item-side"><b>{d.plays}</b></span>
                </li>
              ))}
            </ul>
            {v.plays === 0 && <p className="ow-note">{t("No games played yet. Guests find them on their table page under Table games.")}</p>}
          </section>
        </>
      )}
    </>
  );
}
