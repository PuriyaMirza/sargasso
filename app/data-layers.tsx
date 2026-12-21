"use client";

// "Data Layers": a button over the map's lower right and the panel it opens.
// On a wide screen the panel sits above the button, over the map; on a phone
// it's a sheet from the bottom of the screen (owner's Figma, 2026-12-21).
// A <dialog>: the browser keeps focus inside the phone sheet and dims the page.

import { useEffect, useRef, type ReactNode } from "react";

import type { Density, Coastal } from "@/lib/frame";
import { CloseIcon, LayersIcon, LayersPinIcon } from "./icons";

const PHONE = "(max-width: 999px)";

export default function DataLayers({ density, coverOn, onCover, coastal, coastalOn, onCoastal, open, onOpen }: {
  density: Density | null;
  coverOn: boolean;
  onCover: () => void;
  coastal: Coastal | null;
  coastalOn: boolean;
  onCoastal: () => void;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!open || !box) return;
    const phone = window.matchMedia(PHONE);
    if (phone.matches) box.showModal();
    else box.show();
    // Turned or resized across the two layouts: close rather than show the wrong one.
    const close = () => box.close();
    phone.addEventListener("change", close);
    return () => { phone.removeEventListener("change", close); box.close(); };
  }, [open]);

  return (
    <div
      className="data-layers"
      onKeyDown={(e) => {
        // Escape closes the panel first; it must not also leave full screen.
        if (e.key === "Escape" && open) { e.stopPropagation(); boxRef.current?.close(); }
      }}
    >
      <dialog
        ref={boxRef}
        id="data-layers-panel"
        className="data-layers-panel"
        aria-labelledby="data-layers-title"
        onClose={() => { onOpen(false); btnRef.current?.focus(); }}
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }} // the dimmed page around the sheet
      >
        <div className="data-layers-body">
          <div className="data-layers-head">
            <h2 id="data-layers-title">Data layers</h2>
            <button type="button" className="data-layers-close" aria-label="Close data layers" onClick={() => boxRef.current?.close()}>
              <CloseIcon />
            </button>
          </div>
          {density && (
            <LayerSwitch name="Relative signal" on={!coverOn} onToggle={onCover}>
              USF’s satellite signal for floating algae such as sargassum. Brighter means a stronger signal;
              Monthly compares each spot with its usual level.
            </LayerSwitch>
          )}
          {density && (
            <LayerSwitch name="Percent cover (USF estimate)" on={coverOn} onToggle={onCover}>
              USF’s estimate of the share of sea surface covered, redrawn from its 7-day images. It and relative
              signal share the map, so turning one on turns the other off.
            </LayerSwitch>
          )}
          {coastal && (
            <LayerSwitch name="NOAA beaching risk" on={coastalOn} onToggle={onCoastal}>
              NOAA’s rating of the risk of sargassum washing ashore on each coast, against a recent baseline. Not
              seaweed seen on the beach.
            </LayerSwitch>
          )}
        </div>
      </dialog>
      <button ref={btnRef} type="button" className="data-layers-btn" aria-haspopup="dialog" aria-expanded={open} aria-controls="data-layers-panel" onClick={() => onOpen(!open)}>
        <span className="wide-only"><LayersIcon /></span>
        <span className="phone-only"><LayersPinIcon /></span>
        Data Layers
      </button>
    </div>
  );
}

/** One layer: its name, what it shows, and an on/off switch. */
function LayerSwitch({ name, on, onToggle, children }: { name: string; on: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="layer-switch">
      <div>
        <p className="layer-name">{name}</p>
        <p className="layer-note">{children}</p>
      </div>
      <button type="button" role="switch" className="toggle" aria-checked={on} aria-label={`Show: ${name}`} onClick={onToggle}>
        <span className="toggle-thumb" aria-hidden="true" />
      </button>
    </div>
  );
}
