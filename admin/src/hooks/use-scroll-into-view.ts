import { useEffect, type RefObject } from "react";

// A panel or a form that opens in the middle of a long page (the import panel, the question form) can open outside the screen,
// and then it looks as if the button did nothing. Call this in the panel: it scrolls the panel into view once, when it appears.
// Give the panel's element a "scroll-mt-24" class so the fixed top bar does not cover its top.
export function useScrollIntoView(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }, [ref]);
}
