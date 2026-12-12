// Pick-up and delivery-app orders on the staff screens (0046): how one is named and what it carries.
import { tx } from "@/lib/uiArabic";
import type { T } from "@/lib/uiLang";

export type AwayChannel = "pickup" | "talabat" | "keeta";
/** An order that is not for a table, as GET /api/staff/board sends it. `id` = its hidden table. */
export type AwayRow = { id: string; label: string; channel: AwayChannel; no: number; ref: string | null; name: string | null; phone: string | null; note: string | null };

const NAME: Record<AwayChannel, string> = { pickup: tx("Pick-up {n}"), talabat: tx("Talabat {n}"), keeta: tx("Keeta {n}") };
export const CHANNEL: Record<AwayChannel, string> = { pickup: tx("Pick-up"), talabat: tx("Talabat"), keeta: tx("Keeta") };
export const CHANNELS: AwayChannel[] = ["pickup", "talabat", "keeta"];
export const isApp = (c: AwayChannel) => c === "talabat" || c === "keeta";

/** The pick-up or delivery order behind a label, if it is one. */
export const awayOf = (away: readonly AwayRow[] | undefined, label: string) => away?.find((a) => a.label === label) ?? null;

/** "Table 4", or "Talabat 12" for an order that is not for a table. */
export function placeName(t: T, label: string, away?: readonly AwayRow[]): string {
  const a = awayOf(away, label);
  return a ? t(NAME[a.channel], { n: a.no }) : t("Table {label}", { label });
}

/** A short line under the name: the app's order number, the guest's name. */
export function awayLine(t: T, a: AwayRow): string {
  return [a.ref ? t("Order no. {ref}", { ref: a.ref }) : "", a.name ?? ""].filter(Boolean).join(" · ");
}
