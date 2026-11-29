// Country codes for the join form's mobile number (Saad, 2026-11-29: guests must give their country code, +973, +966...).
// The guest picks a country and types the number as they know it; fullMobile() joins the two into one international
// number ("+97333001234"), so a number is stored the same way however it was typed.

/** `len` = how many digits the number has after the country code, where that is fixed. */
export type Dial = { iso: string; code: string; en: string; ar: string; len?: [number, number]; hint?: string };

/** The Gulf first (Bahrain is the default), then the countries most guests' numbers come from. */
export const DIAL_CODES: Dial[] = [
  { iso: "BH", code: "+973", en: "Bahrain", ar: "البحرين", len: [8, 8], hint: "XXXX XXXX" },
  { iso: "SA", code: "+966", en: "Saudi Arabia", ar: "السعودية", len: [9, 9], hint: "5X XXX XXXX" },
  { iso: "AE", code: "+971", en: "United Arab Emirates", ar: "الإمارات", len: [8, 9], hint: "5X XXX XXXX" },
  { iso: "KW", code: "+965", en: "Kuwait", ar: "الكويت", len: [8, 8], hint: "XXXX XXXX" },
  { iso: "QA", code: "+974", en: "Qatar", ar: "قطر", len: [8, 8], hint: "XXXX XXXX" },
  { iso: "OM", code: "+968", en: "Oman", ar: "عُمان", len: [8, 8], hint: "XXXX XXXX" },
  { iso: "EG", code: "+20", en: "Egypt", ar: "مصر", len: [10, 10] },
  { iso: "JO", code: "+962", en: "Jordan", ar: "الأردن", len: [9, 9] },
  { iso: "LB", code: "+961", en: "Lebanon", ar: "لبنان" },
  { iso: "IQ", code: "+964", en: "Iraq", ar: "العراق" },
  { iso: "SY", code: "+963", en: "Syria", ar: "سوريا" },
  { iso: "YE", code: "+967", en: "Yemen", ar: "اليمن" },
  { iso: "SD", code: "+249", en: "Sudan", ar: "السودان" },
  { iso: "MA", code: "+212", en: "Morocco", ar: "المغرب" },
  { iso: "TR", code: "+90", en: "Turkey", ar: "تركيا", len: [10, 10] },
  { iso: "IN", code: "+91", en: "India", ar: "الهند", len: [10, 10] },
  { iso: "PK", code: "+92", en: "Pakistan", ar: "باكستان", len: [10, 10] },
  { iso: "BD", code: "+880", en: "Bangladesh", ar: "بنغلاديش", len: [10, 10] },
  { iso: "LK", code: "+94", en: "Sri Lanka", ar: "سريلانكا", len: [9, 9] },
  { iso: "NP", code: "+977", en: "Nepal", ar: "نيبال", len: [10, 10] },
  { iso: "PH", code: "+63", en: "Philippines", ar: "الفلبين", len: [10, 10] },
  { iso: "ID", code: "+62", en: "Indonesia", ar: "إندونيسيا" },
  { iso: "GB", code: "+44", en: "United Kingdom", ar: "المملكة المتحدة", len: [9, 10] },
  { iso: "FR", code: "+33", en: "France", ar: "فرنسا", len: [9, 9] },
  { iso: "DE", code: "+49", en: "Germany", ar: "ألمانيا" },
  { iso: "US", code: "+1", en: "United States", ar: "الولايات المتحدة", len: [10, 10] },
  { iso: "CA", code: "+1", en: "Canada", ar: "كندا", len: [10, 10] },
];

export const DEFAULT_DIAL = DIAL_CODES[0];

/** Arabic keyboards type ٠-٩ (and Persian ۰-۹): read them as 0-9. */
const latinDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/**
 * One international number from the chosen country code and what the guest typed, or null when it cannot be a mobile number.
 * - "33001234" with +973 -> "+97333001234"
 * - "0501234567" with +966 -> "+966501234567" (the leading 0 used inside the country is dropped)
 * - a number typed with its own "+" or "00" is kept as typed, whatever country is chosen
 * - "97333001234" with +973 -> "+97333001234" (the code typed twice is not doubled)
 * No code and no "+" in the number = null: the country code is required.
 */
export function fullMobile(code: string, typed: string): string | null {
  const s = latinDigits(typed).trim();
  if (!/^(\+|00)?[0-9 ().-]+$/.test(s)) return null;
  if (s.startsWith("+") || s.startsWith("00")) {
    const d = s.replace(/\D/g, "").replace(/^0+/, "");
    return d.length >= 8 && d.length <= 15 ? `+${d}` : null;
  }
  const cc = code.replace(/\D/g, "");
  if (!/^[1-9]\d{0,3}$/.test(cc)) return null;
  const [min, max] = DIAL_CODES.find((c) => c.code === `+${cc}`)?.len ?? [6, 12];
  const fits = (n: string) => n.length >= min && n.length <= max;
  let d = s.replace(/\D/g, "").replace(/^0+/, "");
  if (!fits(d) && d.startsWith(cc) && fits(d.slice(cc.length).replace(/^0+/, ""))) d = d.slice(cc.length).replace(/^0+/, "");
  return fits(d) ? `+${cc}${d}` : null;
}
