// Pick-up and delivery-app orders taken at the till (0046). Pure rules, no database, so each can be tested on its own.
import { z } from "zod";

/** Where an order that is not for a table came from: the counter, or a delivery app's own device. */
export const AWAY_CHANNELS = ["pickup", "talabat", "keeta"] as const;
export type AwayChannel = (typeof AWAY_CHANNELS)[number];

/** The delivery apps collect the money themselves: such a bill is closed as paid through the app. */
export const APP_CHANNELS = ["talabat", "keeta"] as const;
export const isAppChannel = (c: AwayChannel): c is (typeof APP_CHANNELS)[number] => c === "talabat" || c === "keeta";

/** What staff type before the dishes. The app's own order number is asked for, so the two can be matched later. */
export const AwayDetailsInput = z
  .object({
    channel: z.enum(AWAY_CHANNELS),
    ref: z.string().trim().max(30).optional(),
    name: z.string().trim().max(60).optional(),
    phone: z.string().trim().max(24).optional(),
    note: z.string().trim().max(200).optional(),
  })
  .transform((v) => ({
    channel: v.channel,
    ref: v.ref || null,
    name: v.name || null,
    phone: v.phone ? v.phone.replace(/[\s()-]/g, "") || null : null,
    note: v.note || null,
  }))
  .refine((v) => !v.phone || /^\+?\d{6,15}$/.test(v.phone), { message: "phone", path: ["phone"] })
  .refine((v) => v.channel === "pickup" || Boolean(v.ref), { message: "ref", path: ["ref"] });
export type AwayDetails = z.infer<typeof AwayDetailsInput>;

const NAMES: Record<AwayChannel, string> = { pickup: "Pick-up", talabat: "Talabat", keeta: "Keeta" };

/** The hidden table's label: our running number per channel, unique per venue, at most 20 characters. */
export const awayLabel = (channel: AwayChannel, no: number) => `${NAMES[channel]} ${no}`;

/** The order as the board and the till show it. `id` = its hidden table. */
export type AwayRow = { id: string; label: string; channel: AwayChannel; no: number; ref: string | null; name: string | null; phone: string | null; note: string | null };

/** How a bill may be closed at the till: a delivery app's order only as paid through that app; anything else as before. */
export function closeMethodAllowed(channel: AwayChannel | null, method: string): boolean {
  if (channel && isAppChannel(channel)) return method === channel;
  return method === "cash" || method === "card" || method === "benefit";
}
