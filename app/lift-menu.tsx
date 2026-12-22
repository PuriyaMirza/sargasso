"use client";

// The box a menu sits in, behind the map: at the bottom of the screen on a
// phone, at the left or right of the map's frame on a wide screen. Always in
// the page (inert while closed) so its size is known before the map moves.
// Its direct children slide in one after another (.lift-line in globals.css).
import { useEffect, useRef, type ReactNode } from "react";

import { CloseIcon } from "./icons";
import type { Menu } from "./use-lift";

export default function LiftMenu({ id, menu, open, modal, title, onClose, children }: {
  id: string;
  menu: Menu;
  open: boolean;
  modal: boolean; // it covers the page (a phone, or full screen)
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    if (boxRef.current) boxRef.current.scrollTop = 0;
    closeRef.current?.focus({ preventScroll: true });
  }, [open]);
  return (
    <div
      ref={boxRef}
      id={id}
      data-menu-box={menu}
      className={open ? "lift-menu open" : "lift-menu"}
      role="dialog"
      aria-modal={modal || undefined}
      aria-label={menu === "controls" ? "Controls" : "Data layers"}
      inert={!open}
    >
      <div className="lift-line lift-head">
        <h2>{title}</h2>
        <button ref={closeRef} type="button" className="lift-close" aria-label={menu === "controls" ? "Close controls" : "Close data layers"} onClick={onClose}><CloseIcon /></button>
      </div>
      {children}
    </div>
  );
}
