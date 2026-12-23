import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

import { freeRoom, MARGIN, placeFlat, placeSheets, type Rect } from "@/lib/lift";

/** Below this the page has its phone layout (globals.css uses the same width). */
export const PHONE = "(max-width: 999px)";
export type Menu = "controls" | "layers";

const CLOSE_MS = { phone: 1100, wide: 1600 }; // past the closing transitions in globals.css (0.77 s and 1.16 s), with slack for a slow machine: ending early would flash an empty frame
const rectOf = (el: Element): Rect => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

/** True below the phone breakpoint; false on the server and until the page is live. */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia(PHONE);
    const read = () => setPhone(query.matches);
    read();
    query.addEventListener("change", read);
    return () => query.removeEventListener("change", read);
  }, []);
  return phone;
}

/**
 * Moves the map out of the open menu's way and keeps it there while the menu
 * or the window changes size. `lifted` stays true until the map is back, so
 * the page can keep it on top and its sheets drawn until then.
 */
export function useLift({ menu, phone, wrapRef, areaRef, liftRef, onClose }: {
  menu: Menu | null;
  phone: boolean;
  wrapRef: RefObject<HTMLElement | null>;
  areaRef: RefObject<HTMLElement | null>;
  liftRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}): boolean {
  const [settling, setSettling] = useState(false);
  const [last, setLast] = useState<Menu | null>(null);
  if (menu !== last) { setLast(menu); setSettling(menu === null); }

  useEffect(() => {
    if (!settling) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setSettling(false), still ? 0 : phone ? CLOSE_MS.phone : CLOSE_MS.wide);
    return () => clearTimeout(timer);
  }, [settling, phone]);

  useLayoutEffect(() => {
    const wrap = wrapRef.current, area = areaRef.current, lift = liftRef.current;
    const box = wrap?.querySelector<HTMLElement>(`[data-menu-box="${menu}"]`);
    if (!menu || !wrap || !area || !lift || !box) return;
    const place = () => {
      // A phone uses the whole screen; a wide one, the map's own frame.
      const stage = phone ? { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight } : rectOf(wrap);
      // Below the map if the menu is as wide as the stage; otherwise beside it.
      const side = box.offsetWidth >= stage.w ? "below" : menu === "controls" && !phone ? "left" : "right";
      // The map runs edge to edge, but moved aside it stays within the page's gutters.
      const page = document.querySelector(".frame");
      if (!phone && page && !wrap.classList.contains("is-full")) {
        const gutter = rectOf(page), right = stage.x + stage.w;
        if (side === "left") stage.w = gutter.x + gutter.w + MARGIN - stage.x;
        if (side === "right") { stage.x = gutter.x - MARGIN; stage.w = right - stage.x; }
      }
      const room = freeRoom(stage, { w: box.offsetWidth, h: box.offsetHeight }, side);
      // Where the map will rest, if it's still moving into or out of full screen (use-full-screen.ts).
      const at = rectOf(area), moved = new DOMMatrix(getComputedStyle(area).transform);
      const p = (menu === "controls" ? placeFlat : placeSheets)(room, { ...at, x: at.x - moved.m41, y: at.y - moved.m42 });
      lift.style.setProperty("--go", `translate3d(${p.x}px, ${p.y}px, 0) rotateX(${p.tilt}deg) rotateZ(${p.turn}deg) scale3d(${p.s}, ${p.s}, ${p.s})`);
      lift.style.setProperty("--cx", `${p.cx}px`);
      lift.style.setProperty("--cy", `${p.cy}px`);
      lift.style.setProperty("--gap", `${p.gap}px`);
      lift.style.setProperty("--edge", `${1 / p.s}px`); // a 1 px edge after scaling
    };
    place();
    // A phone's panel grows at once (its notes, a longer timeline), so the map
    // makes room at once too; sliding there, it would cover the panel's title.
    let height = box.offsetHeight;
    const resized = () => {
      const grew = phone && menu === "controls" && box.offsetHeight > height;
      height = box.offsetHeight;
      const moving = grew ? [lift, ...lift.querySelectorAll<HTMLElement>(":scope > .map")] : [];
      for (const el of moving) el.style.transition = "none";
      place();
      for (const el of moving) { void getComputedStyle(el).transform; void getComputedStyle(el).clipPath; } // applies the new place before the transitions return
      for (const el of moving) el.style.transition = "";
    };
    const watch = new ResizeObserver(resized);
    watch.observe(box);
    watch.observe(area);
    window.addEventListener("resize", place);
    return () => { watch.disconnect(); window.removeEventListener("resize", place); };
  }, [menu, phone, wrapRef, areaRef, liftRef]);

  // The sheets are pictures of the map at one size. Small changes are fine (they
  // stay centered on it, as the map does); a new window width starts over.
  useEffect(() => {
    if (menu !== "layers") return;
    const width = window.innerWidth;
    const onResize = () => { if (window.innerWidth !== width) onClose(); };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // onClose only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu]);

  return menu !== null || settling;
}
