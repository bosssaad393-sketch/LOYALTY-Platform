"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { MenuView } from "@/lib/table/db";
import { filsText } from "@/lib/table/rules";
import { countDishes, filterMenu, menuSummary, narrowing, type MenuDish, type Missing } from "@/lib/menuEditor";
import { useT } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";
import { Confirm, LoadError, Loading, Msg, Sheet, useGet } from "../ui";
import type { Call, Note } from "../types";
import { shrinkPhoto } from "../shrinkPhoto";
import DishSheet, { type DishTarget } from "./DishSheet";
import GroupsPanel, { type GroupsData } from "./GroupsPanel";

type Named = { nameEn: string; nameAr: string | null };

/**
 * The owner's menu: a short summary, one search box, then the categories as a list. One category opens at a time and
 * shows only its dishes; each dish is one row with its photo tile, both names, price and state. Every change to a dish
 * happens in one sheet (DishSheet).
 */
export default function MenuEditor({ call }: { call: Call }) {
  const t = useT();
  const menu = useGet<{ menu: MenuView }>(call, "/api/owner/menu");
  // Shared extra groups and stock items (0063), for the groups panel and each dish's sheet.
  const groups = useGet<GroupsData>(call, "/api/owner/menu/groups");
  const [open, setOpen] = useState<string | null>(null);
  const [folded, setFolded] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [missing, setMissing] = useState<Missing>(null);
  const [sheet, setSheet] = useState<DishTarget | null>(null);
  const [addingCategory, setAddingCategory] = useState(false);
  const [dropping, setDropping] = useState<MenuDish | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [rowNote, setRowNote] = useState<{ id: string; note: Note } | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);

  const name = (x: Named) => (t.lang === "ar" && x.nameAr) || x.nameEn;
  const second = (x: Named) => (t.lang === "ar" ? (x.nameAr ? x.nameEn : null) : x.nameAr);
  const setMenu = (m: MenuView) => menu.setData({ menu: m });

  // A new search or filter opens every category that matches.
  const search = (q: string) => { setQuery(q); setFolded([]); };
  const show = (m: Missing) => { setMissing(m); setFolded([]); };

  // Opening a category closes the one above it, which can pull the opened one off the top of the screen: bring it back.
  useEffect(() => {
    if (!open) return;
    const el = document.getElementById(`me-h-${open}`);
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  }, [open]);

  async function rowPhoto(d: MenuDish, file: File | undefined) {
    if (!file) return;
    setRowNote(null);
    setUploading(d.id);
    const image = await shrinkPhoto(file).catch(() => null);
    if (!image) { setUploading(null); setRowNote({ id: d.id, note: { kind: "bad", text: tx("That file could not be read. Please choose a JPEG, PNG or WebP photo.") } }); return; }
    const r = await call<{ menu: MenuView }>("/api/owner/menu/photo", "POST", { id: d.id, image });
    setUploading(null);
    if (r.ok) { setMenu(r.data.menu); setRowNote({ id: d.id, note: { kind: "ok", text: tx("Photo saved.") } }); }
    else if (r.status !== 401) setRowNote({ id: d.id, note: { kind: "bad", text: r.error } });
  }

  async function removeDish(d: MenuDish) {
    setNote(null);
    const r = await call<{ menu: MenuView }>("/api/owner/menu", "DELETE", { id: d.id });
    if (r.ok) { setMenu(r.data.menu); setNote({ kind: "ok", text: tx("Item removed from the menu.") }); } else if (r.status !== 401) setNote({ kind: "bad", text: r.error });
  }

  if (menu.error) return <LoadError text={menu.error} onRetry={menu.reload} />;
  if (!menu.data) return <Loading />;

  const all = menu.data.menu;
  const sum = menuSummary(all);
  const narrowed = narrowing(query, missing);
  const rows = filterMenu(all, query, missing);
  const shown = rows.reduce((n, r) => n + r.dishes.length, 0);
  const isOpen = (id: string) => (narrowed ? !folded.includes(id) : open === id);
  const toggle = (id: string) => {
    if (narrowed) setFolded((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]));
    else setOpen(open === id ? null : id);
  };
  const edit = (id: string) => { setNote(null); setRowNote(null); setSheet({ kind: "edit", id }); };
  const dishes = (n: number) => (n === 1 ? t("1 dish") : t("{n} dishes", { n }));
  const flip = (m: Exclude<Missing, null>) => show(missing === m ? null : m);

  return (
    <div className="me">
      <div className="me-sum" role="group" aria-label={t("Your menu at a glance")}>
        <p className="me-fact"><b>{sum.categories}</b><span>{t("Categories")}</span></p>
        <p className="me-fact"><b>{sum.dishes}</b><span>{t("Dishes")}</span></p>
        <button type="button" className="me-fact me-filter" aria-pressed={missing === "photo"} disabled={sum.noPhoto === 0 && missing !== "photo"} onClick={() => flip("photo")}>
          <b>{sum.noPhoto}</b><span>{t("Without a photo")}</span><small>{missing === "photo" ? t("Showing them. Press to show all") : sum.noPhoto ? t("Show them") : t("All have one")}</small>
        </button>
        <button type="button" className="me-fact me-filter" aria-pressed={missing === "arabic"} disabled={sum.noArabic === 0 && missing !== "arabic"} onClick={() => flip("arabic")}>
          <b>{sum.noArabic}</b><span>{t("Without an Arabic name")}</span><small>{missing === "arabic" ? t("Showing them. Press to show all") : sum.noArabic ? t("Show them") : t("All have one")}</small>
        </button>
      </div>

      <div className="me-bar">
        <label className="me-search">
          <span className="ow-sr">{t("Search dishes")}</span>
          <input className="ow-in" type="search" value={query} onChange={(e) => search(e.target.value)} placeholder={t("Search a dish, in English or Arabic")} autoComplete="off" enterKeyHint="search" />
        </label>
        <button type="button" className="ow-btn primary" onClick={() => { setNote(null); setSheet({ kind: "new", categoryId: null }); }}>{t("Add a dish")}</button>
      </div>

      {narrowed && (
        <p className="me-showing" role="status">
          <span>{shown === 0 ? t("No dish matches.") : t("{n} of {total} dishes shown", { n: shown, total: sum.dishes })}</span>
          <button type="button" className="ow-btn small" onClick={() => { search(""); show(null); }}>{t("Show the whole menu")}</button>
        </p>
      )}
      <Msg note={note} />

      {all.length === 0 ? (
        <section className="ow-panel"><p className="ow-note">{t("Your menu is empty. Add a category first, for example Grills, then its dishes.")}</p></section>
      ) : (
        <ul className="me-cats">
          {rows.map(({ category: c, dishes: list }) => {
            const opened = isOpen(c.id);
            const k = countDishes(c.items);
            return (
              <li key={c.id} className={`me-cat${opened ? " is-open" : ""}`}>
                <h3 className="me-cat-h" id={`me-h-${c.id}`}>
                  <button type="button" className="me-cat-btn" aria-expanded={opened} aria-controls={`me-c-${c.id}`} onClick={() => toggle(c.id)}>
                    <span className="me-cat-name">
                      <b>{name(c)}</b>
                      {second(c) && <span lang={t.lang === "ar" ? "en" : "ar"}>{second(c)}</span>}
                    </span>
                    <span className="me-cat-meta">
                      {c.meal === "breakfast" && <span className="me-flag">{t("Breakfast menu")}</span>}
                      {c.meal === "lunch" && <span className="me-flag">{t("Lunch menu")}</span>}
                      <span className="me-count">{dishes(k.dishes)}</span>
                      {k.noPhoto > 0 && <span className="me-flag">{t("{n} without a photo", { n: k.noPhoto })}</span>}
                      {k.soldOut > 0 && <span className="me-flag">{t("{n} sold out", { n: k.soldOut })}</span>}
                      {k.noArabic > 0 && <span className="me-flag">{t("{n} without Arabic", { n: k.noArabic })}</span>}
                    </span>
                    <svg className="ow-ic me-chev" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M4 6l4 4 4-4" /></svg>
                  </button>
                </h3>
                {opened && (
                  <div className="me-cat-body" id={`me-c-${c.id}`}>
                    <div className="me-cat-acts">
                      <button type="button" className="ow-btn small" onClick={() => { setNote(null); setSheet({ kind: "new", categoryId: c.id }); }}>{t("Add a dish to {name}", { name: name(c) })}</button>
                    </div>
                    {list.length === 0 ? <p className="ow-note">{t("No dishes in this category yet.")}</p> : (
                      <ul className="me-dishes">
                        {list.map((d) => (
                          <li key={d.id} className="me-dish">
                            {d.imageUrl ? (
                              <button type="button" className="me-ph" onClick={() => edit(d.id)} aria-label={t("Change the photo of {name}", { name: d.nameEn })}>
                                {/* eslint-disable-next-line @next/next/no-img-element -- the venue's own photo, shown small */}
                                <img src={d.imageUrl} alt="" width={72} height={72} loading="lazy" />
                              </button>
                            ) : (
                              <label className={`me-ph is-empty${uploading === d.id ? " is-busy" : ""}`}>
                                <svg className="ow-ic" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" focusable="false"><path d="M8 3v10M3 8h10" /></svg>
                                <span>{uploading === d.id ? t("Saving…") : t("Add photo")}</span>
                                <input className="ow-sr" type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading !== null} aria-label={t("Add a photo of {name}", { name: d.nameEn })} onChange={(e) => { void rowPhoto(d, e.target.files?.[0]); e.target.value = ""; }} />
                              </label>
                            )}
                            <div className="me-dish-main">
                              <b>{name(d)}</b>
                              {second(d) ? <span lang={t.lang === "ar" ? "en" : "ar"}>{second(d)}</span> : <span className="me-miss">{t("No Arabic name yet")}</span>}
                              {rowNote?.id === d.id && <span className={`me-rownote ${rowNote.note.kind}`} role={rowNote.note.kind === "bad" ? "alert" : "status"}>{t(rowNote.note.text)}</span>}
                            </div>
                            <div className="me-dish-meta">
                              <span className="me-price" dir="ltr">{filsText(d.priceFils)}</span>
                              <span className={`me-state${d.available ? "" : " is-out"}`}>{d.available ? t("Available") : t("Sold out")}</span>
                            </div>
                            <button type="button" className="ow-btn small me-edit" onClick={() => edit(d.id)} aria-label={t("Edit {name}", { name: d.nameEn })}>{t("Edit")}</button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!narrowed && <GroupsPanel call={call} menu={all} data={groups.data} onData={(d) => { groups.setData(d); menu.reload(); }} />}
      {!narrowed && (
        <div className="ow-actions me-foot">
          <button type="button" className="ow-btn" onClick={() => { setNote(null); setAddingCategory(true); }}>{t("Add a category")}</button>
        </div>
      )}

      {sheet && (
        <DishSheet call={call} menu={all} target={sheet} groups={groups.data} onMenu={setMenu} onClose={() => setSheet(null)}
          onSaved={(n) => { setSheet(null); setNote(n); }}
          onRemove={(d) => { setSheet(null); setDropping(d); }} />
      )}
      {addingCategory && (
        <CategorySheet call={call} menu={all} onClose={() => setAddingCategory(false)}
          onSaved={(m, id) => { setMenu(m); setAddingCategory(false); search(""); show(null); if (id) setOpen(id); setNote({ kind: "ok", text: tx("Category added.") }); }} />
      )}
      {dropping && (
        <Confirm title={t("Remove {name}?", { name: dropping.nameEn })} confirmLabel={t("Remove it")} danger onConfirm={() => { const d = dropping; setDropping(null); void removeDish(d); }} onClose={() => setDropping(null)}>
          <p className="ow-note ow-dialog-text">{t("It leaves the guest menu and the staff board. To hide it for one day, mark it sold out instead.")}</p>
        </Confirm>
      )}
    </div>
  );
}

function CategorySheet({ call, menu, onClose, onSaved }: { call: Call; menu: MenuView; onClose: () => void; onSaved: (menu: MenuView, newId: string | null) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    setBusy(true); setNote(null);
    const r = await call<{ menu: MenuView }>("/api/owner/menu", "POST", { kind: "category", nameEn: text("nameEn"), nameAr: text("nameAr") });
    setBusy(false);
    if (!r.ok) { if (r.status !== 401) setNote({ kind: "bad", text: r.error }); return; }
    const known = new Set(menu.map((c) => c.id));
    onSaved(r.data.menu, r.data.menu.find((c) => !known.has(c.id))?.id ?? null);
  }

  return (
    <Sheet eyebrow={t("Menu")} title={t("Add a category")} onClose={onClose}>
      <form className="ow-sheet-body" onSubmit={save}>
        <div className="ow-sheet-sec">
          <label className="ow-field">
            <span className="ow-lbl">{t("Category name (English)")}</span>
            <input className="ow-in" name="nameEn" required maxLength={60} dir="ltr" lang="en" placeholder={t("For example: Grills")} autoComplete="off" />
          </label>
          <label className="ow-field">
            <span className="ow-lbl">{t("Category name (Arabic)")}</span>
            <input className="ow-in" name="nameAr" maxLength={60} dir="rtl" lang="ar" autoComplete="off" />
          </label>
        </div>
        <Msg note={note} />
        <div className="ow-actions">
          <button className="ow-btn primary" type="submit" disabled={busy}>{busy ? t("Saving…") : t("Add the category")}</button>
          <button className="ow-btn" type="button" onClick={onClose}>{t("Cancel")}</button>
        </div>
      </form>
    </Sheet>
  );
}
