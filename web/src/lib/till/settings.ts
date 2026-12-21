import "server-only";
import { z } from "zod";
import { db } from "../supabase";
import type { Staff } from "../staffAuth";
import { FEATURE_KEYS, type FeatureFlags } from "./features";
import { DEFAULT_VAT_BP, missing, venueTax } from "./store";

// The owner's till settings (0048): VAT, what the receipt says, and which till modules are on.

export const TillSettingsInput = z.object({
  vatRateBp: z.number().int().min(0).max(5000).nullable(),
  pricesIncludeVat: z.boolean(),
  vatNumber: z.string().trim().max(30).transform((v) => v || null),
  header: z.string().trim().max(300).transform((v) => v || null),
  footer: z.string().trim().max(300).transform((v) => v || null),
  features: z.object(Object.fromEntries(FEATURE_KEYS.map((k) => [k, z.boolean()])) as Record<keyof FeatureFlags, z.ZodBoolean>),
});
export type TillSettings = z.infer<typeof TillSettingsInput>;

export async function readTillSettings(venueId: string): Promise<TillSettings & { ready: boolean }> {
  const probe = await db().from("venues").select("till_features").eq("id", venueId).maybeSingle();
  const t = await venueTax(venueId);
  // venueTax drops the rate when VAT is switched off; the setting itself is read back as stored.
  const stored = probe.error ? null : ((await db().from("venues").select("vat_rate_bp").eq("id", venueId).maybeSingle()).data as { vat_rate_bp: number | null } | null);
  return { ready: !missing(probe.error), vatRateBp: stored?.vat_rate_bp ?? (t.features.vat ? DEFAULT_VAT_BP : null), pricesIncludeVat: t.inclusive, vatNumber: t.vatNumber, header: t.header, footer: t.footer, features: t.features };
}

/** Owner only. "not_ready" on a database without 0048. Written to the log. */
export async function saveTillSettings(staff: Staff, s: TillSettings): Promise<"ok" | "not_ready"> {
  const { error } = await db().from("venues").update({
    vat_rate_bp: s.vatRateBp, prices_include_vat: s.pricesIncludeVat, vat_number: s.vatNumber, receipt_header: s.header, receipt_footer: s.footer, till_features: s.features,
  }).eq("id", staff.venueId);
  if (error) {
    if (missing(error)) return "not_ready";
    throw error;
  }
  await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: "till_settings_changed", detail: { vat_rate_bp: s.vatRateBp, prices_include_vat: s.pricesIncludeVat, features: s.features } });
  return "ok";
}
