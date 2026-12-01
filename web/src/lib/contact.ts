// The venue's contact card: what "Save Contact" puts into a guest's phone book.
// Set per client in the environment (BRAND_PHONE, BRAND_WHATSAPP, BRAND_EMAIL, BRAND_WEBSITE). Anything missing or
// malformed is left out of the card; nothing is ever made up.

type Env = Record<string, string | undefined>;

export type Contact = { phone: string | null; whatsapp: string | null; email: string | null; website: string | null };

const phone = (v: string | undefined) => {
  const p = (v ?? "").replace(/[\s()-]/g, "");
  return /^\+?\d{7,15}$/.test(p) ? p : null;
};

export function venueContact(env: Env = process.env): Contact {
  const email = (env.BRAND_EMAIL ?? "").trim();
  const site = (env.BRAND_WEBSITE ?? "").trim();
  return {
    phone: phone(env.BRAND_PHONE),
    whatsapp: phone(env.BRAND_WHATSAPP),
    email: /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email) && email.length <= 120 ? email : null,
    website: /^https:\/\/[^\s/]+\S*$/.test(site) && site.length <= 200 ? site : null,
  };
}

/** Text inside a vCard value: backslash, comma, semicolon and line breaks are escaped. */
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/[,;]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");

/** One place of the venue (a branch): its own number, address and map link go on the card. Anything missing is left out. */
export type ContactPlace = { name: string; phone?: string | null; address?: string | null; mapsUrl?: string | null; lat?: number | null; lng?: number | null };

/**
 * A vCard 3.0 (the version every iPhone and Android opens). `fallbackSite` is used when no website is set;
 * `instagram` is the venue's own page, when set. With a `place` the card is that one branch's: its name next to the
 * venue's, its own number first, its address, and its Google Maps link (with the map pin when the branch has one).
 * `others` are the venue's other places: their numbers follow, each labelled with the place's name.
 */
/** Another place of the same venue: only its name and number go on the card, labelled with the name. */
export type OtherPlace = { name: string; phone?: string | null };

export function vcard(name: string, c: Contact, fallbackSite?: string | null, instagram?: string | null, place?: ContactPlace | null, others: OtherPlace[] = []): string {
  const full = place && place.name && place.name !== name ? `${name} ${place.name}` : name;
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `N:;${esc(full)};;;`, `FN:${esc(full)}`, `ORG:${esc(name)}`];
  const own = phone(place?.phone ?? undefined);
  if (own) lines.push(`TEL;TYPE=WORK,VOICE,PREF:${own}`);
  if (c.phone && c.phone !== own) lines.push(`TEL;TYPE=WORK,VOICE:${c.phone}`);
  if (c.email) lines.push(`EMAIL;TYPE=WORK:${c.email}`);
  const site = c.website ?? fallbackSite;
  if (site) lines.push(`URL:${site}`);
  if (c.whatsapp) {
    lines.push(`item1.URL:https://wa.me/${c.whatsapp.replace(/\D/g, "")}`, "item1.X-ABLabel:WhatsApp");
  }
  if (instagram && /^https:\/\/(www\.)?instagram\.com\/[\w.]+\/?$/.test(instagram)) {
    lines.push(`item2.URL:${instagram}`, "item2.X-ABLabel:Instagram");
  }
  if (place?.address) lines.push(`ADR;TYPE=WORK:;;${esc(place.address)};;;;`);
  if (typeof place?.lat === "number" && typeof place?.lng === "number" && Math.abs(place.lat) <= 90 && Math.abs(place.lng) <= 180) lines.push(`GEO:${place.lat};${place.lng}`);
  if (place?.mapsUrl && /^https:\/\/[^\s]+$/.test(place.mapsUrl) && place.mapsUrl.length <= 300) {
    lines.push(`item3.URL:${place.mapsUrl}`, "item3.X-ABLabel:Google Maps");
  }
  // The venue's other places, each number under its own name ("Zallaq Springs"), so one saved contact reaches them all.
  const seen = new Set([own, c.phone].filter(Boolean));
  let item = 4;
  for (const o of others.slice(0, 8)) {
    const p = phone(o.phone ?? undefined);
    const label = o.name.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!p || !label || seen.has(p)) continue;
    seen.add(p);
    lines.push(`item${item}.TEL;TYPE=WORK,VOICE:${p}`, `item${item}.X-ABLabel:${esc(label)}`);
    item++;
  }
  lines.push("END:VCARD");
  return lines.join("\r\n") + "\r\n";
}
