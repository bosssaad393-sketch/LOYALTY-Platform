import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { getVenue } from "@/lib/supabase";
import { customTermsFor } from "@/lib/termsDb";
import { defaultClauses, parseTerms } from "@/lib/terms";
import VenueHeader from "@/components/VenueHeader";
import { footerLine } from "@/lib/brand";
import { getLocale } from "next-intl/server";
import { directionOf } from "@/i18n/locale";
import PoweredBy from "@/components/PoweredBy";

// Live data on every request: allow this page to block instead of prerendering.
export const instant = false;

export default async function TermsPage({ params }: PageProps<"/join/[venue]/terms">) {
  const { venue: slug } = await params;
  const venue = await getVenue(slug);
  if (!venue) notFound();
  const n = venue.name;

  // The venue's own terms when the owner saved them, otherwise the built-in clauses.
  const custom = await customTermsFor(venue.id);
  // The page's own words follow the guest's language. The venue's own terms are shown as the venue wrote them;
  // the built-in clauses come in Arabic for a guest reading in Arabic.
  const locale = await getLocale();
  const ar = locale === "ar";
  // Orbyn's own venue: "ask Orbyn or Orbyn" says it once, and the clause about who provides the system falls away.
  const clauses = custom ? parseTerms(custom) : defaultClauses(n, venue.card_mode === "visits", ar).slice(0, n === "Orbyn" ? 5 : undefined).map(([title, text]) => [title, text.replace(/Orbyn (or|أو من) Orbyn/, "Orbyn")]);

  return (
    <main className="app" lang={locale} dir={directionOf(locale)}>
      <VenueHeader venueName={n} venueSlug={venue.slug} eyebrow={ar ? `مكافآت ${n}` : `${n} Rewards`} title={ar ? "الشروط والأحكام" : "Terms & Conditions"} />
      <section className="pane" style={{ "--tex": `url(/venues/${venue.slug}/texture.jpg)` } as CSSProperties}>
        <ol className="clauses" dir="auto">
          {clauses.map(([title, text], i) => (
            <li key={i}>
              <span className="cn">{String(i + 1).padStart(2, "0")}</span>
              <div>{title ? <b>{title}</b> : null}<p>{text}</p></div>
            </li>
          ))}
        </ol>
        <a className="btn" href={`/join/${venue.slug}`}>{ar ? "رجوع" : "Back"}</a>
      </section>
      <p className="foot"><PoweredBy text={footerLine(n, process.env, locale)} /></p>
    </main>
  );
}
