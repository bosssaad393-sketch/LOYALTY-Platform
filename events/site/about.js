// Al Roshinah's own things, the same under the menu and under an order. Taken from roshinah.orbyn.co on 24 Dec 2026.
import { h } from "./lib.js";

const row = (href, ar, en, cls) => h("a", { href, class: cls, ...(href.startsWith("tel:") ? {} : { target: "_blank", rel: "noopener" }) }, h("b", {}, ar), h("span", { lang: "en", dir: "ltr" }, en));
export const about = () => h("section", { class: "about", "aria-label": "Al Roshinah" },
  row("https://roshinah.orbyn.co/join/roshinah", "بطاقة ولاء الروشنة", "Free loyalty card", "gift"),
  row("https://roshinah.orbyn.co/menu/roshinah", "منيو مطاعمنا", "Our restaurants' menu"),
  row("https://www.instagram.com/alroshinah_bh", "إنستغرام", "@alroshinah_bh"),
  row("https://g.page/r/CbJN9ppOvBBaEAE/review", "قيّمنا في Google", "Review us on Google"),
  row("tel:+97377909080", "فرع سند", "Sanad, +973 7790 9080"),
  row("tel:+97377909060", "فرع الزلاق سبرينغز", "Zallaq Springs, +973 7790 9060"));
