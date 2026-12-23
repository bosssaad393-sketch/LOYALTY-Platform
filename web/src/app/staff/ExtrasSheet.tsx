"use client";

import { useEffect, useRef, useState } from "react";
import { filsMoney } from "@/lib/format";
import { useT, type T } from "@/lib/uiLang";
import { chosenOptions, groupKey, groupRules, missingGroups, unitPrice, type Choice, type GroupRule } from "@/lib/table/rules";
import { bumpOpt, optCount, toggleOpt } from "@/lib/table/ticket";
import { smallPhoto } from "./till/DishPhoto";
import "./extras.css";

export type ExtrasDish = { id: string; name: string; nameAr?: string | null; priceFils: number; choices?: Choice[] | null; imageUrl?: string; note?: string; noteAr?: string; allergens?: string[] };

/** "No onion" / "بدون بصل": a removal is typed as the ingredient, the word "No" comes from here. */
export const optionLabel = (t: T, c: Choice) => {
  const name = (t.lang === "ar" && c.ar) || c.en;
  return c.no ? t("No {name}", { name }) : name;
};

/** What a group asks for, in plain words: Required, Optional, Choose 2, Up to 3. */
export function ruleHint(t: T, r: GroupRule): string {
  if (!r.multi) return r.min ? t("Required") : t("Optional");
  if (r.min && r.min === r.max) return t("Choose {n}", { n: r.min });
  if (r.max < 99) return r.min ? t("Choose {min} to {max}", { min: r.min, max: r.max }) : t("Up to {n}", { n: r.max });
  return r.min ? t("At least {n}", { n: r.min }) : t("Optional");
}

const groupTitle = (t: T, r: GroupRule, n: number, many: boolean, sizes: boolean) =>
  (t.lang === "ar" && r.ar) || r.en || (r.multi ? t("Extras") : sizes ? t("Size") : many ? t("Choice {n}: pick one", { n }) : t("Pick one"));

/**
 * The extras sheet (POS ideas 1 to 6): tapping a dish with options slides this up on the till and the waiter's phone.
 * Questions first (sizes, how the egg is done, sugar level), then the add-ons with + and − where an extra can be had
 * more than once, removals ("No onion") free. The price updates as staff pick; Add stays at the bottom on every screen.
 * `preview` draws it inside the owner's editor instead of over the screen (nothing is added there).
 */
export default function ExtrasSheet({ dish, max = 20, start, onAdd, onClose, preview = false, addLabel, withNote = false }: {
  dish: ExtrasDish;
  max?: number;
  start?: { opts: number[]; qty: number };
  onAdd: (opts: number[], qty: number, note: string) => void;
  /** A note for the kitchen under the options (the waiter's phone). */
  withNote?: boolean;
  onClose: () => void;
  preview?: boolean;
  addLabel?: string;
}) {
  const t = useT();
  const [opts, setOpts] = useState<number[]>(start?.opts ?? []);
  const [qty, setQty] = useState(start?.qty ?? 1);
  const [tried, setTried] = useState(false);
  const [note, setNote] = useState("");
  const head = useRef<HTMLHeadingElement>(null);
  const choices = dish.choices ?? [];
  const rules = groupRules(choices);
  const missing = new Set(missingGroups(choices, opts).map((r) => r.key));
  const chosen = chosenOptions(choices, opts);
  const unit = unitPrice(dish.priceFils, chosen);
  const asks = rules.filter((r) => !r.multi).length;

  useEffect(() => { if (!preview) head.current?.focus({ preventScroll: true }); }, [preview]);
  useEffect(() => {
    if (preview) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, preview]);

  function add() {
    if (missing.size) { setTried(true); return; }
    onAdd(opts, qty, note.trim());
  }

  const qNo = new Map(rules.filter((r) => !r.multi).map((r, i) => [r.key, i + 1]));
  // The preview sits inside the owner's own form, and a form may not hold another form.
  const Root = preview ? "div" : "form";
  const body = (
    <Root className={`xs${preview ? " xs-preview" : ""}`} role={preview ? undefined : "dialog"} aria-modal={preview ? undefined : true} aria-labelledby={`xs-h-${dish.id}`}
      onSubmit={preview ? undefined : (e: React.FormEvent) => { e.preventDefault(); add(); }}>
      <header className="xs-head">
        <div className="xs-title">
          <h2 id={`xs-h-${dish.id}`} ref={head} tabIndex={-1}>{(t.lang === "ar" && dish.nameAr) || dish.name}</h2>
          {((t.lang === "ar" && dish.noteAr) || dish.note) && <p className="xs-desc" dir="auto">{(t.lang === "ar" && dish.noteAr) || dish.note}</p>}
          {dish.allergens?.length ? <p className="xs-allergens">{t("Contains: {list}", { list: dish.allergens.map((a) => t(ALLERGEN_WORDS[a] ?? a)).join(", ") })}</p> : null}
        </div>
        {!preview && <button type="button" className="xs-close" onClick={onClose}>{t("Close")}</button>}
      </header>
      <div className="xs-body">
        {/* eslint-disable-next-line @next/next/no-img-element -- the venue's own dish photo */}
        {dish.imageUrl && !preview && <img className="xs-photo" src={dish.imageUrl} alt="" onError={smallPhoto} />}
        {rules.map((r) => {
          const inGroup = choices.map((c, k) => [c, k] as const).filter(([c]) => groupKey(c) === r.key);
          const picked = chosen.filter((c) => groupKey(c) === r.key).length;
          const open = missing.has(r.key);
          return (
            <fieldset key={r.key} className={`xs-group${open && tried ? " need" : ""}`}>
              <legend>
                <span>{groupTitle(t, r, qNo.get(r.key) ?? 1, asks > 1, choices.some((c) => c.size && groupKey(c) === r.key))}</span>
                <small className={open ? "xs-req" : ""}>{ruleHint(t, r)}{r.multi && r.max < 99 ? ` · ${picked}/${r.max}` : ""}</small>
              </legend>
              <div className="xs-opts">
                {inGroup.map(([c, k]) => {
                  const n = optCount(opts, k);
                  const many = r.multi && (c.max ?? 1) > 1;
                  const price = c.size ? filsMoney(c.fils ?? 0) : c.fils ? `+${filsMoney(c.fils)}` : "";
                  if (many && n > 0) {
                    return (
                      <div key={k} className="xs-opt on xs-many">
                        <span className="xs-oname">{optionLabel(t, c)}{price && <small dir="ltr">{price}</small>}</span>
                        <span className="xs-step">
                          <button type="button" aria-label={t("One less {name}", { name: optionLabel(t, c) })} onClick={() => setOpts(bumpOpt(choices, opts, k, -1))}>−</button>
                          <b aria-live="polite">{n}</b>
                          <button type="button" aria-label={t("One more {name}", { name: optionLabel(t, c) })} disabled={n >= (c.max ?? 1) || picked >= r.max} onClick={() => setOpts(bumpOpt(choices, opts, k, 1))}>+</button>
                        </span>
                      </div>
                    );
                  }
                  return (
                    <button key={k} type="button" className={`xs-opt${n ? " on" : ""}${c.no ? " xs-no" : ""}`} aria-pressed={n > 0} disabled={c.out || (!n && r.multi && picked >= r.max)}
                      onClick={() => setOpts(toggleOpt(choices, opts, k))}>
                      <span className="xs-oname">{optionLabel(t, c)}</span>
                      <small dir={c.out ? undefined : "ltr"}>{c.out ? t("Sold out") : price}</small>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
        {withNote && <input className="xs-note" type="text" dir="auto" maxLength={120} placeholder={t("Note for the kitchen")} aria-label={t("Note for the kitchen")} value={note} onChange={(e) => setNote(e.target.value)} />}
      </div>
      <footer className="xs-foot">
        <span className="xs-step xs-qty" role="group" aria-label={t("How many")}>
          <button type="button" aria-label={t("One less")} disabled={qty <= 1} onClick={() => setQty(qty - 1)}>−</button>
          <b aria-live="polite">{qty}</b>
          <button type="button" aria-label={t("One more")} disabled={qty >= max} onClick={() => setQty(qty + 1)}>+</button>
        </span>
        <button type={preview ? "button" : "submit"} className="xs-add" aria-disabled={missing.size > 0} onClick={preview ? () => setTried(true) : undefined}>
          <span>{missing.size && tried ? t("Pick an answer to each choice") : addLabel ?? t("Add")}</span>
          <b dir="ltr">{filsMoney(unit * qty)}</b>
        </button>
      </footer>
    </Root>
  );
  if (preview) return body;
  return <div className="xs-scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>{body}</div>;
}

/** The allergen tags (0063), as staff and guests read them. */
export const ALLERGEN_WORDS: Record<string, string> = {
  gluten: "Gluten", dairy: "Dairy", egg: "Egg", nuts: "Nuts", peanuts: "Peanuts", sesame: "Sesame", fish: "Fish", shellfish: "Shellfish", soy: "Soy", mustard: "Mustard", celery: "Celery",
};
