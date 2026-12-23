"use client";

import { createContext, useContext, type SyntheticEvent } from "react";
import { menuThumb } from "@/lib/menuPhoto";
import type { BoardMenuSection } from "./tillState";

// Every dish line on the till and the Sunmi shows the menu photo (Saad, 22 Dec 2026). Matched by the dish's English name.
const Photos = createContext<ReadonlyMap<string, string>>(new Map());

export const photoMap = (menu: BoardMenuSection[] | undefined): Map<string, string> =>
  new Map((menu ?? []).flatMap((sec) => sec.items.filter((it) => it.imageUrl).map((it) => [it.name, menuThumb(it.imageUrl as string) as string] as const)));

let keeping = false;
/** Puts the small photos on the device, one at a time behind the screen, so the menu shows them with no internet too. */
export async function keepPhotos(menu: BoardMenuSection[] | undefined): Promise<void> {
  if (keeping || !menu || !("caches" in window)) return;
  keeping = true;
  try {
    // The same store as public/staff-sw.js. Only the project's own photos: uploaded ones have no small twin.
    const store = await caches.open("photos-v1");
    for (const url of new Set(photoMap(menu).values())) if (url.startsWith("/venues/") && !(await store.match(url))) await store.add(url).catch(() => {});
  } catch { /* no room: photos come from the network */ }
}

/** onError of a full photo (no internet and never seen here): the small one, which keepPhotos put on the device. */
export function smallPhoto(e: SyntheticEvent<HTMLImageElement>) {
  const path = new URL(e.currentTarget.src).pathname, small = menuThumb(path);
  if (small && small !== path) e.currentTarget.src = small;
}

export const DishPhotos = Photos.Provider;

/** The dish's photo as a small square, or an empty square so the lines stay in line. */
export function Thumb({ name }: { name: string }) {
  const src = useContext(Photos).get(name);
  return src ? <img className="tl-othumb" src={src} alt="" loading="lazy" /> : <i className="tl-othumb" aria-hidden="true" />;
}
