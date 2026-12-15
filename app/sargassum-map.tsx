"use client";

// The map: MapLibre with no outside tiles. Layers, bottom to top:
//   outside coverage (solid charcoal) → striped charcoal inside the product's
//   coverage boxes (lib/coverage.ts), so no data there means cloud → the shown
//   frame → land → coastline (Natural Earth zoomed out; GSHHG tiles from
//   zoom 7, lib/land-detail.ts),
//   with city labels (HTML markers, lib/cities.ts) on top.
// The `frame` prop can change (slider, play); the map stays and only the
// image is swapped.
// The frame is a grayscale "data PNG"; we color it here with the lookup
// table from lib/frame.ts and hand MapLibre the colored copy.

import "maplibre-gl/dist/maplibre-gl.css";

import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import { useEffect, useRef } from "react";

import { CITIES, cityVisible } from "@/lib/cities";
import { MAP_CREDITS } from "@/lib/credits";
import { applyMask, coastMaskFor, landPolygons, paintMask } from "@/lib/coast";
import { loadCodes } from "./load-codes";
import { clipToRects, coveredRects, inRects, rectsGeoJSON, type Rect } from "@/lib/coverage";
import { ENCODING, type Box, type DetailFrame } from "@/lib/detail";
import { DETAIL_MIN_ZOOM, cellsInView } from "@/lib/land-detail";
import {
  RISK_COLORS, SMOOTH_ANOMALY_GAIN, SMOOTH_SIGMA_DAILY, SMOOTH_SIGMA_MONTHLY,
  buildDensityLut, buildLut, colorize, colorizeAnomaly, pixelAt, smoothCodes, type Encoding, type FrameRef,
} from "@/lib/frame";

export type Reading =
  | { kind: "land"; lng: number; lat: number }
  | { kind: "nodata"; lng: number; lat: number } // inside coverage: for example cloud
  | { kind: "outside"; lng: number; lat: number } // outside the product's coverage in this frame
  | { kind: "coast"; lng: number; lat: number } // within 10 km of land (lib/coast.ts)
  | { kind: "value"; lng: number; lat: number; code: number; baseCode?: number; fine?: { enc: Encoding } }; // fine: a USF 1 km pixel

export type MapStatus = "loading" | "ready" | "error";

// A place picked above the map: the map fits and draws its outer ring. The
// inner edge isn't a circle: it's the strip within ringKm[0] of any land,
// which the map already paints slate. "whole" zooms back out to the frame.
// `at` changes on every pick, so picking the same place again moves back to it.
export type MapFocus =
  | { kind: "place"; name: string; lon: number; lat: number; ringKm: [number, number]; at: number }
  | { kind: "whole"; at: number };

const WATER = "#0b0d2e"; // calm water, the bottom of the color scale
const LAND = "#2e2f2b"; // warm gray, a step lighter than the page ink, distinct from navy water
const FRAME_LINE = "#5b5d58";
// No data: neutral charcoal (no blue, so it can't read as calm water), darker
// than land. Solid outside the product's coverage; with paper stripes at 30%
// inside it (for example cloud).
const GAP_BASE = [0x17, 0x18, 0x1b] as const;
const FADE_MS = 750; // crossfade between frames, eased in and out (instant with reduced motion)
const OUTSIDE = "#17181b"; // GAP_BASE
const HATCH_LINE = [0xf6, 0xf3, 0xee, 0.3] as const; // paper at 30%

type Props = {
  frame: FrameRef;
  detail?: DetailFrame | null; // full-detail image for a small area, drawn on top
  coastalUrl?: string | null; // NOAA coastal risk lines (GeoJSON); drawn when showCoastal
  showCoastal?: boolean;
  onView?: (view: Box) => void; // the visible area, after each move
  onReading: (reading: Reading) => void;
  onStatus: (status: MapStatus) => void;
  focus?: MapFocus | null;
};

type Loaded = { codes: Uint8Array; baseCodes?: Uint8Array; mask: Uint8Array; rects: Rect[]; url: string };

/** Where a phone starts: the Yucatán to Hispaniola, centred on Cuba and Jamaica.
 *  A phone map is taller than wide, so the width (16° of longitude) sets the zoom. */
const PHONE_START: [[number, number], [number, number]] = [[-85, 12], [-69, 27]];

export default function SargassumMap({ frame, detail = null, coastalUrl = null, showCoastal = false, onReading, onStatus, onView, focus = null }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Set once the map and its frame layer exist; used by the frame-swap effect.
  const showRef = useRef<((frame: FrameRef) => Promise<void>) | null>(null);
  const frameRef = useRef(frame);
  // Keep the newest callbacks without re-creating the map when they change.
  const callbacks = useRef({ onReading, onStatus, onView });
  const detailShowRef = useRef<((d: DetailFrame | null) => void) | null>(null);
  const coastalShowRef = useRef<((on: boolean) => void) | null>(null);
  const coastalRef = useRef({ url: coastalUrl, on: showCoastal });
  const detailRef = useRef(detail);
  const focusShowRef = useRef<((f: MapFocus | null) => void) | null>(null);
  const focusRef = useRef(focus);
  useEffect(() => {
    callbacks.current = { onReading, onStatus, onView };
    detailRef.current = detail;
    coastalRef.current = { url: coastalUrl, on: showCoastal };
    frameRef.current = frame;
    focusRef.current = focus;
  });

  // Move to a focus place, or remove its rings.
  useEffect(() => {
    focusShowRef.current?.(focus);
  }, [focus]);

  // Show or hide NOAA's coastal risk lines.
  useEffect(() => {
    coastalShowRef.current?.(showCoastal);
  }, [showCoastal]);

  // Show or remove the full-detail image when it changes.
  useEffect(() => {
    detailShowRef.current?.(detail);
  }, [detail]);

  // Swap the image when the frame changes (after the map has started).
  useEffect(() => {
    showRef.current?.(frame).catch((err) => console.error("Couldn't show the frame:", err));
  }, [frame]);

  useEffect(() => {
    let map: MapLibreMap | undefined;
    let marker: Marker | undefined;
    // Colored images we've made, by data PNG URL, so replaying is instant.
    const cache = new Map<string, Promise<Loaded>>();
    let shown: { frame: FrameRef; codes: Uint8Array; baseCodes?: Uint8Array; mask: Uint8Array; rects: Rect[] } | undefined; // what's on screen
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
    const masks = new Map<string, Promise<Uint8Array>>();
    function maskFor(g: { bounds: Box; width: number; height: number }): Promise<Uint8Array> {
      const key = `${g.width}x${g.height}@${g.bounds.west},${g.bounds.south},${g.bounds.east},${g.bounds.north}`;
      let entry = masks.get(key);
      if (!entry) {
        polys ??= fetch("/data/land.geojson").then((r) => {
          if (!r.ok) throw new Error(`land.geojson: HTTP ${r.status}`);
          return r.json();
        }).then(landPolygons);
        entry = polys.then((p) => coastMaskFor(p, g));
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
          // `codes` stay raw for tap readings; only the colored picture is
          // smoothed. The coastal strip is cleared first, so its false glow
          // can't bleed outward, then painted slate.
          const [codes, landMask] = await Promise.all([loadCodes(f.url, f.width, f.height), maskFor(f)]);
          const rects = coveredRects(f, codes, f.encoding.nodata);
          // The slate coastal strip only where the product has coverage.
          const mask = clipToRects(f, landMask, rects);
          if (f.density) {
            // USF density is already a 5 km average, so it isn't smoothed.
            const pixels = colorize(applyMask(codes, mask), buildDensityLut(f.encoding));
            return { codes, mask, rects, url: await coloredImageUrl(paintMask(pixels, mask), f) };
          }
          if (!f.baseline) {
            const smooth = smoothCodes(applyMask(codes, mask), f.width, f.height, SMOOTH_SIGMA_DAILY, f.encoding.nodata);
            return { codes, mask, rects, url: await coloredImageUrl(paintMask(colorize(smooth, buildLut(f.encoding)), mask), f) };
          }
          let base = baselines.get(f.baseline.url);
          if (!base) {
            base = loadCodes(f.baseline.url, f.width, f.height).then((raw) => ({
              raw,
              smooth: smoothCodes(applyMask(raw, mask), f.width, f.height, SMOOTH_SIGMA_MONTHLY, f.encoding.nodata),
            }));
            base.catch(() => baselines.delete(f.baseline!.url));
            baselines.set(f.baseline.url, base);
          }
          const baseCodes = await base;
          const smooth = smoothCodes(applyMask(codes, mask), f.width, f.height, SMOOTH_SIGMA_MONTHLY, f.encoding.nodata);
          const pixels = colorizeAnomaly(smooth, baseCodes.smooth, f.encoding, f.baseline.anomalyMax * SMOOTH_ANOMALY_GAIN);
          return { codes, baseCodes: baseCodes.raw, mask, rects, url: await coloredImageUrl(paintMask(pixels, mask), f) };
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

      map = new maplibre.Map({
        container: containerRef.current,
        style: {
          version: 8,
          sources: {},
          layers: [{ id: "outside", type: "background", paint: { "background-color": OUTSIDE } }],
        },
        // Phones open closer in, on the Caribbean and Florida (owner, 2026-12-12);
        // "Whole map" in the place picker still zooms out to the whole frame.
        bounds: window.matchMedia("(max-width: 999px)").matches ? PHONE_START : [[west, south], [east, north]],
        fitBoundsOptions: { padding: 8 },
        maxBounds: [[-115, -12], [-21, 50]],
        minZoom: 1,
        maxZoom: 9,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        fadeDuration: 0,
        hash: "map", // keeps the view in the address, e.g. #map=6/18.2/-66.4, so links can be shared
        attributionControl: {
          compact: true,
          customAttribution: MAP_CREDITS
            .map((c) => `<a href="${c.url}" target="_blank" rel="noopener noreferrer">${c.name}</a>`)
            .join(" · "),
        },
      });
      map.touchZoomRotate.disableRotation();
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");

      const ring = document.createElement("div");
      ring.className = "tap-marker";
      marker = new maplibre.Marker({ element: ring });

      // City labels: plain HTML markers, so they use the page's font and need
      // no glyph server. They ignore taps, so a tap still reads the map.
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
        for (const { m } of cityMarkers) m.addTo(map);
        showCities();
        map.on("moveend", showCities);
        map.addImage("hatch", hatchPattern(), { pixelRatio: 2 });
        // Stripes inside the coverage boxes; filled in once the frame loads.
        map.addSource("coverage", { type: "geojson", data: rectsGeoJSON([]) });
        map.addLayer({ id: "coverage-hatch", type: "fill", source: "coverage", paint: { "fill-pattern": "hatch", "fill-antialias": false } });
        map.addSource("land", { type: "geojson", data: "/data/land.geojson" });
        map.addLayer({ id: "land", type: "fill", source: "land", paint: { "fill-color": LAND } });
        map.addLayer({
          id: "coast",
          type: "line",
          source: "land",
          paint: { "line-color": FRAME_LINE, "line-width": 0.75 },
        });
        // Detailed land, filled in tile by tile when zoomed in (updateLand).
        map.addSource("land-detail", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "land-detail", type: "fill", source: "land-detail", filter: ["==", "$type", "Polygon"], layout: { visibility: "none" }, paint: { "fill-color": LAND } });
        map.addLayer({ id: "coast-detail", type: "line", source: "land-detail", filter: ["==", "$type", "LineString"], layout: { visibility: "none" }, paint: { "line-color": FRAME_LINE, "line-width": 0.75 } });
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
        setCoverage(loaded.rects);
        shown = { frame: first, codes: loaded.codes, baseCodes: loaded.baseCodes, mask: loaded.mask, rects: loaded.rects };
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
        detailShowRef.current = showDetail;
        coastalShowRef.current = showCoastalLines;
        showCoastalLines(coastalRef.current.on);
        focusShowRef.current = showFocus;
        if (focusRef.current) showFocus(focusRef.current);
        if (detailRef.current) showDetail(detailRef.current);
        reportView();
        if (wanted !== first) await show(wanted);
      });

      // Log every map error. Only show the "couldn't load" message if the
      // frame isn't up yet; a later hiccup shouldn't hide a working map.
      map.on("error", (event) => {
        console.error("Map error:", event.error ?? event);
        if (!stopped && !frameReady) callbacks.current.onStatus("error");
      });

      map.on("moveend", reportView);

      // A tap (or click) gives a reading for that spot.
      map.on("click", (event) => {
        read(event.lngLat.lng, event.lngLat.lat, event.point);
      });

      // Keyboard: Enter or Space reads the centre of the map.
      map.getCanvas().addEventListener("keydown", (event) => {
        if (!map || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        const centre = map.getCenter();
        read(centre.lng, centre.lat, map.project(centre));
      });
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
    // newest one is drawn once it has loaded.
    async function show(f: FrameRef) {
      wanted = f;
      if (!frameReady) return; // the load handler will show it
      const loaded = await load(f);
      if (stopped || !map || wanted !== f) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!reduce && performance.now() < fadeUntil) {
        // A fade is still running: let it finish, then fade to the newest
        // frame asked for (frames skipped meanwhile, as when dragging the
        // slider, are dropped), so fades never stack or cut.
        await new Promise((r) => setTimeout(r, fadeUntil - performance.now()));
        if (stopped || !map || wanted !== f) return;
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
        if (stopped || !map || wanted !== f) return;
        if (!ok) {
          // Keep the last good frame and its readings; say so in the console.
          console.error("Couldn't draw the frame:", f.url);
          return;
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
      setCoverage(loaded.rects);
      shown = { frame: f, codes: loaded.codes, baseCodes: loaded.baseCodes, mask: loaded.mask, rects: loaded.rects };
      callbacks.current.onStatus("ready");
    }

    // Stripe the coverage boxes for this frame (skipped when they are the same).
    let coverageKey = "";
    function setCoverage(rects: Rect[]) {
      const key = JSON.stringify(rects);
      const source = map?.getSource("coverage") as import("maplibre-gl").GeoJSONSource | undefined;
      if (!source || key === coverageKey) return;
      coverageKey = key;
      source.setData(rectsGeoJSON(rects));
    }

    // The full-detail image: colored with the same scale, drawn above the
    // frame and below the land.
    let detailShown: DetailFrame | null = null;
    let detailMask: Uint8Array | null = null; // detailShown's coastal mask, once drawn
    let detailUrl: string | undefined;
    function showDetail(d: DetailFrame | null) {
      if (!map) return;
      for (const id of ["detail", "detail-outline"]) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of ["detail", "detail-outline"]) if (map.getSource(id)) map.removeSource(id);
      if (detailUrl) URL.revokeObjectURL(detailUrl);
      detailUrl = undefined;
      detailShown = d;
      detailMask = null;
      if (!d) return;
      maskFor(d).then(async (landMask) => {
        // The coastal strip only inside the coverage, as on the frame.
        const mask = clipToRects(d, landMask, shown?.rects ?? []);
        const lut = d.density ? buildDensityLut(d.encoding!) : buildLut(d.encoding ?? ENCODING);
        const url = await coloredImageUrl(paintMask(colorize(d.codes, lut), mask), d);
        if (stopped || !map || detailShown !== d) { URL.revokeObjectURL(url); return; }
        detailMask = mask;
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

    // NOAA's coastal risk ratings: lines along the coast, above the land.
    // Lightness and width both rise with risk, so the levels read without
    // color too. Added the first time they're switched on.
    function showCoastalLines(on: boolean) {
      if (!map) return;
      const url = coastalRef.current.url;
      if (!url) return;
      if (!map.getSource("coastal")) {
        if (!on) return;
        map.addSource("coastal", { type: "geojson", data: url });
        // A dark casing under each line, 2 px wider, so the lines stay visible
        // over bright (coral, pale yellow) parts of the map.
        map.addLayer({
          id: "coastal-casing",
          type: "line",
          source: "coastal",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": WATER,
            "line-width": ["interpolate", ["linear"], ["zoom"], 3, ["match", ["get", "risk"], 1, 3.5, 2, 4.5, 5.5], 8, ["match", ["get", "risk"], 1, 5, 2, 7, 9]],
          },
        });
        map.addLayer({
          id: "coastal",
          type: "line",
          source: "coastal",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": ["match", ["get", "risk"], 1, RISK_COLORS[1], 2, RISK_COLORS[2], RISK_COLORS[3]],
            "line-width": ["interpolate", ["linear"], ["zoom"], 3, ["match", ["get", "risk"], 1, 1.5, 2, 2.5, 3.5], 8, ["match", ["get", "risk"], 1, 3, 2, 5, 7]],
          },
        });
      }
      for (const id of ["coastal-casing", "coastal"]) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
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

    function read(lng: number, lat: number, point: { x: number; y: number }) {
      // Ignore taps until the frame has loaded, so we never say "no data" by mistake.
      if (!map || !marker || !shown || !frameReady) return;
      const { frame: f, codes, baseCodes, rects } = shown;
      marker.setLngLat([lng, lat]).addTo(map);
      const landLayers = ["land", "land-detail"].filter((id) => map!.getLayer(id));
      const onLand = landLayers.length > 0 && map.queryRenderedFeatures([point.x, point.y], { layers: landLayers }).length > 0;
      // Inside the full-detail area, read the detailed value instead. A detail
      // pixel can be "no data" (e.g. a small cloud) even where the coarser frame
      // shows a value: the frame samples one cell in four, so the detail wins.
      const dpix = detailShown && detailMask ? pixelAt(detailShown, lng, lat) : null;
      // Outside the coverage boxes, unless the full-detail image has data there.
      const detailHasData = detailShown && dpix ? detailShown.codes[dpix.y * detailShown.width + dpix.x] !== 0 : false;
      if (!onLand && !detailHasData && !inRects(rects, lng, lat)) {
        callbacks.current.onReading({ kind: "outside", lng, lat });
        return;
      }
      if (!onLand && detailShown && detailMask && dpix) {
        const i = dpix.y * detailShown.width + dpix.x;
        const code = detailShown.codes[i];
        const fine = detailShown.density ? { enc: detailShown.encoding! } : undefined;
        callbacks.current.onReading(detailMask[i] ? { kind: "coast", lng, lat } : code === 0 ? { kind: "nodata", lng, lat } : { kind: "value", lng, lat, code, fine });
        return;
      }
      const pixel = pixelAt(f, lng, lat);
      let reading: Reading;
      if (onLand) reading = { kind: "land", lng, lat };
      else if (pixel && shown.mask[pixel.y * f.width + pixel.x]) reading = { kind: "coast", lng, lat };
      else if (!pixel || codes[pixel.y * f.width + pixel.x] === 0) reading = { kind: "nodata", lng, lat };
      else {
        const i = pixel.y * f.width + pixel.x;
        const baseCode = baseCodes?.[i];
        // In History, a pixel with no usual level (no baseline) has nothing to compare with.
        if (baseCodes && !baseCode) reading = { kind: "nodata", lng, lat };
        else reading = { kind: "value", lng, lat, code: codes[i], baseCode };
      }
      callbacks.current.onReading(reading);
    }

    start().catch((err) => {
      console.error("The map couldn't start:", err); // e.g. no WebGL
      if (!stopped) callbacks.current.onStatus("error");
    });

    return () => {
      stopped = true;
      showRef.current = null;
      marker?.remove();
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
  const canvas = document.createElement("canvas");
  canvas.width = frame.width;
  canvas.height = frame.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D canvas");
  context.putImageData(new ImageData(new Uint8ClampedArray(pixels), frame.width, frame.height), 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Couldn't make the colored image");
  return URL.createObjectURL(blob);
}

/** A 16 x 16 tile (8 x 8 on screen): neutral charcoal with one diagonal paper
 * line, so no-data sea is clearly told apart from calm (navy) water. */
function hatchPattern(): ImageData {
  const size = 16;
  const data = new Uint8ClampedArray(size * size * 4);
  const base = [...GAP_BASE];
  const [pr, pg, pb, alpha] = HATCH_LINE;
  const line = [pr, pg, pb].map((c, k) => Math.round(base[k] + (c - base[k]) * alpha));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const onLine = (x + y) % size < 2; // a 2-pixel (1 on screen) diagonal
      data.set([...(onLine ? line : base), 255], (y * size + x) * 4);
    }
  }
  return new ImageData(data, size, size);
}
