"use client";

// The map of the traps off La Parguera (Ground truth section): MapLibre with no
// outside tiles. Bottom to top: one picture of the sea floor, land and mangroves
// (pipeline/parguera.py), a sharper one once zoomed in, the shoreline, and then
// plain HTML, so it can use the page's font: a circle per trap with its number,
// and place names. Nothing is estimated between traps. It opens on the traps;
// zoomed out, it shows the southwest coast with a box around them.

import "maplibre-gl/dist/maplibre-gl.css";

import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap, Popup } from "maplibre-gl";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  formatKg, homeView, nearestTrap, overlap, placeLabels, placeNames, placeTip, trapRadius, trapScale,
  type BaseMap, type Bounds, type Box, type Mark, type Reading, type Station,
} from "@/lib/traps";
import { ZoomInIcon, ZoomOutIcon } from "./icons";

/** What the map opens on: every trap, with room for the biggest circles. */
const FOCUS: Bounds = [-67.086, 17.934, -66.9913, 17.978];
/** As far out as it zooms: the southwest coast, from Mayagüez to Ponce. */
const COAST: Bounds = [-67.31, 17.84, -66.55, 18.28];
const COASTLINE: Bounds = [-67.55, 17.65, -66.25, 18.55]; // just inside what coast.json covers, so its cut edges never show
const FAR = 1.5; // zoom levels out from the opening view at which the traps are too close together for their numbers
const SHARP = 13.4; // zoom, plus one for every doubling of the screen's pixels, at which the first picture turns soft
const SMALLEST = 3; // px: a tiny catch still shows
const SOLID = 4; // px: circles smaller than this are one solid color, so they don't look like the rings for 0

// Place names, the ones that matter most first. Reefs carry CARICOOS's own names for
// the traps on them; each name sits beside its reef, away from the traps' (south) side.
type Place = { name: string; lon: number; lat: number; kind?: "sea" | "town" | "land"; from?: number; on?: "far" | "both" }; // on: near the traps, unless it says otherwise
const PLACES: Place[] = [
  { name: "La Parguera", lon: -67.0455, lat: 17.9752, kind: "town", on: "both" },
  { name: "Corral", lon: -67.0098, lat: 17.9499 },
  { name: "San Cristóbal", lon: -67.0765, lat: 17.9476 },
  { name: "Media Luna", lon: -67.0435, lat: 17.9434 },
  { name: "Enrique", lon: -67.0445, lat: 17.9586 },
  { name: "Laurel", lon: -67.0575, lat: 17.9474 },
  { name: "Monsio José", lon: -67.0675, lat: 17.9688 },
  { name: "Caribbean Sea", lon: -67.0275, lat: 17.932, kind: "sea" },
  { name: "Isla Magueyes", lon: -67.0425, lat: 17.9666, from: 12.4 },
  { name: "Godo", lon: -67.0478, lat: 17.9681, from: 12.4 },
  { name: "Puerto Rico", lon: -66.86, lat: 18.15, kind: "land", on: "far" },
  { name: "Caribbean Sea", lon: -66.83, lat: 17.86, kind: "sea", on: "far" },
];
const CITIES: [string, number, number][] = [
  ["Mayagüez", -67.14, 18.201], ["Ponce", -66.614, 18.011], ["Cabo Rojo", -67.146, 18.087], ["San Germán", -67.045, 18.081], ["Guánica", -66.908, 17.972],
];

// Puerto Rico, 100 x 24, from the site's Natural Earth outline (public/data/land.geojson),
// and where a longitude and a latitude fall on it.
const INSET = { x: (lon: number) => 25.5 + (lon + 67.27) * 36, y: (lat: number) => 22.2 - (lat - 17.956) * 37.86 };
const INSET_BOX = [25.2, 0, 73.4, 26]; // left, top, width, height
const PUERTO_RICO = "M84.5 9.9L84.5 7.8L84.9 6L83.3 6.6L82.1 6.4L81.2 5.6L80 5.6L78.7 4.4L77.9 4.9L76.6 3.9L74.7 3.1L74 3.5L71.6 2.9L70.8 3.7L66.9 2.5L67.1 3.7L64.7 2.6L63.8 2.8L62 2.2L60.3 2.7L57.4 1.8L54.5 2.5L52.9 2L50.1 2.1L48.1 1.6L44.2 2.1L42.3 1.6L38.6 2.1L34.8 1.3L33.5 .7L31.5 .6L29.7 1.2L29.1 2.1L29.5 4.5L27.4 5.8L25.5 6.7L26.8 9.1L28.2 9.4L29.6 13.2L29 13.8L28.6 17.8L27.9 19.1L29.2 19.9L27.6 20.7L27.6 21.7L31.2 22.3L32.8 21.5L35.8 21.8L37.1 23L38 22.3L40.2 22.3L43.7 21.1L45.1 21.1L46.4 21.5L48 21.3L49.9 21.8L51.1 21.3L54.4 20.7L55.5 21.8L56.9 22.5L58 21.8L59.8 21.6L60.7 22.5L62.5 22.8L63.7 22.1L64.2 23.2L65.4 23.1L67.4 22L69.5 21.8L70.6 21.4L73.4 21.6L75.3 20.9L77.3 19.5L77 18.3L78.7 17.2L78.8 16.1L80.6 13.5L84.2 12.2L85.9 11.7L84.4 10.3ZM94.7 16.1L96 15.3L94.6 14.5L92.8 14L90 14.5L88.5 15.5L86.3 15.8L86.8 16.9L90.4 16.9L94.4 15.8ZM97.2 9.9L98 8.2L96 7.6L95.1 7.7Z";

type Props = {
  base: BaseMap;
  readings: Reading[]; // what to draw now
  picked: string | null; // the trap chosen, on the map or in the list
  pointed: string | null; // the trap under the mouse; shown instead while it's there
  note: (reading: Reading) => string; // the second line of its box
  onPoint: (id: string | null) => void; // the mouse is over a trap (or none)
  onPick: (id: string | null) => void; // a trap was tapped (or the water around)
  children: ReactNode; // the note under the map
};

export default function TrapMap(props: Props) {
  const { base, readings, children } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const latest = useRef(props);
  const drawRef = useRef<(() => void) | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [scale, setScale] = useState(trapScale(0));
  const [zoom, setZoom] = useState({ in: true, out: true }); // which zoom buttons still do something
  const [area, setArea] = useState({ x: INSET.x(-67.0387) - 3, y: 20, w: 6, h: 4, far: false }); // what the map shows, on the corner map
  const farRef = useRef(false);
  const goRef = useRef<((step: 1 | -1 | "home") => void) | null>(null);

  useEffect(() => {
    latest.current = props;
    drawRef.current?.();
  });

  // A trap picked in the list while the map shows somewhere else, or the whole coast: bring it into view.
  const { picked } = props;
  useEffect(() => {
    const trap = latest.current.readings.find((r) => r.station.id === picked)?.station;
    const map = mapRef.current;
    if (!trap || !map) return;
    if (farRef.current) goRef.current?.("home");
    else if (!map.getBounds().contains([trap.lon, trap.lat])) map.easeTo({ center: [trap.lon, trap.lat] });
  }, [picked]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let stopped = false;
    let map: MapLibreMap | undefined;

    async function start(box: HTMLDivElement) {
      const maplibre = await import("maplibre-gl");
      if (stopped) return;
      maplibre.setWorkerUrl(`/maplibre/maplibre-gl-worker.mjs?v=${maplibre.getVersion()}`); // as in sargassum-map.tsx
      const picture = (p: BaseMap["overview"]) => {
        const [w, s, e, n] = p.bounds;
        const corners: [[number, number], [number, number], [number, number], [number, number]] = [[w, n], [e, n], [e, s], [w, s]];
        return { type: "image" as const, url: `/data/parguera/${p.file}`, coordinates: corners };
      };
      const stations = latest.current.readings.map((r) => r.station); // the same traps in both views
      const views = () => ({
        home: homeView(box.clientWidth, box.clientHeight, FOCUS, base.overview.bounds),
        coast: homeView(box.clientWidth, box.clientHeight, COAST, COASTLINE),
      });
      let coastFailed = false; // then the map stays near the traps
      let { home, coast } = views();
      const isFar = () => m.getZoom() < home.zoom - FAR;
      const frame = () => { // the box around the opening view, drawn when zoomed out
        const [w, s, e, n] = home.bounds;
        return { type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: [[w, n], [e, n], [e, s], [w, s], [w, n]] } };
      };
      const m = map = mapRef.current = new maplibre.Map({
        container: box,
        style: {
          version: 8,
          sources: {
            coast: { type: "geojson", data: "/data/parguera/coast.json" }, wide: picture(base.wide), overview: picture(base.overview),
            outline: { type: "geojson", data: "/data/parguera/outline.json" }, frame: { type: "geojson", data: frame() },
          },
          layers: [
            { id: "ground", type: "background", paint: { "background-color": "#0f2529" } },
            { id: "coast-land", type: "fill", source: "coast", paint: { "fill-color": base.land, "fill-antialias": false } },
            { id: "coast-line", type: "line", source: "coast", paint: { "line-color": "#7d776b", "line-width": 1 } },
            { id: "wide", type: "raster", source: "wide", paint: { "raster-fade-duration": 0 } },
            { id: "overview", type: "raster", source: "overview", paint: { "raster-fade-duration": 0 } },
            { id: "shore", type: "line", source: "outline", filter: ["==", ["get", "kind"], "land"], paint: { "line-color": "#0b1516", "line-opacity": 0.55, "line-width": 1 } },
            { id: "frame", type: "line", source: "frame", paint: { "line-color": "#edc493", "line-width": 1.5, "line-opacity": 0 } },
          ],
        },
        bounds: home.bounds,
        maxZoom: 15,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        attributionControl: false, // the sources are under the map
        locale: { "Map.Title": "Map of the traps off La Parguera. The list of traps gives the same numbers." },
      });
      m.touchZoomRotate.disableRotation();
      m.keyboard.disableRotation();
      m.addControl(new maplibre.ScaleControl({ maxWidth: 100 }), "bottom-left");

      // Zoomed out, the sharp pictures give way to the one with soft edges, then the box appears.
      let loaded = false;
      const blend = () => {
        if (!loaded) return;
        const sharp = (most: number): ExpressionSpecification => ["interpolate", ["linear"], ["zoom"], home.zoom - 0.6, 0, home.zoom - 0.05, most];
        m.setPaintProperty("overview", "raster-opacity", sharp(1));
        if (m.getLayer("detail")) m.setPaintProperty("detail", "raster-opacity", sharp(1));
        m.setPaintProperty("shore", "line-opacity", sharp(0.55));
        m.setPaintProperty("frame", "line-opacity", ["interpolate", ["linear"], ["zoom"], home.zoom - FAR, 1, home.zoom - FAR + 0.3, 0]);
        m.getSource<GeoJSONSource>("frame")?.setData(frame());
      };

      // The coast is as far out as it goes, and its edges are the map's limits. When
      // the map changes size, both views are fitted again.
      let at: "home" | "coast" | null = "home"; // as of the last move: a new size alone can change the zoom too
      const fit = () => {
        if (!box.clientWidth) return;
        ({ home, coast } = views());
        if (coastFailed) coast = home;
        const before = at;
        m.setMaxBounds(null);
        m.setMinZoom(coast.zoom);
        if (before) m.fitBounds((before === "home" ? home : coast).bounds, { animate: false });
        m.setMaxBounds(coast.bounds);
        blend();
      };
      fit();
      m.on("resize", fit);

      // The buttons zoom around the trap picked, or the one nearest the middle, so a
      // trap stays in view. They stop at the opening view on the way past.
      goRef.current = (step) => {
        if (step === "home") { m.fitBounds(home.bounds); return; }
        const from = m.getZoom();
        const to = from + step;
        const passes = (zoom: number) => (step > 0 ? from < zoom - 0.01 && to > zoom - 0.3 : from > zoom + 0.01 && to < zoom + 0.3);
        if (passes(home.zoom)) { m.fitBounds(home.bounds, { duration: 400 }); return; }
        if (passes(coast.zoom) || (step < 0 && from > coast.zoom + 0.01 && to < coast.zoom + 0.6)) { m.fitBounds(coast.bounds, { duration: 400 }); return; }
        const middle = m.getCenter();
        const away = (s: Station) => Math.hypot(s.lon - middle.lng, s.lat - middle.lat);
        const trap = stations.find((s) => s.id === latest.current.picked) ?? stations.reduce((a, b) => (away(b) < away(a) ? b : a));
        m.easeTo({ zoom: to, around: [trap.lon, trap.lat] });
      };

      // The page must stay easy to scroll. At the opening view and at the coast a finger scrolls the page, not the map;
      // a mouse wheel zooms only with Ctrl or ⌘, as on the main map.
      const touch = window.matchMedia("(pointer: coarse)").matches;
      if (!touch) m.cooperativeGestures.enable();
      const onZoom = () => {
        const z = m.getZoom();
        const near = (other: number) => Math.abs(z - other) < 0.01;
        at = near(home.zoom) ? "home" : near(coast.zoom) ? "coast" : null;
        farRef.current = isFar();
        setZoom({ in: z < m.getMaxZoom() - 0.01, out: z > m.getMinZoom() + 0.01 });
        if (touch) { if (at) m.dragPan.disable(); else m.dragPan.enable(); }
        if (loaded && m.getZoom() + Math.log2(window.devicePixelRatio) > SHARP && !m.getSource("detail")) {
          m.addSource("detail", picture(base.detail));
          m.addLayer({ id: "detail", type: "raster", source: "detail", paint: { "raster-fade-duration": 0 } }, "shore");
          blend();
        }
      };
      // The gold box on the corner map: never too small to see, never past the corner map's edges.
      const locate = () => {
        const bounds = m.getBounds();
        const svg = box.parentElement!.querySelector<SVGElement>(".trap-inset svg");
        const px = INSET_BOX[2] / (svg?.getBoundingClientRect().width || 65); // units in a pixel
        const span = (a: number, b: number, least: number, from: number, to: number) => {
          const half = Math.max((b - a) / 2, (least * px) / 2);
          const [start, end] = [Math.max((a + b) / 2 - half, from), Math.min((a + b) / 2 + half, to)];
          return [start, end - start];
        };
        const [x, w] = span(INSET.x(bounds.getWest()), INSET.x(bounds.getEast()), 8, INSET_BOX[0] - 2 * px, 98.6);
        const [y, h] = span(INSET.y(bounds.getNorth()), INSET.y(bounds.getSouth()), 6, 0, INSET_BOX[3]);
        setArea({ x, y, w, h, far: isFar() });
      };
      m.on("zoomend", onZoom);
      onZoom();

      // One element per trap (globals.css draws the circle) and per place name. They
      // ignore the pointer: the map's own click finds the nearest trap instead.
      const pin = (className: string, html: string, lngLat: [number, number]) => {
        const el = document.createElement("div");
        el.className = className;
        el.setAttribute("aria-hidden", "true");
        el.innerHTML = html;
        new maplibre.Marker({ element: el, subpixelPositioning: true }).setLngLat(lngLat).addTo(m);
        return el;
      };
      const pins = new Map(stations.map((s) => [s.id, pin("trap", '<i class="trap-dot"></i><b class="trap-num"></b>', [s.lon, s.lat])]));
      const names = PLACES.map((p) => {
        const text = pin(`trap-place${p.kind ? ` trap-${p.kind}` : ""}`, "<span></span>", [p.lon, p.lat]).firstElementChild as HTMLElement;
        text.textContent = p.name;
        return { place: p, text };
      });
      const cities = CITIES.map(([name, lon, lat]) => {
        const el = pin("trap trap-city", '<i class="trap-dot"></i><b class="trap-num"></b>', [lon, lat]);
        el.style.setProperty("--r", "2.5px");
        el.lastElementChild!.textContent = name;
        return { name, lon, lat, el };
      });
      const caption = document.createElement("div");
      caption.className = "trap-caption";
      caption.setAttribute("aria-hidden", "true");
      const captionPin = new maplibre.Marker({ element: caption, anchor: "top-left", subpixelPositioning: true }).setLngLat([home.bounds[0], home.bounds[1]]).addTo(m);
      const tip: Popup = new maplibre.Popup({ anchor: "top-left", closeButton: false, closeOnClick: false, focusAfterOpen: false, className: "trap-tip", maxWidth: "240px" });
      let circles: Mark[] = [];

      const draw = () => {
        const { readings, picked, pointed, note } = latest.current;
        const on = pointed ?? picked;
        const far = isFar();
        const size = trapScale(box.clientWidth);
        setScale(size);
        const radius = (kg: number | null) => (far ? 2.5 : kg ? Math.max(SMALLEST, trapRadius(kg, size)) : 4.5);
        const shown = new Map(readings.map((r) => [r.station.id, r]));
        for (const [id, el] of pins) {
          const kg = shown.get(id)?.kg;
          el.style.display = kg === undefined ? "none" : "";
          if (kg === undefined) continue;
          const r = radius(kg);
          el.classList.toggle("trap-far", far);
          el.classList.toggle("trap-none", kg === null);
          el.classList.toggle("trap-zero", kg === 0);
          el.classList.toggle("trap-small", r < SOLID);
          el.classList.toggle("trap-on", id === on);
          el.style.setProperty("--r", `${r}px`);
          el.style.zIndex = String(1000 - Math.round(r)); // small circles over big ones, also over one that's picked
          el.lastElementChild!.textContent = kg && !far ? formatKg(kg) : "";
        }
        // Then what fits beside what, from where everything stands on the screen now.
        circles = readings.map(({ station, kg }) => {
          const el = pins.get(station.id)!;
          const num = el.lastElementChild as HTMLElement;
          return { id: station.id, ...m.project([station.lon, station.lat]), r: radius(kg), w: kg && !far ? num.offsetWidth : 0, h: num.offsetHeight };
        });
        const { left, top } = box.getBoundingClientRect();
        const furniture = [...box.parentElement!.querySelectorAll("[data-keep-clear], .maplibregl-ctrl-scale")].map((el): Box => {
          const b = el.getBoundingClientRect();
          return { left: b.left - left, right: b.right - left, top: b.top - top, bottom: b.bottom - top };
        });
        // Zoomed out: the box around the traps, and the words under it.
        caption.style.visibility = far ? "" : "hidden";
        if (far) {
          caption.innerHTML = `${readings.length} traps off La Parguera<small>Zoom in to see each catch</small>`;
          captionPin.setLngLat([home.bounds[0], home.bounds[1]]);
          const { x: l, y: b } = m.project([home.bounds[0], home.bounds[1]]);
          const { x: r, y: t } = m.project([home.bounds[2], home.bounds[3]]);
          furniture.push({ left: l, right: r, top: t, bottom: b }, { left: l, right: l + caption.offsetWidth, top: b, bottom: b + caption.offsetHeight });
        }
        const towns = cities.map(({ name, lon, lat, el }): Mark => {
          const text = el.lastElementChild as HTMLElement;
          return { id: name, ...m.project([lon, lat]), r: 2.5, w: text.offsetWidth, h: text.offsetHeight };
        }).filter((c) => c.x > 0 && c.x < box.clientWidth && c.y > 0 && c.y < box.clientHeight);
        const marks = [...circles, ...towns];
        const { sides, onGold, taken } = placeLabels(marks, box.clientWidth, box.clientHeight, furniture);
        for (const { name, el } of cities) {
          el.dataset.side = sides.get(name) ?? "";
          el.style.visibility = furniture.some((f) => towns.some((c) => c.id === name && c.x > f.left && c.x < f.right && c.y > f.top && c.y < f.bottom)) ? "hidden" : ""; // its dot is under a button or the corner map
        }
        for (const [id, el] of pins) {
          el.dataset.side = sides.get(id) ?? "";
          el.classList.toggle("trap-on-gold", onGold.has(id));
        }
        const wanted = names.filter(({ place: p }) => m.getZoom() >= (p.from ?? 0) && (p.on === "both" || (p.on === "far") === far));
        const lifts = wanted.map(() => 0);
        const moves = placeNames(wanted.map(({ place: p, text }, i) => {
          const [w, h] = [text.offsetWidth / 2, text.offsetHeight / 2];
          const { x, y: there } = m.project([p.lon, p.lat]);
          // Zoomed out, the town's name stands on top of the box around the traps.
          const y = far && p.kind === "town" ? Math.min(there, m.project([p.lon, home.bounds[3]]).y - h - 3) : there;
          lifts[i] = y - there;
          return { left: x - w, right: x + w, top: y - h, bottom: y + h };
        }), box.clientWidth, box.clientHeight, marks, taken);
        for (const { text } of names) text.style.visibility = "hidden";
        moves.forEach((move, i) => {
          if (!move) return;
          wanted[i].text.style.visibility = "";
          wanted[i].text.style.transform = `translate(${move[0]}px, ${move[1] + lifts[i]}px)`;
        });
        // The box that names the trap pointed out.
        const it = on ? shown.get(on) : undefined;
        const spot = circles.find((c) => c.id === on);
        if (far || !it || !spot || spot.x < 0 || spot.x > box.clientWidth || spot.y < 0 || spot.y > box.clientHeight) { tip.remove(); return; }
        const text = document.createElement("div");
        for (const line of [it.station.name, it.kg === null ? "No good reading" : `${formatKg(it.kg)} kg`, note(it)]) {
          text.appendChild(document.createElement("p")).textContent = line;
        }
        tip.setDOMContent(text).setLngLat([it.station.lon, it.station.lat]);
        if (!tip.isOpen()) tip.addTo(m);
        const { offsetWidth, offsetHeight } = tip.getElement();
        const [x, y] = placeTip(offsetWidth, offsetHeight, spot, box.clientWidth, box.clientHeight, furniture);
        tip.setOffset([x - spot.x, y - spot.y]);
        // Hide what it would cut through: half a number can read as another one.
        const cover = tip.getElement().getBoundingClientRect();
        for (const { text: name } of names) if (overlap(name.getBoundingClientRect(), cover)) name.style.visibility = "hidden";
        for (const el of pins.values()) if (overlap(el.lastElementChild!.getBoundingClientRect(), cover)) el.dataset.side = "";
      };

      const inFrame = ({ x, y }: { x: number; y: number }) => {
        const a = m.project([home.bounds[0], home.bounds[3]]), b = m.project([home.bounds[2], home.bounds[1]]);
        return x > a.x - 12 && x < b.x + 12 && y > a.y - 12 && y < b.y + 12;
      };
      const trapAt = (point: { x: number; y: number }, reach: number) => nearestTrap(point, circles, reach);
      m.on("click", (e) => {
        if (isFar()) { if (inFrame(e.point)) goRef.current?.("home"); return; } // too close together to tell apart: zoom in on them
        const id = trapAt(e.point, touch ? 32 : 20);
        latest.current.onPick(id === latest.current.picked ? null : id);
      });
      if (window.matchMedia("(hover: hover)").matches) {
        m.on("mousemove", (e) => {
          const far = isFar();
          const id = far ? null : trapAt(e.point, 16);
          m.getCanvas().style.cursor = id || (far && inFrame(e.point)) ? "pointer" : "";
          latest.current.onPoint(id);
        });
        m.on("mouseout", () => latest.current.onPoint(null));
      }
      let broken = false; // MapLibre says "load" even when a picture failed
      m.on("load", () => {
        if (stopped || broken) return;
        loaded = true;
        setStatus("ready");
        blend();
        onZoom();
        locate();
        draw();
      });
      m.on("moveend", () => { locate(); draw(); });
      m.on("error", (e) => {
        console.error("Trap map error:", e.error ?? e);
        const source = (e as { sourceId?: string }).sourceId;
        if (source === "overview") broken = true;
        if ((source === "coast" || source === "wide") && !coastFailed) { coastFailed = true; fit(); return; }
        if (!stopped) setStatus((now) => (now === "ready" ? now : "error"));
      });
      drawRef.current = draw;
    }

    // Start only when the section comes near, so it doesn't slow the first load.
    const watcher = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      watcher.disconnect();
      start(container).catch((err) => { // for example, no WebGL
        console.error("Couldn't start the trap map:", err);
        if (!stopped) setStatus("error");
      });
    }, { rootMargin: "600px" });
    watcher.observe(container);
    return () => {
      stopped = true;
      watcher.disconnect();
      drawRef.current = null;
      goRef.current = null;
      mapRef.current = null;
      map?.remove();
    };
  }, [base]);

  return (
    <div className="traps-map">
      <div className="trap-map" data-status={status}>
        <div ref={containerRef} className="trap-canvas" />
        {status !== "ready" && (
          <p className="map-status" role="status">
            {status === "error" ? "The map couldn’t load. The list of traps has every number." : "Loading the map…"}
          </p>
        )}
        <div className="trap-inset" data-keep-clear aria-hidden="true">
          <svg viewBox={INSET_BOX.join(" ")}><path d={PUERTO_RICO} /><rect x={area.x} y={area.y} width={area.w} height={area.h} /></svg>
          {!area.far && <b>Puerto Rico</b>}
          <p><i />{area.far ? "Southwest coast" : "La Parguera"}</p>
        </div>
        <p className="trap-wind" data-keep-clear>
          Prevailing wind<span className="sr-only">, from the southeast</span>
          <svg viewBox="0 0 32 42" width="32" height="42" aria-hidden="true">
            <text x="16" y="9">N</text><circle cx="16" cy="26" r="13" /><path d="M16 13V17M24.5 34.5L8.5 18.5M8.5 25V18.5H15" />
          </svg>
        </p>
        <div className="map-buttons" data-keep-clear>
          <button type="button" aria-label="Zoom in" aria-disabled={!zoom.in} onClick={() => { if (zoom.in) goRef.current?.(1); }}><ZoomInIcon /></button>
          <button type="button" aria-label="Zoom out" aria-disabled={!zoom.out} onClick={() => { if (zoom.out) goRef.current?.(-1); }}><ZoomOutIcon /></button>
        </div>
      </div>
      <TrapKey base={base} scale={scale} zero={readings.some((r) => r.kg === 0)} none={readings.some((r) => r.kg === null)} />
      <p className="block-note">{children}</p>
    </div>
  );
}

const DEPTHS = [0, 5, 10, 15, 20]; // metres marked on the depth bar

/** What the circles and colors mean. The circles are drawn at the map's own scale. */
function TrapKey({ base, scale, zero, none }: { base: BaseMap; scale: number; zero: boolean; none: boolean }) {
  const deepest = DEPTHS[DEPTHS.length - 1];
  const stops = base.depth.map(([m, color]) => `${color} ${(m / deepest) * 100}%`); // the deeper ones fall past the end of the bar
  return (
    <div className="trap-key">
      <div>
        <p className="trap-key-name">Sargassum caught, kg per metre a week</p>
        <ul className="trap-sizes">
          {[1, 5, 20].map((kg) => {
            const r = trapRadius(kg, scale);
            return <li key={kg} className={r < SOLID ? "trap-small" : undefined}><i className="trap-dot" style={{ width: 2 * r, height: 2 * r }} />{kg}</li>;
          })}
        </ul>
        {(zero || none) && (
          <ul className="trap-sizes">
            {zero && <li className="trap-zero"><i className="trap-dot" />Nothing caught</li>}
            {none && <li className="trap-none"><i className="trap-dot" />No good reading</li>}
          </ul>
        )}
      </div>
      <div>
        <p className="trap-key-name">Water depth, metres</p>
        <div className="trap-depth" style={{ backgroundImage: `linear-gradient(to right, ${stops.join(", ")})` }} />
        <p className="trap-depths">{DEPTHS.map((m) => <span key={m}>{m}{m === deepest ? "+" : ""}</span>)}</p>
      </div>
      <ul className="trap-swatches">
        <li><i style={{ background: base.mangrove }} />Mangroves</li>
        <li><i style={{ background: base.land }} />Land</li>
      </ul>
    </div>
  );
}
