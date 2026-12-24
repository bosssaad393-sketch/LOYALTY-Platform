"use client";

import NetworkBackdrop from "@/components/NetworkBackdrop";
import { useCallback, useEffect, useRef, useState } from "react";
import PinPad from "@/components/PinPad";
import type { SignInLook } from "@/components/SignIn";
import type { BrandProps } from "@/lib/brand";
import type { SampleNote } from "@/lib/demo";
import { api } from "./api";
import Feedback from "./Feedback";
import Guests from "./Guests";
import Assistant from "./Assistant";
import Offers from "./Offers";
import Overview from "./Overview";
import Privacy from "./Privacy";
import Rules from "./Rules";
import Service from "./Service";
import Team from "./Team";
import Branches from "./Branches";
import Gifts from "./Gifts";
import AutoMessages from "./AutoMessages";
import Activity from "./Activity";
import Bookings from "./Bookings";
import Orders from "./Orders";
import Reports from "./Reports";
import Hr from "./Hr";
import HrPeople from "./HrPeople";
import HrToday from "./HrToday";
import HrOnboarding from "./HrOnboarding";
import HrRota from "./HrRota";
import HrDevice from "./HrDevice";
import HrCost from "./HrCost";
import HrPayslips from "./HrPayslips";
import HrRecords from "./HrRecords";
import Sales from "./Sales";
import StockOverview from "./StockOverview";
import Games from "./Games";
import PhoneBar, { type BarItem } from "@/components/PhoneBar";
import VenueMark from "@/components/VenueMark";
import type { Call, Me, Tab } from "./types";
import { LangToggle, UiLangProvider, useT, type UiLang } from "@/lib/uiLang";
import { tx } from "@/lib/uiArabic";

/**
 * pointsOnly: tables, table orders and the points assistant; hidden for stamp venues (salons, barbers, spas).
 * notVisit: the points assistant; hidden for visit-card venues (a restaurant on visits keeps its tables and menu).
 * visitOnly: branches, gifts, automatic messages and the activity log (migration 0022), only for visit-card venues.
 */
const TABS: { id: Tab; label: string; ownerOnly?: boolean; pointsOnly?: boolean; visitOnly?: boolean; notVisit?: boolean }[] = [
  { id: "overview", label: tx("Overview") },
  { id: "service", label: tx("Tables and menu"), pointsOnly: true },
  { id: "sales", label: tx("Sales"), pointsOnly: true },
  { id: "reports", label: tx("Reports"), pointsOnly: true },
  { id: "orders", label: tx("Orders"), pointsOnly: true },
  { id: "stock", label: tx("Stock"), pointsOnly: true },
  { id: "bookings", label: tx("Bookings"), visitOnly: true },
  { id: "guests", label: tx("Profiles") },
  { id: "feedback", label: tx("Feedback") },
  { id: "games", label: tx("Games"), visitOnly: true },
  { id: "rules", label: tx("Rules") },
  { id: "offers", label: tx("Offers") },
  { id: "branches", label: tx("Branches"), visitOnly: true },
  { id: "gifts", label: tx("Gifts"), visitOnly: true },
  { id: "messages", label: tx("Automatic messages"), visitOnly: true },
  { id: "assistant", label: tx("Assistant"), ownerOnly: true, pointsOnly: true, notVisit: true },
  { id: "team", label: tx("Team"), ownerOnly: true },
  { id: "hr", label: tx("HR"), ownerOnly: true, pointsOnly: true },
  { id: "activity", label: tx("Activity"), ownerOnly: true, visitOnly: true },
  { id: "privacy", label: tx("Data and privacy"), ownerOnly: true },
];

/** The HR dashboard (/hr) is its own app with its own sections. Owner only: it holds CPR numbers, contracts and wages. */
const HR_TABS: { id: Tab; label: string }[] = [
  { id: "hr-today", label: tx("Today") },
  { id: "hr-people", label: tx("Employees") },
  { id: "hr-onboarding", label: tx("Onboarding") },
  { id: "hr-rota", label: tx("Rota") },
  { id: "hr-attendance", label: tx("Attendance") },
  { id: "hr-leave", label: tx("Leave") },
  { id: "hr-warnings", label: tx("Warnings") },
  { id: "hr-payroll", label: tx("Wages") },
  { id: "hr-payslips", label: tx("Payslips") },
  { id: "hr-cost", label: tx("Staff cost") },
  { id: "hr-performance", label: tx("Performance") },
  { id: "hr-training", label: tx("Training") },
  { id: "hr-activity", label: tx("Till activity") },
];

/** The four sections on a phone's bottom bar (PhoneBar); the rest are under More. */
const BAR: Partial<Record<Tab, BarItem["icon"]>> = { overview: "home", sales: "chart", orders: "list", service: "food", "hr-today": "home", "hr-people": "people", "hr-rota": "calendar", "hr-attendance": "clock" };

/** The sections this person sees: owner-only ones for the owner, points-only ones not at stamp venues, visit-only ones at visit venues. */
export function visibleTabs(isOwner: boolean, stampVenue: boolean, visitVenue = false) {
  return TABS.filter((x) => (!x.ownerOnly || isOwner) && !(stampVenue && x.pointsOnly) && !(visitVenue && x.notVisit) && (!x.visitOnly || visitVenue));
}

type Props = {
  initialMe: Me | null;
  /** Sample mode (lib/demo.ts): the PINs to show on the sign-in screen, and a ribbon over the data. */
  sample?: SampleNote | null;
  initialTab?: Tab;
  /** Which sign-in design to show (A or B). */
  look?: SignInLook;
  /** The client's name and venue folder (public/venues/<slug>), from src/lib/brand.ts. */
  brand: BrandProps;
  /** The venue's language for these screens. */
  lang?: UiLang;
  /** Stamp venue (salon, barber, spa): no tables, no bills, no points per BHD. */
  stampVenue?: boolean;
  /** Visit-card venue (0022): branches, gifts and automatic messages instead of tables and the points assistant. */
  visitVenue?: boolean;
  /** The HR dashboard (/hr): its own sections in place of the owner ones. */
  hr?: boolean;
};

/** The owner dashboard in the venue's language (Arabic or English). */
export default function OwnerApp({ lang = "en", ...props }: Props) {
  return <UiLangProvider lang={lang}><OwnerScreen {...props} /></UiLangProvider>;
}

function OwnerScreen({ initialMe, initialTab = "overview", brand, sample = null, stampVenue = false, visitVenue = false, hr = false }: Props) {
  const t = useT();
  const [me, setMe] = useState<Me | null>(initialMe);
  const [tab, setTab] = useState<Tab>(initialTab);
  // Is 1 after "Send an update" is chosen on the Overview, so Offers opens with the form ready. Any other tab click clears it.
  const [compose, setCompose] = useState(0);

  const isOwner = me?.role === "owner";
  const canHr = isOwner || me?.role === "hr";
  const canSee = hr ? canHr : me?.role === "owner" || me?.role === "manager";
  const out = useCallback(() => setMe(null), []);
  const call: Call = useCallback(
    <T,>(path: string, method?: string, body?: unknown) =>
      api<T>(path, method, body).then((r) => {
        if (!r.ok && r.status === 401) out();
        return r;
      }),
    [out],
  );

  const tabs: { id: Tab; label: string }[] = hr ? (isOwner ? HR_TABS : canHr ? HR_TABS.filter((x) => x.id !== "hr-cost") : []) : visibleTabs(isOwner, stampVenue, visitVenue);
  // A manager cannot open owner-only sections, even through a stale tab value.
  const current: Tab = tabs.some((x) => x.id === tab) ? tab : hr ? "hr-today" : "overview";
  const label = t([...TABS, ...HR_TABS].find((x) => x.id === current)?.label ?? "Overview");

  // After a section change, move the cursor to the new page title so keyboard and screen-reader users land on it.
  const shown = useRef(current);
  useEffect(() => {
    if (shown.current === current) return;
    shown.current = current;
    document.getElementById("ow-title")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [current]);

  // On a phone the section tabs scroll sideways: keep the open one in view.
  // (Scrolls the strip itself. scrollIntoView would also move the keyboard starting point past the skip link.)
  useEffect(() => {
    const btn = document.querySelector<HTMLElement>(".ow-navbtn[aria-current='page']");
    const nav = btn?.parentElement;
    if (!btn || !nav) return;
    const a = nav.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    if (b.left < a.left + 20) nav.scrollLeft += b.left - a.left - 20;
    else if (b.right > a.right - 20) nav.scrollLeft += b.right - a.right + 20;
  }, [current, canSee]);

  useEffect(() => {
    document.title = me && canSee ? `${label} · ${me.venue}` : `${me?.venue ?? brand.name} · ${t("Owner")}`;
  }, [label, me, canSee, brand.name, t]);

  /** Used by the sign-in block below. Returns an error text, or null when the login worked. */
  async function signIn(pin: string): Promise<string | null> {
    const r = await api<Me>("/api/staff/pin-login", "POST", { pin, area: "owner", venue: brand.slug });
    if (r.ok) { setMe(r.data); return null; }
    return t(r.error);
  }

  async function lock() {
    await call("/api/staff/logout", "POST", { area: "owner" });
    out();
  }

  const go = (id: Tab) => { if (id === "hr") { window.location.assign("/hr"); return; } setCompose(0); setTab(id); };

  if (!me) return <OwnerSignIn onSignIn={signIn} brand={brand} note={sample ? t("Sample data. Owner PIN {pin}", { pin: sample.ownerPin }) : undefined} />;

  const venue = me.venue;

  return (
    <div className="ow" dir={t.dir} lang={t.lang}>
      <NetworkBackdrop fixed />
      <a className="ow-skip" href="#ow-main">{t("Skip to the content")}</a>
      <div className="ow-shell">
        <aside className="ow-side">
          <div className="ow-brand">
            {brand.mark === "type" ? <VenueMark name={venue} slug={brand.slug} type className="ow-mark" /> : (
            // eslint-disable-next-line @next/next/no-img-element -- small static brand mark; hidden when the client has no crest file
            <img className="ow-crest" src={`/venues/${brand.slug}/crest.png`} alt={`${venue}, ${t("owner")}`} width={112} height={112} onError={(e) => { e.currentTarget.style.display = "none"; }} />
            )}
          </div>
          <button className="ow-chip ow-lock" type="button" onClick={lock}>{t("Lock")}</button>
          {!hr && <LangToggle className="ow-chip" staff />}
          {canSee && (
            <nav className="ow-nav" aria-label={t("Owner sections")}>
              {tabs.map((x) => (
                <button key={x.id} type="button" className="ow-navbtn" aria-current={current === x.id ? "page" : undefined} onClick={() => go(x.id)}>{t(x.label)}</button>
              ))}
              {hr && isOwner && <a className="ow-navbtn" href="/owner">{t("Owner dashboard")}</a>}
            </nav>
          )}
          <p className="ow-who">{t("Signed in as {name}", { name: me.name })}{brand.poweredBy && <><br />{brand.poweredBy}</>}</p>
        </aside>

        <main className="ow-main" id="ow-main" tabIndex={-1}>
          {sample && canSee && <p className="ow-sample" role="note"><b>{t("Sample data")}</b> {t("These guests and visits are invented so you can see the dashboard working. Nothing here is a real customer.")}</p>}
          {!canSee ? (
            <section className="ow-panel">
              <p className="ow-msg bad">{t("This login is for staff. The owner dashboard needs an owner or manager login.")}</p>
              <div className="ow-actions">{me?.role === "hr" ? <a className="ow-btn" href="/hr">{t("HR dashboard")}</a> : <a className="ow-btn" href="/staff">{t("Open the staff app")}</a>}</div>
            </section>
          ) : (
            <>
              {current === "overview" && <Overview call={call} isOwner={isOwner} stampVenue={stampVenue} visitVenue={visitVenue} onOpen={(x) => { setCompose(0); setTab(x); }} onSendUpdate={() => { setCompose((c) => c + 1); setTab("offers"); }} />}
              {current === "service" && !stampVenue && <Service call={call} menuOnly={visitVenue} isOwner={isOwner} />}
              {current === "sales" && !stampVenue && <Sales call={call} onOpen={(x) => { setCompose(0); setTab(x); }} />}
              {current === "orders" && !stampVenue && <Orders call={call} />}
              {current === "stock" && !stampVenue && <StockOverview call={call} />}
              {current === "guests" && <Guests call={call} isOwner={isOwner} visitVenue={visitVenue} />}
              {current === "feedback" && <Feedback call={call} stampVenue={stampVenue} />}
              {current === "games" && visitVenue && <Games call={call} />}
              {current === "rules" && <Rules call={call} isOwner={isOwner} visitVenue={visitVenue} />}
              {current === "offers" && <Offers call={call} isOwner={isOwner} venue={venue} composeSignal={compose} visitVenue={visitVenue} />}
              {current === "assistant" && isOwner && !stampVenue && <Assistant call={call} />}
              {current === "team" && isOwner && <Team call={call} />}
              {current === "reports" && !stampVenue && <Reports call={call} />}
              {hr && !canHr && <section className="ow-panel"><p className="ow-msg bad">{t("Only the owner can open this.")}</p><div className="ow-actions"><a className="ow-btn" href="/owner">{t("Owner dashboard")}</a></div></section>}
              {hr && canHr && current === "hr-today" && <HrToday call={call} />}
              {hr && canHr && current === "hr-people" && <HrPeople call={call} />}
              {hr && canHr && current === "hr-attendance" && <><HrRecords key="a" call={call} kind="attendance" /><HrDevice call={call} /></>}
              {hr && canHr && current === "hr-leave" && <HrRecords key="l" call={call} kind="leave" />}
              {hr && canHr && current === "hr-warnings" && <HrRecords key="w" call={call} kind="warning" />}
              {hr && canHr && current === "hr-payroll" && <HrRecords key="p" call={call} kind="wage" />}
              {hr && canHr && current === "hr-onboarding" && <HrOnboarding call={call} />}
              {hr && canHr && current === "hr-rota" && <HrRota call={call} />}
              {hr && isOwner && current === "hr-cost" && <HrCost call={call} />}
              {hr && canHr && current === "hr-payslips" && <HrPayslips call={call} venue={me?.venue ?? ""} />}
              {hr && canHr && current === "hr-performance" && <HrRecords key="r" call={call} kind="review" />}
              {hr && canHr && current === "hr-training" && <HrRecords key="t" call={call} kind="training" />}
              {hr && canHr && current === "hr-activity" && <Hr call={call} />}
              {current === "privacy" && isOwner && <Privacy call={call} venue={venue} visitVenue={visitVenue} />}
              {current === "branches" && visitVenue && <Branches call={call} isOwner={isOwner} />}
              {current === "gifts" && visitVenue && <Gifts call={call} isOwner={isOwner} />}
              {current === "messages" && visitVenue && <AutoMessages call={call} isOwner={isOwner} />}
              {current === "activity" && isOwner && <Activity call={call} />}
              {current === "bookings" && visitVenue && <Bookings call={call} isOwner={isOwner} />}
            </>
          )}
          <p className="ow-end">{t("Signed in as {name}", { name: me.name })}{brand.poweredBy ? ` · ${brand.poweredBy}` : ""}</p>
        </main>
      </div>
      {canSee && (
        <PhoneBar moreOn={!BAR[current]} items={tabs.flatMap((x) => { const icon = BAR[x.id]; return icon ? [{ label: x.id === "service" ? t("Menu") : t(x.label), icon, on: current === x.id, onPress: () => go(x.id) }] : []; })}>
          {tabs.filter((x) => !BAR[x.id]).map((x) => <button key={x.id} type="button" className={current === x.id ? "on" : ""} aria-current={current === x.id ? "page" : undefined} onClick={() => go(x.id)}>{t(x.label)}</button>)}
          {hr && isOwner && <a href="/owner">{t("Owner dashboard")}</a>}
        </PhoneBar>
      )}
    </div>
  );
}

/** The owner sign-in: the shared SignIn component (look A or B). onSignIn resolves to an error text, or null when the login worked. */
function OwnerSignIn({ onSignIn, brand, note }: { onSignIn: (pin: string) => Promise<string | null>; brand: BrandProps; note?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(pin: string) {
    setBusy(true); setError(null);
    const err = await onSignIn(pin);
    setBusy(false);
    if (err) setError(err);
  }

  return <PinPad role="owner" busy={busy} error={error} onSubmit={submit} venueName={brand.name} venueSlug={brand.slug} poweredBy={brand.poweredBy} markType={brand.mark === "type"} note={note} />;
}
