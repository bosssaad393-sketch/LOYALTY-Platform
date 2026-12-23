"use client";

import { useState, type FormEvent } from "react";
import type { MenuView } from "@/lib/table/db";
import { expandChoices, parsePriceFils, type SharedGroup } from "@/lib/table/rules";
import { useT } from "@/lib/uiLang";
import ExtrasSheet from "../../staff/ExtrasSheet";
import { Msg, Sheet } from "../ui";
import type { Call, Note } from "../types";
import OptionRows, { draftOf, sendOption, type OptionDraft, type StockRef } from "./OptionRows";

export type GroupsData = { groups: SharedGroup[]; stock: StockRef[] };

/**
 * Shared extra groups (POS idea 3): built once ("Breakfast add-ons: Honey, Jam, Labneh"), put on many dishes from each
 * dish's sheet. Edit the group once and every dish with it changes.
 */
export default function GroupsPanel({ call, menu, data, onData }: { call: Call; menu: MenuView; data: GroupsData | null; onData: (d: GroupsData) => void }) {
  const t = useT();
  const [editing, setEditing] = useState<SharedGroup | "new" | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const name = (g: SharedGroup) => (t.lang === "ar" && g.name_ar) || g.name_en;
  const used = (id: string) => menu.flatMap((c) => c.items).filter((i) => i.setup?.groups?.includes(id)).length;
  return (
    <section className="ow-panel xe-groups" aria-labelledby="xe-groups-h">
      <div className="xe-groupshead">
        <div>
          <h2 className="ow-h3" id="xe-groups-h">{t("Shared extra groups")}</h2>
          <p className="ow-note">{t("Build a group once, for example Breakfast add-ons, then tick it on every dish that offers it.")}</p>
        </div>
        <button type="button" className="ow-btn" onClick={() => { setNote(null); setEditing("new"); }}>{t("New group")}</button>
      </div>
      <Msg note={note} />
      {data && data.groups.length > 0 ? (
        <ul className="xe-glist">
          {data.groups.map((g) => (
            <li key={g.id}>
              <span><b>{name(g)}</b><small>{t("{n} options", { n: g.options.length })} · {t("on {n} dishes", { n: used(g.id) })}</small></span>
              <button type="button" className="ow-btn small" onClick={() => { setNote(null); setEditing(g); }}>{t("Edit")}</button>
            </li>
          ))}
        </ul>
      ) : <p className="ow-note">{data ? t("No shared groups yet.") : t("Loading…")}</p>}
      {editing && data && (
        <GroupSheet call={call} menu={menu} group={editing === "new" ? null : editing} stock={data.stock}
          onClose={() => setEditing(null)} onSaved={(groups, text) => { onData({ ...data, groups }); setEditing(null); setNote({ kind: "ok", text }); }} />
      )}
    </section>
  );
}

function GroupSheet({ call, menu, group, stock, onClose, onSaved }: { call: Call; menu: MenuView; group: SharedGroup | null; stock: StockRef[]; onClose: () => void; onSaved: (groups: SharedGroup[], text: string) => void }) {
  const t = useT();
  const [nameEn, setNameEn] = useState(group?.name_en ?? "");
  const [nameAr, setNameAr] = useState(group?.name_ar ?? "");
  const [multi, setMulti] = useState(group?.multi ?? true);
  const [min, setMin] = useState(group?.min_pick ?? 0);
  const [max, setMax] = useState<number | null>(group?.max_pick ?? null);
  const [options, setOptions] = useState<OptionDraft[]>(() => (group?.options ?? []).map((o) => draftOf({ ...o, extra: group?.multi })));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const sections = menu.map((c) => ({ id: c.id, name: (t.lang === "ar" && c.nameAr) || c.nameEn }));
  const kinds = multi ? (["extra", "no"] as const) : (["one"] as const);
  const live = options.filter((o) => o.en.trim());
  // The preview: this group alone on a sample dish, exactly as the till's sheet draws it.
  const previewGroup: SharedGroup = { id: group?.id ?? "new", name_en: nameEn || t("New group"), name_ar: nameAr || null, multi, min_pick: min, max_pick: multi ? max : 1,
    options: live.map((o) => ({ en: o.en, ar: o.ar || null, ...(o.kind === "no" ? { no: true } : {}), ...(o.kind !== "no" && parsePriceFils(o.price || "0") ? { fils: parsePriceFils(o.price)! } : {}), ...(o.max > 1 ? { max: o.max } : {}) })) };
  const previewChoices = expandChoices(null, { groups: [previewGroup.id] }, new Map([[previewGroup.id, previewGroup]]));

  async function save(e: FormEvent<HTMLFormElement>, active = true) {
    e.preventDefault();
    setNote(null);
    setBusy(true);
    const r = await call<{ groups: SharedGroup[] }>("/api/owner/menu/groups", "POST", {
      ...(group ? { id: group.id } : {}), nameEn: nameEn.trim(), nameAr: nameAr.trim(), multi, min: multi ? min : (min ? 1 : 0), max: multi ? max : 1,
      options: live.map((o) => sendOption({ ...o, kind: multi ? (o.kind === "no" ? "no" : "extra") : "one" })), active,
    });
    setBusy(false);
    if (r.ok) onSaved(r.data.groups, active ? t("Saved {name}.", { name: nameEn.trim() }) : t("Removed {name}.", { name: nameEn.trim() }));
    else if (r.status !== 401) setNote({ kind: "bad", text: r.error });
  }

  return (
    <Sheet eyebrow={t("Shared extra groups")} title={group ? t("Edit {name}", { name: group.name_en }) : t("New group")} onClose={onClose}>
      <form className={`ow-sheet-body me-sheet${busy ? " is-busy" : ""}`} onSubmit={(e) => void save(e)} aria-busy={busy}>
        <div className="ow-sheet-sec me-sheet-grid">
          <label className="ow-field"><span className="ow-lbl">{t("Group name (English)")}</span><input className="ow-in" required maxLength={60} dir="ltr" lang="en" value={nameEn} onChange={(e) => setNameEn(e.target.value)} placeholder={t("e.g. Breakfast add-ons")} /></label>
          <label className="ow-field"><span className="ow-lbl">{t("Group name (Arabic)")}</span><input className="ow-in" maxLength={60} dir="rtl" lang="ar" value={nameAr} onChange={(e) => setNameAr(e.target.value)} /></label>
        </div>
        <div className="ow-sheet-sec me-sheet-grid">
          <label className="ow-field">
            <span className="ow-lbl">{t("What the guest does")}</span>
            <select className="ow-in ow-select" value={multi ? "multi" : "one"} onChange={(e) => setMulti(e.target.value === "multi")}>
              <option value="multi">{t("Adds extras (any number)")}</option>
              <option value="one">{t("Chooses one answer")}</option>
            </select>
          </label>
          <label className="ow-field">
            <span className="ow-lbl">{t("Must the guest pick?")}</span>
            <select className="ow-in ow-select" value={min} onChange={(e) => setMin(Number(e.target.value))}>
              <option value={0}>{t("No, optional")}</option>
              {(multi ? [1, 2, 3] : [1]).map((n) => <option key={n} value={n}>{multi ? t("Yes, at least {n}", { n }) : t("Yes, required")}</option>)}
            </select>
          </label>
          {multi && (
            <label className="ow-field">
              <span className="ow-lbl">{t("Most picks")}</span>
              <select className="ow-in ow-select" value={max ?? 0} onChange={(e) => setMax(Number(e.target.value) || null)}>
                <option value={0}>{t("No limit")}</option>
                {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{t("Up to {n}", { n })}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="ow-sheet-sec">
          <span className="ow-lbl">{t("Options")}</span>
          <OptionRows options={options} setOptions={setOptions} kinds={[...kinds]} sections={sections} stock={stock} label={t("Options")} />
        </div>
        {previewChoices && (
          <div className="ow-sheet-sec">
            <span className="ow-lbl">{t("How the till shows it")}</span>
            <ExtrasSheet preview dish={{ id: "preview-group", name: t("Sample dish"), priceFils: 0, choices: previewChoices }} onAdd={() => {}} onClose={() => {}} />
          </div>
        )}
        <Msg note={note} />
        <div className="ow-actions me-sheet-acts">
          <button className="ow-btn primary" type="submit" disabled={busy || !live.length}>{busy ? t("Saving…") : t("Save")}</button>
          <button className="ow-btn" type="button" onClick={onClose}>{t("Cancel")}</button>
          {group && <button className="ow-btn danger me-push" type="button" disabled={busy} onClick={(e) => void save(e as unknown as FormEvent<HTMLFormElement>, false)}>{t("Remove the group")}</button>}
        </div>
      </form>
    </Sheet>
  );
}
