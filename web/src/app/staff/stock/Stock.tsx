"use client";

import PhoneBar from "@/components/PhoneBar";
import TablesLock from "../TablesLock";
import { useCallback, useEffect, useMemo, useState } from "react";
import { bahrainDay, bahrainTime } from "@/lib/format";
import { tx } from "@/lib/uiArabic";
import { LangToggle, UiLangProvider, useT, type UiLang } from "@/lib/uiLang";
import { CATEGORIES, costPer, isLow, isOut, qtyText, shoppingList, suppliesSummary, UNITS, type Category, type RecipeLine, type StockItem, type Unit } from "@/lib/till/stock";
import { filsMoney as formatBhd } from "@/lib/format";
import { guessMapping, parseCsv, parseXlsx, toRows, type Mapping, type Table } from "@/lib/till/stockImport";
import "../till/till.css";
import "../shift/shift.css";
import "./stock.css";
import "../console.css";

type Dish = { id: string; name: string; nameAr: string | null; available: boolean };
type Move = { id: string; stockId: string; kind: "sale" | "receive" | "waste" | "count"; delta: number; note: string | null; at: string };
type Data = { ready: boolean; items: StockItem[]; recipes: RecipeLine[]; dishes: Dish[]; moves: Move[]; today?: Move[] };
const KIND: Record<Move["kind"], string> = { sale: tx("Served"), receive: tx("Received"), waste: tx("Waste"), count: tx("Count") };
const CAT: Record<Category, string> = { kitchen: tx("Kitchen"), drinks: tx("Drinks"), shisha: tx("Shisha"), cleaning: tx("Cleaning"), packaging: tx("Packaging"), other: tx("Other") };
/** Quick amounts for the delivery / waste / count field, in the item's own unit. */
const STEPS: Record<Unit, number[]> = { pcs: [1, 6, 12, 30], pack: [1, 2, 5, 10], g: [100, 250, 500, 1000], kg: [1, 2, 5, 10], ml: [250, 500, 1000, 2000], l: [1, 2, 5, 10] };
const UNIT: Record<Unit, string> = { pcs: tx("pieces"), g: tx("grams"), kg: tx("kilograms"), ml: tx("millilitres"), l: tx("litres"), pack: tx("packs") };

export default function Stock({ lang = "en", ...props }: { lang?: UiLang; venue: string; isManager: boolean; locked?: boolean }) {
  return <UiLangProvider lang={lang}><StockScreen {...props} /></UiLangProvider>;
}

function StockScreen({ venue, isManager, locked: startLocked = false }: { venue: string; isManager: boolean; locked?: boolean }) {
  const t = useT();
  const [locked, setLocked] = useState(startLocked);
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<"overview" | "stock" | "buy" | "recipes">("overview");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState("");
  const [importing, setImporting] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/staff/stock").catch(() => null);
    if (!res) return setError(t("No connection. Try again."));
    if (res.status === 401 || res.status === 423) return window.location.reload();
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setError(t(typeof d.error === "string" ? d.error : "Something went wrong."));
    setData(d);
  }, [t]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  /** Manager actions carry the PIN typed at the top when a staff member (not a manager) is signed in. */
  async function post(body: Record<string, unknown>, okText: string, manager = false): Promise<boolean> {
    setBusy(true); setError(null); setDone(null);
    const res = await fetch("/api/staff/stock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, ...(manager && !isManager && pin ? { pin } : {}) }) }).catch(() => null);
    setBusy(false);
    if (!res) { setError(t("No connection. Try again.")); return false; }
    if (res.status === 401 || res.status === 423) { window.location.reload(); return false; }
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); return false; }
    setData(d); setDone(okText);
    return true;
  }

  if (locked) return <TablesLock venue={venue} onOpen={() => { setLocked(false); void load(); }} />;
  const low = data ? data.items.filter((s) => isLow(s) || isOut(s)) : [];
  const toBuy = data ? shoppingList(data.items).reduce((n, g) => n + g.lines.length, 0) : 0;
  return (
    <div className="tl sh" dir={t.dir} lang={t.lang}>
      <header className="tl-top">
        <span className="tl-venue">{venue} · {t("Supplies")}</span>
        <nav className="sh-nav">
          <LangToggle className="tl-btn tl-link" staff />
        </nav>
      </header>
      <div role="alert">{error && <p className="tl-banner bad">{error}</p>}</div>
      <div role="status">{done && <p className="tl-banner bt-closed">{done}</p>}</div>
      {!data ? <p className="tl-loading">{t("Loading…")}</p> : !data.ready ? (
        <p className="tl-banner">{t("Stock needs the update on the database first (migration 0051).")}</p>
      ) : (
        <main className="sh-body">
          <PhoneBar items={[
            { label: t("Overview"), icon: "home", on: tab === "overview", onPress: () => setTab("overview") },
            { label: t("On hand"), icon: "box", on: tab === "stock", onPress: () => setTab("stock") },
            { label: t("To buy"), icon: "cart", on: tab === "buy", badge: toBuy, onPress: () => setTab("buy") },
            { label: t("Recipes"), icon: "book", on: tab === "recipes", onPress: () => setTab("recipes") },
          ]}><LangToggle className="" staff /></PhoneBar>
          <section className="sh-main">
            <div className="tl-filters" role="group" aria-label={t("Stock")}>
              <button type="button" className={tab === "overview" ? "on" : ""} aria-pressed={tab === "overview"} onClick={() => setTab("overview")}>{t("Overview")}</button>
              <button type="button" className={tab === "stock" ? "on" : ""} aria-pressed={tab === "stock"} onClick={() => setTab("stock")}>{t("On hand")} <b>{data.items.filter((s) => s.active).length}</b></button>
              <button type="button" className={tab === "buy" ? "on" : ""} aria-pressed={tab === "buy"} onClick={() => setTab("buy")}>{t("To buy")} <b>{toBuy}</b></button>
              <button type="button" className={tab === "recipes" ? "on" : ""} aria-pressed={tab === "recipes"} onClick={() => setTab("recipes")}>{t("Recipes")} <b>{new Set(data.recipes.map((r) => r.itemId)).size}</b></button>
            </div>
            {!isManager && (tab === "stock" || tab === "recipes") && (
              <label className="tl-whyfield sk-pin">
                <span>{t("Manager's PIN (for counts, items and recipes)")}</span>
                <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" type="password" autoComplete="off" />
              </label>
            )}
            {low.length > 0 && tab === "stock" && <p className="tl-banner bad">{t("Low or out: {names}", { names: low.map((s) => s.name).join(", ") })}</p>}
            {tab === "overview" ? <Overview data={data} go={setTab} /> : tab === "buy" ? <ToBuy items={data.items} /> : tab === "stock" ? (importing ? <ImportSheet needPin={!isManager} pin={pin} onDone={(msg) => { setImporting(false); setDone(msg); void load(); }} onCancel={() => setImporting(false)} /> : <OnHand data={data} busy={busy} post={post} onImport={() => setImporting(true)} />) : <Recipes data={data} busy={busy} post={post} />}
          </section>
          <aside className="sh-side">
            <h2 className="tl-gh">{t("Last changes")}</h2>
            {data.moves.length === 0 ? <p className="tl-none">{t("Nothing yet.")}</p> : (
              <ul className="sh-list sk-moves">
                {data.moves.map((m) => {
                  const s = data.items.find((x) => x.id === m.stockId);
                  return (
                    <li key={m.id} className="sh-bill">
                      <span><bdi>{bahrainDay(m.at)} {bahrainTime(m.at)}</bdi> · {t(KIND[m.kind])} · {s?.name ?? "?"}{m.note ? ` · ${m.note}` : ""}</span>
                      <b className={m.delta < 0 ? "sk-neg" : "sk-pos"} dir="ltr">{m.delta > 0 ? "+" : ""}{qtyText(m.delta, s?.unit ?? "")}</b>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        </main>
      )}
    </div>
  );
}

type Post = (body: Record<string, unknown>, okText: string, manager?: boolean) => Promise<boolean>;

function OnHand({ data, busy, post, onImport }: { data: Data; busy: boolean; post: Post; onImport: () => void }) {
  const t = useT();
  const [doing, setDoing] = useState<{ id: string; kind: "receive" | "waste" | "count" } | null>(null);
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState<StockItem | "new" | null>(null);
  const [cat, setCat] = useState<Category | "all" | "low">("all");
  const [find, setFind] = useState("");
  const uses = (id: string) => new Set(data.recipes.filter((r) => r.stockId === id).map((r) => r.itemId)).size;
  const q = find.trim().toLowerCase();
  const shown = data.items
    .filter((s) => cat === "all" || (cat === "low" ? isLow(s) || isOut(s) : (s.category ?? "other") === cat))
    .filter((s) => !q || s.name.toLowerCase().includes(q) || (s.supplier ?? "").toLowerCase().includes(q))
    // Out first, then low, then the rest by name.
    .sort((a, b) => Number(isOut(b)) - Number(isOut(a)) || Number(isLow(b)) - Number(isLow(a)) || a.name.localeCompare(b.name));
  const count = (c: Category) => data.items.filter((s) => (s.category ?? "other") === c).length;
  const lowCount = data.items.filter((s) => isLow(s) || isOut(s)).length;
  if (editing) return <ItemForm item={editing === "new" ? null : editing} busy={busy} onCancel={() => setEditing(null)}
    onSave={async (b) => { if (await post({ action: "item", ...b }, t("Saved."), true)) setEditing(null); }} />;
  return (
    <>
      <div className="sk-tools">
        <label className="tl-whyfield tl-find"><span className="tl-sr">{t("Search supplies")}</span><input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("Search supplies")} dir="auto" /></label>
        <button type="button" className="tl-btn tl-ordernew" onClick={() => setEditing("new")}>{t("Add a supply")}</button>
        <button type="button" className="tl-btn" onClick={onImport}>{t("Import from Excel")}</button>
      </div>
      <div className="sk-chips" role="group" aria-label={t("Sections")}>
        <button type="button" className={cat === "all" ? "on" : ""} aria-pressed={cat === "all"} onClick={() => setCat("all")}>{t("All")} <b>{data.items.length}</b></button>
        {lowCount > 0 && <button type="button" className={`sk-chiplow${cat === "low" ? " on" : ""}`} aria-pressed={cat === "low"} onClick={() => setCat("low")}>{t("Low or out")} <b>{lowCount}</b></button>}
        {CATEGORIES.filter((c) => count(c) > 0).map((c) => <button key={c} type="button" className={cat === c ? "on" : ""} aria-pressed={cat === c} onClick={() => setCat(c)}>{t(CAT[c])} <b>{count(c)}</b></button>)}
      </div>
      {data.items.length === 0 && <p className="tl-none">{t("No supplies yet. Add what the venue keeps (eggs, milk, tea, coal, cups), then give dishes their recipes.")}</p>}
      {data.items.length > 0 && shown.length === 0 && <p className="tl-none">{t("Nothing here.")}</p>}
      <ul className="oo-live sk-cards">
        {shown.map((s) => {
          const out = isOut(s), lowNow = isLow(s);
          const fill = s.par ? Math.max(0, Math.min(1, s.onHand / s.par)) : null;
          return (
            <li key={s.id} className={`oo-card sk-card${out ? " oo-late" : lowNow ? "" : " oo-calm"}${s.active ? "" : " off"}`}>
              <div className="oo-card-head">
                <span className="oo-table sk-name">{s.name}</span>
                <span className="oo-state">{out ? t("Out of stock") : lowNow ? t("Low") : s.active ? t("OK") : t("Not in use")}</span>
              </div>
              <div className="sk-amount"><b dir="ltr">{qtyText(s.onHand, s.unit)}</b>{s.par ? <small dir="ltr">/ {qtyText(s.par, s.unit)}</small> : null}</div>
              {fill !== null && <span className="sk-bar" aria-hidden="true"><i style={{ inlineSize: `${Math.round(fill * 100)}%` }} /></span>}
              <small className="sk-meta">
                {[s.category ? t(CAT[s.category]) : null, s.supplier, s.costFils != null ? `${formatBhd(s.costFils)} ${t(costPer(s.unit) === 1000 ? (s.unit === "g" ? "per kg" : "per litre") : "each")}` : null,
                  uses(s.id) ? t("Used in {n} dishes", { n: uses(s.id) }) : null, s.lowAt !== null ? t("Low at {q}", { q: qtyText(s.lowAt, s.unit) }) : null].filter(Boolean).join(" · ")}
              </small>
              {doing?.id === s.id ? (
                <form className="sk-do" onSubmit={async (e) => {
                  e.preventDefault();
                  const n = Number(qty.replace(",", "."));
                  if (!Number.isFinite(n) || n < 0) return;
                  const body = doing.kind === "count" ? { action: "count", stockId: s.id, counted: n, note } : { action: doing.kind, stockId: s.id, qty: n, note };
                  if (await post(body, t("Saved."), doing.kind === "count")) { setDoing(null); setQty(""); setNote(""); }
                }}>
                  <label className="tl-whyfield">
                    <span>{doing.kind === "count" ? t("Counted on the shelf ({unit})", { unit: t(UNIT[s.unit]) }) : doing.kind === "receive" ? t("Received ({unit})", { unit: t(UNIT[s.unit]) }) : t("Thrown away ({unit})", { unit: t(UNIT[s.unit]) })}</span>
                    <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" autoFocus required dir="ltr" />
                  </label>
                  {doing.kind !== "count" && (
                    <div className="sk-steps">{STEPS[s.unit].map((n) => <button key={n} type="button" className="tl-btn" onClick={() => setQty(String((Number(qty) || 0) + n))} dir="ltr">+{n}</button>)}</div>
                  )}
                  <label className="tl-whyfield"><span>{t("Note (optional)")}</span><input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} dir="auto" /></label>
                  <div className="tl-whyacts">
                    <button type="button" className="tl-btn" onClick={() => setDoing(null)}>{t("Keep")}</button>
                    <button type="submit" className="tl-btn tl-do" disabled={busy || !qty.trim()}>{t("Save")}</button>
                  </div>
                </form>
              ) : (
                <div className="sk-acts">
                  <button type="button" className="tl-btn sk-in" onClick={() => { setDoing({ id: s.id, kind: "receive" }); setQty(""); setNote(""); }}>+ {t("Received")}</button>
                  <button type="button" className="tl-btn" onClick={() => { setDoing({ id: s.id, kind: "waste" }); setQty(""); setNote(""); }}>− {t("Waste")}</button>
                  <button type="button" className="tl-btn" onClick={() => { setDoing({ id: s.id, kind: "count" }); setQty(String(s.onHand)); setNote(""); }}>{t("Count")}</button>
                  <button type="button" className="tl-quiet" onClick={() => setEditing(s)}>{t("Change")}</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Everything at a glance, worked out from the supplies, today's changes and the recipes: nothing to type. */
function Overview({ data, go }: { data: Data; go: (t: "stock" | "buy" | "recipes") => void }) {
  const t = useT();
  const sum = suppliesSummary(data.items, data.today ?? [], data.recipes);
  const money = (f: number, known: boolean, n = 1) => (!n ? "—" : known || f > 0 ? `${known ? "" : "≥ "}${formatBhd(f)}` : "—");
  const tiles: { label: string; value: string; note?: string; tone?: "bad" | "warn"; to?: "stock" | "buy" | "recipes" }[] = [
    { label: t("Out of stock"), value: String(sum.out), tone: sum.out ? "bad" : undefined, to: "stock" },
    { label: t("Low"), value: String(sum.low), tone: sum.low ? "warn" : undefined, to: "stock" },
    { label: t("To buy"), value: String(sum.toBuy), note: sum.toBuy ? money(sum.toBuyFils, sum.toBuyCostKnown) : undefined, to: "buy" },
    { label: t("Supplies on the shelf"), value: String(sum.total), note: sum.stockValueFils ? `${sum.noCost ? "≥ " : ""}${formatBhd(sum.stockValueFils)}` : undefined },
    { label: t("Used today"), value: money(sum.used.costFils, sum.used.costKnown, sum.used.lines.length), note: t("{n} supplies", { n: sum.used.lines.length }) },
    { label: t("Wasted today"), value: money(sum.wasted.costFils, sum.wasted.costKnown, sum.wasted.lines.length), note: t("{n} supplies", { n: sum.wasted.lines.length }), tone: sum.wasted.lines.length ? "warn" : undefined },
    { label: t("Received today"), value: money(sum.received.costFils, sum.received.costKnown, sum.received.lines.length), note: t("{n} supplies", { n: sum.received.lines.length }) },
  ];
  const list = (title: string, lines: { item: StockItem; qty: number; costFils: number | null }[]) => (
    <li className="oo-card sk-card oo-calm">
      <div className="oo-card-head"><span className="oo-table sk-name">{title}</span><span className="oo-state">{lines.length}</span></div>
      {lines.length === 0 ? <p className="tl-none">{t("Nothing yet today.")}</p> : (
        <ul className="oo-dishes sk-buy">
          {lines.slice(0, 8).map((l) => <li key={l.item.id}><span>{l.item.name}</span><b dir="ltr">{qtyText(l.qty, l.item.unit)}</b>{l.costFils !== null && <small dir="ltr">{formatBhd(l.costFils)}</small>}</li>)}
        </ul>
      )}
    </li>
  );
  const urgent = data.items.filter((s) => isOut(s) || isLow(s)).sort((a, b) => Number(isOut(b)) - Number(isOut(a)));
  return (
    <>
      <ul className="sk-tiles">
        {tiles.map((x) => (
          <li key={x.label} className={x.tone ? `is-${x.tone}` : ""}>
            {x.to ? <button type="button" onClick={() => go(x.to!)}><Tile {...x} /></button> : <div><Tile {...x} /></div>}
          </li>
        ))}
      </ul>
      <ul className="oo-live sk-cards">
        <li className={`oo-card sk-card${urgent.some(isOut) ? " oo-late" : urgent.length ? "" : " oo-calm"}`}>
          <div className="oo-card-head"><span className="oo-table sk-name">{t("Needs attention")}</span><span className="oo-state">{urgent.length}</span></div>
          {urgent.length === 0 ? <p className="tl-none">{t("Everything is stocked.")}</p> : (
            <ul className="oo-dishes sk-buy">
              {urgent.slice(0, 8).map((s) => <li key={s.id}><span>{s.name}</span><b dir="ltr">{qtyText(s.onHand, s.unit)}</b><small>{isOut(s) ? t("Out of stock") : t("Low")}</small></li>)}
            </ul>
          )}
        </li>
        {list(t("Used today"), sum.used.lines)}
        {list(t("Wasted today"), sum.wasted.lines)}
        {list(t("Received today"), sum.received.lines)}
      </ul>
      {(sum.noRecipe > 0 || sum.noCost > 0) && (
        <p className="tl-sub sk-hint">
          {[sum.noRecipe ? t("{n} supplies are in no recipe, so sales do not take them off.", { n: sum.noRecipe }) : null, sum.noCost ? t("{n} supplies have no cost, so totals leave them out.", { n: sum.noCost }) : null].filter(Boolean).join(" ")}
        </p>
      )}
    </>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return <><small>{label}</small><b dir="ltr">{value}</b>{note && <em dir="auto">{note}</em>}</>;
}

/** What to buy, per supplier, with the cost when every line has one. Copy puts it on the clipboard for a message. */
function ToBuy({ items }: { items: StockItem[] }) {
  const t = useT();
  const [copied, setCopied] = useState<string | null>(null);
  const groups = shoppingList(items);
  if (!groups.length) return <p className="tl-none">{t("Nothing to buy. Set \"Order up to\" on a supply to see how much to order.")}</p>;
  const text = (g: (typeof groups)[number]) => [g.supplier ?? t("No supplier"), ...g.lines.map((l) => `- ${l.item.name}: ${l.need !== null ? qtyText(l.need, l.item.unit) : t("low")}`)].join("\n");
  return (
    <ul className="oo-live sk-cards">
      {groups.map((g) => (
        <li key={g.supplier ?? "-"} className="oo-card sk-card">
          <div className="oo-card-head">
            <span className="oo-table sk-name">{g.supplier ?? t("No supplier")}</span>
            <span className="oo-state">{t("{n} items", { n: g.lines.length })}</span>
          </div>
          <ul className="oo-dishes sk-buy">
            {g.lines.map((l) => (
              <li key={l.item.id}>
                <span>{l.item.name}</span>
                <b dir="ltr">{l.need !== null ? qtyText(l.need, l.item.unit) : t("Low")}</b>
                {l.costFils !== null && <small dir="ltr">{formatBhd(l.costFils)}</small>}
              </li>
            ))}
          </ul>
          <div className="oo-total"><span>{t("About")}</span><b dir="ltr">{g.totalFils !== null ? formatBhd(g.totalFils) : t("cost not set")}</b></div>
          <div className="sk-acts">
            <button type="button" className="tl-btn" onClick={() => { void navigator.clipboard?.writeText(text(g)).then(() => setCopied(g.supplier ?? "-")); }}>{copied === (g.supplier ?? "-") ? t("Copied") : t("Copy list")}</button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function ItemForm({ item, busy, onSave, onCancel }: { item: StockItem | null; busy: boolean; onSave: (b: Record<string, unknown>) => void; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState(item?.name ?? "");
  const [unit, setUnit] = useState<Unit>(item?.unit ?? "pcs");
  const [lowAt, setLowAt] = useState(item?.lowAt !== null && item?.lowAt !== undefined ? String(item.lowAt) : "");
  const [par, setPar] = useState(item?.par != null ? String(item.par) : "");
  const [category, setCategory] = useState<Category | "">(item?.category ?? "");
  const [supplier, setSupplier] = useState(item?.supplier ?? "");
  const [cost, setCost] = useState(item?.costFils != null ? (item.costFils / 1000).toFixed(3) : "");
  const [auto, setAuto] = useState(item?.autoSoldOut ?? true);
  const [active, setActive] = useState(item?.active ?? true);
  const numOrNull = (v: string) => (v.trim() ? Number(v.replace(",", ".")) : null);
  const per = costPer(unit) === 1000 ? (unit === "g" ? t("per kg") : t("per litre")) : unit === "pack" ? t("per pack") : t("each");
  return (
    <form className="tl-why sk-form" onSubmit={(e) => {
      e.preventDefault();
      const low = numOrNull(lowAt), p = numOrNull(par), c = numOrNull(cost);
      if ([low, p, c].some((n) => n !== null && (!Number.isFinite(n) || n < 0))) return;
      onSave({ ...(item ? { id: item.id } : {}), name: name.trim(), unit, lowAt: low, par: p, category: category || null, supplier: supplier.trim() || null,
        costFils: c === null ? null : Math.round(c * 1000), autoSoldOut: auto, active });
    }}>
      <h3 className="rv-h3">{item ? t("Change {name}", { name: item.name }) : t("Add a supply")}</h3>
      <label className="tl-whyfield"><span>{t("Name")}</span><input value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} dir="auto" placeholder={t("Eggs, milk, karak tea, coal…")} /></label>
      <div className="sk-two">
        <label className="tl-whyfield"><span>{t("Section")}</span>
          <select value={category} onChange={(e) => setCategory(e.target.value as Category | "")}><option value="">{t("(none)")}</option>{CATEGORIES.map((c) => <option key={c} value={c}>{t(CAT[c])}</option>)}</select>
        </label>
        <label className="tl-whyfield"><span>{t("Counted in")}</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>{UNITS.map((u) => <option key={u} value={u}>{t(UNIT[u])} ({u})</option>)}</select>
        </label>
      </div>
      <div className="sk-two">
        <label className="tl-whyfield"><span>{t("Warn when at or under (optional)")}</span><input value={lowAt} onChange={(e) => setLowAt(e.target.value)} inputMode="decimal" dir="ltr" /></label>
        <label className="tl-whyfield"><span>{t("Order up to (optional)")}</span><input value={par} onChange={(e) => setPar(e.target.value)} inputMode="decimal" dir="ltr" /></label>
      </div>
      <div className="sk-two">
        <label className="tl-whyfield"><span>{t("Supplier (optional)")}</span><input value={supplier} maxLength={60} onChange={(e) => setSupplier(e.target.value)} dir="auto" /></label>
        <label className="tl-whyfield"><span>{t("Cost in BHD, {per} (optional)", { per })}</span><input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" dir="ltr" placeholder="0.000" /></label>
      </div>
      <label className="sk-check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> {t("When it runs out, mark its dishes sold out")}</label>
      {item && <label className="sk-check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> {t("In use")}</label>}
      <div className="tl-whyacts">
        <button type="button" className="tl-btn" onClick={onCancel}>{t("Keep")}</button>
        <button type="submit" className="tl-btn tl-do" disabled={busy || !name.trim()}>{t("Save")}</button>
      </div>
    </form>
  );
}

function Recipes({ data, busy, post }: { data: Data; busy: boolean; post: Post }) {
  const t = useT();
  const nm = (d: Dish) => (t.lang === "ar" && d.nameAr) || d.name;
  const [find, setFind] = useState("");
  const [dishId, setDishId] = useState<string | null>(null);
  const [lines, setLines] = useState<{ stockId: string; qty: string }[]>([]);
  const count = useMemo(() => new Map(data.dishes.map((d) => [d.id, data.recipes.filter((r) => r.itemId === d.id).length])), [data]);
  const q = find.trim().toLowerCase();
  const dish = data.dishes.find((d) => d.id === dishId) ?? null;
  const open = (d: Dish) => { setDishId(d.id); setLines(data.recipes.filter((r) => r.itemId === d.id).map((r) => ({ stockId: r.stockId, qty: String(r.qty) }))); };
  const active = data.items.filter((s) => s.active);
  if (dish) {
    return (
      <form className="tl-why" onSubmit={async (e) => {
        e.preventDefault();
        const clean = lines.filter((l) => l.stockId && Number(l.qty) > 0).map((l) => ({ stockId: l.stockId, qty: Number(l.qty.replace(",", ".")) }));
        if (await post({ action: "recipe", itemId: dish.id, lines: clean }, t("Recipe saved."), true)) setDishId(null);
      }}>
        <h3 className="rv-h3">{t("One portion of {name} uses", { name: nm(dish) })}</h3>
        {active.length === 0 && <p className="tl-sub">{t("Add stock items first.")}</p>}
        {lines.map((l, i) => {
          const s = data.items.find((x) => x.id === l.stockId);
          return (
            <div key={i} className="sk-line">
              <select value={l.stockId} aria-label={t("Stock item")} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, stockId: e.target.value } : x)))}>
                <option value="">{t("Pick an item")}</option>
                {active.map((s2) => <option key={s2.id} value={s2.id}>{s2.name}</option>)}
              </select>
              <input value={l.qty} inputMode="decimal" dir="ltr" aria-label={t("How much")} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
              <span className="sk-unit">{s?.unit ?? ""}</span>
              <button type="button" className="tl-quiet" onClick={() => setLines(lines.filter((_, j) => j !== i))}>{t("Remove")}</button>
            </div>
          );
        })}
        {active.length > 0 && <button type="button" className="tl-btn" onClick={() => setLines([...lines, { stockId: "", qty: "1" }])}>{t("Add an ingredient")}</button>}
        <div className="tl-whyacts">
          <button type="button" className="tl-btn" onClick={() => setDishId(null)}>{t("Keep")}</button>
          <button type="submit" className="tl-btn tl-do" disabled={busy}>{t("Save recipe")}</button>
        </div>
      </form>
    );
  }
  return (
    <>
      <label className="tl-whyfield tl-find"><span className="tl-sr">{t("Search the menu")}</span><input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("Search the menu")} dir="auto" /></label>
      <ul className="sk-list">
        {data.dishes.filter((d) => !q || d.name.toLowerCase().includes(q) || (d.nameAr ?? "").includes(find.trim())).map((d) => (
          <li key={d.id}>
            <button type="button" className="tl-btn sk-dish" onClick={() => open(d)}>
              <span>{nm(d)}{d.available ? "" : ` · ${t("Sold out")}`}</span>
              <small>{count.get(d.id) ? t("{n} ingredients", { n: count.get(d.id)! }) : t("No recipe")}</small>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}


/** Import the sheet the venue already keeps: pick the file, match the columns, check the preview, then save. */
function ImportSheet({ needPin, pin, onDone, onCancel }: { needPin: boolean; pin: string; onDone: (msg: string) => void; onCancel: () => void }) {
  const t = useT();
  const [table, setTable] = useState<Table | null>(null);
  const [map, setMap] = useState<Mapping>({ name: -1, unit: -1, onHand: -1, lowAt: -1 });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const plan = useMemo(() => (table ? toRows(table, map) : null), [table, map]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const rows = /\.(xlsx|xlsm)$/i.test(file.name) ? await parseXlsx(await file.arrayBuffer()) : parseCsv(await file.text());
      if (rows.length < 2) { setError(t("The sheet has no rows under the headings.")); return; }
      setTable(rows);
      setMap(guessMapping(rows[0]));
    } catch (e) {
      setError(t(e instanceof Error ? e.message : "This file could not be read. Save it as .xlsx or .csv."));
    }
  }
  async function save() {
    if (!plan || !plan.rows.length) return;
    setBusy(true); setError(null);
    const res = await fetch("/api/staff/stock/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rows: plan.rows, ...(needPin && pin ? { pin } : {}) }) }).catch(() => null);
    setBusy(false);
    if (!res) { setError(t("No connection. Try again.")); return; }
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setError(t(typeof d.error === "string" ? d.error : "Something went wrong.")); return; }
    onDone(t("Imported: {a} new items, {b} already there, {c} counts set.", { a: d.added, b: d.existing, c: d.counted }));
  }
  const header = table?.[0] ?? [];
  const cols: { key: keyof Mapping; label: string }[] = [{ key: "name", label: t("Item name") }, { key: "unit", label: t("Unit") }, { key: "onHand", label: t("Quantity on hand") }, { key: "lowAt", label: t("Warn when at or under") }];
  return (
    <section className="sk-import">
      <h3 className="rv-h3">{t("Import from Excel")}</h3>
      <p className="tl-sub">{t("Choose your Excel (.xlsx) or .csv file. The first row must be the headings. Nothing is saved until you press Import.")}</p>
      <input type="file" accept=".xlsx,.xlsm,.csv,.tsv,text/csv" onChange={(e) => void pick(e.target.files?.[0])} />
      {error && <p className="tl-banner bad" role="alert">{error}</p>}
      {table && plan && (
        <>
          <div className="sk-map">
            {cols.map((c) => (
              <label key={c.key} className="tl-whyfield"><span>{c.label}</span>
                <select value={map[c.key]} onChange={(e) => setMap({ ...map, [c.key]: Number(e.target.value) })}>
                  <option value={-1}>{t("(none)")}</option>
                  {header.map((h, i) => <option key={i} value={i}>{h || `${t("Column")} ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
          </div>
          {map.name < 0 ? <p className="tl-none">{t("Choose which column holds the item name.")}</p> : (
            <>
              <p className="tl-sub">{t("{n} items to import, {s} rows skipped (empty or repeated names). Items already in stock are left as they are.", { n: plan.rows.length, s: plan.skipped })}</p>
              <ul className="sk-list sk-preview">
                {plan.rows.slice(0, 8).map((r) => <li key={r.name} className="sk-row"><div className="sk-top"><div><b>{r.name}</b><small>{r.unit}{r.onHand !== null ? ` · ${t("on hand")} ${r.onHand}` : ""}{r.lowAt !== null ? ` · ${t("low at")} ${r.lowAt}` : ""}</small></div></div></li>)}
              </ul>
              {plan.rows.length > 8 && <p className="tl-sub">{t("and {n} more", { n: plan.rows.length - 8 })}</p>}
            </>
          )}
        </>
      )}
      <div className="tl-whyacts">
        <button type="button" className="tl-btn" onClick={onCancel}>{t("Keep")}</button>
        <button type="button" className="tl-btn tl-do" disabled={busy || !plan || !plan.rows.length || map.name < 0} onClick={() => void save()}>{busy ? t("Importing…") : t("Import")}</button>
      </div>
    </section>
  );
}
