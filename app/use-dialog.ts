import { useEffect, type RefObject } from "react";

/** Below this the page has its phone layout (globals.css uses the same width). */
export const PHONE = "(max-width: 999px)";

/**
 * Opens a <dialog> while `open` is true: as a sheet over the dimmed page on a
 * phone, as a plain panel on a wide screen. Crossing between the two layouts
 * closes it. The dialog's own close event should set `open` back to false.
 */
export function useDialog(ref: RefObject<HTMLDialogElement | null>, open: boolean) {
  useEffect(() => {
    const box = ref.current;
    if (!open || !box) return;
    const phone = window.matchMedia(PHONE);
    if (phone.matches) box.showModal();
    else box.show();
    const close = () => box.close();
    phone.addEventListener("change", close);
    return () => { phone.removeEventListener("change", close); box.close(); };
  }, [ref, open]);
}
