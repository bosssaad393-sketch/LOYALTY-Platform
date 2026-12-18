import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { serverSecret } from "../demo";
import { isUuid } from "../ids";

// The guest's own receipt link, sent on WhatsApp by the cashier (Saad, 18 Dec 2026). The link names one closed bill and
// carries a keyed proof only this server can make, so bill ids cannot be guessed into other guests' receipts.
// No migration: the proof is computed, and the guest's rating lands in feedback (0018/0040) with the bill's id.

function key(): Buffer | null {
  const base = serverSecret();
  return base ? createHmac("sha256", base).update("orbyn-receipt-link-v1").digest() : null;
}

const proof = (k: Buffer, tabId: string) => createHmac("sha256", k).update(`tab:${tabId}`).digest("base64url").slice(0, 22);

/** "<tabId>.<proof>", or null when the server has no secret. */
export function receiptToken(tabId: string): string | null {
  const k = key();
  return k ? `${tabId}.${proof(k, tabId)}` : null;
}

/** The bill id inside a valid token, else null. Compared in constant time. */
export function tabFromToken(token: string): string | null {
  const [tab, sig, extra] = token.trim().split(".");
  const k = key();
  if (!k || extra !== undefined || !tab || !isUuid(tab) || !sig || !/^[A-Za-z0-9_-]{22}$/.test(sig)) return null;
  const want = Buffer.from(proof(k, tab.toLowerCase()));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? tab.toLowerCase() : null;
}

/** The link for the guest, on this deployment's public address. */
export function receiptUrl(tabId: string, base = process.env.PUBLIC_BASE_URL ?? ""): string | null {
  const token = receiptToken(tabId);
  const root = base.replace(/\/+$/, "");
  return token && /^https?:\/\//.test(root) ? `${root}/r/${token}` : null;
}
