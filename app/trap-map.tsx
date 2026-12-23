"use client";

// The map of the traps off La Parguera (Ground truth section): MapLibre with no
// outside tiles. Bottom to top: one picture of the sea floor, land and mangroves
// (pipeline/parguera.py), a sharper one once zoomed in, the shoreline, and then
// plain HTML, so it can use the page's font: a circle per trap with its number,
// and place names. Nothing is estimated between traps.

import "maplibre-gl/dist/maplibre-gl.css";

import type { Map as MapLibreMap, Popup } from "maplibre-gl";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  formatKg, homeView, nearestTrap, overlap, placeLabels, placeNames, placeTip, trapRadius, trapScale,
  type BaseMap, type Bounds, type Box, type Mark, type Reading, type Station,
} from "@/lib/traps";
import { ZoomInIcon, ZoomOutIcon } from "./icons";

/** What the map opens on, and as far out as it zooms: every trap, with room for the biggest circles. */
const FOCUS: Bounds = [-67.086, 17.934, -66.9913, 17.978];
const SHARP = 13.4; // zoom, plus one for every doubling of the screen's pixels, at which the first picture turns soft
const SMALLEST = 3; // px: a tiny catch still shows
const SOLID = 4; // px: circles smaller than this are one solid color, so they don't look like the rings for 0

// Place names, the ones that matter most first. Reefs carry CARICOOS's own names for
// the traps on them; each name sits beside its reef, away from the traps' (south) side.
type Place = { name: string; lon: number; lat: number; kind?: "sea" | "town"; from?: number };
const PLACES: Place[] = [
  { name: "La Parguera", lon: -67.0455, lat: 17.9752, kind: "town" },
  { name: "Corral", lon: -67.0098, lat: 17.9499 },
  { name: "San Cristóbal", lon: -67.0765, lat: 17.9476 },
  { name: "Media Luna", lon: -67.0435, lat: 17.9434 },
  { name: "Enrique", lon: -67.0445, lat: 17.9586 },
  { name: "Laurel", lon: -67.0575, lat: 17.9474 },
  { name: "Monsio José", lon: -67.0675, lat: 17.9688 },
  { name: "Caribbean Sea", lon: -67.0275, lat: 17.932, kind: "sea" },
  { name: "Isla Magueyes", lon: -67.0425, lat: 17.9666, from: 12.4 },
  { name: "Godo", lon: -67.0478, lat: 17.9681, from: 12.4 },
];

// Puerto Rico, 100 x 24, from the site's Natural Earth outline (public/data/land.geojson).
const PUERTO_RICO = "M84.5 9.9L84.5 7.8L84.9 6L83.3 6.6L82.1 6.4L81.2 5.6L80 5.6L78.7 4.4L77.9 4.9L76.6 3.9L74.7 3.1L74 3.5L71.6 2.9L70.8 3.7L66.9 2.5L67.1 3.7L64.7 2.6L63.8 2.8L62 2.2L60.3 2.7L57.4 1.8L54.5 2.5L52.9 2L50.1 2.1L48.1 1.6L44.2 2.1L42.3 1.6L38.6 2.1L34.8 1.3L33.5 .7L31.5 .6L29.7 1.2L29.1 2.1L29.5 4.5L27.4 5.8L25.5 6.7L26.8 9.1L28.2 9.4L29.6 13.2L29 13.8L28.6 17.8L27.9 19.1L29.2 19.9L27.6 20.7L27.6 21.7L31.2 22.3L32.8 21.5L35.8 21.8L37.1 23L38 22.3L40.2 22.3L43.7 21.1L45.1 21.1L46.4 21.5L48 21.3L49.9 21.8L51.1 21.3L54.4 20.7L55.5 21.8L56.9 22.5L58 21.8L59.8 21.6L60.7 22.5L62.5 22.8L63.7 22.1L64.2 23.2L65.4 23.1L67.4 22L69.5 21.8L70.6 21.4L73.4 21.6L75.3 20.9L77.3 19.5L77 18.3L78.7 17.2L78.8 16.1L80.6 13.5L84.2 12.2L85.9 11.7L84.4 10.3ZM94.7 16.1L96 15.3L94.6 14.5L92.8 14L90 14.5L88.5 15.5L86.3 15.8L86.8 16.9L90.4 16.9L94.4 15.8ZM97.2 9.9L98 8.2L96 7.6L95.1 7.7Z";

type Props = {
  base: BaseMap;
  stations: Station[];
  readings: Reading[]; // what to draw now
  picked: string | null; // the trap chosen, on the map or in the list
  pointed: string | null; // the trap under the mouse; shown instead while it's there
  note: (reading: Reading) => string; // the second line of its box
  onPoint: (id: string | null) => void; // the mouse is over a trap (or none)
  onPick: (id: string | null) => void; // a trap was tapped (or the water around)
  children: ReactNode; // the note under the map
};

export default function TrapMap(props: Props) {
  const { base, stations, children } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const latest = useRef(props);
  const drawRef = useRef<(() => void) | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [scale, setScale] = useState(trapScale(0));
  const [zoom, setZoom] = useState({ in: true, out: false }); // which zoom buttons still do something

  useEffect(() => {
    latest.current = props;
    drawRef.current?.();
  });

  // A trap picked in the list while zoomed in elsewhere: bring it into view.
  const { picked } = props;
  useEffect(() => {
    const trap = stations.find((s) => s.id === picked);
    const map = mapRef.current;
    if (trap && map && !map.getBounds().contains([trap.lon, trap.lat])) map.easeTo({ center: [trap.lon, trap.lat] });
  }, [picked, stations]);

  // The buttons zoom around the trap picked, or the one nearest the middle, so a
  // trap stays in view: the middle of the map is open water.
  const zoomBy = (step: 1 | -1) => {
    const map = mapRef.current;
    if (!map) return;
    const middle = map.getCenter();
    const away = (s: Station) => Math.hypot(s.lon - middle.lng, s.lat - middle.lat);
    const trap = stations.find((s) => s.id === picked) ?? stations.reduce((a, b) => (away(b) < away(a) ? b : a));
    map.easeTo({ zoom: map.getZoom() + step, around: [trap.lon, trap.lat] });
  };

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
      const home = () => homeView(box.clientWidth, box.clientHeight, FOCUS, base.overview.bounds);
      const m = map = mapRef.current = new maplibre.Map({
        container: box,
        style: {
          version: 8,
          sources: { overview: picture(base.overview), outline: { type: "geojson", data: "/data/parguera/outline.json" } },
          layers: [
            { id: "ground", type: "background", paint: { "background-color": base.depth[base.depth.length - 1][1] } },
            { id: "overview", type: "raster", source: "overview", paint: { "raster-fade-duration": 0 } },
            { id: "shore", type: "line", source: "outline", filter: ["==", ["get", "kind"], "land"], paint: { "line-color": "#0b1516", "line-opacity": 0.55, "line-width": 1 } },
          ],
        },
        bounds: home().bounds,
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

      // Home is as far out as it goes, and its edges are the map's limits, so zooming
      // out always ends there. When the map changes size, home is fitted again.
      let zoomedIn = false; // as of the last zoom: a new size alone can change the zoom too
      const fit = () => {
        if (!box.clientWidth) return;
        const { bounds, zoom } = home();
        m.setMaxBounds(null);
        m.setMinZoom(zoom);
        if (!zoomedIn) m.fitBounds(bounds, { animate: false });
        m.setMaxBounds(bounds);
      };
      fit();
      m.on("resize", fit);

      let loaded = false;
      // The page must stay easy to scroll. A finger moves the map only once it's zoomed in;
      // a mouse wheel zooms only with Ctrl or ⌘, as on the main map.
      const touch = window.matchMedia("(pointer: coarse)").matches;
      if (!touch) m.cooperativeGestures.enable();
      const onZoom = () => {
        zoomedIn = m.getZoom() > m.getMinZoom() + 0.01;
        setZoom({ in: m.getZoom() < m.getMaxZoom() - 0.01, out: zoomedIn });
        if (touch) { if (zoomedIn) m.dragPan.enable(); else m.dragPan.disable(); }
        if (loaded && m.getZoom() + Math.log2(window.devicePixelRatio) > SHARP && !m.getSource("detail")) {
          m.addSource("detail", picture(base.detail));
          m.addLayer({ id: "detail", type: "raster", source: "detail", paint: { "raster-fade-duration": 0 } }, "shore");
        }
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
      const tip: Popup = new maplibre.Popup({ anchor: "top-left", closeButton: false, closeOnClick: false, focusAfterOpen: false, className: "trap-tip", maxWidth: "240px" });
      let circles: Mark[] = [];

      const draw = () => {
        const { readings, picked, pointed, note } = latest.current;
        const on = pointed ?? picked;
        const size = trapScale(box.clientWidth);
        setScale(size);
        const shown = new Map(readings.map((r) => [r.station.id, r]));
        for (const [id, el] of pins) {
          const kg = shown.get(id)?.kg;
          el.style.display = kg === undefined ? "none" : "";
          if (kg === undefined) continue;
          const r = kg ? Math.max(SMALLEST, trapRadius(kg, size)) : 4.5;
          el.classList.toggle("trap-none", kg === null);
          el.classList.toggle("trap-zero", kg === 0);
          el.classList.toggle("trap-small", r < SOLID);
          el.classList.toggle("trap-on", id === on);
          el.style.setProperty("--r", `${r}px`);
          el.style.zIndex = String(1000 - Math.round(r)); // small circles over big ones, also over one that's picked
          el.lastElementChild!.textContent = kg ? formatKg(kg) : "";
        }
        // Then what fits beside what, from where everything stands on the screen now.
        circles = readings.map(({ station, kg }) => {
          const el = pins.get(station.id)!;
          const num = el.lastElementChild as HTMLElement;
          return { id: station.id, ...m.project([station.lon, station.lat]), r: kg ? Math.max(SMALLEST, trapRadius(kg, size)) : 4.5, w: kg ? num.offsetWidth : 0, h: num.offsetHeight };
        });
        const { left, top } = box.getBoundingClientRect();
        const furniture = [...box.parentElement!.querySelectorAll("[data-keep-clear], .maplibregl-ctrl-scale")].map((el): Box => {
          const b = el.getBoundingClientRect();
          return { left: b.left - left, right: b.right - left, top: b.top - top, bottom: b.bottom - top };
        });
        const { sides, onGold, taken } = placeLabels(circles, box.clientWidth, box.clientHeight, furniture);
        for (const [id, el] of pins) {
          el.dataset.side = sides.get(id) ?? "";
          el.classList.toggle("trap-on-gold", onGold.has(id));
        }
        const wanted = names.filter(({ place: p }) => m.getZoom() >= (p.from ?? 0));
        const moves = placeNames(wanted.map(({ place: p, text }) => {
          const { x, y } = m.project([p.lon, p.lat]);
          const [w, h] = [text.offsetWidth / 2, text.offsetHeight / 2];
          return { left: x - w, right: x + w, top: y - h, bottom: y + h };
        }), box.clientWidth, box.clientHeight, circles, taken);
        for (const { text } of names) text.style.visibility = "hidden";
        moves.forEach((move, i) => {
          if (!move) return;
          wanted[i].text.style.visibility = "";
          wanted[i].text.style.transform = `translate(${move[0]}px, ${move[1]}px)`;
        });
        // The box that names the trap pointed out.
        const it = on ? shown.get(on) : undefined;
        const spot = circles.find((c) => c.id === on);
        if (!it || !spot || spot.x < 0 || spot.x > box.clientWidth || spot.y < 0 || spot.y > box.clientHeight) { tip.remove(); return; }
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

      const at = (point: { x: number; y: number }, reach: number) => nearestTrap(point, circles, reach);
      m.on("click", (e) => {
        const id = at(e.point, touch ? 32 : 20);
        latest.current.onPick(id === latest.current.picked ? null : id);
      });
      if (window.matchMedia("(hover: hover)").matches) {
        m.on("mousemove", (e) => {
          const id = at(e.point, 16);
          m.getCanvas().style.cursor = id ? "pointer" : "";
          latest.current.onPoint(id);
        });
        m.on("mouseout", () => latest.current.onPoint(null));
      }
      let broken = false; // MapLibre says "load" even when a picture failed
      m.on("load", () => {
        if (stopped || broken) return;
        loaded = true;
        setStatus("ready");
        onZoom();
        draw();
      });
      m.on("moveend", draw);
      m.on("error", (e) => {
        console.error("Trap map error:", e.error ?? e);
        if ((e as { sourceId?: string }).sourceId === "overview") broken = true;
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
      mapRef.current = null;
      map?.remove();
    };
  }, [base, stations]);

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
          <svg viewBox="0 0 100 24" width="92" height="22"><path d={PUERTO_RICO} /><circle cx="33.8" cy="22.2" r="2.6" /></svg>
          Puerto Rico
        </div>
        <p className="trap-wind" data-keep-clear>
          Prevailing wind<span className="sr-only">, from the southeast</span>
          <svg viewBox="0 0 32 42" width="32" height="42" aria-hidden="true">
            <text x="16" y="9">N</text><circle cx="16" cy="26" r="13" /><path d="M16 13V17M24.5 34.5L8.5 18.5M8.5 25V18.5H15" />
          </svg>
        </p>
        <div className="map-buttons" data-keep-clear>
          <button type="button" aria-label="Zoom in" disabled={!zoom.in} onClick={() => zoomBy(1)}><ZoomInIcon /></button>
          <button type="button" aria-label="Zoom out" disabled={!zoom.out} onClick={() => zoomBy(-1)}><ZoomOutIcon /></button>
        </div>
      </div>
      <TrapKey base={base} scale={scale} weekly={props.readings.some((r) => !r.kg)} />
      <p className="block-note">{children}</p>
    </div>
  );
}

const DEPTHS = [0, 5, 10, 15, 20]; // metres marked on the depth bar

/** What the circles and colors mean. The circles are drawn at the map's own scale. */
function TrapKey({ base, scale, weekly }: { base: BaseMap; scale: number; weekly: boolean }) {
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
        {weekly && (
          <ul className="trap-sizes">
            <li className="trap-zero"><i className="trap-dot" />Nothing caught</li>
            <li className="trap-none"><i className="trap-dot" />No good reading</li>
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
