import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import GuestDoor, { DoorButtons } from "@/components/GuestDoor";
import { Go, Save } from "@/components/doorIcons";
import LanguageSwitch from "@/components/LanguageSwitch";
import NetworkBackdrop from "@/components/NetworkBackdrop";
import { directionOf } from "@/i18n/locale";
import { brandLanguages, brandVoiceFor, orbynLink, orderTable, poweredBy } from "@/lib/brand";
import { findTable, readMenu, tableView } from "@/lib/table/db";
import { GUEST_CARD_COOKIE, guestCardFrom, venueCard } from "@/lib/table/points";
import { SENT_COOKIE, sentOrdersFrom } from "@/lib/table/sentOrders";
import TableApp from "./TableApp";
import VisitHub from "@/components/VisitHub";
import { gamesOn } from "@/lib/gamesRules";
import { getVenue } from "@/lib/supabase";
import { tableCallsOn, tableOrdersOn } from "@/lib/tableOrders";
import PoweredBy from "@/components/PoweredBy";

// Live data on every request: allow this page to block instead of prerendering.
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/t/[code]">): Promise<Metadata> {
  const table = await findTable((await params).code);
  return { title: table ? `${table.venueName}, table ${table.label}` : "Table", robots: { index: false } };
}

/** The page behind a table's QR code. No sign-in and nothing to install. */
export default async function TablePage({ params, searchParams }: PageProps<"/t/[code]">) {
  const { code: token } = await params;
  const table = await findTable(token);
  if (!table) notFound();
  const locale = await getLocale();
  // The tab reads the clock (is a payment page still open?), so this page is always rendered at request time.
  await connection();
  const jar = await cookies();
  const phone = jar.get(GUEST_CARD_COOKIE)?.value;
  const sent = jar.get(SENT_COOKIE)?.value;
  const cardId = guestCardFrom(phone ? `${GUEST_CARD_COOKIE}=${phone}` : null);
  const sentOrders = sentOrdersFrom(sent ? `${SENT_COOKIE}=${sent}` : null);

  // A visit venue (a restaurant with a card): the table's code opens its guest page, with the table named on it.
  const venue = await getVenue(table.venueSlug).catch(() => null);
  const q = await searchParams;
  const visitCard = venue?.card_mode === "visits";
  if (venue && visitCard) {
    // With the owner's switch on (0030) the guest page also offers ordering; a guest who is ordering or paying goes
    // straight back to the table. Otherwise the code only opens the guest page.
    const ordering = orderTable(table.label) && (await tableOrdersOn(venue.id));
    // "view=home" is the Back link from the ordering page: it always shows the guest page, even mid-order.
    const home = q.view === "home";
    const midOrder = !home && (Boolean(q.view || q.pay || q.tap_id) || sentOrders.size > 0);
    if (!ordering || !midOrder) {
      // Calling the waiter from this page is its own switch (0031); the ordering page has its own call buttons.
      // With ordering on, the table also calls the waiter and shows its bill from here (Saad, 2026-11-29): the bill is
      // the whole tab, rounds a waiter entered included, so a guest who never ordered on the phone still sees it.
      const calls = ordering || (await tableCallsOn(venue.id));
      const bill = ordering ? await tableView(table, cardId, sentOrders).catch(() => null) : null;
      const open = bill && bill.rounds.some((r) => r.status !== "cancelled");
      return <NextIntlClientProvider><VisitHub venue={venue} tableLabel={table.label} tableToken={token} callsToken={calls ? token : undefined} orderHref={ordering ? `/t/${encodeURIComponent(token)}?view=menu` : undefined} bill={open ? { href: `/t/${encodeURIComponent(token)}?view=bill#tb-rounds`, totalFils: bill.totalFils, lines: bill.rounds.filter((r) => r.status !== "cancelled").flatMap((r) => r.lines.map((l) => ({ nameEn: l.nameEn, nameAr: l.nameAr, qty: l.qty }))) } : undefined} /></NextIntlClientProvider>;
    }
  }

  // A fresh scan opens the door: logo and three buttons. A guest who is ordering or paying goes straight back to the table.
  if (!visitCard && !q.view && !q.pay && !q.tap_id && sentOrders.size === 0) {
    const t = await getTranslations("door");
    const card = cardId ? await venueCard(table.venueId, cardId) : null;
    const slug = encodeURIComponent(table.venueSlug);
    return (
      <NextIntlClientProvider>
        <NetworkBackdrop fixed />
        <main className="app" lang={locale} dir={directionOf(locale)}>
          <LanguageSwitch languages={brandLanguages()} />
          <GuestDoor venueName={table.venueName} venueSlug={table.venueSlug} line={t("tableLine", { label: table.label })}>
            <DoorButtons>
              <a className="btn primary" href={`/t/${encodeURIComponent(token)}?view=menu`}>{t("menu")}<Go /></a>
              <a className="btn" href={card ? `/card/${card.id}` : `/join/${slug}`}>{t("card")}<Go /></a>
              {gamesOn(table.venueSlug) ? <a className="btn" href={`/games?v=${slug}&t=${encodeURIComponent(token)}&l=${locale === "ar" ? "ar" : "en"}`}>{t("games")}<Go /></a> : null}
              <a className="btn quiet" href={`/api/contact/${slug}`} download={`${table.venueSlug}.vcf`}>{t("save")}<Save /></a>
            </DoorButtons>
          </GuestDoor>
          <p className="foot"><PoweredBy text={poweredBy(process.env, locale)} /></p>
        </main>
      </NextIntlClientProvider>
    );
  }

  const [menu, tab, myCard] = await Promise.all([readMenu(table.venueId), tableView(table, cardId, sentOrders), cardId ? venueCard(table.venueId, cardId) : null]);
  // Points are used from the guest's own card; a guest without one is offered it.
  const cardHref = myCard ? `/card/${myCard.id}` : `/join/${encodeURIComponent(table.venueSlug)}`;

  // The venue's voice assistant, where it has one: the guest can say the order instead of tapping it.
  const assistant = brandVoiceFor(table.label);
  const th = assistant ? await getTranslations("hub") : null;
  const n = { name: locale === "ar" && assistant?.name === "Noura" ? "نورة" : assistant?.name ?? "" };
  const voice = assistant && th ? { agentId: assistant.agentId, words: { title: th("talk", n), sub: th("talkOrderSub"), connecting: th("talkConnecting"), listening: th("talkListening", n), speaking: th("talkSpeaking", n), end: th("talkEnd"), endLabel: th("talkEndLabel", n), mic: th("talkMic", n), failed: th("talkFailed") } } : undefined;

  return (
    <NextIntlClientProvider>
      <main className="app tb" lang={locale} dir={directionOf(locale)}>
        <LanguageSwitch languages={brandLanguages()} />
        <TableApp token={token} label={table.label} venueName={table.venueName} venueSlug={table.venueSlug} menu={menu} cardHref={cardHref} initialTab={tab} poweredBy={poweredBy(process.env, locale)} orbynHref={orbynLink()} plain={visitCard} voice={voice} />
      </main>
    </NextIntlClientProvider>
  );
}
