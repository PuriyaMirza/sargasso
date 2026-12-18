"use client";

// Everything below the header: view tabs, the map, the controls for the
// chosen view and the legend. One map is shared by all
// views; switching views or moving a slider only swaps its image.
// MapLibre is large, so the map code loads after the page has appeared.

import dynamic from "next/dynamic";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import {
  colorAt,
  coverFrame,
  dailyFrame,
  densityFrame,
  densityPosition,
  formatDataDate,
  formatDateRange,
  formatMonth,
  latestFrame,
  legendGradient,
  monthScore,
  monthlyFrame,
  RISK_COLORS,
  type Coastal,
  type Density,
  type FrameRef,
  type Latest,
  type Monthly,
} from "@/lib/frame";
import { COAST_KM } from "@/lib/coast";
import { linePaths, placeSentence, recentTrendSentence, windowLabel, type PlaceSummary, type Summary } from "@/lib/summary";
import { AUTO_DETAIL_DELAY_MS, DETAIL_CACHE_SIZE, detailKey, snapBox, unpackFrame, type Box, type DetailFrame } from "@/lib/detail";
import { assembleFine, tilesFor } from "@/lib/density";
import { MAP_CREDITS } from "@/lib/credits";
import { beachingLevels, beachingUrl, coverUrl, formatMillions, outlookBars, type History, type Moment, type Outlook } from "@/lib/layers";
import { loadCodes } from "./load-codes";
import type { MapFocus, MapStatus } from "./sargassum-map";

const SargassumMap = dynamic(() => import("./sargassum-map"), { ssr: false });

type View = "now" | "days" | "history" | "regions";
const VIEWS: { id: View; label: string }[] = [
  { id: "now", label: "Now" },
  { id: "days", label: "30 days" },
  { id: "history", label: "Monthly" },
  { id: "regions", label: "Regions" },
];
const PLAY_MS = 1800; // time per frame when playing (halved speed on the owner's ask, 2026-12-17)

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

export default function Explorer({ latest, monthly, coastal, summary, density, outlook, layerHistory }: {
  latest: Latest;
  monthly: Monthly | null;
  coastal: Coastal | null;
  summary: Summary | null;
  density: Density | null;
  outlook: Outlook | null;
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
  // USF's monthly tonnage card, on by default, on every view.
  const [outlookOn, setOutlookOn] = useState(true);
  // The place picked above the map (null: the whole map). Picking one zooms
  // the map to it and draws its 50 km circle; "Whole map" zooms back out.
  const places = useMemo(() => (summary ? [...summary.places].sort((a, b) => a.name.localeCompare(b.name)) : []), [summary]);
  const [placeName, setPlaceName] = useState<string | null>(null);
  const place = places.find((p) => p.name === placeName) ?? null;
  const [mapFocus, setMapFocus] = useState<MapFocus | null>(null);
  // Phone only: the map fills the screen, with the key and controls laid over it.
  const [full, setFull] = useState(false);
  const pickPlace = (name: string | null) => {
    setPlaceName(name);
    // On a phone the picker sits under the map: if the map is partly off
    // screen, bring it into view so the zoom can be seen.
    const map = document.querySelector(".map-wrap");
    if (!full && map) {
      const r = map.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        map.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      }
    }
    const p = places.find((x) => x.name === name);
    setMapFocus(p && summary
      ? { kind: "place", name: p.name, lon: p.lon, lat: p.lat, ringKm: summary.ring_km, at: Date.now() }
      : { kind: "whole", at: Date.now() });
  };

  const days = latest.daily_frames;
  const months = useMemo(() => (monthly ? monthly.months.filter((m) => !m.missing).map((m) => m.month) : []), [monthly]);
  const [dayIndex, setDayIndex] = useState(days.length - 1);
  const [monthIndex, setMonthIndex] = useState(Math.max(0, months.length - 1));

  const monthlyShown = (view === "history" || view === "regions") && monthly !== null && months.length > 0;
  const moment: Moment = view === "days" && days.length > 0
    ? { kind: "day", date: days[dayIndex] }
    : monthlyShown ? { kind: "month", month: months[monthIndex] } : { kind: "now" };
  // Percent cover for this day or month, if USF has it (null on Now: density.png).
  const pastCover = coverOn && density && layerHistory ? coverUrl(moment, layerHistory) : null;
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
  const [playing, setPlaying] = useState(false); // the 30-day timelapse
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


  // Full screen (phone): Escape leaves; focus moves to Exit and back to the
  // button; the rest of the page is inert and doesn't scroll underneath.
  const fullButton = useRef<HTMLButtonElement>(null);
  const exitButton = useRef<HTMLButtonElement>(null);
  const fsTop = useRef<HTMLDivElement>(null);
  const fsBottom = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!full) return;
    const wrap = wrapRef.current;
    const back = fullButton.current;
    // Everything but the map goes inert: the siblings of the map and of each
    // of its ancestors up to <body>, so no nesting of the page can catch it.
    const others: HTMLElement[] = [];
    for (let el: HTMLElement | null = wrap; el && el !== document.body; el = el.parentElement) {
      for (const sib of Array.from(el.parentElement?.children ?? [])) {
        if (sib !== el && sib instanceof HTMLElement && !sib.inert) others.push(sib);
      }
    }
    others.forEach((el) => { el.inert = true; });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    exitButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setFull(false); return; }
      // Keep Tab inside full screen: past the last control, back to the first.
      if (e.key !== "Tab" || !wrap) return;
      const items = Array.from(wrap.querySelectorAll<HTMLElement>("button, select, input, a[href], [tabindex]:not([tabindex='-1'])"))
        .filter((el) => !el.hasAttribute("disabled") && !el.hidden && el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0], last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !wrap.contains(at))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (at === last || !wrap.contains(at))) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    // Full screen is phone-only: if the window widens to the desktop layout
    // (a tablet turned, a window resized), leave it, since Exit is hidden there.
    const wide = window.matchMedia("(min-width: 1000px)");
    const onWide = () => { if (wide.matches) setFull(false); };
    onWide();
    wide.addEventListener("change", onWide);
    // The map's own buttons move clear of the top and bottom bars.
    const fit = () => {
      wrap?.style.setProperty("--fs-top", `${fsTop.current?.offsetHeight ?? 0}px`);
      wrap?.style.setProperty("--fs-bottom", `${fsBottom.current?.offsetHeight ?? 0}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    if (fsTop.current) observer.observe(fsTop.current);
    if (fsBottom.current) observer.observe(fsBottom.current);
    return () => {
      others.forEach((el) => { el.inert = false; });
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
      observer.disconnect();
      back?.focus();
    };
  }, [full]);

  const monthlyView = (view === "history" || view === "regions") && months.length > 0;
  // In full screen the Now view plays the last 30 days, so stepping or
  // playing there switches to the 30-day view. Full screen has its own
  // Stepper, so a timelapse that is playing stops when you enter or leave it.
  const pickDay = (i: number) => { if (view !== "days") setView("days"); setDayIndex(i); };
  // NOAA's beaching lines for this moment (null: no report for it).
  const beachUrl = coastal ? beachingUrl(moment, coastal.image, layerHistory) : null;

  const legend = <LegendBar frame={frame} />;

  return (
    <>
      {/* The map with its controls. On desktop (globals.css) this is the right-hand
          column and stays in view while the left column scrolls; on a phone it
          dissolves and these blocks show in this order. */}
      <div className="stage">
        {/* "Showing" and the info button sit on the map's upper left. On a
            phone only the date shows, and the credits sit under the legend. */}
        <div className="showing-row">
          <div className="showing" aria-live="polite">
            <p className="cap label">Showing</p>
            <p className="showing-date">{shownDate}</p>
            <p className="sub">{shownKind}</p>
          </div>
          <MapInfo />
        </div>

        <div
          ref={wrapRef}
          className={full ? "map-wrap is-full" : "map-wrap"}
          role={full ? "dialog" : "region"}
          aria-modal={full || undefined}
          aria-label={full ? "Full-screen map" : "Quicklook map of the sargassum signal"}
        >
          <SargassumMap
            frame={stableFrame}
            detail={detail}
            coastalUrl={beachUrl}
            showCoastal={coastalOn && beachUrl !== null}
            onStatus={setStatus}
            onView={setMapView}
            focus={mapFocus}
          />
          {status === "ready" && detailLoading && (
            <p className="map-badge cap" aria-hidden="true">Sharpening…</p>
          )}
          {status !== "ready" && (
            <p className="map-status" role="status">
              {status === "loading" ? "Loading the map…" : "The map couldn’t load. Please try again later."}
            </p>
          )}
          <button ref={fullButton} type="button" className="full-btn fs-open" aria-label="Full-screen map" hidden={full} onClick={() => setFull(true)}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M1 7V1h6M11 1h6v6M1 11v6h6M17 11v6h-6" /></svg>
          </button>
          {full && (
            <>
              <div ref={fsTop} className="fs-top">
                <div className="fs-head">
                  <button ref={exitButton} type="button" className="full-btn fs-exit" aria-label="Exit full screen" onClick={() => setFull(false)}>
                    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M7 1v6H1M11 1v6h6M7 17v-6H1M11 17v-6h6" /></svg>
                  </button>
                  <div className="fs-showing" aria-live="polite">
                    <p className="cap label">Showing</p>
                    <p className="showing-date">{shownDate}</p>
                    <p className="sub">{shownKind}</p>
                  </div>
                </div>
                {legend}
              </div>
              <div ref={fsBottom} className="fs-bottom">
                {places.length > 0 && (
                  <div className="place-picker">
                    <label className="cap label" htmlFor="fs-place-pick">Near a place</label>
                    <PlaceSelect id="fs-place-pick" places={places} value={placeName} onPick={pickPlace} />
                  </div>
                )}
                {monthlyView ? (
                  <Stepper label="Month" count={months.length} index={monthIndex} onChange={setMonthIndex} format={(i) => formatMonth(months[i])} />
                ) : days.length > 0 && (
                  <Stepper label="Day" count={days.length} index={view === "days" ? dayIndex : days.length - 1} onChange={pickDay} onPlayingChange={setPlaying} format={(i) => formatDataDate(days[i])} />
                )}
              </div>
            </>
          )}
        </div>

        <nav className="tabs" aria-label="Views">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              className="tab cap"
              aria-pressed={view === v.id}
              disabled={(v.id === "history" || v.id === "regions") && months.length === 0}
              onClick={() => setView(v.id)}
            >
              {v.label}
            </button>
          ))}
        </nav>

        {places.length > 0 && (
          <div className="place-picker">
            <label className="cap label" htmlFor="place-pick">Near a place</label>
            <PlaceSelect id="place-pick" places={places} value={placeName} onPick={pickPlace} />
          </div>
        )}
      </div>

      <section className="panel" aria-label="Controls and legend">
        {/* On desktop the panel is one column under the header, legend first; on a
            phone the blocks join the page's own order (globals.css). */}
        <div className="panel-col">
          {view === "now" && summary && place && <PlaceCard place={place} summary={summary} />}

          {view === "days" && !full && (
            <Stepper
              label="Day"
              count={days.length}
              index={dayIndex}
              onChange={setDayIndex}
              onPlayingChange={setPlaying}
              format={(i) => formatDataDate(days[i])}
              note={`Each day is a 7-day average, so neighboring days share most of their data and drift looks smooth.${days.length < 30 ? ` Only ${days.length} day${days.length === 1 ? "" : "s"} saved so far.` : ""}`}
            />
          )}

          {view === "history" && monthly && (
            <>
              {!full && (
                <Stepper
                  label="Month"
                  count={months.length}
                  index={monthIndex}
                  onChange={setMonthIndex}
                  format={(i) => formatMonth(months[i])}
                />
              )}
              {frame.density ? (
                <p className="stepper-note">
                  Mean of USF’s four 7-day estimates (weeks ending the 7th, 14th, 21st and 28th, so days
                  1–28). Cells with fewer than two readable weeks are blank. Each spot’s own value, not
                  compared with its usual level. An average of estimates, not a measured monthly cover.
                </p>
              ) : monthly.baseline && (
                <p className="stepper-note">
                  Each spot is compared with its own usual level (its median over every month since
                  2016). Bright means more than usual there; places that are bright every month, such as
                  shallow banks and some coasts, stay dark. Scattered faint specks can be noise. Each month
                  averages 7-day composites, so it’s a quicklook too.
                </p>
              )}
              <AlmanacGrid monthly={monthly} selected={months[monthIndex]} onSelect={(m) => setMonthIndex(months.indexOf(m))} />
            </>
          )}

          {view === "regions" && monthly && (
            <Sparklines monthly={monthly} selected={months[monthIndex]} />
          )}

          {(density || coastal || outlook) && (
            <LayerControls
              layerHistory={layerHistory}
              density={density}
              coverOn={coverOn}
              onCover={() => setCoverOn(!coverOn)}
              coastal={coastal}
              coastalOn={coastalOn}
              onCoastal={() => setCoastalOn(!coastalOn)}
              outlook={outlook}
              outlookOn={outlookOn}
              onOutlook={() => setOutlookOn(!outlookOn)}
            />
          )}

          {coastal && coastalOn && (
            <CoastalRisk coastal={coastal} moment={moment} shown={beachUrl !== null} firstMonth={layerHistory?.beaching_months[0]?.month ?? null} />
          )}

          {outlook && outlookOn && <OutlookCard outlook={outlook} />}

        </div>
        <div className="panel-col">
          {detailSource && (
            <Fold title="Full detail" className="fold-detail" forceOpen={detailError !== null}>
              <p className="stepper-note" role="status">
                {playing
                  ? "Sharpening pauses while the timelapse plays."
                  : !detailBox
                    ? showDensity
                      ? "Zoom in to an area about 3° across (roughly 330 km) and the map sharpens to USF’s 1 km pixels."
                      : "Zoom in to an area about 3° across (roughly 330 km) and the map sharpens to every satellite pixel (about 1.7 km)."
                    : detailLoading
                      ? showDensity
                        ? "Sharpening: loading USF’s 1 km pixels for this view…"
                        : "Sharpening: loading every satellite pixel (about 1.7 km) for this view from NOAA…"
                      : detail
                        ? showDensity
                          ? "Showing USF’s 1 km pixels inside the dashed outline. Pan or zoom and it follows."
                          : "Showing every satellite pixel (about 1.7 km) inside the dashed outline. Pan or zoom and it follows."
                        : detailError !== null
                          ? "Couldn’t sharpen this view."
                          : "Sharpening this view…"}
              </p>
              {detailError !== null && (
                <>
                  <p className="stepper-note" role="alert">{detailError}</p>
                  <button type="button" className="btn btn-text cap detail-load" onClick={retryDetail}>
                    Try again
                  </button>
                </>
              )}
            </Fold>
          )}

          {legend}

          <div className="legend-key">
            <p className="legend-nodata">
              <span className="swatch-nodata" aria-hidden="true" />
              No data this time (cloud, sun glint or other gaps)
            </p>
            <p className="legend-nodata">
              <span className="swatch-coast" aria-hidden="true" />
              Within {COAST_KM} km of land (too close to shore to read), or outside the satellite product’s coverage
            </p>
          </div>

          {/* Phone only: the map's credits (desktop has them behind the info button). */}
          <p className="map-credits">
            Map credits:{" "}
            {MAP_CREDITS.map((c, i) => (
              <span key={c.name}>{i > 0 && " · "}<a href={c.url} target="_blank" rel="noopener noreferrer">{c.name}</a></span>
            ))}
          </p>

        </div>
        <div className="panel-col">
          <Fold title="How to read this map" className="fold-notes notes" showTitleOnDesktop={false}>
            {showDensity ? (
              <p>
                USF’s estimate of how much of the sea surface floating sargassum covers, derived by USF
                from satellite reflectance (AFAI) and averaged here over about 5 km squares. Values are small: the top color, 0.4% or
                more (USF’s own top), still means over 99.6% open water. Thin lines of weed are spread over their square, so they look
                fainter than on USF’s own maps. Not a forecast.{" "}
                <a href={density.source_url} target="_blank" rel="noopener noreferrer">USF Sargassum Watch System</a>
              </p>
            ) : (
            <p>
              A quicklook, not a measurement. Colors show how strongly the satellite sees a
              floating-algae-like signal (AFAI). Sun glint, cloud edges, other floating material and
              shallow or muddy water can also raise it. Turning it into percent cover or tons needs
              USF’s detection and coverage models, which this map doesn’t run.{" "}
              <a href="https://doi.org/10.1016/j.hal.2025.102840" target="_blank" rel="noopener noreferrer">Hu et al. 2025</a>
            </p>
            )}
            <p>
              The strip within {COAST_KM} km of land is shown as land and left out. Near shore, shallow water,
              sediment and part-land pixels can look like seaweed to the satellite. USF’s own maps
              also leave out a strip along the coast; its width varies by product.
            </p>
            {view === "now" && !frame.density && (
              <p>
                {Math.round(latest.data_fraction * 100)}% of the frame has data in this composite; the
                rest is cloud, land or outside coverage.
              </p>
            )}
          </Fold>
        </div>
      </section>
    </>
  );
}

/** The color bar with its end labels (or USF's ticks), above the map on a phone. */
function LegendBar({ frame }: { frame: FrameRef }) {
  return (
    <div className="legend">
      <p className="cap label">
        {frame.density
          ? "Sargassum cover (USF estimate)"
          : frame.baseline ? "Sargassum signal above usual (relative)" : "Sargassum signal (relative)"}
      </p>
      <div className="legend-bar" style={{ background: legendGradient() }} />
      {frame.density ? (
        <div className="legend-ticks">
          {DENSITY_TICKS.map(([value, label]) => (
            <span key={label} style={{ left: `${densityTick(value, frame.encoding) * 100}%` }}>{label}</span>
          ))}
        </div>
      ) : (
        <div className="legend-ends">
          <span>{frame.baseline ? "Usual or below" : "Lower"}</span>
          <span>{frame.baseline ? "Far above usual" : "Higher"}</span>
        </div>
      )}
    </div>
  );
}

/** "Near a place" dropdown (used under the map and in full screen). */
function PlaceSelect({ id, places, value, onPick }: { id: string; places: PlaceSummary[]; value: string | null; onPick: (name: string | null) => void }) {
  return (
    <select id={id} className="place-pick" value={value ?? ""} onChange={(e) => onPick(e.target.value || null)}>
      <option value="">Whole map</option>
      {places.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
    </select>
  );
}

/** A panel block. On a phone its title is a button that folds the body away;
 *  on desktop the body always shows and the title is a plain label. */
function Fold({ title, className, action, defaultOpen = false, forceOpen = false, showTitleOnDesktop = true, children }: {
  title: string;
  className: string;
  action?: ReactNode;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  showTitleOnDesktop?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const shown = open || forceOpen;
  return (
    <div className={`fold ${className}${shown ? " open" : ""}`}>
      <div className={showTitleOnDesktop || action ? "fold-head" : "fold-head phone-only"}>
        <button type="button" className="fold-toggle cap" aria-expanded={shown} aria-controls={bodyId} onClick={() => setOpen(!open)}>
          <span>{title}</span>
          <span className="fold-mark" aria-hidden="true">{shown ? "−" : "+"}</span>
        </button>
        {showTitleOnDesktop && <p className="fold-title cap label">{title}</p>}
        {action}
      </div>
      <div id={bodyId} className="fold-body">{children}</div>
    </div>
  );
}

/** The layer switches, on every view: USF percent cover, NOAA beaching risk and USF's monthly tonnage card. */
function LayerControls({ density, coverOn, onCover, coastal, coastalOn, onCoastal, outlook, outlookOn, onOutlook, layerHistory }: {
  density: Density | null;
  coverOn: boolean;
  onCover: () => void;
  coastal: Coastal | null;
  coastalOn: boolean;
  onCoastal: () => void;
  outlook: Outlook | null;
  outlookOn: boolean;
  onOutlook: () => void;
  layerHistory: History | null;
}) {
  const coverFrom = layerHistory?.cover_months[0]?.month;
  const beachFrom = layerHistory?.beaching_months[0]?.month;
  return (
    <div className="layers" role="group" aria-label="Map layers">
      <p className="cap label">Map layers</p>

      {density && (
        <LayerSwitch name="Percent cover (USF estimate)" on={coverOn} onToggle={onCover}>
          USF’s estimate of the share of sea surface covered, from its 7-day images, in place of this site’s
          relative signal. Monthly shows the mean of four images a month{coverFrom ? `, from ${formatMonth(coverFrom)}` : ""}.
          Redrawn from USF’s images; not an official USF product. No USF region covers the open Atlantic
          north of about 23° N and east of 75° W.
        </LayerSwitch>
      )}

      {coastal && (
        <LayerSwitch name="NOAA beaching risk" on={coastalOn} onToggle={onCoastal}>
          NOAA’s rating of the risk of sargassum washing ashore on each coast, against a recent baseline. Not
          seaweed seen on the beach. Monthly combines four daily reports (the 7th, 14th, 21st and
          28th{beachFrom ? `, from ${formatMonth(beachFrom)}` : ""}): each piece of coast shows its highest rating
          on any of those days, so it can overstate a typical day.
        </LayerSwitch>
      )}

      {outlook && (
        <LayerSwitch name="USF monthly tonnage" on={outlookOn} onToggle={onOutlook}>
          USF’s estimate of the amount in each region for {formatMonth(outlook.month)}, from its monthly bulletin.
        </LayerSwitch>
      )}
    </div>
  );
}

/** One on/off layer: its name, a line about it and a pressed/unpressed button. */
function LayerSwitch({ name, on, onToggle, children }: { name: string; on: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="layer-switch">
      <div>
        <p className="layer-name">{name}</p>
        <p className="stepper-note">{children}</p>
      </div>
      <button type="button" className="btn btn-text cap coastal-toggle" aria-pressed={on} aria-label={`Show: ${name}`} onClick={onToggle}>
        {on ? "On" : "Off"}
      </button>
    </div>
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
          coast shows its highest rating on any of those days, so it can overstate a typical day and misses the
          other days. Lines are redrawn in about 1 km pieces, not NOAA’s own stretches.
        </>
      : firstMonth && moment.month < firstMonth
        ? <>No NOAA reports for {formatMonth(moment.month)}: this map has them from {formatMonth(firstMonth)}.</>
        : <>No NOAA reports for {formatMonth(moment.month)}.</>;
  }
  return (
    <div className="coastal">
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
    </div>
  );
}

/** USF's monthly tonnage: the total, a bar per region, USF's own summary and the bulletin link. */
function OutlookCard({ outlook }: { outlook: Outlook }) {
  return (
    <section className="outlook" aria-labelledby="outlook-title">
      <p className="cap label" id="outlook-title">USF estimate · {formatMonth(outlook.month)}</p>
      <p className="outlook-total">
        {formatMillions(outlook.total.tons)} million <span>{outlook.units}</span>
      </p>
      <p className="stepper-note">{outlook.total.name}, monthly average. USF: “{outlook.summary}”</p>
      <ul className="outlook-bars" aria-label={`USF estimate by region, ${formatMonth(outlook.month)}, millions of ${outlook.units}`}>
        {outlookBars(outlook).map((r) => (
          <li key={r.id}>
            <span className="outlook-region">{r.name}</span>
            <span className="outlook-track" aria-hidden="true">
              <span className="outlook-bar" style={{ width: `${Math.max(r.share * 100, 1)}%` }} />
            </span>
            <span className="outlook-value">{formatMillions(r.tons)} M</span>
          </li>
        ))}
      </ul>
      <p className="stepper-note">
        From USF’s{" "}
        <a href={outlook.source_url} target="_blank" rel="noopener noreferrer">monthly Sargassum outlook bulletin</a>{" "}
        of <time dateTime={outlook.bulletin_date}>{formatDataDate(outlook.bulletin_date)}</time> (updated monthly),
        Optical Oceanography Lab, USF College of Marine Science. One number per region, not from this
        map; the E Atlantic region lies east of this map. Not for a specific beach.
      </p>
    </section>
  );
}

/** A plain answer about the sea near the place picked above the map (summary.json, places). */
function PlaceCard({ place, summary }: { place: PlaceSummary; summary: Summary }) {
  const [inner, outer] = summary.ring_km;
  return (
    <div className="place">
      <p className="cap label">Near {place.name}</p>
      <p className="place-answer" aria-live="polite">
        <strong>{place.name}:</strong> {placeSentence(place, summary)}
      </p>
      <p className="stepper-note">
        The sea {inner}–{outer} km from {place.name}, {windowLabel(summary)}, against about the same
        time of year since 2016. A quicklook signal: it can’t say what’s on the beach, and it isn’t a
        forecast. Shallow water and cloud edges can raise it.
      </p>
      {place.focus && <PlaceDetail place={place} ringKm={summary.ring_km} />}
    </div>
  );
}

/** The breakdown for a focus place: its last 30 days and every month since
 * 2016 (summary.json, places[].focus). */
function PlaceDetail({ place, ringKm }: { place: PlaceSummary; ringKm: [number, number] }) {
  const focus = place.focus!;
  const days = focus.days;
  const months = focus.months;
  const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <div className="place-detail">
      {days.length > 1 && (
        <MiniChart
          title="Last 30 days"
          values={days.map(([, v]) => v)}
          start={dayLabel(days[0][0])}
          end={dayLabel(days[days.length - 1][0])}
          label={`${place.name}: index for each day from ${dayLabel(days[0][0])} to ${dayLabel(days[days.length - 1][0])}`}
        />
      )}
      <p className="place-answer">{recentTrendSentence(place)}</p>
      {months.length > 1 && (
        <MiniChart
          title="Every month since 2016"
          values={months.map(([, v]) => v)}
          start={formatMonth(months[0][0])}
          end={formatMonth(months[months.length - 1][0])}
          label={`${place.name}: index for each month from ${formatMonth(months[0][0])} to ${formatMonth(months[months.length - 1][0])}`}
        />
      )}
      <p className="stepper-note">
        Both charts show the index for the sea inside the dashed {ringKm[1]} km circle on the map,
        leaving out the strip within {ringKm[0]} km of land (shown as land): how far the signal rises above
        each spot’s usual range. Each day is a 7-day composite, so neighbouring days share most of
        their data. Gaps: too cloudy. Each chart has its own vertical scale, so compare days or months
        within one place, not places with each other.
        {focus.in_gulf ? " Gulf readings run high from October to December." : ""}
      </p>
    </div>
  );
}

/** A small line chart with its start and end labels. */
function MiniChart({ title, values, start, end, label }: { title: string; values: (number | null)[]; start: string; end: string; label: string }) {
  const W = 300;
  const H = 56;
  const max = Math.max(...values.filter((v): v is number => v !== null), 0);
  const paths = linePaths(values, W, H, max);
  return (
    <figure className="spark">
      <figcaption><span>{title}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
        {paths.map((p, i) => <path key={i} d={p} className="spark-line" />)}
      </svg>
      <div className="spark-ends" aria-hidden="true"><span>{start}</span><span>{end}</span></div>
    </figure>
  );
}

/** Previous / play / next buttons and a slider over a list of frames. */
function Stepper({ label, count, index, onChange, format, note, onPlayingChange }: {
  label: string;
  count: number;
  index: number;
  onChange: (i: number) => void;
  format: (i: number) => string;
  note?: string;
  onPlayingChange?: (playing: boolean) => void;
}) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => { onPlayingChange?.(playing); }, [playing, onPlayingChange]);
  useEffect(() => () => onPlayingChange?.(false), [onPlayingChange]); // stops when the view changes

  // While playing, step forward one frame at a time; stop on the last one.
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      const next = Math.min(index + 1, count - 1);
      onChange(next);
      if (next >= count - 1) setPlaying(false);
    }, PLAY_MS);
    return () => clearTimeout(timer);
  }, [playing, index, count, onChange]);

  const togglePlay = () => {
    if (!playing && index >= count - 1) onChange(0); // replay from the start
    setPlaying(!playing);
  };

  return (
    <div className="stepper">
      <div className="stepper-row">
        <button type="button" className="btn" onClick={() => { setPlaying(false); onChange(Math.max(0, index - 1)); }} disabled={index <= 0} aria-label={`Previous ${label.toLowerCase()}`}>‹</button>
        <button type="button" className="btn btn-play cap" onClick={togglePlay} disabled={count < 2} aria-pressed={playing}>
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" className="btn" onClick={() => { setPlaying(false); onChange(Math.min(count - 1, index + 1)); }} disabled={index >= count - 1} aria-label={`Next ${label.toLowerCase()}`}>›</button>
      </div>
      <label className="slider">
        <span className="cap label">{label}</span>
        <input
          type="range"
          min={0}
          max={Math.max(0, count - 1)}
          value={index}
          disabled={count < 2}
          onChange={(e) => { setPlaying(false); onChange(Number(e.target.value)); }}
          aria-valuetext={format(index)}
        />
      </label>
      {note && <p className="stepper-note">{note}</p>}
    </div>
  );
}

/** Years down, months across; each cell is shaded by that month's index. */
function AlmanacGrid({ monthly, selected, onSelect }: { monthly: Monthly; selected: string; onSelect: (m: string) => void }) {
  const byMonth = new Map(monthly.months.map((m) => [m.month, m]));
  const scores = monthly.months.map(monthScore).filter((s): s is number => s !== null);
  // Stretch the colors over this grid's own range, so months differ visibly
  // (the scores sit in a narrow band of the map's scale). The 5th to 95th
  // percentile, so a few extreme months don't flatten the rest.
  const sorted = [...scores].sort((x, y) => x - y);
  const pct = (q: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0;
  const lo = pct(0.05), hi = pct(0.95);
  const span = Math.max(hi - lo, 1e-9);
  const firstYear = Number(monthly.months[0].month.slice(0, 4));
  const lastYear = Number(monthly.months[monthly.months.length - 1].month.slice(0, 4));
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i);
  const letters = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

  return (
    <div className="almanac">
      <p className="cap label">Every month since 2016</p>
      <div className="almanac-grid" role="group" aria-label="Monthly index by year and month">
        <span aria-hidden="true" />
        {letters.map((l, i) => <span key={i} className="almanac-head" aria-hidden="true">{l}</span>)}
        {years.map((y) => (
          <div key={y} className="almanac-row">
            <span className="almanac-year" aria-hidden="true">{y}</span>
            {letters.map((_, mi) => {
              const key = `${y}-${String(mi + 1).padStart(2, "0")}`;
              const rec = byMonth.get(key);
              const score = rec ? monthScore(rec) : null;
              if (!rec || rec.missing || score === null) {
                return <span key={key} className="almanac-cell empty" role="img" aria-label={`${formatMonth(key)}: no data`} />;
              }
              const [r, g, b] = colorAt(hi - lo < 1e-6 ? 0.5 : 0.1 + 0.9 * Math.min(1, Math.max(0, (score - lo) / span)));
              return (
                <button
                  key={key}
                  type="button"
                  className="almanac-cell"
                  style={{ background: `rgb(${r} ${g} ${b})` }}
                  aria-pressed={key === selected}
                  aria-label={`${formatMonth(key)}: relative index ${score.toFixed(2)}`}
                  onClick={() => onSelect(key)}
                />
              );
            })}
          </div>
        ))}
      </div>
      <p className="stepper-note">Brighter means a higher average regional index. Colors span this grid’s range of months (the top and bottom 5% share the end colors), so they aren’t on the same scale as the map. Blank: too little satellite data that month.</p>
    </div>
  );
}

/** One small line chart per region, over every month. */
function Sparklines({ monthly, selected }: { monthly: Monthly; selected: string }) {
  const W = 300;
  const H = 56;
  // Start at the first unbroken stretch (3+ months in a row). The record's
  // first two months (July–August 2016) are followed by five missing ones and
  // drew as a stray stub; they still show in the Monthly view.
  const first = monthly.months.findIndex((_, i, ms) => ms.slice(i, i + 3).length === 3 && ms.slice(i, i + 3).every((m) => !m.missing));
  const months = monthly.months.slice(Math.max(0, first));
  const n = months.length;
  // A tick at each January; a label every other year so they don't crowd.
  const years = months
    .map((m, i) => ({ i, year: Number(m.month.slice(0, 4)), jan: m.month.endsWith("-01") }))
    .filter((t) => t.jan);
  const pct = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  return (
    <div className="sparks">
      <p className="cap label">Regional index by month</p>
      {monthly.regions.map((region) => {
        const values = months.map((m) => (m.missing ? null : m.regions?.[region.id]?.index ?? null));
        const max = Math.max(...values.filter((v): v is number => v !== null), 1e-9);
        const x = (i: number) => (n === 1 ? W / 2 : (i / (n - 1)) * W);
        const y = (v: number) => H - 2 - (v / max) * (H - 4);
        // Break the line where a month is missing.
        const paths: string[] = [];
        let d = "";
        values.forEach((v, i) => {
          if (v === null) { if (d) paths.push(d); d = ""; return; }
          d += `${d ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
        });
        if (d) paths.push(d);
        const sel = months.findIndex((m) => m.month === selected);
        const selValue = sel >= 0 ? values[sel] : null;
        const latest = [...values].reverse().find((v) => v !== null) ?? null;
        return (
          <figure key={region.id} className="spark">
            <figcaption>
              <span>{region.name}</span>
              <span className="spark-value">{latest !== null ? latest.toFixed(2) : "–"}</span>
            </figcaption>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
              aria-label={`${region.name}: regional index from ${formatMonth(months[0].month)} to ${formatMonth(months[n - 1].month)}`}>
              {years.map((t) => <line key={t.i} x1={x(t.i)} x2={x(t.i)} y1={H - 4} y2={H} className="spark-tick" />)}
              {paths.map((p, i) => <path key={i} d={p} className="spark-line" />)}
              {selValue !== null && sel >= 0 && <circle cx={x(sel)} cy={y(selValue)} r={3} className="spark-dot" />}
            </svg>
          </figure>
        );
      })}
      <div className="spark-axis" aria-hidden="true">
        {years.filter((t) => t.year % 2 === 0).map((t) => (
          <span key={t.i} style={{ left: `${pct(t.i)}%` }}>{t.year}</span>
        ))}
      </div>
      <p className="stepper-note">
        Regions are simple boxes that approximate USF’s bulletin regions, not their exact outlines.
        The index is relative, for comparing months: a quicklook, not tons, percent cover or a forecast. Each
        chart has its own vertical scale, so compare months within a region, not regions with each
        other. The strip within 10 km of land is left out, as on the map. Coastal water just beyond
        it, sun glint and cloud edges can still raise Gulf and northern Atlantic values when sargassum
        is scarce.
        The index doesn’t match USF’s tonnages in size, and zero doesn’t mean no sargassum. Latest value shown on the right.
      </p>
    </div>
  );
}

// Legend ticks for USF density (percent cover): USF's own linear 0-0.4% scale.
const DENSITY_TICKS: [number, string][] = [[0, "0"], [0.1, "0.1%"], [0.2, "0.2%"], [0.3, "0.3%"], [Infinity, "0.4%+"]];
function densityTick(value: number, enc: FrameRef["encoding"]): number {
  const top = enc.afai_max;
  const code = enc.first_code + Math.round((Math.min(value, top) / top) * (enc.last_code - enc.first_code));
  return densityPosition(code, enc) ?? 0;
}

/** Desktop: the map's credits behind an info button beside "Showing". Escape
 *  or a click elsewhere closes it. */
function MapInfo() {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    // Escape closes and puts focus back on the button, so it isn't lost.
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btnRef.current?.focus(); } };
    const onDown = (e: PointerEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown); };
  }, [open]);
  return (
    <div
      ref={boxRef}
      className="map-info"
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}
    >
      <button ref={btnRef} type="button" className="map-info-btn" aria-label="Map credits" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="9" cy="9" r="7.5" /><path d="M9 8v5" /><circle cx="9" cy="5.3" r="0.6" fill="currentColor" /></svg>
      </button>
      <div id={id} className="map-info-pop" hidden={!open}>
        <p className="cap label">Map credits</p>
        <p>
          {MAP_CREDITS.map((c, i) => (
            <span key={c.name}>{i > 0 && " · "}<a href={c.url} target="_blank" rel="noopener noreferrer">{c.name}</a></span>
          ))}
        </p>
      </div>
    </div>
  );
}
