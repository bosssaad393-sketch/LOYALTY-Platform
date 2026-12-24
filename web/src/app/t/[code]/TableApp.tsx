"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";
import QuickJoin from "./QuickJoin";
import { filsText, linesTotal, type RequestKind } from "@/lib/table/rules";
import type { PayMethod } from "@/lib/tap/rules";
import type { MenuView } from "@/lib/table/db";
import MealSwitch from "@/components/MealSwitch";
import { forMeal, hasBothMeals, type MealPick } from "@/lib/table/meals";
import "./table.css";
import { UUID_RE as UUID } from "@/lib/ids";
import TalkRow, { type TalkOrder, type TalkWords } from "@/components/TalkRow";
import { chosenOptions, groupKey, groupRules, missingGroups, unitPrice, type Choice, type GroupRule } from "@/lib/table/rules";
import { bumpOpt, fromFils, optCount, toggleOpt } from "@/lib/table/ticket";
import { voiceBrief, voiceLines, voiceNumbers, voiceSummary, voiceUpdate } from "@/lib/table/voiceOrder";
import PoweredBy from "@/components/PoweredBy";

type Round = { id: string; status: string; readyMinutes: number | null; acceptedAt: string | null; canCancel?: boolean; lines: { nameEn: string; nameAr: string | null; qty: number; note: string | null }[] };
type PayState = "off" | "nothing" | "wait" | "paying" | "ready";
type Points = { card: "mine" | "other" | "none"; estimate: number; guests?: number };
type Reward = { points: number; goal: number; text: string; ready: boolean };
type Tab = { rounds: Round[]; totalFils: number; paidFils: number; balanceFils: number; pay: PayState; points?: Points; reward?: Reward | null; calls: string[] };
/** After coming back from Tap: what the payment turned out to be. */
type PayResult = "checking" | "captured" | "failed" | "review" | "initiated" | null;
type Props = { token: string; label: string; venueName: string; venueSlug: string; menu: MenuView; initialTab: Tab; poweredBy: string; orbynHref?: string; cardHref: string; /** A visit-card venue: no points and no points reward on this page. */ plain?: boolean; /** The venue's voice assistant, when it has one: guests can order by talking to her. */ voice?: { agentId: string; words: TalkWords }; };

const POLL_MS = 5000;

export default function TableApp({ token, label, venueName, venueSlug, menu: initialMenu, initialTab, poweredBy, orbynHref, cardHref, plain = false, voice }: Props) {
  const t = useTranslations("table");
  const locale = useLocale();
  const ar = locale === "ar";
  const name = (x: { nameEn: string; nameAr: string | null }) => (ar && x.nameAr) || x.nameEn;

  const [menu, setMenu] = useState(initialMenu);
  // Breakfast, Lunch or Both: the guest chooses first (nothing is picked for them), then can switch. The cart keeps every dish.
  const switching = hasBothMeals(menu);
  const [pick, setPick] = useState<MealPick | null>(null);
  const shown = useMemo(() => (!switching ? menu : pick ? forMeal(menu, pick) : []), [menu, pick, switching]);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [rewardOpen, setRewardOpen] = useState(false);
  const [rewardBusy, setRewardBusy] = useState(false);
  const [qty, setQty] = useState<Record<string, number>>({});
  /** A short note for the kitchen on a dish ("no onions"). Written by the voice assistant; sent with the order. */
  const [notes, setNotes] = useState<Record<string, string>>({});
  /** The option the guest picked for a dish that asks for one ("Crispy" / "Not crispy"): the index into its choices. */
  const [opt, setOpt] = useState<Record<string, number[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [section, setSection] = useState(initialMenu[0]?.id ?? "");
  const [review, setReview] = useState(false);
  const sheet = useRef<HTMLDialogElement>(null);
  /** The dish the guest tapped to look at: big photo, both names, description, options, how many, Add to order. */
  const [look, setLook] = useState<string | null>(null);
  const [lookQty, setLookQty] = useState(1);
  const [lookError, setLookError] = useState(false);
  const lookSheet = useRef<HTMLDialogElement>(null);
  const paySheet = useRef<HTMLDialogElement>(null);
  const [paying, setPaying] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [payBusy, setPayBusy] = useState<PayMethod | "cash" | "machine" | null>(null);
  const [payResult, setPayResult] = useState<PayResult>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  /** The round just sent, lit briefly so the guest sees where it went. */
  const [fresh, setFresh] = useState<string | null>(null);
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(null), 2400);
    return () => clearTimeout(t);
  }, [fresh]);

  const money = (fils: number) => t("money", { amount: filsText(fils) });

  // Status page: the guest's rounds and sold-out items stay current. Paused while the page is in the background.
  useEffect(() => {
    const id = setInterval(async () => {
      if (document.hidden) return;
      const res = await fetch(`/api/table/${token}`).catch(() => null);
      if (!res?.ok) return;
      const data = await res.json().catch(() => null);
      if (data) { setMenu(data.menu); setTab(data.tab); }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [token]);

  // Back from Tap's page (?pay=<id>): ask the server, which asks Tap. A few tries, because a bank can take a moment.
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("pay");
    if (!id || !UUID.test(id)) return;
    url.searchParams.delete("pay");
    url.searchParams.delete("tap_id");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    let stop = false;
    (async () => {
      setPayResult("checking");
      for (let i = 0; i < 6 && !stop; i++) {
        const res = await fetch(`/api/table/${token}/pay/check`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ paymentId: id }) }).catch(() => null);
        const data = res?.ok ? await res.json().catch(() => null) : null;
        if (data?.tab) setTab(data.tab);
        if (data && data.status !== "initiated") { setPayResult(data.status); return; }
        await new Promise((r) => setTimeout(r, 2500));
      }
      if (!stop) setPayResult("initiated");
    })();
    return () => { stop = true; };
  }, [token]);

  useEffect(() => {
    const d = paySheet.current;
    if (!d) return;
    if (payOpen && !d.open) d.showModal();
    if (!payOpen && d.open) d.close();
  }, [payOpen]);

  // The chip follows the section on screen, and stays in view in its own sideways strip.
  useEffect(() => {
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id.slice(2), e.isIntersecting);
      const first = shown.find((c) => seen.get(c.id));
      if (first) setSection(first.id);
    }, { rootMargin: "-80px 0px -60% 0px" });
    for (const c of shown) {
      const el = document.getElementById(`c-${c.id}`);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [shown]);

  useEffect(() => {
    const chip = document.querySelector<HTMLElement>(".tb-chip.on");
    const bar = chip?.parentElement;
    if (chip && bar) bar.scrollTo({ left: chip.offsetLeft - bar.clientWidth / 2 + chip.clientWidth / 2, top: chip.offsetTop - bar.clientHeight / 2 + chip.clientHeight / 2, behavior: "smooth" });
  }, [section]);

  // The order sheet: a native dialog, so focus and the Escape key are handled by the browser.
  useEffect(() => {
    const d = sheet.current;
    if (!d) return;
    if (review && !d.open) d.showModal();
    if (!review && d.open) d.close();
  }, [review]);

  useEffect(() => {
    const d = lookSheet.current;
    if (!d) return;
    if (look && !d.open) d.showModal();
    if (!look && d.open) d.close();
  }, [look]);

  const allItems = useMemo(() => menu.flatMap((c) => c.items), [menu]);
  const looked = look ? allItems.find((i) => i.id === look) ?? null : null;
  const picked = allItems.filter((i) => i.available && (qty[i.id] ?? 0) > 0);
  const count = picked.reduce((n, i) => n + qty[i.id], 0);
  /** One dish with the options the guest picked on it. The server prices the order again from its own menu. */
  const unit = (i: (typeof picked)[number]) => unitPrice(i.priceFils, chosenOptions(i.choices, opt[i.id]));
  /** The same rules as the till (0063): sizes, one answer per question, extras up to their limits. */
  function choose(i: (typeof picked)[number], k: number, by?: 1 | -1) {
    setError(null);
    setOpt((x) => ({ ...x, [i.id]: by ? bumpOpt(i.choices, x[i.id] ?? [], k, by) : toggleOpt(i.choices, x[i.id] ?? [], k) }));
  }
  const total = linesTotal(picked.map((i) => ({ price_fils: unit(i), qty: qty[i.id] })));

  function change(id: string, by: number) {
    setError(null);
    setSent(false);
    if (count + by <= 0) setReview(false);
    if ((qty[id] ?? 0) + by <= 0) {
      setNotes((n) => Object.fromEntries(Object.entries(n).filter(([k]) => k !== id)));
      setOpt((n) => Object.fromEntries(Object.entries(n).filter(([k]) => k !== id)));
    }
    setQty((q) => ({ ...q, [id]: Math.max(0, Math.min(20, (q[id] ?? 0) + by)) }));
  }

  async function post(path: string, body: unknown) {
    const res = await fetch(`/api/table/${token}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!res) { setError(t("errors.offline")); return null; }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    if (res.status === 409) setError(t("errors.soldOut"));
    else if (res.status === 429) setError(t("errors.tooMany"));
    else setError(t("errors.server"));
    return null;
  }

  /** A dish that asks for a choice ("Crispy" / "Not crispy") and has none picked yet. */
  const missing = (i: (typeof picked)[number]) => missingGroups(i.choices, opt[i.id]).length > 0;

  function openLook(id: string) {
    setError(null);
    setLookError(false);
    setLookQty(1);
    setLook(id);
  }

  /** Add from the dish preview: the options chosen there are the dish's options in the order too. */
  function addLooked() {
    if (!looked || !looked.available) return;
    if (missing(looked)) { setLookError(true); return; }
    change(looked.id, lookQty);
    setLook(null);
  }

  /** The option rows of one dish: "Choose one" groups first, then the extras. Used in the dish preview and the order sheet. */
  /** What a group asks for, in plain words (the same rules as the till). */
  const hint = (r: GroupRule) => !r.multi ? (r.min ? t("required") : t("optional"))
    : r.min && r.min === r.max ? t("chooseN", { n: r.min }) : r.max < 99 ? t("upTo", { n: r.max }) : t("optional");
  const optName = (c: Choice) => { const n = (ar && c.ar) || c.en; return c.no ? t("without", { name: n }) : n; };
  /** The option rows of one dish: each question, then each extras group, in the order the owner set them. */
  const choiceRows = (i: (typeof picked)[number]) => i.choices && i.choices.length > 0 && (
    <>
      {groupRules(i.choices).map((r) => {
        const mine = opt[i.id] ?? [];
        const picks = chosenOptions(i.choices, mine).filter((c) => groupKey(c) === r.key).length;
        return (
          <div key={r.key} className="tb-choices" role="group" aria-label={(ar && r.ar) || r.en || t(r.multi ? "extras" : "choose")}>
            <small className="tb-choicecap">{(ar && r.ar) || r.en || t(r.multi ? "extras" : i.choices!.some((c) => c.size && groupKey(c) === r.key) ? "size" : "choose")} · {hint(r)}</small>
            {i.choices!.map((c, k) => {
              if (groupKey(c) !== r.key) return null;
              const n = optCount(mine, k);
              const price = c.size ? money(c.fils ?? 0) : c.fils ? `+${money(c.fils)}` : "";
              if (r.multi && (c.max ?? 1) > 1 && n > 0) return (
                <span key={k} className="tb-choice on tb-choicestep">
                  <button type="button" aria-label={t("less", { item: optName(c) })} onClick={() => choose(i, k, -1)}>−</button>
                  <span>{n}× {optName(c)}{price && <span dir="ltr"> {price}</span>}</span>
                  <button type="button" aria-label={t("more", { item: optName(c) })} disabled={n >= (c.max ?? 1) || picks >= r.max} onClick={() => choose(i, k, 1)}>+</button>
                </span>
              );
              return (
                <button key={k} type="button" className={`tb-choice${n ? " on" : ""}`} aria-pressed={n > 0} disabled={c.out || (!n && r.multi && picks >= r.max)} onClick={() => { setLookError(false); choose(i, k); }}>
                  {optName(c)}{c.out ? ` · ${t("soldOutShort")}` : price ? <span dir="ltr"> {price}</span> : null}
                </button>
              );
            })}
          </div>
        );
      })}
    </>
  );

  // After the round is drawn: on a first order the list of rounds does not exist yet when send() finishes.
  useEffect(() => { if (fresh) document.getElementById("tb-rounds")?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [fresh]);

  /** The guest's own Send: every dish that asks for a choice needs one, and the choice travels in the kitchen note. */
  function sendCart() {
    if (picked.some(missing)) { setError(t("chooseFirst")); return; }
    void send(picked.map((i) => ({ id: i.id, qty: qty[i.id], ...((notes[i.id] ?? "").trim() ? { note: notes[i.id].trim() } : {}), ...(opt[i.id]?.length ? { opts: opt[i.id] } : {}) })));
  }

  async function send(lines: { id: string; qty: number; note?: string; opts?: number[] }[] = voiceLines(menu, { qty, notes })) {
    setBusy(true);
    setError(null);
    const data = await post("order", { items: lines });
    setBusy(false);
    if (!data) return false;
    setTab(data.tab);
    setQty({});
    setNotes({});
    setOpt({});
    setReview(false);
    setCancelled(false);
    setSent(true);
    setFresh(typeof data.orderId === "string" ? data.orderId : null);
    return true;
  }

  // The voice assistant works on the same order the guest sees. A call runs across many renders, so she reads the
  // latest menu and order from here, and the dish numbers she was given stay as they were when the call started.
  const now = useRef({ menu, qty, notes, send, numbers: [] as string[] });
  useEffect(() => { now.current = { ...now.current, menu, qty, notes, send }; });
  const talk = useMemo<TalkOrder>(() => ({
    brief: () => {
      const c = now.current;
      c.numbers = voiceNumbers(c.menu);
      return voiceBrief(c.menu, label, c);
    },
    update: (items) => {
      const c = now.current;
      const r = voiceUpdate(c.menu, c.numbers, c, items);
      // Kept here at once as well: she may send in the same breath, before the page has drawn the change.
      c.qty = r.cart.qty;
      c.notes = r.cart.notes;
      setError(null);
      setSent(false);
      setQty(r.cart.qty);
      setNotes(r.cart.notes);
      return r.reply;
    },
    send: async () => {
      const c = now.current;
      const lines = voiceLines(c.menu, c);
      if (!lines.length) return "Nothing was sent: the order is empty.";
      const ok = await c.send(lines);
      if (ok) { c.qty = {}; c.notes = {}; }
      return ok
        ? "SENT. The order is with the staff now. They accept it and say how long it takes; the guest sees that on this page. It is paid at the end."
        : `NOT SENT. Something went wrong (a dish may have just sold out, or the connection dropped). ${voiceSummary(c.menu, c)} Tell the guest it did not go through and to press the Review order button on the screen, or to call the waiter.`;
    },
  }), [label]);

  /** Takes back a round this phone sent, while staff have not accepted it. */
  async function cancelRound(orderId: string) {
    setError(null);
    setCancelBusy(true);
    const res = await fetch(`/api/table/${token}/cancel`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderId }) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : null;
    setCancelBusy(false);
    setAsking(null);
    if (data?.tab) setTab(data.tab);
    if (res?.ok) { setSent(false); setCancelled(true); return; }
    if (!res) setError(t("errors.offline"));
    else if (data?.error === "started") setError(t("cancel.started"));
    else if (res.status === 429) setError(t("errors.tooMany"));
    else setError(t("errors.server"));
  }

  const billAsked = tab.calls.includes("bill") || tab.calls.includes("cash") || tab.calls.includes("machine");
  const waiterAsked = tab.calls.includes("waiter");
  const reward = tab.reward ?? null;
  const rewardAsked = tab.calls.includes("reward");
  /** Uses the points for the reward: they come off the card at once, and staff are told what to bring. */
  async function redeem() {
    setError(null);
    setRewardBusy(true);
    const res = await fetch(`/api/table/${token}/redeem`, { method: "POST" }).catch(() => null);
    setRewardBusy(false);
    if (!res) { setError(t("errors.offline")); return; }
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.tab) { setTab(data.tab); return; }
    const why: Record<string, string> = { other_card: t("reward.otherCard"), not_enough: t("reward.notEnough"), no_card: t("reward.none") };
    setError(why[data.error] ?? (res.status === 429 ? t("errors.tooMany") : t("errors.server")));
  }
  const [calling, setCalling] = useState(false);
  async function call(kind: RequestKind, cancel?: true) {
    setError(null);
    setCalling(true);
    const data = await post("request", cancel ? { kind, cancel } : { kind });
    setCalling(false);
    if (data) setTab(data.tab);
    return Boolean(data);
  }

  /** Card or BENEFIT: the server makes the charge for what is left and sends back Tap's page. */
  async function payOnline(method: PayMethod) {
    setError(null);
    setPayBusy(method);
    const res = await fetch(`/api/table/${token}/pay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ method }) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : null;
    if (res?.ok && typeof data?.url === "string") {
      setPaying(true);
      window.location.assign(data.url);
      return;
    }
    setPayBusy(null);
    if (!res) setError(t("errors.offline"));
    else if (data?.error === "wait") setError(t("pay.waitError"));
    else if (data?.error === "nothing") setError(t("pay.nothingError"));
    else if (res.status === 429) setError(t("errors.tooMany"));
    else setError(t("pay.failedError"));
  }

  async function payCash() {
    setPayBusy("cash");
    const ok = await call("cash");
    setPayBusy(null);
    if (ok) setPayOpen(false);
  }

  /** Card at the table: the cashier sends someone with the card machine (Saad, 2026-12-08). */
  async function payMachine() {
    setPayBusy("machine");
    const ok = await call("machine");
    setPayBusy(null);
    if (ok) setPayOpen(false);
  }

  const status = (r: Round) => {
    if (r.status === "accepted" && r.readyMinutes) return t("status.acceptedIn", { minutes: r.readyMinutes });
    return t(`status.${r.status}` as "status.new");
  };

  /** The order being put together: in the sheet on a phone, beside the menu on a laptop (wide.css shows that column). */
  const orderLines = (
    <>
      <ul className="tb-sum">
        {picked.map((i) => (
          <li key={i.id}>
            <div className="tb-step">
              <button type="button" aria-label={t("less", { item: name(i) })} onClick={() => change(i.id, -1)}>−</button>
              <span aria-live="polite">{qty[i.id]}</span>
              <button type="button" className="add" aria-label={t("more", { item: name(i) })} onClick={() => change(i.id, 1)}>+</button>
            </div>
            <b>{name(i)}</b>
            <em>{money(unit(i) * qty[i.id])}</em>
            <div className="tb-lineextra">
              {choiceRows(i)}
              <input className="tb-noteinput" type="text" dir="auto" maxLength={80} placeholder={t("notePh")} aria-label={t("noteFor", { item: name(i) })} value={notes[i.id] ?? ""} onChange={(e) => setNotes((x) => ({ ...x, [i.id]: e.target.value }))} />
            </div>
          </li>
        ))}
      </ul>
      <div className="tb-sum-total"><span>{t("total")}</span><b>{money(total)}</b></div>
    </>
  );
  const orderSend = <button type="button" className="btn primary" disabled={busy} onClick={() => sendCart()}>{busy ? t("sending") : t("send", { count })}</button>;

  return (
    <>
      {/* A visit venue's table code opens a guest page first (card, menu, review): this goes back to it. */}
      {plain && (
        <div className="hub-bar tb-back">
          <a className="hub-back" href={`/t/${encodeURIComponent(token)}?view=home`}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
            {t("back")}
          </a>
        </div>
      )}
      <header className="tb-head rv" style={{ "--i": 0 } as CSSProperties}>
        {/* eslint-disable-next-line @next/next/no-img-element -- small static brand mark; hidden when the client has no crest file */}
        <img className="tb-crest" src={`/venues/${venueSlug}/crest.png`} alt={venueName} width={64} height={64} onError={(e) => { e.currentTarget.style.display = "none"; }} />
        <div>
          <p className="tb-venue">{venueName}</p>
          <h1 className="tb-table">{t("tableLabel", { label })}</h1>
        </div>
      </header>

      <section className={`tb-calls rv${plain ? "" : " three"}`} style={{ "--i": 1 } as CSSProperties} aria-label={t("callsLabel")}>
        <button type="button" className={`tb-call${waiterAsked ? " on" : ""}`} aria-pressed={waiterAsked} disabled={calling} onClick={() => (waiterAsked ? call("waiter", true) : call("waiter"))}>
          {t("calls.waiter")}{waiterAsked && <small>{t("calls.onCancel")}</small>}
        </button>
        <button type="button" className={`tb-call${billAsked ? " on" : ""}`} aria-pressed={billAsked} disabled={calling || (!billAsked && tab.totalFils <= 0)} onClick={() => (billAsked ? call("bill", true) : call("bill"))}>
          {t("calls.bill")}{billAsked && <small>{t("calls.onCancel")}</small>}
        </button>
        <button type="button" hidden={plain} className={`tb-call${rewardAsked ? " on" : ""}`} aria-expanded={rewardOpen || rewardAsked} onClick={() => setRewardOpen((v) => !v)}>
          {t("calls.redeem")}{rewardAsked && <small>{t("calls.onTheWay")}</small>}
        </button>
      </section>

      {!plain && (rewardOpen || rewardAsked) && (
        <section className="tb-reward" aria-live="polite">
          {rewardAsked ? (
            <>
              <b>{t("reward.asked")}</b>
              {reward && <small>{t("reward.askedSub", { goal: reward.goal, text: reward.text })}</small>}
            </>
          ) : !reward ? (
            <>
              <b>{t("reward.none")}</b>
              {/* A new tab, so the table page stays open behind the card. */}
              <a className="btn" href={cardHref} target="_blank" rel="noopener">{t("reward.join")}</a>
            </>
          ) : reward.goal <= 0 ? (
            <b>{t("reward.unset")}</b>
          ) : reward.ready ? (
            <>
              <b>{reward.text || t("reward.generic")}</b>
              <small>{t("reward.ready", { points: reward.points, goal: reward.goal })}</small>
              <button type="button" className="btn primary" disabled={rewardBusy} onClick={redeem}>{t("reward.use", { goal: reward.goal })}</button>
            </>
          ) : (
            <>
              <b>{t("reward.progress", { points: reward.points, goal: reward.goal })}</b>
              <span className="tb-meter" aria-hidden="true"><i style={{ inlineSize: `${Math.min(100, Math.round((reward.points / reward.goal) * 100))}%` }} /></span>
              <small>{t("reward.left", { left: reward.goal - reward.points, text: reward.text || t("reward.generic") })}</small>
              <a className="tb-link" href={cardHref} target="_blank" rel="noopener">{t("reward.myCard")}</a>
            </>
          )}
        </section>
      )}

      {voice && <div className="hub-sheet tb-talk"><TalkRow agentId={voice.agentId} language={ar ? "ar" : "en"} words={voice.words} order={talk} table={{ token, label, call: () => call("waiter") }} /></div>}

      <div role="status">
        {payResult && (
          <p className={`tb-payresult r-${payResult}`}>
            {t(`pay.result.${payResult}` as "pay.result.captured")}
          </p>
        )}
      </div>

      <div className={`tb-right${count || tab.rounds.length ? "" : " none"}`}>
      <aside hidden className="tb-side" aria-label={t("yourOrder")}>
        <h2 className="tb-h">{t("yourOrder")}</h2>
        {count > 0 ? orderLines : <p className="tb-sidehint">{t("sideEmpty")}</p>}
        <div role="alert">{!review && !payOpen && !look && error && <p className="tb-error">{error}</p>}</div>
        {count > 0 && orderSend}
      </aside>
      {tab.rounds.length > 0 && (
        <section className="tb-rounds" id="tb-rounds" aria-labelledby="tb-h-rounds">
          <div className="tb-rowhead">
            <h2 className="tb-h" id="tb-h-rounds">{t("yourTab")}</h2>
            <b className="tb-fig">{money(tab.totalFils)}</b>
          </div>
          <div role="status">{sent ? <p className="tb-sent">{t("sent")}</p> : cancelled ? <p className="tb-sent">{t("cancel.done")}</p> : null}</div>
          <ol className="tb-roundlist">
            {tab.rounds.map((r, i) => (
              <li key={r.id} className={`tb-round s-${r.status}${fresh === r.id ? " fresh" : ""}`}>
                <div className="tb-rowhead">
                  <span className="tb-roundno">{t("round", { n: i + 1 })}</span>
                  <span className="tb-status">{status(r)}</span>
                </div>
                {r.status !== "cancelled" && <div className={`tb-prog p-${r.status}`} aria-hidden="true"><i /><i /><i /></div>}
                <ul>
                  {r.lines.map((l, j) => <li key={j}><span className="tb-q">{l.qty}×</span> {name(l)}{l.note ? <small> · {l.note}</small> : null}</li>)}
                </ul>
                {r.canCancel && (asking === r.id ? (
                  <div className="tb-cancelask" role="group" aria-label={t("cancel.confirm")}>
                    <span>{t("cancel.confirm")}</span>
                    <button type="button" className="tb-cancelyes" disabled={cancelBusy} onClick={() => cancelRound(r.id)}>{t("cancel.yes")}</button>
                    <button type="button" className="tb-cancelkeep" disabled={cancelBusy} onClick={() => setAsking(null)}>{t("cancel.keep")}</button>
                  </div>
                ) : (
                  <button type="button" className="tb-cancel" onClick={() => { setError(null); setAsking(r.id); }}>{t("cancel.button")}</button>
                ))}
              </li>
            ))}
          </ol>
          {tab.paidFils > 0 && (
            <div className="tb-paidrow"><span>{t("pay.paidSoFar")}</span><b>{money(tab.paidFils)}</b></div>
          )}
          {tab.balanceFils > 0 && (
            tab.calls.includes("machine")
              ? <p className="tb-cashon" role="status">{t("pay.machineOnTheWay")}</p>
              : tab.calls.includes("cash")
              ? <p className="tb-cashon" role="status">{t("pay.cashOnTheWay")}</p>
              : <button type="button" className="btn primary tb-paybtn" onClick={() => { setError(null); setPayOpen(true); }}>{t("pay.button", { amount: filsText(tab.balanceFils) })}</button>
          )}
          {plain ? null : tab.points?.card === "mine" ? (
            <p className="tb-card on" role="status">
              <b>{tab.points.estimate > 0 ? ((tab.points.guests ?? 1) > 1 ? t("points.shared", { points: tab.points.estimate, guests: tab.points.guests ?? 1 }) : t("points.mine", { points: tab.points.estimate })) : t("points.mineSome")}</b>
              <small>{t("points.mineSub")}</small>
            </p>
          ) : tab.points?.card === "other" && reward ? (
            <p className="tb-card"><small>{t("points.other")}</small></p>
          ) : (
            // "Your number is your card": joins right here, this phone then collects the points (2026-12-15).
            <QuickJoin<Tab> token={token} venueSlug={venueSlug} shared={tab.points?.card === "other"} onJoined={(next) => setTab(next)} />
          )}
        </section>
      )}
      </div>

      {switching && (
        <MealSwitch value={pick} onChange={(next) => { setPick(next); const first = forMeal(menu, next)[0]; if (first) setSection(first.id); }} />
      )}

      {shown.length > 1 && (
        <nav className="tb-chips" aria-label={t("menu")}>
          {shown.map((c) => (
            <a key={c.id} href={`#c-${c.id}`} className={`tb-chip${section === c.id ? " on" : ""}`} aria-current={section === c.id ? "true" : undefined}>{name(c)}</a>
          ))}
        </nav>
      )}

      {menu.length === 0 && <p className="tb-empty">{t("noMenu")}</p>}

      {shown.map((c) => (
        <section key={c.id} id={`c-${c.id}`} className="tb-cat" aria-labelledby={`h-${c.id}`}>
          <h2 className="tb-cat-h" id={`h-${c.id}`}>{name(c)}<small>{c.items.length}</small></h2>
          <ul className="tb-items">
            {c.items.map((i, k) => {
              const n = qty[i.id] ?? 0;
              const note = ar ? i.noteAr : i.noteEn;
              return (
                <li key={i.id} className={`tb-item rv${i.available ? "" : " off"}${n > 0 ? " picked" : ""}`} style={{ "--i": 2 + Math.min(k, 6) } as CSSProperties}>
                  <button type="button" className="tb-item-main" aria-haspopup="dialog" onClick={() => openLook(i.id)}>
                    <b>{name(i)}</b>
                    {note && <small>{note}</small>}
                    <span className="tb-price">{i.available ? (i.choices?.some((c) => c.size) ? t("from", { price: money(fromFils(i)) }) : money(i.priceFils)) : t("soldOut")}</span>
                  </button>
                  {(i.imageUrl || i.available) && (
                    <div className={`tb-media${i.imageUrl ? "" : " bare"}`}>
                      {i.imageUrl && (
                        <button type="button" className="tb-photobtn" aria-haspopup="dialog" aria-label={t("look.open", { item: name(i) })} onClick={() => openLook(i.id)}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- venue photos live in the venue's own storage */}
                          <img className="tb-photo" src={i.imageUrl} alt="" width={112} height={112} loading="lazy" decoding="async" />
                        </button>
                      )}
                      {i.available && (
                        <div className="tb-step">
                          {n > 0 && <button type="button" aria-label={t("less", { item: name(i) })} onClick={() => change(i.id, -1)}>−</button>}
                          {n > 0 && <span aria-live="polite">{n}</span>}
                          <button type="button" className="add" aria-label={t("more", { item: name(i) })} onClick={() => change(i.id, 1)}>+</button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {poweredBy && <p className="foot"><PoweredBy text={poweredBy} href={orbynHref} /></p>}
      {allItems.some((i) => i.imageUrl?.startsWith("/menu-photos/")) && <p className="foot"><a href="/menu-photos/CREDITS.txt">{t("photoCredits")}</a></p>}

      {!review && !payOpen && !look && <div role="alert">{error && <p className="tb-error">{error}</p>}</div>}

      {count > 0 && (
        <div className="tb-bar">
          <div className="tb-bar-in">
            <div className="tb-bar-sum"><small key={count} className="tb-pop">{t("items", { count })}</small><b>{money(total)}</b></div>
            <button type="button" className="btn primary" onClick={() => setReview(true)}>{t("review")}</button>
          </div>
        </div>
      )}

      <dialog ref={lookSheet} className="tb-sheet tb-look" aria-labelledby="tb-h-look" onClose={() => setLook(null)} onClick={(e) => { if (e.target === e.currentTarget) setLook(null); }}>
        {looked && (() => {
          const other = ar ? looked.nameEn : looked.nameAr;
          const about = (ar ? looked.noteAr || looked.noteEn : looked.noteEn || looked.noteAr) ?? "";
          const inOrder = qty[looked.id] ?? 0;
          return (
            <div className="tb-sheet-in">
              {!looked.imageUrl && <div className="tb-grip" aria-hidden="true" />}
              <button type="button" className="tb-lookx" aria-label={t("look.close")} onClick={() => setLook(null)}>×</button>
              {looked.imageUrl && (
                /* eslint-disable-next-line @next/next/no-img-element -- venue photos live in the venue's own storage */
                <img className={`tb-lookphoto${looked.available ? "" : " off"}`} src={looked.imageUrl} alt={name(looked)} width={480} height={360} decoding="async" />
              )}
              <h2 className="tb-h" id="tb-h-look">{name(looked)}</h2>
              {other && other !== name(looked) && <p className="tb-lookother" dir="auto">{other}</p>}
              {about && <p className="tb-lookabout" dir="auto">{about}</p>}
              <p className="tb-lookprice">{looked.available ? money(unit(looked)) : t("soldOut")}</p>
              {looked.setup?.allergens?.length ? <p className="tb-allergens">{t("contains", { list: looked.setup.allergens.map((a) => t(`allergen.${a}`)).join(", ") })}</p> : null}
              {looked.available && (
                <>
                  <div className="tb-lineextra">
                    {choiceRows(looked)}
                    <input className="tb-noteinput" type="text" dir="auto" maxLength={80} placeholder={t("notePh")} aria-label={t("noteFor", { item: name(looked) })} value={notes[looked.id] ?? ""} onChange={(e) => setNotes((x) => ({ ...x, [looked.id]: e.target.value }))} />
                  </div>
                  {inOrder > 0 && <p className="tb-lookin">{t("look.inOrder", { count: inOrder })}</p>}
                  {lookError && <p className="tb-error" role="alert" style={{ marginBlock: "12px 0" }}>{t("look.chooseFirst")}</p>}
                  <div className="tb-lookadd">
                    <div className="tb-step">
                      <button type="button" aria-label={t("less", { item: name(looked) })} disabled={lookQty <= 1} onClick={() => setLookQty((n) => Math.max(1, n - 1))}>−</button>
                      <span aria-live="polite">{lookQty}</span>
                      <button type="button" className="add" aria-label={t("more", { item: name(looked) })} disabled={inOrder + lookQty >= 20} onClick={() => setLookQty((n) => Math.min(20 - inOrder, n + 1))}>+</button>
                    </div>
                    <button type="button" className="btn primary" disabled={inOrder >= 20} onClick={addLooked}>{t("look.add", { amount: filsText(unit(looked) * lookQty) })}</button>
                  </div>
                </>
              )}
            </div>
          );
        })()}
      </dialog>

      <dialog ref={sheet} className="tb-sheet" aria-labelledby="tb-h-order" onClose={() => setReview(false)} onClick={(e) => { if (e.target === e.currentTarget) setReview(false); }}>
        <div className="tb-sheet-in">
          <div className="tb-grip" aria-hidden="true" />
          <h2 className="tb-h" id="tb-h-order">{t("yourOrder")}</h2>
          {orderLines}
          {review && <div role="alert">{error && <p className="tb-error" style={{ marginBlock: "0 12px" }}>{error}</p>}</div>}
          {orderSend}
          <button type="button" className="tb-more" onClick={() => setReview(false)}>{t("addMore")}</button>
        </div>
      </dialog>

      <dialog ref={paySheet} className="tb-sheet" aria-labelledby="tb-h-pay" onClose={() => setPayOpen(false)} onClick={(e) => { if (e.target === e.currentTarget) setPayOpen(false); }}>
        <div className="tb-sheet-in">
          <div className="tb-grip" aria-hidden="true" />
          <h2 className="tb-h" id="tb-h-pay">{t("pay.title")}</h2>
          <div className="tb-sum-total"><span>{t("pay.toPay")}</span><b>{money(tab.balanceFils)}</b></div>
          {payOpen && <div role="alert">{error && <p className="tb-error" style={{ marginBlock: "0 12px" }}>{error}</p>}</div>}
          {tab.pay !== "off" && (
            <>
              {tab.pay === "wait" && <p className="tb-paynote">{t("pay.waitNote")}</p>}
              <button type="button" className="tb-payopt" disabled={tab.pay === "wait" || payBusy !== null || paying} onClick={() => payOnline("benefit")}>
                <b>{t("pay.benefit")}</b><small>{payBusy === "benefit" ? t("pay.opening") : t("pay.benefitSub")}</small>
              </button>
              <button type="button" className="tb-payopt" disabled={tab.pay === "wait" || payBusy !== null || paying} onClick={() => payOnline("card")}>
                <b>{t("pay.card")}</b><small>{payBusy === "card" ? t("pay.opening") : t("pay.cardSub")}</small>
              </button>
            </>
          )}
          <button type="button" className="tb-payopt" disabled={payBusy !== null || paying} onClick={payMachine}>
            <b>{t("pay.machine")}</b><small>{payBusy === "machine" ? t("sending") : t("pay.machineSub")}</small>
          </button>
          <button type="button" className="tb-payopt" disabled={payBusy !== null || paying} onClick={payCash}>
            <b>{t("pay.cash")}</b><small>{payBusy === "cash" ? t("sending") : t("pay.cashSub")}</small>
          </button>
          <button type="button" className="tb-more" onClick={() => setPayOpen(false)}>{t("pay.notNow")}</button>
        </div>
      </dialog>
    </>
  );
}
