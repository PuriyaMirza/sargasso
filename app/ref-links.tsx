"use client";

import type { MouseEvent, ReactNode } from "react";

/** Reference numbers (href="#src-n") open the folded Sources list and go to the
 *  entry. Done here, not by the browser, so older browsers open the fold too
 *  and the map's shareable #map=… view stays in the address. */
export default function RefLinks({ children }: { children: ReactNode }) {
  const follow = (e: MouseEvent<HTMLDivElement>) => {
    const link = (e.target as Element).closest('a[href^="#src-"]');
    const entry = link && document.getElementById(link.getAttribute("href")!.slice(1));
    if (!entry) return;
    e.preventDefault();
    entry.closest("details")?.setAttribute("open", "");
    entry.focus();
  };
  return <div onClick={follow}>{children}</div>;
}
