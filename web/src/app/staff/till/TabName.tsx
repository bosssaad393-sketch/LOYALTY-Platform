"use client";

import { useState } from "react";
import { useT } from "@/lib/uiLang";
import type { BoardTab } from "./tillState";

/** The bill's name and guests (0049): "Hashem, 4 guests" on the tile, as staff named tables on the old POS. */
export default function TabName({ tab, act }: { tab: BoardTab; act: (path: string, body: unknown) => Promise<boolean> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(tab.name ?? "");
  const [covers, setCovers] = useState(tab.covers ?? 0);
  if (!open) {
    return (
      <button type="button" className="tl-quiet tn-show" onClick={() => { setName(tab.name ?? ""); setCovers(tab.covers ?? 0); setOpen(true); }}>
        {tab.name || tab.covers ? `${tab.name ?? ""}${tab.name && tab.covers ? " · " : ""}${tab.covers ? t("{n} guests", { n: tab.covers }) : ""} · ${t("Change")}` : t("Name this bill and guests")}
      </button>
    );
  }
  return (
    <form className="tl-why" onSubmit={async (e) => { e.preventDefault(); if (await act("tab", { tabId: tab.id, name, covers: covers || null })) setOpen(false); }}>
      <label className="tl-whyfield"><span>{t("Name on the bill")}</span><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={t("Guest's name")} /></label>
      <div className="tl-whychips" role="group" aria-label={t("Guests")}>
        {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <button key={n} type="button" className={`bt-chip${covers === n ? " on" : ""}`} onClick={() => setCovers(n)}>{n}</button>)}
      </div>
      <div className="tl-whyacts">
        <button type="button" className="tl-btn" onClick={() => setOpen(false)}>{t("Keep")}</button>
        <button type="submit" className="tl-btn tl-do">{t("Save")}</button>
      </div>
    </form>
  );
}
