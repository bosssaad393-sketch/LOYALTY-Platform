import type { CSSProperties } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { getVenue } from "@/lib/supabase";
import NetworkBackdrop from "@/components/NetworkBackdrop";
import VenueHeader from "@/components/VenueHeader";
import LanguageSwitch from "@/components/LanguageSwitch";
import { directionOf } from "@/i18n/locale";
import { brandLanguages, brandMark, poweredBy, offersBoxTicked } from "@/lib/brand";
import { joinFields } from "@/lib/joinFields";
import JoinForm from "./JoinForm";
import PoweredBy from "@/components/PoweredBy";

// Live data on every request: allow this page to block instead of prerendering.
export const instant = false;

export default async function JoinPage({ params, searchParams }: PageProps<"/join/[venue]">) {
  const { venue: slug } = await params;
  // The branch whose QR the guest scanned (?b=<branch slug>), passed on so the owner sees where guests join.
  const { b, r, src } = await searchParams;
  // From the delivery-bag card (0058): the new card is marked, so the owner sees bag guests who came back.
  const fromBag = src === "bag";
  // A member's invite link (?r=<code>): passed on so that member is thanked after this guest's first visit.
  const invite = typeof r === "string" && /^[a-z0-9]{8,16}$/.test(r) ? r : undefined;
  const branch = typeof b === "string" && /^[a-z0-9-]{1,40}$/.test(b) ? b : undefined;
  const markType = brandMark() === "type";
  const venue = await getVenue(slug);
  if (!venue) notFound();
  const locale = await getLocale();
  const t = await getTranslations("join");
  const foot = [t("footer", { venue: venue.name }), poweredBy(process.env, locale)].filter(Boolean).join(" · ");

  return (
    <NextIntlClientProvider>
    <NetworkBackdrop fixed />
    <main className="app" lang={locale} dir={directionOf(locale)}>
      {venue.card_mode === "visits" ? (
        <div className="hub-bar">
          <Link className="hub-back" href="/">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
            {venue.name}
          </Link>
          <LanguageSwitch languages={brandLanguages()} />
        </div>
      ) : <LanguageSwitch languages={brandLanguages()} />}
      <div className="rv" style={{ "--i": 0 } as CSSProperties}>
      <VenueHeader
        venueName={venue.name}
        venueSlug={venue.slug}
        markType={markType}
        eyebrow={t("eyebrow")}
        title={t("title", { venue: venue.name.replace(/ /g, "\u00a0") })}
        sub={t("sub")}
      />
      </div>
      {invite && <p className="note jn-invited">{t("invited")}</p>}
      <JoinForm invite={invite} venue={venue.slug} venueName={venue.name} fields={joinFields(venue.join_fields)} branch={branch} fromBag={fromBag} markType={markType} newsTicked={offersBoxTicked()} />
      <p className="foot"><PoweredBy text={foot} /></p>
    </main>
    </NextIntlClientProvider>
  );
}
