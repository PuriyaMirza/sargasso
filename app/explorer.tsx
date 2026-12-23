"use client";

// The map with everything on it (zoom and full screen, the controls panel,
// Data Layers), its key and the Monthly Regional Index. One map is shared by all
// views; switching views or moving the timeline only swaps its image.
// MapLibre is large, so the map code loads after the page has appeared.

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  coverFrame,
  dailyFrame,
  densityFrame,
  formatDataDate,
  formatDateRange,
  formatMonth,
  latestFrame,
  monthlyFrame,
  RISK_COLORS,
  type Coastal,
  type Density,
  type FrameRef,
  type Latest,
  type Monthly,
} from "@/lib/frame";
import { COAST_KM } from "@/lib/coast";
import { AUTO_DETAIL_DELAY_MS, DETAIL_CACHE_SIZE, detailKey, snapBox, unpackFrame, type Box, type DetailFrame } from "@/lib/detail";
import { assembleFine, tilesFor } from "@/lib/density";
import { beachingLevels, beachingUrl, coverUrl, type History, type Moment } from "@/lib/layers";
import { FADE_MS, frameWindow, labelStops, spanMonths, yearStops, type Span } from "@/lib/timeline";
import Archive from "./archive";
import DataLayers from "./data-layers";
import { CollapseIcon, ExpandIcon, LayersIcon, LayersPinIcon, PauseOutlineIcon, PlayOutlineIcon, ZoomInIcon, ZoomOutIcon } from "./icons";
import LiftMenu from "./lift-menu";
import { loadCodes } from "./load-codes";
import MapPanel, { BeachingKey, CoverageKey, type View } from "./map-panel";
import MapSheets from "./map-sheets";
import type { MapStatus, SheetName, Sheets, TakeSheets } from "./sargassum-map";
import { useFullScreen } from "./use-full-screen";
import { useLift, usePhone, type Menu } from "./use-lift";

const SargassumMap = dynamic(() => import("./sargassum-map"), { ssr: false });

const PLAY_MS = 1800; // time per frame when playing (halved speed on the owner's ask, 2026-12-17)
// Over more than a year (owner, 2026-12-22). Longer than the map's crossfade (FADE_MS).
const PLAY_LONG_MS = 1000;

/** Ask the site's detail route for every grid cell in one snapped box. */
async function fetchDetail(date: string, box: Box, signal: AbortSignal): Promise<DetailFrame> {
  const q = new URLSearchParams({ date, ...Object.fromEntries(Object.entries(box).map(([k, v]) => [k, String(v)])) });
  let response: Response;
  try {
    response = await fetch(`/api/detail?${q}`, { signal });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new Error("Couldn’t reach the site. Check your connection and try again.");
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : `The server answered ${response.status}.`);
  return unpackFrame(body);
}

/** USF density at 1 km for one box, from the pipeline's tiles (lib/density.ts). */
async function fetchDensityDetail(density: Density, key: string, box: Box, signal: AbortSignal): Promise<DetailFrame> {
  const fine = density.fine!;
  const side = fine.tile_deg * fine.pixels_per_degree;
  const tiles = new Map<string, Uint8Array>();
  // At most 9 small files; one at a time is quick enough and stays polite.
  for (const t of tilesFor(box, fine)) {
    try {
      tiles.set(t.name, await loadCodes(`/data/${fine.dir}/${t.name}.png`, side, side, signal));
    } catch (err) {
      if (signal.aborted) throw err;
      throw new Error("Couldn’t load USF’s 1 km pixels for this area. Check your connection and try again.", { cause: err });
    }
  }
  return assembleFine(key, box, fine, tiles);
}

const SHEET_NAMES: Record<SheetName, string> = { land: "land", signal: "relative signal", cover: "percent cover", risk: "beaching risk" };

export default function Explorer({ latest, monthly, coastal, density, layerHistory }: {
  latest: Latest;
  monthly: Monthly | null;
  coastal: Coastal | null;
  density: Density | null;
  layerHistory: History | null; // percent cover and beaching risk for 30 days and Monthly
}) {
  // The page opens on the monthly view when there are months to show
  // (owner, 2026-12-17); without monthly.json it opens on Now.
  const [view, setView] = useState<View>(() => (monthly?.months.some((m) => !m.missing) ? "history" : "now"));
  // The data layers a visitor can switch (DECISIONS.md, 2026-12-18).
  // Every layer is an on/off switch that works on every view (owner,
  // 2026-12-18): Now uses the newest files, 30 days and Monthly the history
  // (pipeline history.py).
  const [coverOn, setCoverOn] = useState(false);
  const showDensity = view === "now" && coverOn && density !== null;
  const [status, setStatus] = useState<MapStatus>("loading");
  // NOAA beaching risk (Medium and High only), off by default.
  const [coastalOn, setCoastalOn] = useState(false);
  // The open menu. The map moves out of its way (use-lift.ts), and for Data
  // Layers it's pulled apart into `sheets`, one picture per layer.
  const [menu, setMenu] = useState<Menu | null>(null);
  const [sheets, setSheets] = useState<Sheets | null>(null);
  const [pointed, setPointed] = useState<SheetName | null>(null);
  const [failedSheets, setFailedSheets] = useState<SheetName[]>([]); // sheets whose files couldn't be loaded
  const takeSheets = useRef<TakeSheets | null>(null);
  const phone = usePhone();
  // Full screen: the map and its controls fill the window, at every width.
  const wrapRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const { full, space, leave: leaveFull, toggle: toggleFull, finish: finishFull } = useFullScreen(wrapRef, areaRef);

  const days = latest.daily_frames;
  const months = useMemo(() => (monthly ? monthly.months.filter((m) => !m.missing).map((m) => m.month) : []), [monthly]);
  const [dayIndex, setDayIndex] = useState(days.length - 1);
  const [monthIndex, setMonthIndex] = useState(Math.max(0, months.length - 1));
  const [span, setSpan] = useState<Span>(1); // years on the Monthly timeline (owner, 2026-12-22)
  const [spanAt, setSpanAt] = useState(monthIndex); // the month its stretch was opened on, so dragging and playing don't move it

  const monthlyShown = view === "history" && monthly !== null && months.length > 0;
  const moment: Moment = view === "days" && days.length > 0
    ? { kind: "day", date: days[dayIndex] }
    : monthlyShown ? { kind: "month", month: months[monthIndex] } : { kind: "now" };
  // Percent cover for this day or month, if USF has it (null on Now: density.png).
  const savedCover = density && layerHistory ? coverUrl(moment, layerHistory) : null;
  const pastCover = coverOn ? savedCover : null;
  const firstCoverMonth = layerHistory?.cover_months[0]?.month ?? null;

  let frame: FrameRef;
  let frameDate: string | null = null; // YYYY-MM-DD for daily frames (full detail is possible)
  let shownDate: string;
  let shownKind: string;
  if (view === "days" && days.length > 0) {
    shownDate = formatDataDate(days[dayIndex]);
    if (pastCover && density && layerHistory) {
      frame = coverFrame(density, pastCover, layerHistory.cover.encoding);
      shownKind = "USF percent cover (7-day estimate ending this day)";
    } else {
      frame = dailyFrame(latest, days[dayIndex]);
      frameDate = days[dayIndex];
      shownKind = coverOn ? "7-day composite (USF has no percent cover for this day)" : "7-day composite";
    }
  } else if (monthlyShown && monthly) {
    shownDate = formatMonth(months[monthIndex]);
    if (pastCover && density && layerHistory) {
      frame = coverFrame(density, pastCover, layerHistory.cover.encoding);
      shownKind = "USF percent cover, monthly mean of 7-day estimates";
    } else {
      frame = monthlyFrame(monthly, months[monthIndex]);
      const usual = monthly.baseline
        ? "Monthly mean, compared with each spot’s usual level"
        : "Monthly mean of 7-day composites";
      const before = firstCoverMonth !== null && months[monthIndex] < firstCoverMonth;
      shownKind = !coverOn
        ? usual
        : before && firstCoverMonth
          ? `${usual} (USF percent cover starts ${formatMonth(firstCoverMonth)})`
          : `${usual} (no USF percent cover for this month)`;
    }
  } else if (showDensity) {
    frame = densityFrame(density);
    shownDate = formatDateRange(density.start, density.end);
    shownKind = density.same_dates
      ? "USF weekly density (7-day estimate of percent cover)"
      : "USF weekly density (7-day estimate of percent cover; weeks differ by region)";
  } else {
    frame = latestFrame(latest);
    frameDate = latest.data_date;
    shownDate = formatDataDate(latest.data_date);
    shownKind = "7-day composite (latest)";
  }
  // Keep the same object while nothing changed, so the map doesn't reload.
  const frameKey = frame.url;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableFrame = useMemo(() => frame, [frameKey]);

  // Full detail for a small area of a daily frame (lib/detail.ts). It loads by
  // itself once the view is about 3 degrees across or less, and belongs to one
  // date, so it's only drawn while that frame is on screen.
  const [mapView, setMapView] = useState<Box | null>(null);
  const [playing, setPlaying] = useState(false);
  const [settled, setSettled] = useState<{ url: string; ok: boolean } | null>(null); // the last frame the map finished with, and whether it's shown
  const steppedAt = useRef(0); // when Play last moved on (performance.now())
  // Recent replies by detailKey (oldest first), so panning back is instant.
  const [detailCache, setDetailCache] = useState<Map<string, DetailFrame>>(() => new Map());
  // The newest reply: it stays on screen while the next area loads.
  const [lastDetail, setLastDetail] = useState<DetailFrame | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  // Areas that failed, with the message; they're not asked again until Try again.
  const [failed, setFailed] = useState<Map<string, string>>(() => new Map());
  // What full detail belongs to: a daily frame's date, or USF's week.
  const detailSource = showDensity ? (density.fine ? `usf-${density.end}` : null) : frameDate;
  const detailBox = detailSource && mapView ? snapBox(mapView) : null;
  const wantedKey = detailSource && detailBox && !playing ? detailKey(detailSource, detailBox) : null;
  const cachedDetail = wantedKey ? detailCache.get(wantedKey) : undefined;
  const detail = cachedDetail ?? (lastDetail && lastDetail.date === detailSource && detailBox ? lastDetail : null);
  const detailLoading = loadingKey !== null && loadingKey === wantedKey;
  const detailError = wantedKey ? failed.get(wantedKey) ?? null : null;

  // Load detail for the current view once the map and date settle. Nothing is
  // asked while the timelapse plays, for an area already cached, or again
  // for an area that just failed (Try again clears the failure).
  useEffect(() => {
    if (!wantedKey || !detailSource || !detailBox || cachedDetail || detailError !== null) return;
    const date = detailSource;
    const usf = showDensity ? density : null;
    const box = detailBox;
    const key = wantedKey;
    // One request at a time: leaving this view aborts it (and, through the
    // route, NOAA's request too).
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoadingKey(key);
      try {
        const frame = usf ? await fetchDensityDetail(usf, date, box, controller.signal) : await fetchDetail(date, box, controller.signal);
        setDetailCache((old) => {
          const next = new Map(old);
          next.delete(key);
          next.set(key, frame);
          while (next.size > DETAIL_CACHE_SIZE) next.delete(next.keys().next().value!);
          return next;
        });
        setLastDetail(frame);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Couldn't load full detail:", err);
        setFailed((old) => new Map(old).set(key, err instanceof Error ? err.message : String(err)));
      } finally {
        setLoadingKey((k) => (k === key ? null : k));
      }
    }, AUTO_DETAIL_DELAY_MS);
    return () => { clearTimeout(timer); controller.abort(); };
    // detailSource, detailBox and the density toggle are fully described by wantedKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedKey, cachedDetail, detailError]);

  const retryDetail = () => {
    if (!wantedKey) return;
    const key = wantedKey;
    setFailed((old) => { const next = new Map(old); next.delete(key); return next; });
  };

  // Full screen: Escape or the same button leaves; the rest of the page is inert and doesn't scroll underneath.
  // An open menu on a phone covers the screen too, and works the same way.
  const covering = full || (phone && menu !== null);
  useEffect(() => {
    if (!covering) return;
    const wrap = wrapRef.current;
    // Everything but the map goes inert: the siblings of the map and of each
    // of its ancestors up to <body>, so no nesting of the page can catch it.
    const others: HTMLElement[] = [];
    for (let el: HTMLElement | null = wrap; el && el !== document.body; el = el.parentElement) {
      for (const sib of Array.from(el.parentElement?.children ?? [])) {
        if (sib !== el && sib instanceof HTMLElement && !sib.inert) others.push(sib);
      }
    }
    others.forEach((el) => { el.inert = true; });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { leaveFull(); return; }
      // Keep Tab inside full screen: past the last control, back to the first.
      if (e.key !== "Tab" || !wrap) return;
      const items = Array.from(wrap.querySelectorAll<HTMLElement>("button, select, input, a[href], [tabindex]:not([tabindex='-1'])"))
        .filter((el) => !el.hasAttribute("disabled") && !el.hidden && el.offsetParent !== null && !el.closest("[inert]"));
      if (items.length === 0) return;
      const first = items[0], last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !wrap.contains(at))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (at === last || !wrap.contains(at))) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      others.forEach((el) => { el.inert = false; });
      window.removeEventListener("keydown", onKey);
    };
  }, [covering, leaveFull]);

  const liftRef = useRef<HTMLDivElement>(null);
  const controlsButton = useRef<HTMLButtonElement>(null);
  const layersButton = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<Menu | null>(null); // the menu just closed: its button gets the focus back
  const [preparing, setPreparing] = useState(false);
  const opening = useRef(0); // counts openings, so an old one can't act on a newer one
  const waiting = useRef<{ from: Menu | null } | null>(null); // set while `preparing`: the menu it started from
  const openMenu = (next: Menu) => {
    if (preparing) return;
    finishFull();
    // Without setSheets(null), closing Controls would bring back pictures from an earlier Data Layers.
    if (next === "controls") { setSheets(null); setMenu(next); return; }
    const mine = ++opening.current;
    const current = () => opening.current === mine;
    setPlaying(false); // the sheets are still pictures of one date
    setPointed(null);
    setFailedSheets([]);
    const taken = takeSheets.current?.({
      signal: signalFrame,
      cover: coverSheet,
      riskUrl: beachUrl,
      on: [frame.density ? "cover" : "signal", ...(coastalOn ? ["risk" as const] : [])],
      onFail: (name) => { if (current()) setFailedSheets((names) => (names.includes(name) ? names : [...names, name])); },
    });
    setSheets(taken?.sheets ?? null);
    // First the sheets lie flat, unseen, behind the map: until the layers that
    // are on are drawn (not waiting long for a slow file), then two frames for
    // the browser to pass them to the graphics card before anything moves.
    setPreparing(true);
    waiting.current = { from: menu };
    const soon = new Promise((done) => setTimeout(done, 400));
    Promise.race([taken?.ready, soon]).then(() => requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!current()) return;
      waiting.current = null;
      setPreparing(false);
      setMenu(next);
    })));
  };
  // The menu's pictures are of one date, so changing the date or playing stops it opening.
  const cancelOpening = () => {
    opening.current++;
    if (!waiting.current) return; // open or closing: its pictures are still in use
    if (waiting.current.from === "controls") setSheets(null); // otherwise the map may still be on its way back behind them
    waiting.current = null;
    setPreparing(false);
  };
  const closeMenu = () => { cancelOpening(); returnTo.current = menu; setMenu(null); };
  useEffect(() => {
    if (!menu && !preparing) return;
    // Escape closes the menu wherever the focus is, and must not also leave
    // full screen, so this listener runs before the one above (capture).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      cancelOpening();
      returnTo.current = menu;
      setMenu(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [menu, preparing]);
  const lifted = useLift({ menu, phone, wrapRef, areaRef, liftRef, onClose: closeMenu });
  useEffect(() => {
    if (menu !== null || returnTo.current === null) return;
    (returnTo.current === "layers" ? layersButton : controlsButton).current?.focus({ preventScroll: true });
    returnTo.current = null;
  }, [menu]);
  const sheetsOut = sheets !== null && (preparing || (lifted && menu !== "controls"));

  // The timeline: the chosen span of months, or the saved days. Now has the days too,
  // resting on the newest; moving or playing it switches to 30 days.
  const onMonths = monthlyShown;
  const count = onMonths ? months.length : days.length;
  const index = onMonths ? monthIndex : view === "days" ? dayIndex : days.length - 1;
  const [first, last] = frameWindow(count, onMonths ? spanAt : index, onMonths ? spanMonths(span, months.length) : Math.max(1, days.length));
  const manyYears = onMonths && last - first >= 12; // label years, not months
  const stops = manyYears ? yearStops(months.slice(first, last + 1)) : labelStops(last - first + 1);
  const yearLabel = (month: string) => (last - first >= 72 ? `’${month.slice(2, 4)}` : month.slice(0, 4));
  const showIndex = (i: number) => {
    if (onMonths) setMonthIndex(i);
    else { setView("days"); setDayIndex(i); }
  };
  const pickIndex = (i: number) => { cancelOpening(); setPlaying(false); showIndex(i); };
  const changeSpan = (s: Span) => { cancelOpening(); setPlaying(false); setSpan(s); setSpanAt(monthIndex); };
  const changeView = (v: View) => { cancelOpening(); setPlaying(false); setView(v); };
  const togglePlay = () => {
    if (status === "error") return; // no map to play
    cancelOpening();
    if (!playing && index >= last) showIndex(first); // replay from the start
    else if (!playing && frameFailed) showIndex(index + 1); // carry on past a frame that didn't load
    steppedAt.current = performance.now();
    setPlaying(!playing);
  };
  // While playing, step forward one frame at a time; stop on the last one. Each
  // step waits until the map shows its frame and has faded it in, so on a slow
  // connection Play slows down and the date never runs ahead of the map. It
  // stops, with a message, on a frame that can't be loaded.
  const drawn = settled !== null && settled.url === frame.url && settled.ok;
  useEffect(() => {
    if (!playing || !drawn) return;
    const left = steppedAt.current + (manyYears ? PLAY_LONG_MS : PLAY_MS) - performance.now();
    const timer = setTimeout(() => {
      steppedAt.current = performance.now();
      const next = Math.min(index + 1, last);
      showIndex(next);
      if (next >= last) setPlaying(false);
    }, Math.max(FADE_MS, left));
    return () => clearTimeout(timer);
    // showIndex only depends on the view, and changing the view stops playing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, drawn, index, last, manyYears]);

  // A month picked in the archive: show it, and bring the map back if it has
  // mostly scrolled away, so the tap visibly does something.
  const pickMonth = (month: string) => {
    if (menu === "layers") setMenu(null); // its sheets belong to the old month
    changeView("history");
    const i = months.indexOf(month);
    setMonthIndex(i);
    if (!onMonths || i < first || i > last) setSpanAt(i); // outside the stretch on the timeline
    const box = wrapRef.current?.getBoundingClientRect();
    if (box && box.bottom < box.height / 2) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      wrapRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
    }
  };

  const zoomBy = useRef<((step: 1 | -1) => void) | null>(null);
  // NOAA's beaching lines for this moment (null: no report for it).
  const beachUrl = coastal ? beachingUrl(moment, coastal.image, layerHistory) : null;

  // Both kinds of data for this moment, whichever is on the map, for the sheets.
  const signalFrame = view === "days" && days.length > 0
    ? dailyFrame(latest, days[dayIndex])
    : monthlyShown && monthly ? monthlyFrame(monthly, months[monthIndex]) : latestFrame(latest);
  const coverSheet = !density
    ? null
    : moment.kind === "now" ? densityFrame(density)
      : savedCover && layerHistory ? coverFrame(density, savedCover, layerHistory.cover.encoding) : null;

  // NOAA's lines are kept ready while they're on, so their sheet never opens empty.
  useEffect(() => {
    if (coastalOn && beachUrl) takeSheets.current?.warm({ signal: null, cover: null, riskUrl: beachUrl });
  }, [coastalOn, beachUrl]);
  const warmSheets = () => takeSheets.current?.warm({ signal: signalFrame, cover: coverSheet, riskUrl: beachUrl });

  const coverMissing = coverOn && !frame.density;
  // This date's map couldn't be loaded, so the one shown before is still up.
  const frameFailed = settled !== null && settled.url === frame.url && !settled.ok;
  const notice = frameFailed ? `Couldn’t load the map for ${shownDate}, so the map hasn’t changed.` : coverMissing ? `USF has no percent cover for this ${onMonths ? "month" : "day"}, so the map shows the relative signal.` : null;
  const layerName = frame.density ? "Percent Cover (USF estimate)" : "Relative Sargassum Signal";
  const layerText = frame.density
    ? "USF’s estimate of the share of sea surface covered by sargassum. It replaces the relative signal."
    : frame.baseline
      ? "Each location is compared with its usual satellite signal. Selecting percent cover replaces this layer."
      : "How strongly the satellite sees a floating-algae-like signal. Selecting percent cover replaces this layer.";

  return (
    <>
      {full && <div aria-hidden="true" style={space} />}
      <div
        ref={wrapRef}
        id="map-view"
        className={`map-wrap${full ? " is-full" : ""}${lifted ? " lifted" : ""}${preparing ? " preparing" : ""}${menu ? ` menu-${menu}` : ""}`}
        role={full ? "dialog" : "region"}
        aria-modal={full || undefined}
        aria-label={full ? "Full-screen map" : "Quicklook map of the sargassum signal"}
      >
        <p className="sr-only" aria-live={playing ? "off" : "polite"}>{frameFailed ? notice : `Showing ${shownDate}. ${shownKind}.`}</p>
        <div className="lift-floor" aria-hidden="true" onClick={phone || menu === "layers" ? closeMenu : undefined} />
        <div ref={areaRef} className="map-area" inert={menu === "layers" || (phone && menu !== null)}>
          <div ref={liftRef} className="map-lift">
            {sheetsOut && (
              <MapSheets sheets={sheets} pointed={pointed} on={{ land: true, signal: !frame.density, cover: frame.density === true, risk: coastalOn && beachUrl !== null }} />
            )}
            <SargassumMap
              frame={stableFrame}
              detail={detail}
              coastalUrl={beachUrl}
              showCoastal={coastalOn && beachUrl !== null}
              onStatus={(s) => { setStatus(s); if (s === "error") setPlaying(false); }}
              onSettled={(url, ok) => { setSettled({ url, ok }); if (!ok) setPlaying(false); }}
              onView={setMapView}
              onZoomer={(zoom) => { zoomBy.current = zoom; }}
              onSheets={(take) => { takeSheets.current = take; }}
              full={full}
            />
          </div>
          {status !== "ready" ? (
            <p className="map-status" role="status">
              {status === "loading" ? "Loading the map…" : "The map couldn’t load. Please try again later."}
            </p>
          ) : detailLoading ? (
            <p className="map-badge cap" aria-hidden="true">Sharpening…</p>
          ) : detailError !== null && (
            <div className="map-badge map-problem" role="alert">
              <p>Couldn’t sharpen this view. {detailError}</p>
              <button type="button" className="link-button" onClick={retryDetail}>Try again</button>
            </div>
          )}
          <div className="map-buttons">
            <button type="button" aria-label={full ? "Exit full screen" : "Full-screen map"} onClick={toggleFull}>
              {full ? <CollapseIcon /> : <ExpandIcon />}
            </button>
            {/* No zoom buttons on a phone: pinch and double-tap zoom (owner, 2026-12-12). */}
            <button type="button" className="wide-only" aria-label="Zoom in" onClick={() => zoomBy.current?.(1)}><ZoomInIcon /></button>
            <button type="button" className="wide-only" aria-label="Zoom out" onClick={() => zoomBy.current?.(-1)}><ZoomOutIcon /></button>
          </div>
          {last > first && (
            <button type="button" className="play-map phone-only" onClick={togglePlay}>
              {playing ? <PauseOutlineIcon /> : <PlayOutlineIcon />} {playing ? "Pause timeline" : "Play timeline"}
            </button>
          )}
          {(density || coastal) && (
            <button ref={layersButton} type="button" className="data-layers-btn" aria-haspopup="dialog" aria-expanded={menu === "layers"} aria-controls="data-layers-menu" onPointerEnter={(e) => { if (e.pointerType === "mouse") warmSheets(); }} onClick={() => openMenu("layers")}>
              <span className="wide-only"><LayersIcon /></span>
              <span className="phone-only"><LayersPinIcon /></span>
              Data Layers
            </button>
          )}
        </div>
        {(density || coastal) && (
          <LiftMenu id="data-layers-menu" menu="layers" open={menu === "layers"} modal={covering} title="Data layers" onClose={closeMenu}>
            <p className="lift-line lift-date map-panel-text" role="status">{shownDate}{notice && `. ${notice}`}{failedSheets.length > 0 && `. Couldn’t load ${failedSheets.map((name) => SHEET_NAMES[name]).join(" or ")}. Close and open this menu to try again.`}</p>
            <DataLayers
              density={density}
              coverOn={coverOn}
              onCover={() => setCoverOn(!coverOn)}
              coastal={coastal}
              coastalOn={coastalOn}
              onCoastal={() => setCoastalOn(!coastalOn)}
              onPoint={setPointed}
            />
          </LiftMenu>
        )}
        <MapPanel
          date={shownDate}
          frame={frame}
          layerName={layerName}
          layerText={layerText}
          notice={notice}
          showLayerName={coverOn}
          beaching={coastal && coastalOn && <BeachingKey levels={beachingLevels(coastal)} missing={beachUrl === null} />}
          notes={<MapNotes kind={shownKind} frame={frame} density={density} onMonths={onMonths} dataFraction={view === "now" ? latest.data_fraction : null} canSharpen={detailSource !== null} />}
          timeline={{
            view,
            onView: changeView,
            hasMonths: months.length > 0,
            hasDays: days.length > 0,
            first,
            last,
            index,
            stops,
            manyYears,
            span: onMonths ? span : null,
            onSpan: changeSpan,
            onIndex: pickIndex,
            shortLabel: (i) => (!onMonths ? shortDay(days[i]) : manyYears && i !== last ? yearLabel(months[i]) : formatMonth(months[i]).slice(0, 3)),
            fullLabel: (i) => (onMonths ? formatMonth(months[i]) : days[i] ? formatDataDate(days[i]) : ""),
            playing,
            onPlay: togglePlay,
          }}
          open={menu === "controls"}
          modal={covering}
          covered={menu !== null}
          onOpen={() => openMenu("controls")}
          onClose={closeMenu}
          buttonRef={controlsButton}
        />
      </div>
      <CoverageKey />

      {coastal && coastalOn && (
        <CoastalRisk coastal={coastal} moment={moment} shown={beachUrl !== null} firstMonth={layerHistory?.beaching_months[0]?.month ?? null} />
      )}

      {monthly && months.length > 0 && (
        <Archive monthly={monthly} selected={onMonths ? months[monthIndex] : null} onSelect={pickMonth} />
      )}
    </>
  );
}

/** "2026-12-14" -> "14 Dec" */
function shortDay(date: string | undefined): string {
  if (!date) return ""; // no days saved
  const [day, month] = formatDataDate(date).split(" ");
  return `${day} ${month.slice(0, 3)}`;
}

/** What the info button in the open panel shows: how this view is made and how far to trust it. */
function MapNotes({ kind, frame, density, onMonths, dataFraction, canSharpen }: {
  kind: string;
  frame: FrameRef;
  density: Density | null;
  onMonths: boolean;
  dataFraction: number | null; // Now only
  canSharpen: boolean;
}) {
  return (
    <>
      <p>{kind}.</p>
      {frame.density && density ? (
        <>
          <p>
            USF’s estimate of how much of the sea surface floating sargassum covers, derived by USF
            from satellite reflectance (AFAI) and averaged here over about 5 km squares. Values are small: a square at 0.4%,
            where USF’s scale tops out, is still 99.6% free of sargassum. The top color also covers anything higher. Thin lines of weed are spread over their square, so they look
            fainter than on USF’s own maps. Redrawn from USF’s images; not an official USF product and not a forecast. No USF
            region covers the open Atlantic north of about 23° N and east of 75° W.{" "}
            <a href={density.source_url} target="_blank" rel="noopener noreferrer">USF Sargassum Watch System</a>
          </p>
          {onMonths && (
            <p>
              Mean of USF’s four 7-day estimates (weeks ending the 7th, 14th, 21st and 28th, so days
              1–28). Cells with fewer than two readable weeks are blank. Each spot’s own value, not
              compared with its usual level. An average of estimates, not a measured monthly cover.
            </p>
          )}
        </>
      ) : (
        <>
          <p>
            A quicklook, not a measurement. Colors show how strongly the satellite sees a
            floating-algae-like signal (AFAI). Sun glint, cloud edges, other floating material and
            shallow or muddy water can also raise it. Turning it into percent cover or tons needs
            USF’s detection and coverage models, which this map doesn’t run.{" "}
            <a href="https://doi.org/10.1016/j.hal.2025.102840" target="_blank" rel="noopener noreferrer">Hu et al. 2025</a>
          </p>
          {frame.baseline ? (
            <p>
              Each spot is compared with its own median across all months since 2017. Brighter means
              more than usual. Places that always read high, such as shallow banks and some coasts, light up
              only when they rise above their own usual level. Each month averages 7-day composites.
            </p>
          ) : !onMonths && (
            <p>Each day is a 7-day average, so neighboring days share most of their data and drift looks smooth.</p>
          )}
        </>
      )}
      <p>
        The strip within {COAST_KM} km of land is shown as land and left out. Near shore, shallow water,
        sediment and part-land pixels can look like seaweed to the satellite. USF’s own maps
        also leave out a strip along the coast; its width varies by product.
      </p>
      {dataFraction !== null && !frame.density && (
        <p>{Math.round(dataFraction * 100)}% of the frame has data in this composite; the rest is cloud, land or outside coverage.</p>
      )}
      {canSharpen && (
        <p>
          Zoom in to an area about 3° across (roughly 330 km) and the map sharpens to{" "}
          {frame.density ? "USF’s 1 km pixels" : "every satellite pixel (about 1.7 km)"} inside a dashed outline.
          Sharpening pauses while the timeline plays.
        </p>
      )}
    </>
  );
}

/** NOAA beaching risk, when it's on: a legend for Medium and High, what they mean, and links. */
function CoastalRisk({ coastal, moment, shown, firstMonth }: { coastal: Coastal; moment: Moment; shown: boolean; firstMonth: string | null }) {
  let when: ReactNode;
  if (moment.kind === "now") {
    when = (
      <>
        NOAA report: <time dateTime={coastal.date}>{formatDataDate(coastal.date)}</time>. NOAA usually
        publishes it a day or two after the satellite data, so it can be a little older than the map.
      </>
    );
  } else if (moment.kind === "day") {
    when = shown
      ? <>NOAA report: <time dateTime={moment.date}>{formatDataDate(moment.date)}</time>.</>
      : <>NOAA has no report for <time dateTime={moment.date}>{formatDataDate(moment.date)}</time>.</>;
  } else {
    when = shown
      ? <>
          Four NOAA reports combined (the 7th, 14th, 21st and 28th of {formatMonth(moment.month)}): each piece of
          coast shows the rating it had on at least three of them (or all, if a month has fewer), so one-off spikes are left out and other days
          aren’t counted. Lines are redrawn in about 1 km pieces, not NOAA’s own stretches.
        </>
      : firstMonth && moment.month < firstMonth
        ? <>No NOAA reports for {formatMonth(moment.month)}: this map has them from {formatMonth(firstMonth)}.</>
        : <>No NOAA reports for {formatMonth(moment.month)}.</>;
  }
  return (
    <section className="coastal" aria-label="NOAA beaching risk">
      <p className="cap label">NOAA beaching risk (experimental)</p>
      <p className="stepper-note">{when}</p>
      <ul className="coastal-legend" aria-label="Beaching risk levels shown">
        {beachingLevels(coastal).map(({ risk, name, count }) => (
          <li key={risk}>
            <span className={`coastal-swatch r${risk}`} style={{ background: RISK_COLORS[risk] }} aria-hidden="true" />
            {name}
            {moment.kind === "now" && <span className="coastal-count">{count.toLocaleString("en-US")} stretches</span>}
          </li>
        ))}
      </ul>
      <p className="stepper-note">
        NOAA’s Sargassum Inundation Risk compares floating sargassum within 50–100 km of each stretch of
        coast with a multi-day baseline. These are risk ratings, not seaweed seen on the beach, and not a
        forecast. Only Medium and High are drawn; NOAA’s lower “Warning” level and coasts with no line
        are left out, so no line doesn’t mean no sargassum. Colors differ from NOAA’s own map.
      </p>
      <p className="stepper-note">
        Data courtesy of NOAA/AOML, NOAA CoastWatch and USF; lines simplified for this map, which
        isn’t an official NOAA product.
      </p>
      <ul className="link-list">
        <li><a href={coastal.source_url} target="_blank" rel="noopener noreferrer">NOAA’s risk report</a></li>
        <li>
          <a href="https://www.caricoos.org/sargassum" target="_blank" rel="noopener noreferrer">
            CARICOOS Sargassum Tracker (satellite images and USF outlook)
          </a>
        </li>
      </ul>
    </section>
  );
}
