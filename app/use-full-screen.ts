import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

// Full screen, opening and closing as smoothly as the menus do: the map's
// window grows from its place on the page while the map slides under it, and
// what sits on the map rides along. The map keeps its center and zoom when
// its size changes, so nothing is stretched. globals.css ("Full screen") has
// the motion; this measures where it starts and ends.

const RIDERS = ".map-panel, .map-buttons, .play-map, .data-layers-btn, .map-badge, .lift-menu";
const END_MS = 2500; // only if the browser never reports the end of the motion: past the longest one (1.3 s)

type Layout = { wrap: DOMRect; area: DOMRect; riders: Map<HTMLElement, DOMRect> };

const measure = (wrap: HTMLElement, area: HTMLElement): Layout => ({
  wrap: wrap.getBoundingClientRect(),
  area: area.getBoundingClientRect(),
  riders: new Map(Array.from(wrap.querySelectorAll<HTMLElement>(RIDERS), (el) => [el, el.getBoundingClientRect()])),
});

/** Tells the CSS how the page's layout (`small`) sits inside the full-screen one (`big`). */
function aim(wrap: HTMLElement, area: HTMLElement, big: Layout, small: Layout) {
  const set = (el: HTMLElement, sizes: Record<string, number>) => {
    for (const [name, px] of Object.entries(sizes)) el.style.setProperty(name, `${px}px`);
  };
  set(wrap, {
    "--in-t": small.wrap.top - big.wrap.top,
    "--in-r": big.wrap.right - small.wrap.right,
    "--in-b": big.wrap.bottom - small.wrap.bottom,
    "--in-l": small.wrap.left - big.wrap.left,
  });
  // Center on center, as that's the point the map keeps.
  const x = small.area.x + small.area.width / 2 - big.area.x - big.area.width / 2;
  const y = small.area.y + small.area.height / 2 - big.area.y - big.area.height / 2;
  set(area, { "--map-x": x, "--map-y": y, "--in-x": (big.area.width - small.area.width) / 2, "--in-y": (big.area.height - small.area.height) / 2 });
  for (const [el, to] of small.riders) {
    const from = big.riders.get(el);
    if (!from) continue;
    const carried = area.contains(el); // it already moves with the map
    set(el, { "--to-x": to.x - from.x - (carried ? x : 0), "--to-y": to.y - from.y - (carried ? y : 0) });
  }
}

/** The end of a motion. Ended early, the browser would let the glides run on, so they are finished too. */
function settle(wrap: HTMLElement) {
  delete wrap.dataset.moving;
  wrap.removeAttribute("data-small");
  for (const el of wrap.querySelectorAll(`.map-area, ${RIDERS}`)) {
    for (const glide of el.getAnimations()) {
      if (glide instanceof CSSTransition && glide.transitionProperty === "transform") glide.finish();
    }
  }
}

export function useFullScreen(wrapRef: RefObject<HTMLElement | null>, areaRef: RefObject<HTMLElement | null>) {
  const [full, setFull] = useState(false);
  // Holds the map's place on the page meanwhile, so nothing behind it moves.
  const [space, setSpace] = useState({ height: 0, marginTop: 0 });
  const start = useRef<Layout | null>(null); // the page's layout, from the click until the first full-screen paint
  const stop = useRef<(() => void) | null>(null); // set while moving: forgets the current motion's end
  const ending = useRef<(() => void) | null>(null); // set while moving: ends it at once

  /** Starts the motion, and calls `done` when it's over. */
  const run = useCallback((wrap: HTMLElement, way: "open" | "close", done: () => void) => {
    stop.current?.();
    wrap.dataset.moving = way;
    wrap.toggleAttribute("data-small", way === "close");
    const end = () => { stop.current?.(); done(); };
    ending.current = end;
    const onEnd = (e: TransitionEvent) => { if (e.target === wrap && e.propertyName === "clip-path") end(); };
    wrap.addEventListener("transitionend", onEnd);
    const timer = setTimeout(end, END_MS);
    stop.current = () => { wrap.removeEventListener("transitionend", onEnd); clearTimeout(timer); stop.current = null; ending.current = null; };
  }, []);


  // Before full screen is first painted: put everything back where it was on the page, then let go.
  useLayoutEffect(() => {
    const wrap = wrapRef.current, area = areaRef.current, from = start.current;
    start.current = null;
    if (!full || !wrap || !area || !from) return;
    aim(wrap, area, measure(wrap, area), from);
    wrap.dataset.moving = "";
    wrap.toggleAttribute("data-small", true);
    wrap.getBoundingClientRect(); // the browser takes this in as the starting point
    run(wrap, "open", () => settle(wrap));
  }, [full, wrapRef, areaRef, run]);

  useLayoutEffect(() => () => stop.current?.(), []);

  const enter = useCallback(() => {
    const wrap = wrapRef.current, area = areaRef.current;
    if (!wrap || !area) return;
    if (wrap.dataset.moving === "close") { run(wrap, "open", () => settle(wrap)); return; } // on its way out: turn back
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) start.current = measure(wrap, area);
    setSpace({ height: wrap.offsetHeight, marginTop: parseFloat(getComputedStyle(wrap).marginTop) });
    setFull(true);
  }, [wrapRef, areaRef, run]);

  const leave = useCallback(() => {
    const wrap = wrapRef.current, area = areaRef.current;
    if (!wrap || !area || wrap.dataset.moving === "close") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setFull(false); return; }
    if (!wrap.dataset.moving) {
      // Where the map belongs on the page now (the window may have changed):
      // lay it out there for a moment, which is never painted.
      const big = measure(wrap, area);
      const holder = wrap.previousElementSibling as HTMLElement;
      holder.hidden = true;
      wrap.classList.remove("is-full");
      const small = measure(wrap, area);
      holder.style.height = `${wrap.offsetHeight}px`; // the map's place, if the window changed meanwhile
      holder.style.marginTop = getComputedStyle(wrap).marginTop;
      wrap.classList.add("is-full");
      holder.hidden = false;
      aim(wrap, area, big, small);
      wrap.dataset.moving = "";
      wrap.getBoundingClientRect();
    }
    // The page's layout and the end of the motion land in one paint.
    run(wrap, "close", () => { flushSync(() => setFull(false)); settle(wrap); });
  }, [wrapRef, areaRef, run]);

  /** The button's action: also right in the middle of the motion. */
  const toggle = () => { if (full && wrapRef.current?.dataset.moving !== "close") leave(); else enter(); };

  /** Ends a motion under way at once, so a menu can measure a map at rest. */
  const finish = () => ending.current?.();

  return { full, space, leave, toggle, finish };
}
