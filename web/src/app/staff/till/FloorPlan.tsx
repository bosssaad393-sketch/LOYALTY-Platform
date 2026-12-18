"use client";

import { useState, type ReactNode } from "react";
import { useT } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";
import { PLAN_COLS, SHAPES, planCells } from "@/lib/table/floor";
import type { BoardTable } from "./tillState";

// The floor plan on the till (0049): the tables where they stand, by zone, like the old POS. A manager can arrange it
// right here: tap a table, then tap an empty spot to move it, and set its zone, seats and shape.

type Act = (path: string, body: unknown) => Promise<boolean>;

export default function FloorPlan({ tables, zones, renderTile, arranging, act, isManager }: {
  tables: BoardTable[];
  zones: string[];
  /** The tile itself (same button as the grid view), given the table and the plan's shape class. */
  renderTile: (table: BoardTable, extraClass: string, onArrangePick?: () => void, arrangePicked?: boolean) => ReactNode;
  arranging: boolean;
  act: Act;
  isManager: boolean;
}) {
  const t = useT();
  const [moving, setMoving] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const cells = planCells(tables);
  // Arranging shows spare rows to move tables into; otherwise the plan is only as tall as its tables.
  const rows = arranging ? Math.max(4, ...cells.map((c) => c.cy + 2)) : Math.max(1, ...cells.map((c) => c.cy + 1));
  const occupied = new Set(cells.flatMap((c) => Array.from({ length: c.span }, (_, i) => `${c.cx + i},${c.cy}`)));
  const picked = cells.find((c) => c.id === moving) ?? null;
  const send = (body: Record<string, unknown>) => act("floor", { tableId: moving, ...body, ...(isManager ? {} : { pin }) });

  return (
    <div className="fp">
      {arranging && (
        <div className="fp-arrange tl-why">
          <p className="tl-sub">{picked ? t("Tap an empty spot to move table {label} there.", { label: picked.label }) : t("Tap a table to move it or change its zone, seats and shape.")}</p>
          {!isManager && (
            <label className="tl-whyfield"><span>{t("Manager's PIN")}</span>
              <input type="password" inputMode="numeric" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
            </label>
          )}
          {picked && (
            <div className="fp-edit">
              <label className="tl-whyfield"><span>{t("Zone")}</span>
                <input list="fp-zones" defaultValue={picked.zone ?? ""} maxLength={30} placeholder={t("Lounge")} onBlur={(e) => { if ((e.target.value.trim() || null) !== (picked.zone ?? null)) void send({ zone: e.target.value }); }} />
                <datalist id="fp-zones">{zones.map((z) => <option key={z} value={z} />)}</datalist>
              </label>
              <label className="tl-whyfield"><span>{t("Seats")}</span>
                <input inputMode="numeric" defaultValue={picked.seats ?? ""} onBlur={(e) => { const n = Number(e.target.value); if (e.target.value && n >= 1 && n <= 99 && n !== picked.seats) void send({ seats: n }); }} />
              </label>
              <div className="tl-whychips" role="group" aria-label={t("Shape")}>
                {SHAPES.map((s) => <button key={s} type="button" className={`bt-chip${(picked.shape ?? "square") === s ? " on" : ""}`} onClick={() => void send({ shape: s })}>{t(SHAPE_WORD[s])}</button>)}
              </div>
            </div>
          )}
        </div>
      )}
      <div className={`fp-grid${arranging ? " arranging" : ""}`} style={{ gridTemplateColumns: `repeat(${PLAN_COLS}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, 96px)` }}>
        {arranging && Array.from({ length: rows * PLAN_COLS }, (_, i) => {
          const x = i % PLAN_COLS, y = Math.floor(i / PLAN_COLS);
          if (occupied.has(`${x},${y}`)) return null;
          return <button key={`c${i}`} type="button" className="fp-cell" style={{ gridColumn: x + 1, gridRow: y + 1 }} aria-label={t("Empty spot")} disabled={!moving} onClick={() => void send({ x, y })} />;
        })}
        {cells.map((c) => (
          <div key={c.id} className="fp-spot" style={{ gridColumn: `${c.cx + 1} / span ${c.span}`, gridRow: c.cy + 1 }}>
            {renderTile(c, `fp-${c.shape ?? "square"}`, arranging ? () => setMoving(moving === c.id ? null : c.id) : undefined, moving === c.id)}
          </div>
        ))}
      </div>
    </div>
  );
}

const SHAPE_WORD: Record<string, string> = { square: tx("Square"), round: tx("Round"), long: tx("Long") };
