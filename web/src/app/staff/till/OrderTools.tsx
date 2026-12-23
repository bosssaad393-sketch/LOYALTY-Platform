"use client";

import { useCallback, useState } from "react";
import { useT } from "@/lib/uiLang";
import type { BoardData, BoardMenuItem } from "./tillState";

// Small helpers around taking an order (POS ideas 2.1, 2.3, 2.6, 2.7), shared by the till and the waiter's phone.
// They keep their own state on this device only: nothing here goes to the server.

const QUICK_KEY = "orbyn-quick-taps";
const PHOTO_KEY = "orbyn-photo-tiles";
const readJson = <V,>(key: string, fallback: V): V => {
  try { const v = JSON.parse(localStorage.getItem(key) ?? "null"); return v ?? fallback; } catch { return fallback; }
};

/**
 * The dishes tapped most on this device (POS idea 2.7), best first, for the quick row.
 * shortcut: counts taps on this tablet, not sales across the venue; upgrade to the sales report when the till reads it.
 */
export function useQuick(size = 8) {
  // The sheet only opens in the browser, so the saved counts are read straight away.
  const [counts, setCounts] = useState<Record<string, number>>(() => (typeof window === "undefined" ? {} : readJson(QUICK_KEY, {})));
  const tapped = useCallback((id: string) => {
    setCounts((c) => {
      const next = { ...c, [id]: (c[id] ?? 0) + 1 };
      try { localStorage.setItem(QUICK_KEY, JSON.stringify(next)); } catch { /* private mode: the row just stays empty */ }
      return next;
    });
  }, []);
  const top = Object.entries(counts).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, size).map(([id]) => id);
  return { top, tapped };
}

/** Photo tiles or a compact list (POS idea 2.1), remembered on this device. Photos are on by default. */
export function usePhotoTiles(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState<boolean>(() => (typeof window === "undefined" ? true : readJson(PHOTO_KEY, true)));
  return [on, (v: boolean) => { setOn(v); try { localStorage.setItem(PHOTO_KEY, JSON.stringify(v)); } catch { /* fine */ } }];
}

/** The number pad (POS idea 2.6): type 3, tap Karak = 3 karak. The typed number is used once. */
/** No setPhotos = no switch: the Staff Device always shows the small photos. */
export default function OrderTools({ pad, setPad, photos, setPhotos }: { pad: string; setPad: (v: string) => void; photos: boolean; setPhotos?: (on: boolean) => void }) {
  const t = useT();
  return (
    <div className="ot-bar">
      <div className="ot-pad" role="group" aria-label={t("How many of the next dish")}>
        <span className="ot-padval" aria-live="polite">{pad ? `${pad}×` : t("Qty")}</span>
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map((d) => (
          <button key={d} type="button" onClick={() => setPad(String(Math.min(20, Number(pad + d) || 0) || "").replace(/^0+/, ""))}>{d}</button>
        ))}
        {pad && <button type="button" className="ot-clear" aria-label={t("Clear the number")} onClick={() => setPad("")}>C</button>}
      </div>
      {setPhotos && <button type="button" className="tl-chip" aria-pressed={photos} onClick={() => setPhotos(!photos)}>{photos ? t("List view") : t("Photo view")}</button>}
    </div>
  );
}

/** The quick row: the most tapped dishes, one tap each. Hidden until there is something to show. */
export function QuickRow({ ids, dishes, name, onTap }: { ids: string[]; dishes: ReadonlyMap<string, BoardMenuItem>; name: (i: BoardMenuItem) => string; onTap: (i: BoardMenuItem) => void }) {
  const t = useT();
  const list = ids.map((id) => dishes.get(id)).filter((d): d is BoardMenuItem => Boolean(d?.available));
  if (!list.length) return null;
  return (
    <div className="ot-quick" role="group" aria-label={t("Quick picks")}>
      <small>{t("Quick picks")}</small>
      {list.map((d) => <button key={d.id} type="button" className="tl-chip" onClick={() => onTap(d)}>{name(d)}</button>)}
    </div>
  );
}

/** Which seat new dishes go to (POS idea 2.3). "Table" = no seat. */
export function SeatPicker({ seat, setSeat, seats = 8 }: { seat: number; setSeat: (n: number) => void; seats?: number }) {
  const t = useT();
  return (
    <div className="ot-seats" role="group" aria-label={t("Seat")}>
      <small>{t("Seat")}</small>
      <button type="button" className={`tl-chip${seat === 0 ? " on" : ""}`} aria-pressed={seat === 0} onClick={() => setSeat(0)}>{t("Table")}</button>
      {Array.from({ length: seats }, (_, i) => i + 1).map((n) => (
        <button key={n} type="button" className={`tl-chip${seat === n ? " on" : ""}`} aria-pressed={seat === n} onClick={() => setSeat(n)}>{n}</button>
      ))}
    </div>
  );
}

/**
 * This table's held rounds (Hold & Fire, 0063) with a Fire button each. The till's own poll shows the change; a failed
 * fire says so here.
 */
export function HeldRounds({ data, table }: { data: BoardData; table: string | null }) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [fired, setFired] = useState<Set<string>>(new Set());
  const [bad, setBad] = useState(false);
  const held = data.orders.filter((o) => o.held && o.table === table && !fired.has(o.id));
  if (!held.length) return null;
  async function fire(id: string) {
    setBusy(id); setBad(false);
    const r = await fetch("/api/staff/board/fire", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderId: id }) }).catch(() => null);
    setBusy(null);
    if (r?.ok) setFired((s) => new Set(s).add(id)); else setBad(true);
  }
  return (
    <div className="ot-held" role="group" aria-label={t("Held")}>
      {held.map((o) => (
        <p key={o.id} className="tl-row">
          <span>{t("Held")}: {o.lines.map((l) => `${l.qty}× ${(t.lang === "ar" && l.nameAr) || l.name}`).join(", ")}</span>
          <button type="button" className="tl-btn tl-fire" disabled={busy === o.id} onClick={() => void fire(o.id)}>{t("Fire")}</button>
        </p>
      ))}
      {bad && <p className="tl-msg bad">{t("Not fired. Try again.")}</p>}
    </div>
  );
}
