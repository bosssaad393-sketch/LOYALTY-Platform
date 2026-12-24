"use client";

import { useEffect } from "react";

/** The showcase: no right-click, dragging, copying or saving shortcuts. It slows copying down; nothing on a web page can stop a screenshot. */
export default function ShowGuard() {
  useEffect(() => {
    const stop = (e: Event) => { if (!(e.target instanceof Element && e.target.closest("input, textarea"))) e.preventDefault(); };
    const keys = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      if (k === "f12" || (mod && (k === "s" || k === "u")) || (mod && (e.shiftKey || e.altKey) && ["i", "j", "c", "u"].includes(k))) e.preventDefault();
    };
    const events = ["contextmenu", "dragstart", "copy", "cut"];
    for (const n of events) document.addEventListener(n, stop);
    document.addEventListener("keydown", keys);
    return () => { for (const n of events) document.removeEventListener(n, stop); document.removeEventListener("keydown", keys); };
  }, []);
  return null;
}
