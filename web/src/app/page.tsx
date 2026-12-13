import type { CSSProperties } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import NetworkBackdrop from "@/components/NetworkBackdrop";
import VenueHeader from "@/components/VenueHeader";
import LanguageSwitch from "@/components/LanguageSwitch";
import { directionOf } from "@/i18n/locale";
import { brandLanguages, brandName, brandVenue, poweredBy } from "@/lib/brand";
import { getVenue } from "@/lib/supabase";
import { readLinks } from "@/lib/venueLinks";
import VisitHub from "@/components/VisitHub";
import PoweredBy from "@/components/PoweredBy";

// The venue's rules are read live and the guest's language comes from their cookie, so this page is made per request.
export const instant = false;

/**
 * The front door: someone who opens the site's address instead of a QR code. It says what the card is, how it works with this
 * venue's real rules, and gets them to their card. The foot links to the menu, Google reviews and Instagram.
 */
export default async function Home({ searchParams }: PageProps<"/">) {
  const locale = await getLocale();
  const t = await getTranslations("home");
  const slug = brandVenue();
  const venue = await getVenue(slug).catch(() => null);
  // A visit-card venue's home page is its guest hub (card, menu, message, directions, review, Wi-Fi, contact).
  if (venue?.card_mode === "visits") {
    const { b } = await searchParams;
    return <NextIntlClientProvider><VisitHub venue={venue} branchSlug={typeof b === "string" ? b : undefined} /></NextIntlClientProvider>;
  }
  const name = venue?.name ?? brandName();
  const rate = Number(venue?.points_per_bhd ?? 0);
  const goal = Number(venue?.reward_goal ?? 0);
  const reward = venue?.reward_text?.trim() ?? "";
  const links = venue ? await readLinks(venue.id) : { instagram: null, googleReview: null };

  // A visit-card venue (0022) has no points: the same three steps in its own words.
  const visits = venue?.card_mode === "visits";
  const steps = visits
    ? [
        { title: t("step1"), text: t("step1TextVisits") },
        { title: t("step2Visits"), text: t("step2TextVisits") },
        { title: t("step3Visits"), text: t("step3TextVisits") },
      ]
    : [
        { title: t("step1"), text: t("step1Text") },
        { title: t("step2"), text: t("step2Text") },
        {
          title: t("step3"),
          text: rate > 0 && goal > 0 && reward ? t("step3Text", { rate, goal, reward }) : t("step3Plain"),
        },
      ];

  return (
    <NextIntlClientProvider>
      <NetworkBackdrop fixed />
      <main className="app" lang={locale} dir={directionOf(locale)}>
        <LanguageSwitch languages={brandLanguages()} />
        <div className="dots rv" style={{ "--i": 0 } as CSSProperties}>
          <VenueHeader venueName={name} venueSlug={slug} eyebrow={t("eyebrow", { venue: name })} title={t("title")} sub={visits ? t("subVisits") : t("sub")} />
        </div>

        <div className="actions rv" style={{ "--i": 2 } as CSSProperties}>
          {venue && <a className="btn primary shine" href={`/join/${venue.slug}`}>{t("join")}</a>}
          <p className="note">{venue ? t("hasCard") : t("noVenue")}</p>
        </div>

        <ol className="hm-steps" aria-label={t("howLabel")}>
          {steps.map((s, i) => (
            <li key={i} className="rv" style={{ "--i": 3 + i } as CSSProperties}>
              <span className="hm-n" aria-hidden="true">{i + 1}</span>
              <div>
                <b>{s.title}</b>
                <p>{s.text}</p>
              </div>
            </li>
          ))}
        </ol>

        <nav className="hm-team rv" style={{ "--i": 6 } as CSSProperties} aria-label={t("linksLabel")}>
          {venue && <a href={`/menu/${venue.slug}`}>{t("menu")}</a>}
          {links.googleReview && <a href={links.googleReview} target="_blank" rel="noopener noreferrer">{t("review")}</a>}
          {links.instagram && <a href={links.instagram} target="_blank" rel="noopener noreferrer">Instagram</a>}
        </nav>
        {poweredBy() && <p className="foot"><PoweredBy text={poweredBy(process.env, locale)} /></p>}
      </main>
    </NextIntlClientProvider>
  );
}
