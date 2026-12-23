"use client";
// A titled part that starts closed on phones and tablets and is always open on
// wide screens (globals.css, 1000 px). `phoneTitle`: the title only shows there.
import { useId, useState, type ReactNode } from "react";
import { ZoomInIcon, ZoomOutIcon } from "./icons";

export default function Fold({ title, phoneTitle = false, children }: { title: string; phoneTitle?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="fold">
      <h3 className={phoneTitle ? "phone-only" : undefined}>
        <button type="button" className="fold-btn phone-only" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {title}
          {open ? <ZoomOutIcon /> : <ZoomInIcon />}
        </button>
        <span className="wide-only">{title}</span>
      </h3>
      <div id={id} className="fold-body" data-open={open}>{children}</div>
    </div>
  );
}
