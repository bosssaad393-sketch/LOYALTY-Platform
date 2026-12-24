"use client";

import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { useT } from "@/lib/uiLang";

/** Line icons in the handheld's style (Device.tsx): 24 px, one stroke. */
const ICON = {
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  plus: "M12 5v14M5 12h14",
  scan: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10",
  home: "M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z",
  chart: "M4 20h16M7 16v-4M12 16V6M17 16v-7",
  food: "M7 4v7M4.5 4v4.5a2.5 2.5 0 0 0 5 0V4M7 11v9M17.5 4c-2 1-3 3.5-3 6.5V14h3M17.5 4v16",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M17.5 14.8c2.1.7 3.5 2.6 3.5 5.2",
  calendar: "M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM4 10.5h16M8 3.5v4M16 3.5v4",
  clock: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 8v4.5l3 1.5",
  check: "M5 12.5 10 17.5 19 7",
  tune: "M4 8h8M18 8h2M4 16h2M12 16h8M15 5.5v5M9 13.5v5",
  box: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8",
  cart: "M3 5h2.5l2 10h10L19.5 8H6.3M9 19.5h.01M16 19.5h.01",
  book: "M7 4h11v16H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 17.5a2 2 0 0 1 2-1.5h11M9 8h5",
  more: "M5 12h.01M12 12h.01M19 12h.01",
};
export type BarItem = { label: string; icon: keyof typeof ICON; onPress: () => void; on?: boolean; off?: boolean; badge?: number; main?: boolean };

const Icon = ({ name }: { name: keyof typeof ICON }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICON[name]} /></svg>;

/** The bar under the thumb for the staff, owner and HR screens on a phone; phone.css shows it up to 700 px, in the
    showcase only. `children` is what the More sheet holds; any press inside it closes it. */
export default function PhoneBar({ items, moreOn, children }: { items: BarItem[]; /** The open section is one of those under More. */ moreOn?: boolean; children?: ReactNode }) {
  const t = useT();
  const sheet = useRef<HTMLDialogElement>(null);
  return (
    <>
      <nav className="ph-bar" aria-label={t("Screens")}>
        {items.map((x) => (
          <button key={x.label} type="button" className={`${x.on ? "on" : ""}${x.main ? " main" : ""}`} aria-current={x.on ? "page" : undefined} disabled={x.off} onClick={x.onPress}>
            <Icon name={x.icon} /><span>{x.label}</span>{x.badge ? <b>{x.badge}</b> : null}
          </button>
        ))}
        <button type="button" className={moreOn ? "on" : ""} aria-haspopup="dialog" onClick={() => sheet.current?.showModal()}><Icon name="more" /><span>{t("More")}</span></button>
      </nav>
      <dialog ref={sheet} className="ph-sheet" aria-label={t("More")} onClick={() => sheet.current?.close()}>
        <div className="ph-sheethead"><h2>{t("More")}</h2><button type="button">{t("Close")}</button></div>
        <div className="ph-list">{children}<Link href="/start" prefetch={false}>{t("All screens")}</Link></div>
      </dialog>
    </>
  );
}
