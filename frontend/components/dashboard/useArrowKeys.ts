"use client";

import { useEffect, useEffectEvent } from "react";

// The left and right arrow keys, to move between questions.
// Not used while a box (dialog) is open, while the student types in a field, when the key is held down, or with Alt, Ctrl, Cmd
// or Shift pressed (Alt + Left is the browser's own Back).
export default function useArrowKeys(enabled: boolean, onLeft: () => void, onRight: () => void): void {
  const left = useEffectEvent(onLeft);
  const right = useEffectEvent(onRight);

  useEffect(() => {
    if (!enabled) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      if (event.key === "ArrowLeft") left();
      else right();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
