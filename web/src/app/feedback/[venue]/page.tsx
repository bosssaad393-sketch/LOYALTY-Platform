import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import LanguageSwitch from "@/components/LanguageSwitch";
import FeedbackForm from "@/app/counter/[venue]/FeedbackForm";
import { cookies } from "next/headers";
import { GUEST_CARD_COOKIE, guestCardFrom, venueCard } from "@/lib/table/points";
import { directionOf } from "@/i18n/locale";
import { brandLanguages, poweredBy } from "@/lib/brand";
import { getVenue } from "@/lib/supabase";
import { findTable } from "@/lib/table/db";
import { readLinks } from "@/lib/venueLinks";
import PoweredBy from "@/components/PoweredBy";

export const metadata: Metadata = { robots: { index: false } };
// Reads the venue and the guest's language on every request.
export const instant = false;

/**
 * A private note to the manager (Saad, 2026-12-01): any guest, card or not, rates the visit and may add a few words.
 * It goes to the owner's dashboard only. `?t=<table code>` (from the table's own page) says which table it came from
 * and gives the Back link somewhere to go.
 */
export default async function FeedbackPage({ params, searchParams }: PageProps<"/feedback/[venue]">) {
  const { venue: slug } = await params;
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) notFound();
  const venue = await getVenue(slug);
  if (!venue) notFound();
  const q = await searchParams;
  const token = typeof q.t === "string" ? q.t : "";
  const table = token ? await findTable(token).catch(() => null) : null;
  const here = table && table.venueId === venue.id ? table : null;
  const locale = await getLocale();
  const t = await getTranslations("door");
  const links = await readLinks(venue.id);
  const held = (await cookies()).get(GUEST_CARD_COOKIE)?.value;
  const heldId = guestCardFrom(held ? `${GUEST_CARD_COOKIE}=${held}` : null);
  const member = heldId ? Boolean(await venueCard(venue.id, heldId).catch(() => null)) : false;
  const back = here ? `/t/${encodeURIComponent(token)}?view=home` : "/";

  return (
    <NextIntlClientProvider>
      <main className="app hub" lang={locale} dir={directionOf(locale)}>
        <div className="hub-bar">
          <a className="hub-back" href={back}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
            {venue.name}
          </a>
          <LanguageSwitch languages={brandLanguages()} />
        </div>
        <section className="door-fb" style={{ "--i": 0 } as CSSProperties} aria-labelledby="fb-h">
          <h1 className="fb-title" id="fb-h">{t("fbTitle")}</h1>
          <p className="hub-note fb-private">{t("fbPrivate")}</p>
          <FeedbackForm venue={venue.slug} reviewUrl={links.googleReview} table={here ? token : undefined} member={member} />
        </section>
        <p className="foot"><PoweredBy text={poweredBy(process.env, locale)} /></p>
      </main>
    </NextIntlClientProvider>
  );
}
