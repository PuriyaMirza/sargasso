"use client";

import type { MouseEvent, ReactNode } from "react";

/** Reference numbers (href="#src-n") go to their entry in Sources. Done here,
 *  not by the browser, so the map's shareable #map=… view stays in the address. */
export default function RefLinks({ children }: { children: ReactNode }) {
  const follow = (e: MouseEvent<HTMLDivElement>) => {
    const link = (e.target as Element).closest('a[href^="#src-"]');
    const entry = link && document.getElementById(link.getAttribute("href")!.slice(1));
    if (!entry) return;
    e.preventDefault();
    entry.focus();
  };
  return <div onClick={follow}>{children}</div>;
}
