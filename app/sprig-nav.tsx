"use client";

// The sargassum sprig at the bottom right (owner, 2026-12-25). It turns gold
// when pointed at; pressing it opens a short menu of the page's sections. It
// stays away while the map is behind it, where the Data Layers button sits.
import { useEffect, useRef, useState } from "react";

import { scrollToPart } from "./scroll-link";

// In page order. A section the page left out (its data is missing) is left out of the menu too.
const PARTS = [
  { id: "map-view", name: "Map" },
  { id: "archive-title", name: "Monthly index" },
  { id: "lately-title", name: "Lately" },
  { id: "regional-title", name: "Regional statistics" },
  { id: "ground-title", name: "Ground truth" },
  { id: "learn-title", name: "Learn" },
  { id: "credits-title", name: "Credits" },
];

/** Where a part starts on the page: its section, or the thing itself (the map isn't in one). */
const blockOf = (el: HTMLElement) => el.closest<HTMLElement>("section, footer") ?? el;

/** Moves the keyboard's place on the page there, so Tab and screen readers carry on from it. */
function focusOn(el: HTMLElement) {
  el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

export default function SprigNav() {
  const navRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(false);
  const [parts, setParts] = useState<typeof PARTS>([]);
  const [here, setHere] = useState<string | null>(null);

  // Shown unless the map reaches the bottom 15% of the screen, where the button is.
  useEffect(() => {
    const map = document.getElementById("map-view");
    if (!map) return;
    const watcher = new IntersectionObserver(([entry]) => {
      setShown(!entry.isIntersecting);
      if (!entry.isIntersecting) return;
      if (navRef.current?.contains(document.activeElement)) focusOn(map); // the button is about to hide, and would lose it
      setOpen(false);
    }, { rootMargin: "-85% 0px 0px 0px" });
    watcher.observe(map);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    // The part being read: the last one that starts in the upper part of the screen (at the page's end, the last one).
    const mark = () => {
      const found = PARTS.filter((p) => document.getElementById(p.id));
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      const passed = found.filter((p) => blockOf(document.getElementById(p.id)!).getBoundingClientRect().top <= window.innerHeight * 0.4);
      setHere((atEnd ? found : passed).at(-1)?.id ?? null);
    };
    const onPress = (e: PointerEvent) => { if (!navRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus({ preventScroll: true });
    };
    mark();
    window.addEventListener("scroll", mark, { passive: true });
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", mark);
      document.removeEventListener("pointerdown", onPress);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = () => {
    if (!open) setParts(PARTS.filter((p) => document.getElementById(p.id)));
    setOpen(!open);
  };

  const go = (id: string) => {
    const el = document.getElementById(id);
    setOpen(false);
    if (!el) return;
    scrollToPart(blockOf(el));
    focusOn(el);
  };

  return (
    <nav
      ref={navRef}
      className={`sprig-nav${shown ? " shown" : ""}${open ? " open" : ""}`}
      aria-label="Page sections"
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="sprig-btn"
        aria-label="Page sections"
        aria-expanded={open}
        aria-controls="sprig-menu"
        onClick={toggle}
      >
        <Sprig />
      </button>
      <ul id="sprig-menu" className="sprig-menu">
        {parts.map((p) => (
          <li key={p.id}>
            <button type="button" aria-current={here === p.id ? "location" : undefined} onClick={() => go(p.id)}>{p.name}</button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* ---------- The drawing ---------- */

const SIZE = 36; // the sprig is drawn, and shown, at 36 x 36 px
// The gas bladders: x, y, radius.
const BLADDERS = [[8.4, 24.4, 2.2], [11.2, 16.6, 2.5], [25.6, 18.2, 2.3], [22.8, 28.8, 2.6], [15.2, 8.8, 1.9]];
// The blades: where each leaves the stem, and its turn in degrees.
const BLADES = [[12.1, 30.2, 172], [13.1, 28, 38], [16, 23.6, -150], [17.6, 20.6, 26], [18.9, 17, -140], [20.4, 12.8, -6], [22.6, 9.3, -60]];

function Sprig() {
  return (
    <svg className="sprig" width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
      <g fill="none" stroke="currentColor" strokeWidth="1.1">
        <path d="M10.4 34.6C11.4 28.8 15.4 25 17.5 20.8C19.3 17 19.8 13 22.8 9" />
        <path d="M14.2 26.2L8.4 24.4M16.7 22.2L11.2 16.6M18.8 17.6L25.6 18.2M15 25.2L22.8 28.8M20.1 13.4L15.2 8.8" strokeWidth="0.8" />
      </g>
      <g fill="currentColor">
        {BLADES.map(([x, y, turn]) => <path key={turn} d="M0 0C2.6-1.7 6.6-1.8 10-.2C6.8 1 2.8 1 0 0Z" transform={`translate(${x} ${y}) rotate(${turn})`} />)}
        {BLADDERS.map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} />)}
      </g>
    </svg>
  );
}
