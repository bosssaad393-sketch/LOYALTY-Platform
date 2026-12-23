import "server-only";
import { db } from "../supabase";
import type { Staff } from "../staffAuth";
import { missing } from "./store";
import { storePhoto, type parsePhoto } from "../table/photo";

// The venue's own BenefitPay merchant QR (0057): shown on the till for the guest to scan, and printed on the bill.
// No BenefitPay API is used; the cashier checks the payment in the merchant app and closes the bill as BenefitPay.

/** The QR's address, or null (none uploaded, or a database without 0057). */
export async function benefitQrOf(venueId: string): Promise<string | null> {
  const r = await db().from("venues").select("benefit_qr_url").eq("id", venueId).maybeSingle();
  if (r.error) return null;
  return ((r.data as { benefit_qr_url?: string | null } | null)?.benefit_qr_url ?? null) || null;
}

/** Owner only. Saves a new QR picture, or removes it (null). "not_ready" on a database without 0057. */
export async function setBenefitQr(staff: Staff, photo: NonNullable<ReturnType<typeof parsePhoto>> | null): Promise<"ok" | "not_ready"> {
  const url = photo ? await storePhoto(staff.venueId, "benefit-qr", photo) : null;
  const r = await db().from("venues").update({ benefit_qr_url: url }).eq("id", staff.venueId).select("id");
  if (r.error) {
    if (missing(r.error)) return "not_ready";
    throw new Error(r.error.message);
  }
  await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: url ? "benefit_qr_set" : "benefit_qr_removed", detail: {} });
  return "ok";
}
