// Client-safe: the till builds the wa.me link from what the cashier typed.

/** A Bahrain mobile as wa.me wants it: 8 local digits get 973 in front; anything else must already be 8 to 15 digits. */
export function waNumber(raw: string): string | null {
  const d = raw.replace(/[\s()+-]/g, "").replace(/^00/, "");
  if (!/^\d+$/.test(d)) return null;
  if (/^[36]\d{7}$/.test(d)) return `973${d}`;
  return /^\d{8,15}$/.test(d) ? d : null;
}
