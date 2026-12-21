"use client";

import type { ReactNode } from "react";

// Scrolls to a part of the page without touching the address. A plain
// #credits-title link would replace the map's shareable #map=… view in the URL.
export default function ScrollLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className="link-button"
      onClick={() => {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        document.getElementById(to)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      }}
    >
      {children}
    </button>
  );
}
