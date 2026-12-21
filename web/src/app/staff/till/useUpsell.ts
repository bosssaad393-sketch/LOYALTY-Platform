"use client";

import { useEffect, useState } from "react";
import type { KitchenWait } from "@/lib/till/upsell";

export type Upsell = { on: boolean; pairs: Record<string, string[]>; wait: KitchenWait | null };

const NONE: Upsell = { on: false, pairs: {}, wait: null };

/** Dishes often ordered together and the kitchen wait, refreshed every minute while the screen is open. */
export function useUpsell(active = true): Upsell {
  const [u, setU] = useState<Upsell>(NONE);
  useEffect(() => {
    if (!active) return;
    let stop = false;
    const load = async () => {
      const r = await fetch("/api/staff/board/upsell").catch(() => null);
      if (!r || !r.ok || stop) return;
      const d = (await r.json().catch(() => null)) as Upsell | null;
      if (d && !stop) setU(d);
    };
    void load();
    const id = setInterval(load, 60_000);
    return () => { stop = true; clearInterval(id); };
  }, [active]);
  return u;
}
