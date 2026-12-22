import { cookies } from "next/headers";
import { STAFF_LANG_COOKIE } from "./staffLangCookie";
import type { UiLang } from "./uiLang";

/**
 * The language of the staff and owner screens (till, board, staff app, owner dashboard). A tablet's own choice wins
 * (the language button); otherwise STAFF_LANGUAGE ("ar" for Al Roshinah: every tablet opens in Arabic, Saad 2026-12-08);
 * otherwise Arabic.
 */
export async function staffLang(): Promise<UiLang> {
  const own = (await cookies()).get(STAFF_LANG_COOKIE)?.value;
  if (own === "ar" || own === "en") return own;
  const set = process.env.STAFF_LANGUAGE?.trim().toLowerCase();
  if (set === "ar" || set === "en") return set;
  // Saad, 22 Dec 2026: the staff and owner dashboards open in Arabic unless a device chose English (the language button).
  return "ar";
}
