"use client";

import { createContext, useContext } from "react";
import { menuThumb } from "@/lib/menuPhoto";
import type { BoardMenuSection } from "./tillState";

// Every dish line on the till and the Sunmi shows the menu photo (Saad, 22 Dec 2026). Matched by the dish's English name.
const Photos = createContext<ReadonlyMap<string, string>>(new Map());

export const photoMap = (menu: BoardMenuSection[] | undefined): Map<string, string> =>
  new Map((menu ?? []).flatMap((sec) => sec.items.filter((it) => it.imageUrl).map((it) => [it.name, menuThumb(it.imageUrl as string) as string] as const)));

export const DishPhotos = Photos.Provider;

/** The dish's photo as a small square, or an empty square so the lines stay in line. */
export function Thumb({ name }: { name: string }) {
  const src = useContext(Photos).get(name);
  return src ? <img className="tl-othumb" src={src} alt="" loading="lazy" /> : <i className="tl-othumb" aria-hidden="true" />;
}
