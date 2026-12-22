// Which ways to pay the till's payment screen offers (0064). The owner switches each on or off (venues.pay_methods).
// No database here, so the till, the owner's screen and the tests share it.

/** The methods a cashier can pick, in the order the payment screen shows them. Talabat and Keeta are not here: an app order closes as paid through its app. */
export const SCREEN_METHODS = ["cash", "card", "benefit", "voucher", "gift", "debt", "cheque", "wallet"] as const;
export type ScreenMethod = (typeof SCREEN_METHODS)[number];
export type PayMethodSwitches = Record<ScreenMethod, boolean>;

/** Methods that take a tip on top (a voucher, gift card or debt does not). */
export const TIP_METHODS: readonly ScreenMethod[] = ["cash", "card", "benefit", "cheque", "wallet"];
/** How a debt can be paid back at the till. */
export const SETTLE_METHODS = ["cash", "card", "benefit", "cheque"] as const;

/**
 * The venue's switches. Nothing stored = cash and card on, and Benefit, which every till already had before 0064 (so
 * no venue loses a button it uses); the rest off until the owner switches them on. A stored object keeps what the
 * owner set; a key it does not have is off. Cash can never be switched off.
 */
export function payMethodSwitches(stored: unknown): PayMethodSwitches {
  const raw = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>) : null;
  const on = (m: ScreenMethod) => (raw ? raw[m] === true : m === "card" || m === "benefit");
  const out = Object.fromEntries(SCREEN_METHODS.map((m) => [m, on(m)])) as PayMethodSwitches;
  out.cash = true;
  return out;
}

/** A voucher or gift code as typed: letters and digits only, upper case. */
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
