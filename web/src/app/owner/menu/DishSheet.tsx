"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { MenuView } from "@/lib/table/db";
import { ALLERGENS, expandChoices, filsText, parsePriceFils, type SharedGroup } from "@/lib/table/rules";
import ExtrasSheet, { ALLERGEN_WORDS } from "../../staff/ExtrasSheet";
import OptionRows, { draftOf, previewChoice, sendOption, type OptionDraft } from "./OptionRows";
import type { GroupsData } from "./GroupsPanel";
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
export default function DishSheet({ call, menu, target, onMenu, onClose, onSaved, onRemove, groups }: {
  call: Call;
  /** The venue's shared extra groups and stock items (0063); null while loading or before the update. */
  groups: GroupsData | null;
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
  // The dish's OWN options (not the shared groups it shows, 0063): sizes, questions, add-ons, removals.
  const own = dish ? (dish.ownChoices !== undefined ? dish.ownChoices : dish.choices) ?? [] : [];
  const [options, setOptions] = useState<OptionDraft[]>(() => own.map((c) => draftOf(c, own.some((x) => x.size))));
  const [linked, setLinked] = useState<string[]>(dish?.setup?.groups ?? []);
  const [allergens, setAllergens] = useState<string[]>(dish?.setup?.allergens ?? []);
  const [prompt, setPrompt] = useState<{ en: string; ar: string; ids: string[] }>({ en: dish?.setup?.prompt?.en ?? "", ar: dish?.setup?.prompt?.ar ?? "", ids: dish?.setup?.prompt?.ids ?? [] });
  const [priceText, setPriceText] = useState(dish ? filsText(dish.priceFils) : "");
  const sized = options.some((o) => o.kind === "size" && o.en.trim());
  const sharedMap = new Map((groups?.groups ?? []).map((g): [string, SharedGroup] => [g.id, g]));
  const previewChoices = expandChoices(options.filter((o) => o.en.trim()).map((o) => previewChoice(o, sized)), { groups: linked }, sharedMap);
  const dishes = menu.flatMap((c) => c.items).filter((i) => i.id !== dish?.id);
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
    const fields = { nameEn: text("nameEn"), nameAr: text("nameAr"), noteEn: text("noteEn"), noteAr: text("noteAr"), price: text("price"), posName: text("posName"), posGroup: text("posGroup"), choices: options.filter((o) => o.en.trim()).map(sendOption),
      setup: { groups: linked.filter((g) => sharedMap.has(g)), allergens, prompt: prompt.en.trim() && prompt.ids.length ? { en: prompt.en.trim(), ar: prompt.ar.trim(), ids: prompt.ids } : null } };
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
            <input className="ow-in" name="price" required inputMode="decimal" dir="ltr" placeholder="1.500" value={priceText} onChange={(e) => setPriceText(e.target.value)} autoComplete="off" />
            {sized && <small className="ow-note">{t("This dish has sizes: each size's own price is what the guest pays.")}</small>}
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
          <p className="ow-note">{t("What staff and guests pick when ordering this dish. Sizes each have their own price. \"Choose one\" is asked every time. Add-ons are optional and add their price. Removals (no onion) are free and print clearly for the kitchen.")}</p>
          <OptionRows options={options} setOptions={setOptions} kinds={["size", "one", "two", "extra", "no"]} max={24} label={t("Options")}
            sections={menu.map((c) => ({ id: c.id, name: name(c) }))} stock={groups?.stock ?? []} />
        </div>

        <div className="ow-sheet-sec">
          <span className="ow-lbl" id="me-grp-l">{t("Shared extra groups")}</span>
          {groups && groups.groups.length > 0 ? (
            <div className="xe-checks" role="group" aria-labelledby="me-grp-l">
              {groups.groups.map((g) => (
                <label key={g.id} className="xe-check">
                  <input type="checkbox" checked={linked.includes(g.id)} onChange={(e) => setLinked((l) => (e.target.checked ? [...l, g.id] : l.filter((x) => x !== g.id)))} />
                  <span>{(t.lang === "ar" && g.name_ar) || g.name_en}</span>
                </label>
              ))}
            </div>
          ) : <p className="ow-note">{t("No shared groups yet. Build one under Shared extra groups on the menu page.")}</p>}
        </div>

        <div className="ow-sheet-sec">
          <span className="ow-lbl" id="me-prompt-l">{t("After this dish, suggest")}</span>
          <p className="ow-note">{t("The till and the waiter's phone ask this right after the dish is added, for example \"Add a drink?\". Leave it empty for no question.")}</p>
          <div className="me-sheet-grid">
            <input className="ow-in" aria-label={t("Question (English)")} placeholder={t("e.g. Add a drink?")} maxLength={60} dir="ltr" lang="en" value={prompt.en} onChange={(e) => setPrompt({ ...prompt, en: e.target.value })} />
            <input className="ow-in" aria-label={t("Question (Arabic)")} placeholder={t("Question (Arabic)")} maxLength={60} dir="rtl" lang="ar" value={prompt.ar} onChange={(e) => setPrompt({ ...prompt, ar: e.target.value })} />
          </div>
          {prompt.en.trim() && (
            <div className="xe-checks xe-dishpick" role="group" aria-labelledby="me-prompt-l">
              {dishes.map((d) => (
                <label key={d.id} className="xe-check">
                  <input type="checkbox" checked={prompt.ids.includes(d.id)} disabled={!prompt.ids.includes(d.id) && prompt.ids.length >= 8}
                    onChange={(e) => setPrompt({ ...prompt, ids: e.target.checked ? [...prompt.ids, d.id] : prompt.ids.filter((x) => x !== d.id) })} />
                  <span>{name(d)}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="ow-sheet-sec">
          <span className="ow-lbl" id="me-all-l">{t("Allergens")}</span>
          <div className="xe-checks" role="group" aria-labelledby="me-all-l">
            {ALLERGENS.map((a) => (
              <label key={a} className="xe-check">
                <input type="checkbox" checked={allergens.includes(a)} onChange={(e) => setAllergens((l) => (e.target.checked ? [...l, a] : l.filter((x) => x !== a)))} />
                <span>{t(ALLERGEN_WORDS[a])}</span>
              </label>
            ))}
          </div>
        </div>

        {previewChoices && (
          <div className="ow-sheet-sec">
            <span className="ow-lbl">{t("How the till shows it")}</span>
            <ExtrasSheet key={JSON.stringify(previewChoices)} preview dish={{ id: dish?.id ?? "new", name: dish?.nameEn ?? t("the new dish"), nameAr: dish?.nameAr, priceFils: parsePriceFils(priceText) ?? 0, choices: previewChoices, allergens }} onAdd={() => {}} onClose={() => {}} />
          </div>
        )}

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
