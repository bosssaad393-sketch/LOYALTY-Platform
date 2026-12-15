"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { MenuView } from "@/lib/table/db";
import { filsText } from "@/lib/table/rules";
import { addedDish, findDish, type MenuDish } from "@/lib/menuEditor";
import { useT } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";
import { Msg, Sheet } from "../ui";
import type { Call, Note } from "../types";
import { shrinkPhoto } from "../shrinkPhoto";

/** Which dish the sheet is for: one already on the menu, or a new one (its category chosen or still to choose). */
export type DishTarget = { kind: "edit"; id: string } | { kind: "new"; categoryId: string | null };

const PHOTO_TYPES = "image/jpeg,image/png,image/webp";

/**
 * Every field of one dish in one place: category (new dish), names, descriptions, price, photo, and whether it is
 * sold out. Photo changes on a dish already on the menu save straight away; a new dish's photo is saved with it.
 */
export default function DishSheet({ call, menu, target, onMenu, onClose, onSaved, onRemove }: {
  call: Call;
  menu: MenuView;
  target: DishTarget;
  onMenu: (menu: MenuView) => void;
  onClose: () => void;
  onSaved: (note: Note) => void;
  onRemove: (dish: MenuDish) => void;
}) {
  const t = useT();
  const found = target.kind === "edit" ? findDish(menu, target.id) : null;
  const dish = found?.dish ?? null;
  const [categoryId, setCategoryId] = useState(target.kind === "new" ? (target.categoryId ?? "") : "");
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "photo" | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  /** The dish's options as the owner types them: "choose one" (crispy or not) or an extra (cheese), with an optional extra price. */
  const [options, setOptions] = useState<{ en: string; ar: string; price: string; extra: boolean; group: number }[]>(() =>
    (dish?.choices ?? []).map((c) => ({ en: c.en, ar: c.ar ?? "", price: c.fils ? filsText(c.fils) : "", extra: Boolean(c.extra), group: c.extra ? 0 : (c.g ?? 0) })));
  const setOption = (k: number, change: Partial<{ en: string; ar: string; price: string; extra: boolean; group: number }>) => setOptions((list) => list.map((o, j) => (j === k ? { ...o, ...change } : o)));
  const name = (x: { nameEn: string; nameAr: string | null }) => (t.lang === "ar" && x.nameAr) || x.nameEn;

  // The dish was removed while the sheet was open (another device): nothing left to edit.
  const gone = target.kind === "edit" && !dish;
  useEffect(() => { if (gone) onClose(); }, [gone, onClose]);
  if (gone) return null;

  const photoUrl = dish ? dish.imageUrl : picked;

  async function readPhoto(file: File | undefined) {
    if (!file) return null;
    const image = await shrinkPhoto(file).catch(() => null);
    if (!image) setNote({ kind: "bad", text: "That file could not be read. Please choose a JPEG, PNG or WebP photo." });
    return image;
  }

  async function choosePhoto(file: File | undefined) {
    setNote(null);
    const image = await readPhoto(file);
    if (!image) return;
    if (!dish) { setPicked(image); return; }
    setBusy("photo");
    const r = await call<{ menu: MenuView }>("/api/owner/menu/photo", "POST", { id: dish.id, image });
    setBusy(null);
    if (r.ok) { onMenu(r.data.menu); setNote({ kind: "ok", text: "Photo saved." }); } else if (r.status !== 401) setNote({ kind: "bad", text: r.error });
  }

  async function dropPhoto() {
    setNote(null);
    if (!dish) { setPicked(null); return; }
    setBusy("photo");
    const r = await call<{ menu: MenuView }>("/api/owner/menu/photo", "DELETE", { id: dish.id });
    setBusy(null);
    if (r.ok) { onMenu(r.data.menu); setNote({ kind: "ok", text: "Photo removed." }); } else if (r.status !== 401) setNote({ kind: "bad", text: r.error });
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    const fields = { nameEn: text("nameEn"), nameAr: text("nameAr"), noteEn: text("noteEn"), noteAr: text("noteAr"), price: text("price"), posName: text("posName"), posGroup: text("posGroup"), choices: options.filter((o) => o.en.trim()).map((o) => ({ en: o.en.trim(), ar: o.ar.trim(), price: o.price.trim(), extra: o.extra, group: o.group })) };
    setNote(null);
    if (dish) {
      setBusy("save");
      const r = await call<{ menu: MenuView }>("/api/owner/menu", "PATCH", { id: dish.id, ...fields });
      setBusy(null);
      if (r.ok) { onMenu(r.data.menu); onSaved({ kind: "ok", text: t("Saved {name}.", { name: fields.nameEn }) }); }
      else if (r.status !== 401) setNote({ kind: "bad", text: r.error });
      return;
    }
    if (!categoryId) { setNote({ kind: "bad", text: tx("Choose the category first.") }); return; }
    setBusy("save");
    const r = await call<{ menu: MenuView }>("/api/owner/menu", "POST", { kind: "item", categoryId, ...fields });
    if (!r.ok) { setBusy(null); if (r.status !== 401) setNote({ kind: "bad", text: r.error }); return; }
    onMenu(r.data.menu);
    let done: Note = { kind: "ok", text: t("Added {name}.", { name: fields.nameEn }) };
    if (picked) {
      const added = addedDish(menu, r.data.menu, categoryId);
      const p = added ? await call<{ menu: MenuView }>("/api/owner/menu/photo", "POST", { id: added.id, image: picked }) : null;
      if (p?.ok) onMenu(p.data.menu);
      else done = { kind: "bad", text: t("Added {name}, but its photo was not saved. Press Edit on the dish to add it again.", { name: fields.nameEn }) };
    }
    setBusy(null);
    onSaved(done);
  }

  const category = found?.category ?? menu.find((c) => c.id === categoryId) ?? null;
  return (
    <Sheet eyebrow={category ? name(category) : t("Menu")} title={dish ? t("Edit {name}", { name: name(dish) }) : t("Add a dish")} onClose={onClose}>
      <form className={`ow-sheet-body me-sheet${busy ? " is-busy" : ""}`} onSubmit={save} aria-busy={busy !== null}>
        {!dish && (
          <div className="ow-sheet-sec">
            <label className="ow-field">
              <span className="ow-lbl">{t("Category")}</span>
              <select className="ow-in ow-select" name="category" required value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="" disabled>{t("Choose a category")}</option>
                {menu.map((c) => <option key={c.id} value={c.id}>{name(c)}{c.nameAr && t.lang !== "ar" ? ` · ${c.nameAr}` : ""}</option>)}
              </select>
            </label>
          </div>
        )}

        <div className="ow-sheet-sec me-sheet-grid">
          <label className="ow-field">
            <span className="ow-lbl">{t("Name (English)")}</span>
            <input className="ow-in" name="nameEn" required maxLength={80} dir="ltr" lang="en" defaultValue={dish?.nameEn ?? ""} autoComplete="off" />
          </label>
          <label className="ow-field">
            <span className="ow-lbl">{t("Name (Arabic)")}</span>
            <input className="ow-in" name="nameAr" maxLength={80} dir="rtl" lang="ar" defaultValue={dish?.nameAr ?? ""} autoComplete="off" />
          </label>
          <label className="ow-field">
            <span className="ow-lbl">{t("Description (English, optional)")}</span>
            <textarea className="ow-in me-area" name="noteEn" maxLength={400} dir="ltr" lang="en" defaultValue={dish?.noteEn ?? ""} />
          </label>
          <label className="ow-field">
            <span className="ow-lbl">{t("Description (Arabic, optional)")}</span>
            <textarea className="ow-in me-area" name="noteAr" maxLength={400} dir="rtl" lang="ar" defaultValue={dish?.noteAr ?? ""} />
          </label>
          <label className="ow-field me-price-in">
            <span className="ow-lbl">{t("Price in BHD")}</span>
            <input className="ow-in" name="price" required inputMode="decimal" dir="ltr" placeholder="1.500" defaultValue={dish ? filsText(dish.priceFils) : ""} autoComplete="off" />
          </label>
        </div>

        <div className="ow-sheet-sec me-sheet-grid">
          <p className="ow-note">{t("Only staff see these. Type the dish as your till (Invo) names it, so staff tap the right button when they key the order in.")}</p>
          <label className="ow-field">
            <span className="ow-lbl">{t("Name on the till")}</span>
            <input className="ow-in" name="posName" maxLength={60} dir="ltr" defaultValue={dish?.posName ?? ""} placeholder="Sunny Side up" autoComplete="off" />
          </label>
          <label className="ow-field">
            <span className="ow-lbl">{t("Till button group")}</span>
            <input className="ow-in" name="posGroup" maxLength={60} dir="ltr" defaultValue={dish?.posGroup ?? ""} placeholder="In the Pan" autoComplete="off" />
          </label>
        </div>

        <div className="ow-sheet-sec">
          <span className="ow-lbl" id="me-opt-l">{t("Options")}</span>
          <p className="ow-note">{t("What the guest can pick when ordering this dish. \"Choose one\" options are asked every time (crispy or not crispy). \"Extra\" options are optional add-ons (cheese, spicy). An extra price is added to the dish.")}</p>
          <div className="me-opts" role="group" aria-labelledby="me-opt-l">
            {options.map((o, k) => (
              <div className="me-opt" key={k}>
                <input className="ow-in" aria-label={t("Option name (English)")} placeholder={t("Option name (English)")} maxLength={40} dir="ltr" lang="en" value={o.en} onChange={(e) => setOption(k, { en: e.target.value })} autoComplete="off" />
                <input className="ow-in" aria-label={t("Option name (Arabic)")} placeholder={t("Option name (Arabic)")} maxLength={40} dir="rtl" lang="ar" value={o.ar} onChange={(e) => setOption(k, { ar: e.target.value })} autoComplete="off" />
                <select className="ow-in ow-select" aria-label={t("Kind of option")} value={o.extra ? "extra" : o.group ? "two" : "one"} onChange={(e) => setOption(k, { extra: e.target.value === "extra", group: e.target.value === "two" ? 1 : 0 })}>
                  <option value="one">{t("Choose one")}</option>
                  <option value="two">{t("Choose one (second question)")}</option>
                  <option value="extra">{t("Extra")}</option>
                </select>
                <input className="ow-in" aria-label={t("Extra price in BHD (optional)")} placeholder={t("Extra price")} inputMode="decimal" dir="ltr" maxLength={12} value={o.price} onChange={(e) => setOption(k, { price: e.target.value })} autoComplete="off" />
                <button className="ow-btn small" type="button" aria-label={t("Remove this option")} onClick={() => setOptions((list) => list.filter((_, j) => j !== k))}>{t("Remove")}</button>
              </div>
            ))}
            {options.length < 12 && <button className="ow-btn small" type="button" onClick={() => setOptions((list) => [...list, { en: "", ar: "", price: "", extra: false, group: 0 }])}>{t("Add an option")}</button>}
          </div>
        </div>

        <div className="ow-sheet-sec">
          <span className="ow-lbl" id="me-photo-l">{t("Photo")}</span>
          <div className="me-photo" role="group" aria-labelledby="me-photo-l">
            {photoUrl
              /* eslint-disable-next-line @next/next/no-img-element -- the venue's own photo, shown small */
              ? <img className="me-photo-img" src={photoUrl} alt={t("Current photo of {name}", { name: dish?.nameEn ?? t("the new dish") })} width={120} height={120} />
              : <span className="me-photo-img is-empty">{t("No photo yet")}</span>}
            <div className="me-photo-acts">
              <label className={`ow-btn small${photoUrl ? "" : " primary"}`} aria-disabled={busy !== null}>
                {busy === "photo" ? t("Saving…") : photoUrl ? t("Change photo") : t("Add photo")}
                <input className="ow-sr" type="file" accept={PHOTO_TYPES} disabled={busy !== null} onChange={(e) => { void choosePhoto(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              {photoUrl && <button className="ow-btn small" type="button" disabled={busy !== null} onClick={dropPhoto}>{t("Remove photo")}</button>}
              <p className="ow-note">{dish ? t("A photo is saved as soon as you choose it.") : t("The photo is saved with the dish.")}</p>
            </div>
          </div>
        </div>

        {dish && (
          <div className="ow-sheet-sec">
            <span className="ow-lbl">{t("Availability")}</span>
            <p className="me-avail"><span className={`me-state${dish.available ? "" : " is-out"}`}>{dish.available ? t("Available") : t("Sold out")}</span></p>
            <p className="ow-note">{t("Staff mark a dish sold out, or back on, from the table board with one tap.")}</p>
          </div>
        )}

        <Msg note={note} />
        <div className="ow-actions me-sheet-acts">
          <button className="ow-btn primary" type="submit" disabled={busy !== null}>{busy === "save" ? t("Saving…") : dish ? t("Save") : t("Add the dish")}</button>
          <button className="ow-btn" type="button" onClick={onClose}>{t("Cancel")}</button>
          {dish && <button className="ow-btn danger me-push" type="button" disabled={busy !== null} onClick={() => onRemove(dish)}>{t("Remove from the menu")}</button>}
        </div>
      </form>
    </Sheet>
  );
}
