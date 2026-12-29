import { useEffect, useRef, type RefObject } from "react";

/**
 * On a phone, the sale and the order to collect open over the whole page. While they do, what is behind
 * takes no focus and is not read, and Escape closes. On a wider screen both sit beside the list and nothing
 * changes. Windows opened later (cash, QR) are new elements, so they keep working.
 */
export function usePhoneCover(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const phone = window.matchMedia("(max-width: 767px)");
    let hidden: HTMLElement[] = [];
    const free = () => { hidden.forEach((element) => { element.inert = false; }); hidden = []; };
    const apply = () => {
      free();
      if (!phone.matches) return;
      for (let node = ref.current; node && node !== document.body; node = node.parentElement) {
        for (const element of node.parentElement?.children ?? []) {
          if (element !== node && element instanceof HTMLElement && !element.inert) { element.inert = true; hidden.push(element); }
        }
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && phone.matches && !document.querySelector("dialog[open]")) close.current();
    };
    apply();
    phone.addEventListener("change", apply);
    document.addEventListener("keydown", escape);
    return () => { free(); phone.removeEventListener("change", apply); document.removeEventListener("keydown", escape); };
  }, [ref, open]);
}
