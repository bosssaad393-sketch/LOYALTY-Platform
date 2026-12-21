"use client";

import { useState } from "react";
import { useT } from "@/lib/uiLang";

// "Know the guest" and "your number is your card" on the till (2026-12-15): who is on this bill, how often they came,
// what they usually have, and a box to add a member by mobile number (a guest who did not scan, or has a new phone).

export type TabGuest = { name: string; visits: number; favourite: string | null; tags: string[] };

export default function TabGuests({ tabId, guests, act }: { tabId: string; guests: TabGuest[]; act: (path: string, body: unknown) => Promise<boolean> }) {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const [mobile, setMobile] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="tl-guests">
      {guests.length === 0 ? <p className="tl-sub">{t("No guest card on this tab.")}</p> : (
        <ul className="tl-guestlist">
          {guests.map((g, i) => (
            <li key={`${g.name}-${i}`}>
              <b>{g.name}</b>
              <span>{g.visits > 0 ? t("Visit {n}", { n: g.visits + 1 }) : t("First visit")}</span>
              {g.favourite && <span>{t("Usually: {dish}", { dish: g.favourite })}</span>}
              {g.tags.map((tag) => <span key={tag} className="tl-tag">{tag}</span>)}
            </li>
          ))}
        </ul>
      )}
      {guests.length > 1 && <p className="tl-sub">{t("Each guest on the bill gets their visit or share of the points, whoever pays.")}</p>}
      {!adding ? (
        <button type="button" className="tl-quiet" onClick={() => setAdding(true)}>{t("Add a member by mobile")}</button>
      ) : (
        <form className="tl-why" onSubmit={async (e) => {
          e.preventDefault();
          if (!mobile.trim()) return;
          setBusy(true);
          const ok = await act("guest", { tabId, mobile: mobile.trim() });
          setBusy(false);
          if (ok) { setMobile(""); setAdding(false); }
        }}>
          <label className="tl-whyfield">{t("Mobile number")}
            <input value={mobile} onChange={(e) => setMobile(e.target.value)} inputMode="tel" dir="ltr" maxLength={30} autoFocus />
          </label>
          <div className="tl-whyacts">
            <button type="submit" className="tl-btn tl-do" disabled={busy}>{t("Add to bill")}</button>
            <button type="button" className="tl-btn" onClick={() => setAdding(false)}>{t("Cancel")}</button>
          </div>
        </form>
      )}
    </div>
  );
}
