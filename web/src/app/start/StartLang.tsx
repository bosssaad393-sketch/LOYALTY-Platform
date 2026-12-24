"use client";

import { LOCALE_COOKIE } from "@/i18n/locale";
import { STAFF_LANG_COOKIE } from "@/lib/staffLangCookie";
import type { UiLang } from "@/lib/uiLang";

/** One switch for every screen behind the start page: staff, owner and guest. */
export default function StartLang({ lang }: { lang: UiLang }) {
  const other = lang === "ar" ? "en" : "ar";
  return (
    <button type="button" className="sw-lang" lang={other} onClick={() => {
      for (const c of [STAFF_LANG_COOKIE, LOCALE_COOKIE]) document.cookie = `${c}=${other}; path=/; max-age=86400; samesite=lax`;
      window.location.reload();
    }}>{other === "ar" ? "العربية" : "English"}</button>
  );
}
