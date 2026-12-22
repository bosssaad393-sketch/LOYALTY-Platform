"use client";

import { filsText, parsePriceFils, type Choice } from "@/lib/table/rules";
import { useT } from "@/lib/uiLang";
import "./extrasEditor.css";

// The owner's option rows (POS idea 13), for a dish's own options and for a shared group. Plain words: what the guest
// picks, its Arabic name, what kind it is, its price. Optional: how many times, which station makes it, what stock it uses.

export type OptionKind = "size" | "one" | "two" | "extra" | "no";
export type OptionDraft = { en: string; ar: string; price: string; kind: OptionKind; max: number; cat: string; stock: string; qty: string };
export type StockRef = { id: string; name: string; unit: string };
export type SectionRef = { id: string; name: string };

export const blankOption = (kind: OptionKind): OptionDraft => ({ en: "", ar: "", price: "", kind, max: 1, cat: "", stock: "", qty: "" });

/** A stored option as the editor shows it. `sized` = the dish has sizes, so its questions are numbered one down. */
export function draftOf(c: Choice, sized = false): OptionDraft {
  const g = (c.g ?? 0) - (sized ? 1 : 0);
  const kind: OptionKind = c.size ? "size" : c.no ? "no" : c.extra ? "extra" : g >= 1 ? "two" : "one";
  return { en: c.en, ar: c.ar ?? "", price: c.fils ? filsText(c.fils) : "", kind, max: c.max ?? 1, cat: c.cat ?? "", stock: c.use?.[0]?.s ?? "", qty: c.use?.[0] ? String(c.use[0].q) : "" };
}

/** What the server takes (lib/table/optionInput.ts). */
export const sendOption = (o: OptionDraft) => ({
  en: o.en.trim(), ar: o.ar.trim(), price: o.price.trim(), kind: o.kind,
  ...(o.kind === "extra" && o.max > 1 ? { max: o.max } : {}),
  ...(o.kind === "extra" && o.cat ? { cat: o.cat } : {}),
  ...(o.stock && Number(o.qty) > 0 ? { use: [{ s: o.stock, q: Number(o.qty) }] } : {}),
});

/** The same option as the till's sheet reads it, for the live preview (prices the owner typed; unreadable = 0). */
export function previewChoice(o: OptionDraft, sized: boolean): Choice {
  const fils = o.kind === "no" ? 0 : parsePriceFils(o.price || "0") ?? 0;
  return {
    en: o.en.trim() || "…", ar: o.ar.trim() || null, ...(fils ? { fils } : {}),
    ...(o.kind === "extra" || o.kind === "no" ? { extra: true } : { g: (o.kind === "two" ? 1 : 0) + (sized && o.kind !== "size" ? 1 : 0) }),
    ...(o.kind === "size" ? { size: true, g: 0 } : {}), ...(o.kind === "no" ? { no: true } : {}), ...(o.kind === "extra" && o.max > 1 ? { max: o.max } : {}),
  };
}

export default function OptionRows({ options, setOptions, kinds, sections, stock, max = 24, label }: {
  options: OptionDraft[];
  setOptions: (next: OptionDraft[]) => void;
  /** The kinds this list may have (a shared group's options are all one kind, chosen on the group). */
  kinds: OptionKind[] | null;
  sections: SectionRef[];
  stock: StockRef[];
  max?: number;
  label: string;
}) {
  const t = useT();
  const set = (k: number, change: Partial<OptionDraft>) => setOptions(options.map((o, j) => (j === k ? { ...o, ...change } : o)));
  const KIND: Record<OptionKind, string> = { size: t("Size (its own price)"), one: t("Choose one"), two: t("Choose one (second question)"), extra: t("Add-on"), no: t("Removal (free)") };
  return (
    <div className="xe-rows" role="group" aria-label={label}>
      {options.map((o, k) => (
        <div className="xe-row" key={k}>
          <div className="xe-main">
            <input className="ow-in" aria-label={t("Option name (English)")} placeholder={o.kind === "no" ? t("Ingredient, e.g. Onion") : t("Option name (English)")} maxLength={40} dir="ltr" lang="en" value={o.en} onChange={(e) => set(k, { en: e.target.value })} autoComplete="off" />
            <input className="ow-in" aria-label={t("Option name (Arabic)")} placeholder={t("Option name (Arabic)")} maxLength={40} dir="rtl" lang="ar" value={o.ar} onChange={(e) => set(k, { ar: e.target.value })} autoComplete="off" />
            {kinds && kinds.length > 1 && (
              <select className="ow-in ow-select" aria-label={t("Kind of option")} value={o.kind} onChange={(e) => set(k, { kind: e.target.value as OptionKind })}>
                {kinds.map((x) => <option key={x} value={x}>{KIND[x]}</option>)}
              </select>
            )}
            {o.kind !== "no" && (
              <input className="ow-in" aria-label={o.kind === "size" ? t("Price of this size in BHD") : t("Extra price in BHD (optional)")} placeholder={o.kind === "size" ? t("Price") : t("Extra price")} inputMode="decimal" dir="ltr" maxLength={12} value={o.price} onChange={(e) => set(k, { price: e.target.value })} autoComplete="off" />
            )}
            <button className="ow-btn small" type="button" aria-label={t("Remove this option")} onClick={() => setOptions(options.filter((_, j) => j !== k))}>{t("Remove")}</button>
          </div>
          {(o.kind === "extra" || stock.length > 0) && (
            <details className="xe-more">
              <summary>{t("More: how many, station, stock")}</summary>
              <div className="xe-moregrid">
                {o.kind === "extra" && (
                  <label className="ow-field">
                    <span className="ow-lbl">{t("Most per dish")}</span>
                    <select className="ow-in ow-select" value={o.max} onChange={(e) => set(k, { max: Number(e.target.value) })}>
                      {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n === 1 ? t("Once") : t("Up to {n} times", { n })}</option>)}
                    </select>
                  </label>
                )}
                {o.kind === "extra" && (
                  <label className="ow-field">
                    <span className="ow-lbl">{t("Made at")}</span>
                    <select className="ow-in ow-select" value={o.cat} onChange={(e) => set(k, { cat: e.target.value })}>
                      <option value="">{t("Same station as the dish")}</option>
                      {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                )}
                {stock.length > 0 && (
                  <>
                    <label className="ow-field">
                      <span className="ow-lbl">{t("Uses stock")}</span>
                      <select className="ow-in ow-select" value={o.stock} onChange={(e) => set(k, { stock: e.target.value })}>
                        <option value="">{t("Nothing")}</option>
                        {stock.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </label>
                    {o.stock && (
                      <label className="ow-field">
                        <span className="ow-lbl">{t("Amount each time ({unit})", { unit: stock.find((s) => s.id === o.stock)?.unit ?? "" })}</span>
                        <input className="ow-in" inputMode="decimal" dir="ltr" maxLength={10} value={o.qty} onChange={(e) => set(k, { qty: e.target.value })} />
                      </label>
                    )}
                  </>
                )}
              </div>
            </details>
          )}
        </div>
      ))}
      {options.length < max && (
        <div className="xe-adds">
          {(kinds ?? ["extra"]).map((x) => (
            <button key={x} className="ow-btn small" type="button" onClick={() => setOptions([...options, blankOption(x)])}>
              {x === "size" ? t("Add a size") : x === "no" ? t("Add a removal") : x === "extra" ? t("Add an add-on") : x === "two" ? t("Add an answer to question 2") : t("Add an answer")}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
