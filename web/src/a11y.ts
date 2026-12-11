import { useEffect, useRef, type RefObject } from "react";

/**
 * Focus handling shared by every overlay (dialogs, the item viewer, the mobile menu):
 * focus moves in on open and back to the trigger on close, Tab stays inside a modal,
 * Escape closes only the topmost overlay, and the page behind is made inert.
 */

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const stack: HTMLElement[] = [];

function focusables(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
}

/** Make the app chrome (sidebar, page) inert while any modal overlay is open. */
function syncInert() {
  const modalOpen = stack.some((el) => el.dataset.overlay === "modal");
  const pageCovered = stack.length > 0;
  document.querySelectorAll<HTMLElement>("[data-app-chrome]").forEach((el) => {
    // The sidebar stays usable beside the item viewer; it is only blocked by true modals.
    const block = el.dataset.appChrome === "page" ? pageCovered : modalOpen;
    el.inert = block;
  });
}

export function useOverlay(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  { onEscape, modal = true }: { onEscape?: () => void; modal?: boolean } = {},
) {
  const esc = useRef(onEscape);
  esc.current = onEscape;

  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const trigger = document.activeElement as HTMLElement | null;
    el.dataset.overlay = modal ? "modal" : "page";
    stack.push(el);
    syncInert();

    // Focus the field marked autofocus, otherwise the overlay itself (it announces its name).
    const initial = el.querySelector<HTMLElement>("[autofocus], [data-autofocus]");
    if (!el.hasAttribute("tabindex")) el.tabIndex = -1;
    requestAnimationFrame(() => (initial ?? el).focus({ preventScroll: true }));

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== el) return;
      if (e.key === "Escape" && esc.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        esc.current();
        return;
      }
      if (e.key === "Tab" && modal) {
        const items = focusables(el);
        if (!items.length) return e.preventDefault();
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === el)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    // Capture phase, so the topmost overlay handles Escape before page-level shortcuts.
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const i = stack.indexOf(el);
      if (i >= 0) stack.splice(i, 1);
      syncInert();
      if (trigger && trigger.isConnected && !trigger.closest("[inert]")) trigger.focus({ preventScroll: true });
    };
  }, [open, modal, ref]);
}

/** Whether the user asked the system for less motion. */
export const prefersReducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ------------------------------------------------------------ video autoplay pause (WCAG 2.2.2) */

const PAUSE_KEY = "design-library-pause-videos";
type Listener = () => void;
const listeners = new Set<Listener>();
let paused = (() => {
  try {
    const saved = localStorage.getItem(PAUSE_KEY);
    return saved === null ? prefersReducedMotion() : saved === "1";
  } catch {
    return prefersReducedMotion();
  }
})();

export const videosPaused = () => paused;
export function setVideosPaused(v: boolean) {
  paused = v;
  try {
    localStorage.setItem(PAUSE_KEY, v ? "1" : "0");
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}
export function subscribeVideosPaused(l: Listener) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
