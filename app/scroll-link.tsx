"use client";

import type { ReactNode } from "react";

/** Scrolls to a part of the page, gliding unless the visitor asked for less motion. */
export function scrollToPart(el: Element | null) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

// Scrolls to a part of the page without touching the address. A plain
// #credits-title link would replace the map's shareable #map=… view in the URL.
export default function ScrollLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className="link-button"
      onClick={() => scrollToPart(document.getElementById(to))}
    >
      {children}
    </button>
  );
}
