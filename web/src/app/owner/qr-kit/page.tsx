import { existsSync } from "node:fs";
import path from "node:path";
import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { brandColors, brandFinish, brandLanguages, brandVenue, cardName, poweredBy } from "@/lib/brand";
import { QR_QUIET } from "@/lib/qr";
import { currentStaff } from "@/lib/staffAuth";
import { listTables } from "@/lib/table/db";
import { KIT_LOOKS, KIT_PLATE_MM, bagCards, counterCard, isLocalBase, kitBase, kitCards, kitInk, kitLook, kitSize, labelFit, qrShape, sheets, shortHost, type KitCard, type KitLook } from "@/lib/table/qrKit";
import { cardArt, wordmark } from "@/lib/venueArt";
import PrintButton from "./PrintButton";
import { bagOfferOf } from "@/lib/bag";
import "./qrkit.css";

export const metadata: Metadata = { title: "QR kit", robots: { index: false } };

// Reads the session cookie and the venue's tables on every request.
export const instant = false;

/** The card's paper: the plate under every code, and the ivory card itself. */
const PAPER = "#faf8f3";

const LOOK_NAMES: Record<KitLook, string> = { niche: "Niche", ivory: "Ivory, saves ink", palm: "Palm" };

/**
 * The code: dark modules on the light plate, with the standard's four modules of quiet zone inside the plate.
 * Never inverted and nothing is ever drawn over it.
 */
function Code({ url, label, ink }: { url: string; label: string; ink: string }) {
  const { size, d } = qrShape(url);
  const side = size + QR_QUIET * 2;
  return (
    <svg className="qk-code" role="img" aria-label={label} viewBox={`${-QR_QUIET} ${-QR_QUIET} ${side} ${side}`} shapeRendering="crispEdges">
      <rect x={-QR_QUIET} y={-QR_QUIET} width={side} height={side} fill={PAPER} />
      <path d={d} fill={ink} />
    </svg>
  );
}

type Face = { venue: string; mark: boolean; crest: string | null; arabic: boolean; credit: string; ink: string; /** What this venue calls its card ("Loyalty card", or its own name). */ card: { en: string; ar: string }; /** The owner's own line on the bag card (0058), or null. */ bagOffer: string | null };

function Card({ card, face }: { card: KitCard; face: Face }) {
  const table = card.kind === "table";
  const bag = card.kind === "bag";
  const { venue, arabic } = face;
  return (
    <article className={`qk-card ${table ? "qk-table" : "qk-till"}`}>
      <div className="qk-art" aria-hidden="true" />

      <header className="qk-mark">
        {face.mark ? (
          <span className="qk-wm" role="img" aria-label={venue} />
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- the venue's own crest file, printed as is */}
            {face.crest && <img className="qk-crest" src={face.crest} alt="" width={40} height={40} />}
            <span className="qk-venue">{venue}</span>
          </>
        )}
      </header>

      <div className="qk-title">
        {bag ? (
          <>
            <span className="qk-kicker">Enjoyed it?{arabic && <><span aria-hidden="true"> · </span><span lang="ar">أعجبك؟</span></>}</span>
            <strong className="qk-head">Get our card</strong>
            {arabic && <span className="qk-head-ar" lang="ar" dir="rtl">احصل على بطاقتنا</span>}
          </>
        ) : table ? (
          <>
            <span className="qk-kicker">Table{arabic && <><span aria-hidden="true"> · </span><span lang="ar">طاولة</span></>}</span>
            <strong className={`qk-label fit-${labelFit(card.label)}`} dir="auto">{card.label}</strong>
          </>
        ) : (
          <>
            <strong className="qk-head">Your {face.card.en === "Loyalty card" ? "loyalty card" : face.card.en}</strong>
            {arabic && <span className="qk-head-ar" lang="ar" dir="rtl">{face.card.ar}</span>}
          </>
        )}
      </div>

      <div className="qk-plate">
        <Code url={card.url} ink={face.ink} label={card.kind === "table" ? `QR code for table ${card.label}` : `QR code for the ${venue} card`} />
      </div>

      <div className="qk-say">
        {bag ? (
          <>
            {face.bagOffer && <p className="qk-offer" dir="auto">{face.bagOffer}</p>}
            <p>Points on every visit. No app needed.</p>
            {arabic && <p lang="ar" dir="rtl">نقاط مع كل زيارة. بدون تطبيق.</p>}
          </>
        ) : table ? (
          <>
            <p className="qk-words">Menu<i aria-hidden="true"> · </i>{face.card.en}<i aria-hidden="true"> · </i>Review</p>
            {arabic && <p className="qk-words" lang="ar" dir="rtl">القائمة<i aria-hidden="true"> · </i>{face.card.ar}<i aria-hidden="true"> · </i>قيّمنا</p>}
          </>
        ) : (
          <>
            <p>Scan to get your card. No app needed.</p>
            {arabic && <p lang="ar" dir="rtl">امسح الرمز لتحصل على بطاقتك. بدون تطبيق.</p>}
          </>
        )}
      </div>

      {face.credit && <p className="qk-by">{face.credit}</p>}
    </article>
  );
}

/**
 * The printable QR kit. A4 sheets of four A6 cards, cut along the thin lines; `?size=a5` gives the till card alone,
 * large. Print, or save as PDF for a print shop.
 */
export default async function QrKitPage(props: PageProps<"/owner/qr-kit">) {
  const staff = await currentStaff("owner");
  if (!staff || staff.role === "hr") redirect("/owner");
  const q = await props.searchParams;
  const look = kitLook(q.look);
  const large = kitSize(q.size) === "a5";
  const bag = q.kind === "bag";
  const only = !large && !bag && typeof q.table === "string" ? q.table : null;

  const h = await headers();
  const base = kitBase(process.env.PUBLIC_BASE_URL, h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto") ?? (process.env.NODE_ENV === "production" ? "https" : "http"));
  const tables = large || bag ? [] : await listTables(staff.venueId);
  const cards = !base ? [] : bag ? bagCards(base, staff.venueSlug) : large ? [counterCard(base, staff.venueSlug)] : kitCards(base, staff.venueSlug, tables, only);
  const tableCount = cards.filter((c) => c.kind === "table").length;

  // The venue's own files. A venue without them still gets a clean card: its name in type, a plain ground.
  const slug = /^[a-z0-9-]+$/.test(staff.venueSlug) ? staff.venueSlug : "";
  const has = (file: string) => slug !== "" && existsSync(path.join(process.cwd(), "public", "venues", slug, file));
  const mark = slug ? wordmark(slug) : null;
  const crest = has("crest.png") ? `/venues/${slug}/crest.png` : null;
  // On the host the pictures are served from the edge and may not be on the server's disk, so what card.json and the
  // brand settings announce counts too. A picture that is missing after all leaves the plain ground, never a broken image.
  const art = slug ? cardArt(slug) : null;
  const nicheArt = art || has("card.webp") ? `/venues/${slug}/card.webp` : null;
  const palmArt = has("glass-portrait.webp") || (slug !== "" && slug === brandVenue() && brandFinish() === "glass") ? `/venues/${slug}/glass-portrait.webp` : null;
  // The wall picture is laid so that its niche (card.json) sits in the middle of the card, 80.6 mm wide.
  const niche = art?.niche ?? { x: 60, y: 20, w: 32, h: 64 };
  const nicheW = 80.6 / (niche.w / 100);
  const nicheX = 52.5 - ((niche.x + niche.w / 2) / 100) * nicheW;

  const ink = kitInk(brandColors().bg);
  const face: Face = { venue: staff.venueName, mark: !!mark, crest, arabic: brandLanguages().includes("ar"), credit: poweredBy(), ink, card: cardName(), bagOffer: bag ? await bagOfferOf(staff.venueId) : null };
  const style = {
    "--k-paper": PAPER,
    "--k-ink": ink,
    "--k-plate": String(KIT_PLATE_MM),
    ...(mark ? { "--k-wm": `url("${mark.src}")`, "--k-wm-ratio": String(mark.ratio) } : {}),
    ...(nicheArt ? { "--k-niche": `url("${nicheArt}")`, "--k-niche-w": nicheW.toFixed(2), "--k-niche-x": nicheX.toFixed(2) } : {}),
    ...(palmArt ? { "--k-palm": `url("${palmArt}")` } : {}),
  } as CSSProperties;

  const link = (l: KitLook, size: "a6" | "a5" = large ? "a5" : "a6") =>
    `/owner/qr-kit?look=${l}${bag ? "&kind=bag" : size === "a5" ? "&size=a5" : only ? `&table=${encodeURIComponent(only)}` : ""}`;

  return (
    <main className={`qk look-${look}${large ? " size-a5" : ""}${nicheArt ? " has-niche" : ""}${palmArt ? " has-palm" : ""}`} style={style}>
      <div className="qk-bar">
        <div>
          <h1 className="qk-h">QR kit</h1>
          <p className="qk-note">
            {bag
              ? "Delivery-bag cards: four on each A4 sheet. Put one in every Talabat and Keeta bag. Scans and guests who join are counted."
              : large
              ? "The till card, large (A5), alone on an A4 page. Cut along the thin lines."
              : <>{only ? "One table card." : `${tableCount} table ${tableCount === 1 ? "card" : "cards"} and one card for the till.`} Four cards on each A4 sheet, cut along the thin lines.</>}
          </p>
        </div>
        <div className="qk-actions">
          <nav className="qk-looks" aria-label="Look">
            {KIT_LOOKS.map((l) => <a key={l} href={link(l)} aria-current={look === l ? "true" : undefined}>{LOOK_NAMES[l]}</a>)}
          </nav>
          <PrintButton disabled={cards.length === 0} />
          {large ? <a className="qk-back" href={link(look, "a6")}>All cards</a> : <a className="qk-back" href={link(look, "a5")}>Till card, large</a>}
          <a className="qk-back" href="/owner">Back</a>
        </div>
        <p className="qk-note">
          In the print window choose A4, scale 100% (or &quot;Actual size&quot;), margins &quot;None&quot;, and turn on background graphics.
          {base ? <> The codes open <strong>{shortHost(base)}</strong>.</> : null}
          {only ? <> <a href={`/owner/qr-kit?look=${look}`}>All tables</a></> : null}
        </p>
      </div>

      {!base && <p className="qk-warn" role="alert">The site&apos;s public address is not set (PUBLIC_BASE_URL), so the codes cannot be made. Ask your developer to set it.</p>}
      {base && isLocalBase(base) && <p className="qk-warn" role="alert">These codes point at this computer ({shortHost(base)}). They are for looking at the design only: do not print them for guests.</p>}
      {base && !large && !bag && tableCount === 0 && <p className="qk-warn" role="status">{only ? "That table was not found. It may have been removed." : "No tables yet. Add them under Service, Tables, then come back."}</p>}

      <div className="qk-sheets">
        {large
          ? cards.map((c) => (
              <section key={c.id} className="qk-sheet qk-sheet-a5" aria-label="Till card, A5">
                <Card card={c} face={face} />
              </section>
            ))
          : sheets(cards).map((sheet, i) => (
              <section key={i} className="qk-sheet" aria-label={`Sheet ${i + 1}`}>
                {sheet.map((c) => <Card key={c.id} card={c} face={face} />)}
              </section>
            ))}
      </div>
    </main>
  );
}
