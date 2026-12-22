"use client";

// The map: MapLibre with no outside tiles. Layers, bottom to top:
//   outside coverage (near-black, as land) → the shown frame, with cloud and
//   glint gaps drawn as soft white clouds inside the coverage (small holes are filled
//   first, lib/frame.ts fillSmallGaps) →
//   the shown frame → land → coastline (Natural Earth zoomed out; GSHHG tiles from
//   zoom 7, lib/land-detail.ts),
//   with city labels (HTML markers, lib/cities.ts) on top.
// The `frame` prop can change (slider, play); the map stays and only the
// image is swapped.
// The frame is a grayscale "data PNG"; we color it here with the lookup
// table from lib/frame.ts and hand MapLibre the colored copy.

import "maplibre-gl/dist/maplibre-gl.css";

import type { FilterSpecification, GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useLayoutEffect, useRef } from "react";

import { CITIES, cityVisible } from "@/lib/cities";
import { MAP_CREDITS } from "@/lib/credits";
import { applyMask, coastMaskFor, coastlines, landPolygons, paintMask } from "@/lib/coast";
import { encode } from "fast-png";
import { loadCodes } from "./load-codes";
import { clipToRects, coveredRects, insideRects, type Rect } from "@/lib/coverage";
import { ENCODING, type Box, type DetailFrame } from "@/lib/detail";
import { DETAIL_MIN_ZOOM, cellsInView } from "@/lib/land-detail";
import { BEACHING_FILTER } from "@/lib/layers";
import {
  RISK_COLORS, SMOOTH_ANOMALY_GAIN, SMOOTH_SIGMA_DAILY, SMOOTH_SIGMA_MONTHLY,
  buildDensityLut, buildLut, colorize, colorizeAnomaly, fillSmallGaps, paintClouds, smoothCodes, type FrameRef,
} from "@/lib/frame";
import { freezeProjection } from "@/lib/lift";
import { FADE_MS } from "@/lib/timeline";

export type MapStatus = "loading" | "ready" | "error";

// A place picked above the map: the map fits and draws its outer ring. The
// inner edge isn't a circle: it's the strip within ringKm[0] of any land,
// which the map already paints the land color. "whole" zooms back out to the frame.
// `at` changes on every pick, so picking the same place again moves back to it.
export type MapFocus =
  | { kind: "place"; name: string; lon: number; lat: number; ringKm: [number, number]; at: number }
  | { kind: "whole"; at: number };

// Owner's v3 look (Figma, 2026-12-17): land and outside coverage share one
// near-black, the coast has a faint dark outline, and cloud gaps inside the
// coverage are soft white clouds over a muted sea-gray (lib/frame.ts paintClouds).
const LAND = "#0f1114";
const OUTSIDE = LAND;
const COASTLINE = "#3a3d3e"; // dark charcoal: the coast reads mostly from water meeting land (owner, 2026-12-17)

type Props = {
  frame: FrameRef;
  detail?: DetailFrame | null; // full-detail image for a small area, drawn on top
  coastalUrl?: string | null; // NOAA coastal risk lines (GeoJSON); drawn when showCoastal
  showCoastal?: boolean;
  onView?: (view: Box) => void; // the visible area, after each move
  onStatus: (status: MapStatus) => void;
  onSettled?: (url: string, ok: boolean) => void; // the frame asked for is on the map (ok), or couldn't be shown
  onZoomer?: (zoom: ((step: 1 | -1) => void) | null) => void; // hands over the zoom for the page's own buttons
  onSheets?: (take: TakeSheets | null) => void; // hands over a function that pictures each layer
  full?: boolean; // full screen: the wheel zooms without a modifier key
  focus?: MapFocus | null;
};

type Loaded = { rects: Rect[]; url: string };

/** The map's layers as separate pictures, for the Data Layers menu (map-sheets.tsx). */
export type SheetName = "land" | "cover" | "signal" | "risk";
export type Sheets = Record<SheetName, HTMLCanvasElement>;
/** What to picture: the frame for each kind of data (null: none for this date) and NOAA's lines; `on`: the layers switched on; onFail names a sheet whose file couldn't be read. */
export type SheetSources = { signal: FrameRef; cover: FrameRef | null; riskUrl: string | null; on: SheetName[]; onFail: (sheet: SheetName) => void };
export type SheetFiles = { signal: FrameRef | null; cover: FrameRef | null; riskUrl: string | null };
export type TakeSheets = {
  /** `ready` settles once the layers that are on are drawn; faint ones may come after the motion. */
  (sources: SheetSources): { sheets: Sheets; ready: Promise<unknown> } | null;
  /** Load the sheets that aren't on screen ahead of time (the pointer is on the button). */
  warm: (sources: SheetFiles) => void;
};

/** Where a phone starts: Havana to Hispaniola, centred on Cuba and Jamaica, with Miami at the top.
 *  A phone map is taller than wide, so the width (13° of longitude) sets the zoom. */
const PHONE_START: [[number, number], [number, number]] = [[-83.6, 14.1], [-70.6, 26.3]];

/** Where a wider screen starts: Cancún to just past Puerto Rico, centred on
 *  Jamaica (owner's screenshot, 2026-12-22). Whichever side is tighter sets
 *  the zoom, so Cancún and San Juan both stay in view on any wide window. */
const DESKTOP_START: [[number, number], [number, number]] = [[-88.2, 13.5], [-64.7, 22.5]];

const PHONE = "(max-width: 999px)";

export default function SargassumMap({ frame, detail = null, coastalUrl = null, showCoastal = false, onStatus, onSettled, onView, onZoomer, onSheets, full = false, focus = null }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Set once the map and its frame layer exist; used by the frame-swap effect.
  const showRef = useRef<((frame: FrameRef) => Promise<boolean>) | null>(null);
  const frameRef = useRef(frame);
  // Keep the newest callbacks without re-creating the map when they change.
  const callbacks = useRef({ onStatus, onSettled, onView, onZoomer, onSheets });
  const detailShowRef = useRef<((d: DetailFrame | null) => void) | null>(null);
  const coastalShowRef = useRef<((on: boolean) => void) | null>(null);
  const coastalRef = useRef({ url: coastalUrl, on: showCoastal });
  const detailRef = useRef(detail);
  const focusShowRef = useRef<((f: MapFocus | null) => void) | null>(null);
  const focusRef = useRef(focus);
  const wheelRef = useRef<(() => void) | null>(null);
  const resizeRef = useRef<(() => void) | null>(null);
  const fullRef = useRef(full);
  useEffect(() => {
    callbacks.current = { onStatus, onSettled, onView, onZoomer, onSheets };
    fullRef.current = full;
    detailRef.current = detail;
    coastalRef.current = { url: coastalUrl, on: showCoastal };
    frameRef.current = frame;
    focusRef.current = focus;
  });

  // The wheel zooms freely in full screen, and scrolls the page otherwise.
  useEffect(() => {
    wheelRef.current?.();
  }, [full]);

  // Into and out of full screen, the map takes its new size before the page is
  // painted. MapLibre does it by itself too, but a moment later: a visible jump.
  useLayoutEffect(() => {
    resizeRef.current?.();
  }, [full]);

  // Move to a focus place, or remove its rings.
  useEffect(() => {
    focusShowRef.current?.(focus);
  }, [focus]);

  // Show or hide NOAA's coastal risk lines, or swap in another day's or month's.
  useEffect(() => {
    coastalShowRef.current?.(showCoastal);
  }, [showCoastal, coastalUrl]);

  // Show or remove the full-detail image when it changes.
  useEffect(() => {
    detailShowRef.current?.(detail);
  }, [detail]);

  // Swap the image when the frame changes (after the map has started).
  useEffect(() => {
    showRef.current?.(frame)
      .catch((err) => { console.error("Couldn't show the frame:", err); return false; })
      .then((ok) => { if (frameRef.current === frame) callbacks.current.onSettled?.(frame.url, ok); }); // not if a newer one was asked for
  }, [frame]);

  useEffect(() => {
    let map: MapLibreMap | undefined;
    let coastalLoaded: string | null = null; // the beaching lines' URL now on the map
    // Colored images we've made, by data PNG URL, so replaying is instant.
    const cache = new Map<string, Promise<Loaded>>();
    let shown: { frame: FrameRef; rects: Rect[] } | undefined; // what's on screen
    const baselines = new Map<string, Promise<{ raw: Uint8Array; smooth: Uint8Array }>>(); // baseline codes by URL, raw and smoothed
    let frameReady = false;
    let stopped = false; // set when the component unmounts
    let wanted = frameRef.current; // the newest frame asked for
    const { west, south, east, north } = wanted.bounds;

    // The coastal mask (lib/coast.ts) for each image grid, from the same
    // land outline the map draws. If the outline can't load, the image fails
    // like any other missing file (the page must not show the coastal rim
    // while its legend says it's hidden); a later try fetches it again.
    let polys: Promise<ReturnType<typeof landPolygons>> | undefined;
    const landPolys = () => (polys ??= fetch("/data/land.geojson").then((r) => {
      if (!r.ok) throw new Error(`land.geojson: HTTP ${r.status}`);
      return r.json();
    }).then(landPolygons));
    const masks = new Map<string, Promise<Uint8Array>>();
    function maskFor(g: { bounds: Box; width: number; height: number }): Promise<Uint8Array> {
      const key = `${g.width}x${g.height}@${g.bounds.west},${g.bounds.south},${g.bounds.east},${g.bounds.north}`;
      let entry = masks.get(key);
      if (!entry) {
        entry = landPolys().then((p) => coastMaskFor(p, g));
        entry.catch((err) => {
          console.error("Couldn't build the coastal mask:", err);
          polys = undefined;
          masks.delete(key);
        });
        masks.set(key, entry);
      }
      return entry;
    }

    function load(f: FrameRef): Promise<Loaded> {
      let entry = cache.get(f.url);
      if (!entry) {
        entry = (async () => {
          // The coastal strip is cleared first, so its false glow
          // can't bleed outward, then painted the land color.
          const [codes, landMask] = await Promise.all([loadCodes(f.url, f.width, f.height), maskFor(f)]);
          const rects = coveredRects(f, codes, f.encoding.nodata);
          // The coastal strip only where the product has coverage.
          const mask = clipToRects(f, landMask, rects);
          // Cloud gaps: inside the coverage, but not the coastal strip.
          const inside = insideRects(f, rects);
          for (let i = 0; i < inside.length; i++) if (mask[i]) inside[i] = 0;
          // Clear the strip, close small no-data holes, then clear the strip
          // again so filled strip pixels can't feed the smoothing.
          const prep = (c: Uint8Array) =>
            applyMask(fillSmallGaps(applyMask(c, mask), f.width, f.height, f.encoding.nodata), mask);
          if (f.density) {
            // USF density is already a 5 km average, so it isn't smoothed.
            const pixels = colorize(applyMask(codes, mask), buildDensityLut(f.encoding));
            return { rects, url: await coloredImageUrl(paintMask(paintClouds(pixels, inside, f), mask), f) };
          }
          if (!f.baseline) {
            const smooth = smoothCodes(prep(codes), f.width, f.height, SMOOTH_SIGMA_DAILY, f.encoding.nodata);
            return { rects, url: await coloredImageUrl(paintMask(paintClouds(colorize(smooth, buildLut(f.encoding)), inside, f), mask), f) };
          }
          let base = baselines.get(f.baseline.url);
          if (!base) {
            base = loadCodes(f.baseline.url, f.width, f.height).then((raw) => ({
              raw,
              smooth: smoothCodes(prep(raw), f.width, f.height, SMOOTH_SIGMA_MONTHLY, f.encoding.nodata),
            }));
            base.catch(() => baselines.delete(f.baseline!.url));
            baselines.set(f.baseline.url, base);
          }
          const baseCodes = await base;
          const smooth = smoothCodes(prep(codes), f.width, f.height, SMOOTH_SIGMA_MONTHLY, f.encoding.nodata);
          const pixels = colorizeAnomaly(smooth, baseCodes.smooth, f.encoding, f.baseline.anomalyMax * SMOOTH_ANOMALY_GAIN);
          return { rects, url: await coloredImageUrl(paintMask(paintClouds(pixels, inside, f), mask), f) };
        })();
        entry.catch(() => cache.delete(f.url)); // let a later try fetch again
        cache.set(f.url, entry);
      }
      return entry;
    }

    function corners(f: FrameRef): [[number, number], [number, number], [number, number], [number, number]] {
      const b = f.bounds;
      return [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]];
    }

    async function start() {
      const maplibre = await import("maplibre-gl");
      if (stopped || !containerRef.current) return;
      // Where MapLibre finds its web worker: scripts/copy-maplibre-worker.mjs
      // puts it there before each build. This is a global setting, so setting
      // it again on a later mount is harmless.
      maplibre.setWorkerUrl(`/maplibre/maplibre-gl-worker.mjs?v=${maplibre.getVersion()}`);

      const phone = window.matchMedia(PHONE);
      map = new maplibre.Map({
        container: containerRef.current,
        style: {
          version: 8,
          sources: {},
          layers: [{ id: "nodata", type: "background", paint: { "background-color": OUTSIDE } }],
        },
        // Phones open closer in, on the Caribbean and Florida (owner, 2026-12-12),
        // and wider screens on the Caribbean from the Yucatán to Puerto Rico
        // (owner, 2026-12-17).
        bounds: phone.matches ? PHONE_START : DESKTOP_START,
        fitBoundsOptions: { padding: 8 },
        maxBounds: [[-115, -12], [-21, 50]],
        minZoom: 1,
        maxZoom: 9,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        fadeDuration: 0,
        hash: "map", // keeps the view in the address, e.g. #map=6/18.2/-66.4, so links can be shared
        attributionControl: false, // added below, for full screen only
      });
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      // Always flat, north up: takeSheets relies on it. A link can still ask for a
      // turned or tilted view (#map=zoom/lat/lng/bearing/pitch); keep its place only.
      const flatten = () => {
        if (map && (map.getBearing() !== 0 || map.getPitch() !== 0)) map.jumpTo({ bearing: 0, pitch: 0 });
      };
      flatten();
      map.on("moveend", flatten);
      // Credits on the map show only in full screen, where the page's own
      // credits are out of reach (globals.css).
      map.addControl(new maplibre.AttributionControl({
        compact: true,
        customAttribution: MAP_CREDITS
          .map((c) => `<a href="${c.url}" target="_blank" rel="noopener noreferrer">${c.name}</a>`)
          .join(" · "),
      }), "top-left");
      callbacks.current.onZoomer?.((step) => { if (step > 0) map?.zoomIn(); else map?.zoomOut(); });
      // On a wide screen the map spans the page, so a plain scroll over it
      // must scroll the page: zooming takes Ctrl or ⌘ with the wheel, or the
      // buttons. Phones keep one-finger panning.
      resizeRef.current = () => { if (!stopped) map?.resize().redraw(); };
      wheelRef.current = () => {
        if (stopped) return;
        if (fullRef.current || phone.matches) map?.cooperativeGestures.disable();
        else map?.cooperativeGestures.enable();
      };
      wheelRef.current();
      phone.addEventListener("change", wheelRef.current); // turned or resized across the two layouts

      // City labels: plain HTML markers, so they use the page's font and need
      // no glyph server. They ignore pointer events, so drags still pan the map.
      const cityMarkers = CITIES.map((city) => {
        const el = document.createElement("div");
        const left = city.side === "left";
        el.className = `city city-t${city.tier}${left ? " city-left" : ""}`;
        el.setAttribute("aria-hidden", "true");
        el.innerHTML = '<span class="city-dot"></span><span class="city-name"></span>';
        el.querySelector(".city-name")!.textContent = city.name;
        return { city, el, m: new maplibre.Marker({ element: el, anchor: left ? "right" : "left", offset: [left ? 3 : -3, 0] }).setLngLat([city.lon, city.lat]) };
      });
      // Show labels for this zoom, then hide any that would overlap one shown
      // before it (tier 1 first, then list order), so names never collide, and
      // any cut off at the map's edge.
      const showCities = () => {
        if (!map) return;
        const zoom = map.getZoom();
        const frame = map.getContainer().getBoundingClientRect();
        const placed: DOMRect[] = [];
        for (const { city, el } of cityMarkers) {
          el.style.display = cityVisible(city, zoom) ? "" : "none";
          if (el.style.display === "none") continue;
          const box = el.getBoundingClientRect();
          const pad = 3;
          const hits = placed.some((p) => box.left - pad < p.right && box.right + pad > p.left && box.top - pad < p.bottom && box.bottom + pad > p.top);
          const cut = box.left < frame.left || box.right > frame.right || box.top < frame.top || box.bottom > frame.bottom;
          if (hits || cut) el.style.display = "none"; // overlapping, or cut off at the map's edge
          else placed.push(box);
        }
      };

      map.on("load", async () => {
        if (!map) return;
        // Start with the full-screen credits folded; MapLibre opens them first.
        const credits = map.getContainer().querySelector(".maplibregl-ctrl-attrib");
        credits?.classList.remove("maplibregl-compact-show");
        credits?.removeAttribute("open");
        for (const { m } of cityMarkers) m.addTo(map);
        showCities();
        map.on("moveend", showCities);
        map.addSource("land", { type: "geojson", data: "/data/land.geojson" });
        map.addLayer({ id: "land", type: "fill", source: "land", paint: { "fill-color": LAND } });
        // The outline without the land file's straight clip edges (lib/coast.ts).
        map.addSource("coastline", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        landPolys().then((p) => {
          const src = map?.getSource("coastline") as import("maplibre-gl").GeoJSONSource | undefined;
          src?.setData({ type: "Feature", properties: {}, geometry: coastlines(p) });
        }).catch((err) => console.error("Couldn't draw the coastline:", err));
        map.addLayer({
          id: "coast",
          type: "line",
          source: "coastline",
          paint: { "line-color": COASTLINE, "line-width": 1 },
        });
        // Detailed land, filled in tile by tile when zoomed in (updateLand).
        map.addSource("land-detail", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "land-detail", type: "fill", source: "land-detail", filter: ["==", "$type", "Polygon"], layout: { visibility: "none" }, paint: { "fill-color": LAND } });
        map.addLayer({ id: "coast-detail", type: "line", source: "land-detail", filter: ["==", "$type", "LineString"], layout: { visibility: "none" }, paint: { "line-color": COASTLINE, "line-width": 1 } });
        map.on("moveend", updateLand);
        updateLand();

        const first = wanted;
        let loaded: Loaded;
        try {
          loaded = await load(first);
        } catch (err) {
          console.error("Couldn't load the frame:", err);
          if (!stopped) callbacks.current.onStatus("error");
          return;
        }
        if (stopped || !map) return;
        map.addSource("frame", { type: "image", url: loaded.url, coordinates: corners(first) });
        shown = { frame: first, rects: loaded.rects };
        // Insert the frame under the land, so land always covers it.
        map.addLayer(
          {
            id: "frame",
            type: "raster",
            source: "frame",
            paint: { "raster-resampling": "linear", "raster-fade-duration": 0 }, // smooth scaling (option C)
          },
          "land",
        );
        // A second frame layer, hidden, so a new day can fade in over the old
        // one (crossfade) instead of cutting.
        map.addSource("frame-b", { type: "image", url: loaded.url, coordinates: corners(first) });
        map.addLayer(
          { id: "frame-b", type: "raster", source: "frame-b", paint: { "raster-resampling": "linear", "raster-fade-duration": 0, "raster-opacity": 0 } },
          "frame",
        );
        frameReady = true;
        callbacks.current.onStatus("ready");
        showRef.current = show;
        callbacks.current.onSheets?.(Object.assign(takeSheets, { warm: warmSheets }));
        detailShowRef.current = showDetail;
        coastalShowRef.current = showCoastalLines;
        showCoastalLines(coastalRef.current.on);
        focusShowRef.current = showFocus;
        if (focusRef.current) showFocus(focusRef.current);
        if (detailRef.current) showDetail(detailRef.current);
        reportView();
        // The date may have changed while the map was starting.
        const latest = frameRef.current;
        const ok = latest === first || await show(latest).catch((err) => { console.error("Couldn't show the frame:", err); return false; });
        if (!stopped && frameRef.current === latest) callbacks.current.onSettled?.(latest.url, ok);
      });

      // Log every map error. Only show the "couldn't load" message if the
      // frame isn't up yet; a later hiccup shouldn't hide a working map.
      map.on("error", (event) => {
        console.error("Map error:", event.error ?? event);
        if (!stopped && !frameReady) callbacks.current.onStatus("error");
      });

      map.on("moveend", reportView);

    }

    // Two frame layers take turns: the new frame loads into the hidden one,
    // which fades in on top while the old one fades out. Each date still
    // comes to rest on its own real frame; the blend lasts only FADE_MS.
    let front = "frame"; // the visible layer (and source of the same name)
    let fadeUntil = 0; // when the current crossfade ends (performance.now())
    function setOpacity(id: string, opacity: number, duration: number, delay = 0) {
      map?.setPaintProperty(id, "raster-opacity-transition", { duration, delay });
      map?.setPaintProperty(id, "raster-opacity", opacity);
    }
    // Swap a layer's image and wait until MapLibre has it. False if it failed
    // to load (an error event for this source, or nothing within 3 s).
    function updateAndWait(id: string, url: string, coordinates: ReturnType<typeof corners>): Promise<boolean> {
      return new Promise((resolve) => {
        if (!map) return resolve(false);
        const m = map;
        const done = (ok: boolean) => { clearTimeout(timer); m.off("sourcedata", onData); m.off("error", onError); resolve(ok); };
        const onData = (e: import("maplibre-gl").MapSourceDataEvent) => {
          if (e.sourceId === id && e.sourceDataType === "metadata") done(true);
        };
        const onError = (e: import("maplibre-gl").ErrorEvent & { sourceId?: string }) => { if (e.sourceId === id) done(false); };
        const timer = setTimeout(() => done(false), 3000);
        m.on("sourcedata", onData);
        m.on("error", onError);
        try {
          (m.getSource(id) as import("maplibre-gl").ImageSource).updateImage({ url, coordinates });
        } catch (err) {
          console.error("Couldn't update the frame:", err);
          done(false);
        }
      });
    }

    // Show another frame. If several are asked for quickly (play), only the
    // newest one is drawn once it has loaded. False if this one wasn't drawn.
    async function show(f: FrameRef): Promise<boolean> {
      wanted = f;
      if (!frameReady) return false; // the load handler will show it
      const loaded = await load(f);
      if (stopped || !map || wanted !== f) return false;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!reduce && performance.now() < fadeUntil) {
        // A fade is still running: let it finish, then fade to the newest
        // frame asked for (frames skipped meanwhile, as when dragging the
        // slider, are dropped), so fades never stack or cut.
        await new Promise((r) => setTimeout(r, fadeUntil - performance.now()));
        if (stopped || !map || wanted !== f) return false;
      }
      if (reduce) {
        // Cut: reduced motion.
        const back = front === "frame" ? "frame-b" : "frame";
        setOpacity(front, 1, 0);
        setOpacity(back, 0, 0);
        fadeUntil = 0;
        (map.getSource(front) as import("maplibre-gl").ImageSource).updateImage({ url: loaded.url, coordinates: corners(f) });
      } else {
        const back = front === "frame" ? "frame-b" : "frame";
        const ok = await updateAndWait(back, loaded.url, corners(f));
        if (stopped || !map || wanted !== f) return false;
        if (!ok) {
          // Keep the last good frame; say so in the console.
          console.error("Couldn't draw the frame:", f.url);
          return false;
        }
        map.moveLayer(front, back); // old frame just under the new one
        setOpacity(back, 1, FADE_MS);
        // MapLibre eases both (cubic in-out). The old frame holds for the first
        // half, so the blend never shows the background through, then fades
        // where the new frame has no data.
        setOpacity(front, 0, FADE_MS / 2, FADE_MS / 2);
        front = back;
        fadeUntil = performance.now() + FADE_MS;
      }
      shown = { frame: f, rects: loaded.rects };
      callbacks.current.onStatus("ready");
      return true;
    }

    // The full-detail image: colored with the same scale, drawn above the
    // frame and below the land.
    let detailShown: DetailFrame | null = null;
    let detailUrl: string | undefined;
    function showDetail(d: DetailFrame | null) {
      if (!map) return;
      for (const id of ["detail", "detail-outline"]) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of ["detail", "detail-outline"]) if (map.getSource(id)) map.removeSource(id);
      if (detailUrl) URL.revokeObjectURL(detailUrl);
      detailUrl = undefined;
      detailShown = d;
      if (!d) return;
      maskFor(d).then(async (landMask) => {
        // The coastal strip only inside the coverage, as on the frame.
        const mask = clipToRects(d, landMask, shown?.rects ?? []);
        const lut = d.density ? buildDensityLut(d.encoding!) : buildLut(d.encoding ?? ENCODING);
        const url = await coloredImageUrl(paintMask(colorize(d.codes, lut), mask), d);
        if (stopped || !map || detailShown !== d) { URL.revokeObjectURL(url); return; }
        detailUrl = url;
        const b = d.bounds;
        map.addSource("detail", {
          type: "image",
          url,
          coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]],
        });
        map.addLayer(
          // Linear too: detail now loads by itself on zoom, so it scales smoothly
          // like the frame (its pixel values aren't blurred, only the scaling).
          { id: "detail", type: "raster", source: "detail", paint: { "raster-resampling": "linear", "raster-fade-duration": 0 } },
          "land",
        );
        // A thin paper outline marks where the detail is (paper, not brass:
        // brass is for data).
        map.addSource("detail-outline", {
          type: "geojson",
          data: {
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south], [b.west, b.north]] },
          },
        });
        map.addLayer({ id: "detail-outline", type: "line", source: "detail-outline", paint: { "line-color": "#f6f3ee", "line-width": 1, "line-dasharray": [3, 2] } });
      }).catch((err) => console.error("Couldn't draw the detail image:", err));
    }

    // NOAA's coastal risk ratings ("NOAA beaching risk"): lines along the
    // coast, above the land, Medium and High only (lib/layers.ts). Lightness
    // and width both rise with risk, so the levels read without color too.
    // Added the first time they're switched on.
    function showCoastalLines(on: boolean) {
      if (!map) return;
      const url = coastalRef.current.url;
      if (!url) {
        // No report for this day or month: hide the previous one's lines.
        for (const id of ["coastal-casing", "coastal"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
        return;
      }
      const source = map.getSource("coastal") as GeoJSONSource | undefined;
      if (source && on && coastalLoaded !== url) {
        source.setData(url); // another day or month (lib/layers.ts beachingUrl)
        coastalLoaded = url;
      }
      if (!source) {
        if (!on) return;
        map.addSource("coastal", { type: "geojson", data: url });
        coastalLoaded = url;
        const filter = [...BEACHING_FILTER] as unknown as FilterSpecification;
        // A dark casing under each line, 2 px wider, so the lines stay visible
        // over the bright (coral, pale yellow) parts of the map.
        map.addLayer({
          id: "coastal-casing",
          type: "line",
          source: "coastal",
          filter,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": LAND,
            "line-width": 3, // 1 px dark edge each side
          },
        });
        map.addLayer({
          id: "coastal",
          type: "line",
          source: "coastal",
          filter,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": ["match", ["get", "risk"], 1, RISK_COLORS[1], 2, RISK_COLORS[2], RISK_COLORS[3]],
            "line-width": 1, // as thin as the coastline (owner, 2026-12-18); color tells the levels apart
          },
        });
      }
      for (const id of ["coastal-casing", "coastal"]) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    }

    // The sheets that aren't on screen need files. Kept once loaded, so a menu
    // opened after warmSheets has them from its first frame.
    const sheetImages = new Map<string, HTMLImageElement>();
    const sheetRisks = new Map<string, GeoJSON.FeatureCollection>();
    async function sheetImage(f: FrameRef) {
      const { url } = await load(f);
      const image = new Image();
      image.src = url;
      await image.decode();
      if (sheetImages.size > 5) sheetImages.clear();
      sheetImages.set(f.url, image);
      return image;
    }
    async function sheetRisk(url: string) {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      const lines = await r.json() as GeoJSON.FeatureCollection;
      sheetRisks.set(url, lines);
      return lines;
    }
    function warmSheets({ signal, cover, riskUrl }: SheetFiles) {
      const ignore = () => {}; // opening the menu tries again, and says so if it fails
      for (const f of [signal, cover]) if (f && !sheetImages.has(f.url)) sheetImage(f).catch(ignore);
      if (riskUrl && !sheetRisks.has(riskUrl)) sheetRisk(riskUrl).catch(ignore);
    }

    // Picture each layer on its own, at the size and place now on screen.
    // Land and the data on screen are drawn by the map itself, by hiding the
    // other layers for one redraw each; it all happens before the browser
    // paints, so nothing flickers. The rest is drawn from its files: at once if
    // they're loaded or the layer is on, otherwise after the motion, so the work
    // can't make it stutter.
    function takeSheets({ signal, cover, riskUrl, on, onFail }: SheetSources): ReturnType<TakeSheets> {
      if (!map || !frameReady || !shown) return null;
      const m = map;
      const gl = m.getCanvas();
      // At most about 1.5 million pixels a sheet: big ones take the browser long
      // to pass to the graphics card, and the tilted sheets are drawn smaller anyway.
      const ratio = Math.min(gl.width / gl.clientWidth, Math.sqrt(1.5e6 / (gl.clientWidth * gl.clientHeight)));
      const blank = () => {
        const c = document.createElement("canvas");
        c.width = Math.round(gl.clientWidth * ratio);
        c.height = Math.round(gl.clientHeight * ratio);
        c.style.width = `${gl.clientWidth}px`;
        c.style.height = `${gl.clientHeight}px`;
        return c;
      };
      const sheets: Sheets = { land: blank(), cover: blank(), signal: blank(), risk: blank() };
      // Land shows through the data sheets, as it covers the data on the map.
      const cutLand = (c: HTMLCanvasElement) => {
        const g = c.getContext("2d")!;
        g.globalCompositeOperation = "destination-out";
        g.drawImage(sheets.land, 0, 0);
        g.globalCompositeOperation = "source-over";
      };
      // The data on screen can be pictured only if it's the frame asked for,
      // and not mid-crossfade; otherwise its sheet is drawn from its file.
      const onScreen = shown.frame;
      const settled = performance.now() >= fadeUntil;
      const pictured = !settled ? null : onScreen.url === signal.url ? "signal" : onScreen.url === cover?.url ? "cover" : null;

      const visible = m.getStyle().layers.map((l) => l.id).filter((id) => m.getLayoutProperty(id, "visibility") !== "none");
      const picture = (ids: string[], onto: HTMLCanvasElement) => {
        for (const id of visible) m.setLayoutProperty(id, "visibility", ids.includes(id) ? "visible" : "none");
        m.redraw();
        onto.getContext("2d")!.drawImage(gl, 0, 0, onto.width, onto.height);
      };
      try {
        picture(["land", "coast", "land-detail", "coast-detail"], sheets.land);
        if (pictured) {
          picture(["frame", "frame-b", "detail", "detail-outline"], sheets[pictured]);
          cutLand(sheets[pictured]);
        }
      } catch (err) {
        // The menu still opens; the whole map tilts in place of its sheets.
        console.error("Couldn't picture the map's layers:", err);
        return null;
      } finally {
        for (const id of visible) m.setLayoutProperty(id, "visibility", "visible");
        m.redraw();
      }

      const waits: Promise<unknown>[] = [];
      const FAINT_AFTER = window.matchMedia(PHONE).matches ? 1300 : 1900; // ms, past the opening motion in globals.css
      // Loads and draws one sheet.
      const drawLater = <T,>(name: SheetName, get: () => Promise<T>, draw: (file: T) => void) => {
        const begin = async () => { if (!stopped) draw(await get()); };
        if (on.includes(name)) waits.push(begin().catch(fail(name)));
        else setTimeout(() => begin().catch(fail(name)), FAINT_AFTER);
      };
      const fail = (name: SheetName) => (err: unknown) => {
        console.error(`Couldn't draw the ${name} sheet:`, err);
        if (!stopped) onFail(name);
      };
      for (const [name, f] of [["signal", signal], ["cover", cover]] as const) {
        if (!f || name === pictured) continue;
        const b = f.bounds;
        const a = m.project([b.west, b.north]), z = m.project([b.east, b.south]);
        const draw = (image: HTMLImageElement) => {
          sheets[name].getContext("2d")!.drawImage(image, a.x * ratio, a.y * ratio, (z.x - a.x) * ratio, (z.y - a.y) * ratio);
          cutLand(sheets[name]);
        };
        const ready = sheetImages.get(f.url);
        if (ready) draw(ready);
        else drawLater(name, () => sheetImage(f), draw);
      }
      if (riskUrl) {
        // Placed as the map is now, drawn when the file arrives: the map can change size meanwhile.
        const west = -98, north = 38, east = -38, south = 0; // any two corners do; these are the data's
        const project = freezeProjection({ west, north, east, south }, m.project([west, north]), m.project([east, south]));
        const draw = ({ features }: GeoJSON.FeatureCollection) => {
          if (stopped) return;
          const g = sheets.risk.getContext("2d")!;
          g.lineCap = g.lineJoin = "round";
          for (const [width, casing] of [[3, true], [1, false]] as const) {
            for (const risk of [2, 3] as const) {
              g.beginPath();
              for (const f of features) {
                if (f.properties?.risk !== risk) continue;
                const lines = f.geometry.type === "MultiLineString" ? f.geometry.coordinates : f.geometry.type === "LineString" ? [f.geometry.coordinates] : [];
                for (const line of lines) line.forEach((p, i) => {
                  const { x, y } = project(p);
                  if (i === 0) g.moveTo(x * ratio, y * ratio); else g.lineTo(x * ratio, y * ratio);
                });
              }
              g.strokeStyle = casing ? LAND : RISK_COLORS[risk];
              g.lineWidth = width * ratio;
              g.stroke();
            }
          }
        };
        const ready = sheetRisks.get(riskUrl);
        if (ready) draw(ready);
        else drawLater("risk", () => sheetRisk(riskUrl), draw);
      }
      return { sheets, ready: Promise.all(waits) };
    }

    // A focus place: a thin ring at the outer edge of the area its numbers
    // cover, and the map fitted to it. At that size the
    // full-detail image loads by itself (explorer.tsx).
    function showFocus(f: MapFocus | null) {
      if (!map) return;
      const data = f?.kind === "place" ? ringsGeoJSON(f) : { type: "FeatureCollection" as const, features: [] };
      const source = map.getSource("focus") as import("maplibre-gl").GeoJSONSource | undefined;
      if (source) source.setData(data);
      else {
        map.addSource("focus", { type: "geojson", data });
        map.addLayer({ id: "focus", type: "line", source: "focus", paint: { "line-color": "#f6f3ee", "line-width": 1, "line-dasharray": [2, 2] } });
      }
      if (!f) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (f.kind === "whole") {
        map.fitBounds([[west, south], [east, north]], { padding: 8, animate: !reduce });
        return;
      }
      const [, outer] = f.ringKm;
      const dLat = outer / 111.32;
      const dLon = dLat / Math.cos((f.lat * Math.PI) / 180);
      map.fitBounds([[f.lon - dLon, f.lat - dLat], [f.lon + dLon, f.lat + dLat]], { padding: 24, animate: !reduce, maxZoom: 9 });
    }

    function reportView() {
      if (!map) return;
      const b = map.getBounds();
      callbacks.current.onView?.({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
    }

    // Zoomed in (DETAIL_MIN_ZOOM and up), swap Natural Earth's land for the
    // GSHHG tiles around the view. The swap waits until every tile in view has
    // loaded, so land never blinks out; if a tile fails, Natural Earth stays.
    const landTiles = new Map<string, Promise<GeoJSON.Feature[]>>(); // by tile id; a failed tile is dropped so it's tried again
    let landIndex: Promise<Set<string>> | undefined;
    let landShown = ""; // tile ids now in the source
    let landSeq = 0;
    let landDetailOn = false;
    function setLandDetail(on: boolean) {
      if (!map || on === landDetailOn) return;
      landDetailOn = on;
      for (const id of ["land", "coast"]) map.setLayoutProperty(id, "visibility", on ? "none" : "visible");
      for (const id of ["land-detail", "coast-detail"]) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    }
    async function updateLand() {
      if (!map || stopped) return;
      const seq = ++landSeq;
      if (map.getZoom() < DETAIL_MIN_ZOOM) return setLandDetail(false);
      try {
        landIndex ??= fetch("/data/land-detail/index.json").then((r) => {
          if (!r.ok) throw new Error(`land-detail/index.json: HTTP ${r.status}`);
          return r.json();
        }).then((j: { cells: string[] }) => new Set(j.cells));
        const index = await landIndex;
        if (!map || stopped || seq !== landSeq) return;
        // The view plus a quarter of its size on each side, so a short pan
        // stays on loaded tiles.
        const b = map.getBounds();
        const padX = (b.getEast() - b.getWest()) / 4, padY = (b.getNorth() - b.getSouth()) / 4;
        const ids = cellsInView({ west: b.getWest() - padX, south: b.getSouth() - padY, east: b.getEast() + padX, north: b.getNorth() + padY }).filter((id) => index.has(id));
        for (const id of ids) {
          if (landTiles.has(id)) continue;
          const tile = fetch(`/data/land-detail/${id}.json`).then(async (r) => {
            if (!r.ok) throw new Error(`land-detail/${id}.json: HTTP ${r.status}`);
            return ((await r.json()) as GeoJSON.FeatureCollection).features;
          });
          tile.catch(() => landTiles.delete(id));
          landTiles.set(id, tile);
        }
        const features = (await Promise.all(ids.map((id) => landTiles.get(id)!))).flat();
        if (!map || stopped || seq !== landSeq) return;
        // Only the tiles around the view, so the map's worker re-reads a few
        // tiles after a pan, not every tile seen so far.
        const key = ids.join(",");
        if (key !== landShown) {
          (map.getSource("land-detail") as import("maplibre-gl").GeoJSONSource).setData({ type: "FeatureCollection", features });
          landShown = key;
        }
        if (map.getZoom() >= DETAIL_MIN_ZOOM) setLandDetail(true);
      } catch (err) {
        if (stopped) return;
        console.error("Couldn't load the detailed coastline; keeping Natural Earth:", err);
        landIndex = undefined; // try again on the next move
        if (seq === landSeq) setLandDetail(false);
      }
    }

    start().catch((err) => {
      console.error("The map couldn't start:", err); // e.g. no WebGL
      if (!stopped) callbacks.current.onStatus("error");
    });

    return () => {
      stopped = true;
      showRef.current = null;
      wheelRef.current = null;
      resizeRef.current = null;
      callbacks.current.onZoomer?.(null);
      callbacks.current.onSheets?.(null);
      map?.remove();
      detailShowRef.current = null;
      if (detailUrl) URL.revokeObjectURL(detailUrl);
      for (const entry of cache.values()) entry.then((l) => URL.revokeObjectURL(l.url), () => {});
    };
  }, []);

  return <div ref={containerRef} className="map" />;
}

/** A circle of the focus place's outer ring radius, 64 points. */
function ringsGeoJSON(f: Extract<MapFocus, { kind: "place" }>): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const kmPerDegLat = 111.32;
  const km = f.ringKm[1];
  const cos = Math.cos((f.lat * Math.PI) / 180);
  return {
    type: "FeatureCollection",
    features: [{
      type: "Feature",
      properties: {},
      geometry: {
        type: "LineString",
        coordinates: Array.from({ length: 65 }, (_, i) => {
          const a = (i / 64) * 2 * Math.PI;
          return [f.lon + (km * Math.sin(a)) / (kmPerDegLat * cos), f.lat + (km * Math.cos(a)) / kmPerDegLat];
        }),
      },
    }],
  };
}


/** Turn colored pixels into a URL MapLibre can load. */
async function coloredImageUrl(pixels: Uint8ClampedArray, frame: { width: number; height: number }): Promise<string> {
  // Encoded in JavaScript, not with a canvas: Safari can add noise to canvas
  // output (fingerprinting protection), which would speckle the map.
  const png = encode({ width: frame.width, height: frame.height, data: pixels, channels: 4, depth: 8 }, { zlib: { level: 1 } }); // fast over small
  return URL.createObjectURL(new Blob([png as BlobPart], { type: "image/png" }));
}
