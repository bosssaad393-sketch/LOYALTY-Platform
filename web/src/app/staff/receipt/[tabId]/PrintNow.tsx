"use client";

import { useEffect } from "react";

/** Opens the print box once the receipt is on screen (?print=1), and a Print button for a second copy. Hidden on paper. */
export default function PrintNow({ auto }: { auto: boolean }) {
  useEffect(() => {
    if (!auto) return;
    // On the till PC (hub/windows) Edge prints with no box, so the window has done its job once the paper is on its way.
    if (window.location.hostname === "localhost") window.addEventListener("afterprint", () => window.close(), { once: true });
    window.print();
  }, [auto]);
  return (
    <div className="rc-noprint">
      <button type="button" onClick={() => window.print()}>Print / طباعة</button>
      <button type="button" onClick={() => window.close()}>Close / إغلاق</button>
    </div>
  );
}
