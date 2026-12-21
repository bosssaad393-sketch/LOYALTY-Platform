"use client";

import TablesLock from "../TablesLock";
import { useCallback, useEffect, useMemo, useState } from "react";
import { bahrainDay, bahrainTime } from "@/lib/format";
import { tx } from "@/lib/uiArabic";
import { LangToggle, UiLangProvider, useT, type UiLang } from "@/lib/uiLang";
import { isLow, isOut, qtyText, UNITS, type RecipeLine, type StockItem, type Unit } from "@/lib/till/stock";
import { guessMapping, parseCsv, parseXlsx, toRows, type Mapping, type Table } from "@/lib/till/stockImport";
import "../till/till.css";
import "../shift/shift.css";
import "./stock.css";
import "../console.css";

type Dish = { id: string; name: string; nameAr: string | null; available: boolean };
type Move = { id: string; stockId: string; kind: "sale" | "receive" | "waste" | "count"; delta: number; note: string | null; at: string };
type Data = { ready: boolean; items: StockItem[]; recipes: RecipeLine[]; dishes: Dish[]; moves: Move[] };
const KIND: Record<Move["kind"], string> = { sale: tx("Served"), receive: tx("Received"), waste: tx("Waste"), count: tx("Count") };
const UNIT: Record<Unit, string> = { pcs: tx("pieces"), g: tx("grams"), kg: tx("kilograms"), ml: tx("millilitres"), l: tx("litres"), pack: tx("packs") };

export default function Stock({ lang = "en", ...props }: { lang?: UiLang; venue: string; isManager: boolean; locked?: boolean }) {
  return <UiLangProvider lang={lang}><StockScreen {...props} /></UiLangProvider>;
}

function StockScreen({ venue, isManager, locked: startLocked = false }: { venue: string; isManager: boolean; locked?: boolean }) {
  const t = useT();
  const [locked, setLocked] = useState(startLocked);
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<"stock" | "recipes">("stock");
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
  return (
    <div className="tl sh">
      <header className="tl-top">
        <span className="tl-venue">{venue} · {t("Stock")}</span>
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
          <section className="sh-main">
            <div className="tl-filters" role="group" aria-label={t("Stock")}>
              <button type="button" className={tab === "stock" ? "on" : ""} aria-pressed={tab === "stock"} onClick={() => setTab("stock")}>{t("On hand")} <b>{data.items.filter((s) => s.active).length}</b></button>
              <button type="button" className={tab === "recipes" ? "on" : ""} aria-pressed={tab === "recipes"} onClick={() => setTab("recipes")}>{t("Recipes")} <b>{new Set(data.recipes.map((r) => r.itemId)).size}</b></button>
            </div>
            {!isManager && (
              <label className="tl-whyfield sk-pin">
                <span>{t("Manager's PIN (for counts, items and recipes)")}</span>
                <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" type="password" autoComplete="off" />
              </label>
            )}
            {low.length > 0 && <p className="tl-banner bad">{t("Low or out: {names}", { names: low.map((s) => s.name).join(", ") })}</p>}
            {tab === "stock" ? (importing ? <ImportSheet needPin={!isManager} pin={pin} onDone={(msg) => { setImporting(false); setDone(msg); void load(); }} onCancel={() => setImporting(false)} /> : <OnHand data={data} busy={busy} post={post} onImport={() => setImporting(true)} />) : <Recipes data={data} busy={busy} post={post} />}
          </section>
          <aside className="sh-side">
            <h2 className="tl-gh">{t("Last changes")}</h2>
            {data.moves.length === 0 ? <p className="tl-none">{t("Nothing yet.")}</p> : (
              <ul className="sh-list sk-moves">
                {data.moves.map((m) => {
                  const s = data.items.find((x) => x.id === m.stockId);
                  return (
                    <li key={m.id} className="sh-bill">
                      <span>{bahrainDay(m.at)} {bahrainTime(m.at)} · {t(KIND[m.kind])} · {s?.name ?? "?"}{m.note ? ` · ${m.note}` : ""}</span>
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
  const uses = (id: string) => new Set(data.recipes.filter((r) => r.stockId === id).map((r) => r.itemId)).size;
  return (
    <>
      {editing ? <ItemForm item={editing === "new" ? null : editing} busy={busy} onCancel={() => setEditing(null)}
        onSave={async (b) => { if (await post({ action: "item", ...b }, t("Saved."), true)) setEditing(null); }} />
        : <div className="sk-acts"><button type="button" className="tl-btn tl-ordernew" onClick={() => setEditing("new")}>{t("Add a stock item")}</button><button type="button" className="tl-btn" onClick={onImport}>{t("Import from Excel")}</button></div>}
      {data.items.length === 0 && <p className="tl-none">{t("No stock items yet. Add what the kitchen keeps (eggs, milk, tea, coal), then give dishes their recipes.")}</p>}
      <ul className="sk-list">
        {data.items.map((s) => {
          const out = isOut(s), lowNow = isLow(s);
          return (
            <li key={s.id} className={`sk-row${out ? " out" : lowNow ? " low" : ""}${s.active ? "" : " off"}`}>
              <div className="sk-top">
                <div>
                  <b>{s.name}</b>
                  <small>{t("Used in {n} dishes", { n: uses(s.id) })}{s.lowAt !== null ? ` · ${t("Low at {q}", { q: qtyText(s.lowAt, s.unit) })}` : ""}{s.autoSoldOut ? ` · ${t("Sells out by itself")}` : ""}{s.active ? "" : ` · ${t("Not in use")}`}</small>
                </div>
                <span className="sk-qty" dir="ltr">{qtyText(s.onHand, s.unit)}</span>
                <span className="sk-state">{out ? t("Out") : lowNow ? t("Low") : t("OK")}</span>
              </div>
              {doing?.id === s.id ? (
                <form className="tl-why" onSubmit={async (e) => {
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
                  <label className="tl-whyfield"><span>{t("Note (optional)")}</span><input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} dir="auto" /></label>
                  <div className="tl-whyacts">
                    <button type="button" className="tl-btn" onClick={() => setDoing(null)}>{t("Keep")}</button>
                    <button type="submit" className="tl-btn tl-do" disabled={busy || !qty.trim()}>{t("Save")}</button>
                  </div>
                </form>
              ) : (
                <div className="sk-acts">
                  <button type="button" className="tl-btn" onClick={() => { setDoing({ id: s.id, kind: "receive" }); setQty(""); setNote(""); }}>{t("Received")}</button>
                  <button type="button" className="tl-btn" onClick={() => { setDoing({ id: s.id, kind: "waste" }); setQty(""); setNote(""); }}>{t("Waste")}</button>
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

function ItemForm({ item, busy, onSave, onCancel }: { item: StockItem | null; busy: boolean; onSave: (b: Record<string, unknown>) => void; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState(item?.name ?? "");
  const [unit, setUnit] = useState<Unit>(item?.unit ?? "pcs");
  const [lowAt, setLowAt] = useState(item?.lowAt !== null && item?.lowAt !== undefined ? String(item.lowAt) : "");
  const [auto, setAuto] = useState(item?.autoSoldOut ?? true);
  const [active, setActive] = useState(item?.active ?? true);
  return (
    <form className="tl-why" onSubmit={(e) => {
      e.preventDefault();
      const low = lowAt.trim() ? Number(lowAt.replace(",", ".")) : null;
      if (low !== null && (!Number.isFinite(low) || low < 0)) return;
      onSave({ ...(item ? { id: item.id } : {}), name: name.trim(), unit, lowAt: low, autoSoldOut: auto, active });
    }}>
      <h3 className="rv-h3">{item ? t("Change {name}", { name: item.name }) : t("Add a stock item")}</h3>
      <label className="tl-whyfield"><span>{t("Name")}</span><input value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} dir="auto" placeholder={t("Eggs, milk, karak tea, coal…")} /></label>
      <label className="tl-whyfield"><span>{t("Counted in")}</span>
        <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>{UNITS.map((u) => <option key={u} value={u}>{t(UNIT[u])} ({u})</option>)}</select>
      </label>
      <label className="tl-whyfield"><span>{t("Warn when at or under (optional)")}</span><input value={lowAt} onChange={(e) => setLowAt(e.target.value)} inputMode="decimal" dir="ltr" /></label>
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
