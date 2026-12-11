import "server-only";
import { qrMessage } from "./cardQr";
import { readFileSync } from "node:fs";
import { GoogleAuth } from "google-auth-library";
import jwt from "jsonwebtoken";
import type { Card, Venue } from "./supabase";
import { mapPool } from "./pool";
import { ORBYN_SITE, orbynLink, walletColors } from "./brand";

/**
 * Google Wallet loyalty cards.
 * - One loyalty *class* per venue (the card design), created on demand.
 * - One loyalty *object* per guest card, embedded in a signed "Save to Google Wallet" link.
 * Docs: https://developers.google.com/wallet/retail/loyalty-cards
 */

const API = "https://walletobjects.googleapis.com/walletobjects/v1";

type ServiceAccount = { client_email: string; private_key: string };

function serviceAccount(): ServiceAccount {
  const raw = process.env.GOOGLE_WALLET_SA_JSON
    ?? (process.env.GOOGLE_WALLET_SA_FILE ? readFileSync(process.env.GOOGLE_WALLET_SA_FILE, "utf8") : undefined);
  if (!raw) throw new Error("Google Wallet is not configured (GOOGLE_WALLET_SA_JSON or GOOGLE_WALLET_SA_FILE).");
  // The key file as downloaded, or the same pasted inside quotes, or base64 (a paste into a settings page can add either).
  let sa: unknown = raw.trim();
  for (let i = 0; i < 3 && typeof sa === "string"; i++) {
    const text: string = sa.trim();
    try { sa = JSON.parse(text); } catch { sa = /^[A-Za-z0-9+/=\s]+$/.test(text) ? Buffer.from(text, "base64").toString("utf8") : null; }
  }
  // Only the private key pasted, or a key file cut short: take the key block, and the account's address from the text or the settings.
  const pem = /-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/.exec(raw.replace(/\\n/g, "\n"));
  if ((!sa || typeof sa !== "object") && pem) {
    const email = /"client_email"\s*:\s*"([^"]+)"/.exec(raw)?.[1] ?? process.env.GOOGLE_WALLET_SA_EMAIL;
    sa = { client_email: email, private_key: pem[0] };
  }
  const key = sa as Partial<ServiceAccount> | null;
  if (!key || typeof key !== "object" || !key.client_email || !key.private_key) {
    // Says what is there, never the values, so a wrong paste can be told from a missing one.
    const shape = key && typeof key === "object" ? `fields: ${Object.keys(key).slice(0, 12).join(", ") || "none"}` : `not JSON, ${raw.length} characters, starts with a brace: ${raw.trim().startsWith("{")}, has a key block: ${Boolean(pem)}, account address: ${raw.includes("client_email") ? "yes" : "no"}`;
    throw new Error(`Google Wallet service account JSON is incomplete (${shape}).`);
  }
  // A key pasted through some editors keeps backslash-n as two characters; the signer needs real line breaks.
  return { client_email: key.client_email, private_key: key.private_key.replace(/\\n/g, "\n") };
}

function issuerId(): string {
  const id = process.env.GOOGLE_WALLET_ISSUER_ID;
  if (!id) throw new Error("GOOGLE_WALLET_ISSUER_ID is not set.");
  return id;
}

/** Google ids may only contain letters, digits, '.', '_' and '-'. */
const safe = (s: string) => s.replace(/[^\w.-]/g, "_");
export const classId = (venue: Pick<Venue, "slug">) => `${issuerId()}.loyalty_${safe(venue.slug)}`;
export const objectId = (card: Pick<Card, "id">) => `${issuerId()}.card_${safe(card.id)}`;

async function api(method: "GET" | "POST" | "PATCH", path: string, body?: unknown) {
  const sa = serviceAccount();
  const auth = new GoogleAuth({
    credentials: sa,
    scopes: ["https://www.googleapis.com/auth/wallet_object.issuer"],
  });
  const client = await auth.getClient();
  return client.request({ url: `${API}${path}`, method, data: body, validateStatus: () => true });
}

/** Creates the venue's card design in Google Wallet if it doesn't exist yet. */
export async function ensureClass(venue: Venue): Promise<void> {
  const id = classId(venue);
  const found = await api("GET", `/loyaltyClass/${id}`);
  if (found.status === 200) return;
  if (found.status !== 404) throw new Error(`Google Wallet class lookup failed (${found.status})`);

  const created = await api("POST", "/loyaltyClass", {
    id,
    issuerName: venue.name,
    programName: `${venue.name} Rewards`,
    programLogo: {
      sourceUri: { uri: process.env.LOYALTY_LOGO_URL || `${process.env.PUBLIC_BASE_URL ?? ""}/venues/${venue.slug}/crest.png` },
      contentDescription: { defaultValue: { language: "en", value: `${venue.name} logo` } },
    },
    hexBackgroundColor: walletColors().googleBackground,
    reviewStatus: "UNDER_REVIEW",
    countryCode: "BH",
  });
  if (created.status >= 300) throw new Error(`Google Wallet class create failed (${created.status}): ${JSON.stringify(created.data)}`);
}

/**
 * What a visit card (migration 0022) shows in Google Wallet besides the visits: the gift that is ready, and the
 * venue's links. Worked out by lib/googleVisitCard.ts; null for a points or stamp venue.
 */
export type VisitCardExtra = { visits: number; gift: { title: string; place: string | null } | null; links: { label: string; url: string }[] };

/** The parts of a visit card that change: the visit count and the gift line. Used when saving and when updating. */
export function visitFields(extra: VisitCardExtra) {
  return {
    loyaltyPoints: { label: "Visits", balance: { int: extra.visits } },
    textModulesData: [{
      id: "gift",
      header: "Your gift",
      body: extra.gift ? (extra.gift.place ? `${extra.gift.title}. Use it at ${extra.gift.place}.` : extra.gift.title) : "No gift waiting right now.",
    }],
  };
}

/**
 * The links under "Links" on the card: the venue's own (menu, directions, review) and last "Powered by orbyn.co",
 * which opens Orbyn's site (Saad, 2026-12-11). Sent whole on save and on every update, because Google replaces the list.
 */
export function cardLinks(links: { label: string; url: string }[], venueSlug?: string) {
  return {
    linksModuleData: {
      uris: [
        ...links.map((l, i) => ({ id: `link${i}`, uri: l.url, description: l.label })),
        { id: "orbyn", uri: orbynLink(venueSlug), description: `Powered by ${ORBYN_SITE}` },
      ],
    },
  };
}

/** The loyalty object for one guest card (what the guest sees in Google Wallet). A visit card shows visits and the gift, never points. */
export function cardObject(venue: Venue, card: Card, memberName: string, visit: VisitCardExtra | null = null) {
  const base = {
    id: objectId(card),
    classId: classId(venue),
    state: "ACTIVE",
    accountId: card.code,
    accountName: memberName,
    barcode: { type: "QR_CODE", value: qrMessage(venue.slug, card.code, card.id), alternateText: card.code },
    hexBackgroundColor: walletColors().googleBackground,
  };
  if (visit) {
    return {
      ...base,
      ...visitFields(visit),
      ...cardLinks(visit.links, venue.slug),
    };
  }
  return {
    ...base,
    loyaltyPoints: { label: "Points", balance: { int: card.points } },
    secondaryLoyaltyPoints: { label: "Reward at", balance: { int: venue.reward_goal } },
    ...cardLinks([], venue.slug),
  };
}

/** Signed "Save to Google Wallet" link for a guest card. */
export function saveUrl(venue: Venue, card: Card, memberName: string, origin: string, visit: VisitCardExtra | null = null): string {
  const sa = serviceAccount();
  const token = jwt.sign(
    {
      iss: sa.client_email,
      aud: "google",
      typ: "savetowallet",
      origins: [origin],
      payload: { loyaltyObjects: [cardObject(venue, card, memberName, visit)] },
    },
    sa.private_key,
    { algorithm: "RS256" },
  );
  return `https://pay.google.com/gp/v/save/${token}`;
}

/**
 * Pushes the new state to a card that is already saved in Google Wallet: the points balance, or for a visit card
 * (pass `visit`) the visit count and the gift line.
 */
export async function updatePoints(card: Card, visit: VisitCardExtra | null = null): Promise<void> {
  // The links go with every update so cards saved before the orbyn.co link (2026-12-11) gain it on their next visit.
  const res = await api("PATCH", `/loyaltyObject/${objectId(card)}`, visit ? { ...visitFields(visit), ...cardLinks(visit.links) } : {
    loyaltyPoints: { label: "Points", balance: { int: card.points } },
    ...cardLinks([]),
  });
  if (res.status === 404) return; // guest never saved the card
  if (res.status >= 300) throw new Error(`Google Wallet update failed (${res.status})`);
}

/**
 * Adds an offer message to the Google Wallet cards of the given guests (callers pass only guests who agreed to offers).
 * The message shows on the card for `windowMs` and also triggers a notification (TEXT_AND_NOTIFY).
 * A card the guest never saved to Google Wallet answers 404 and is skipped. Never throws for a single card.
 * Docs: https://developers.google.com/wallet/retail/loyalty-cards/rest/v1/loyaltyobject/addmessage
 */
export async function addOfferMessages(
  venueName: string,
  offer: { id: string; message: string },
  cardIds: string[],
  windowMs: number,
): Promise<{ sent: number; notSaved: number; failed: number }> {
  const auth = new GoogleAuth({ credentials: serviceAccount(), scopes: ["https://www.googleapis.com/auth/wallet_object.issuer"] });
  const client = await auth.getClient(); // one login for the whole batch
  const now = Date.now();
  const body = {
    message: {
      id: offer.id,
      header: `From ${venueName}`,
      body: offer.message,
      messageType: "TEXT_AND_NOTIFY",
      displayInterval: { start: { date: new Date(now).toISOString() }, end: { date: new Date(now + windowMs).toISOString() } },
    },
  };
  const results = await mapPool(cardIds, 8, async (id) => {
    const res = await client.request({ url: `${API}/loyaltyObject/${objectId({ id })}/addMessage`, method: "POST", data: body, validateStatus: () => true });
    return res.status;
  });
  const out = { sent: 0, notSaved: 0, failed: 0 };
  for (const r of results) {
    if (r.status === "fulfilled" && r.value < 300) out.sent++;
    else if (r.status === "fulfilled" && r.value === 404) out.notSaved++;
    else out.failed++;
  }
  if (out.failed) console.error("google offer message failed for", out.failed, "of", cardIds.length, "cards");
  return out;
}

export const googleWalletConfigured = () =>
  Boolean(process.env.GOOGLE_WALLET_ISSUER_ID && (process.env.GOOGLE_WALLET_SA_JSON || process.env.GOOGLE_WALLET_SA_FILE));
