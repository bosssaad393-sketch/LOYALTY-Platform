"use client";

import { useT } from "@/lib/uiLang";

/** A table the open bill can move to. `busy` = it has its own open bill or a call: moving there joins the two bills. */
export type MoveTarget = { id: string; label: string; busy: boolean };

/**
 * "Move to another table", shared by the till and the table board (Saad, 2026-12-12: a guest orders outside, then
 * changes tables). Free tables come first. Picking a table that already has a bill says so plainly and the button
 * becomes "Join the bills", so two parties never share a bill by accident. Class names come from the screen using it.
 */
export default function MoveForm({ targets, value, onChange, busy, onMove, onCancel, formClass, fieldClass, noteClass, actsClass, goClass, keepClass }: {
  targets: MoveTarget[]; value: string; onChange: (id: string) => void; busy: boolean; onMove: (join: boolean) => void; onCancel: () => void;
  formClass: string; fieldClass: string; noteClass: string; actsClass: string; goClass: string; keepClass: string;
}) {
  const t = useT();
  const free = targets.filter((x) => !x.busy), taken = targets.filter((x) => x.busy);
  const join = taken.some((x) => x.id === value);
  const label = targets.find((x) => x.id === value)?.label ?? "";
  return (
    <form className={formClass} onSubmit={(e) => { e.preventDefault(); if (value && !busy) onMove(join); }}>
      <label className={fieldClass}>
        <span className={noteClass}>{t("Move this bill and its orders to")}</span>
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t("Choose a table")}</option>
          {free.length > 0 && <optgroup label={t("Free tables")}>{free.map((f) => <option key={f.id} value={f.id}>{t("Table {label}", { label: f.label })}</option>)}</optgroup>}
          {taken.length > 0 && <optgroup label={t("Tables with a bill (join it)")}>{taken.map((f) => <option key={f.id} value={f.id}>{t("Table {label}", { label: f.label })}</option>)}</optgroup>}
        </select>
      </label>
      {free.length === 0 && <p className={noteClass}>{t("No table is free right now.")}</p>}
      {join && <p className={noteClass} role="status">{t("Table {label} already has a bill. Both bills become one bill on table {label}.", { label })}</p>}
      <div className={actsClass}>
        <button type="submit" className={goClass} disabled={!value || busy}>{join ? t("Join the bills") : t("Move")}</button>
        <button type="button" className={keepClass} onClick={onCancel}>{t("Keep it here")}</button>
      </div>
    </form>
  );
}
