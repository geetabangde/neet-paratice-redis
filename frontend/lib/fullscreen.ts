"use client";

import { useSyncExternalStore } from "react";

// The browser's Fullscreen API. A page may only ask for full screen while it answers a click or a key press.
// Where the browser has no such API (some phones and tablets) nothing here does anything, so nothing is forced.

export function fullscreenSupported(): boolean {
  return typeof document !== "undefined" && document.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === "function";
}

export function inFullscreen(): boolean {
  return typeof document !== "undefined" && document.fullscreenElement !== null;
}

// Fills the whole screen with the page. Resolves true when the page is in full screen, false when the browser said no.
export async function enterFullscreen(): Promise<boolean> {
  if (!fullscreenSupported()) return false;
  if (inFullscreen()) return true;
  try {
    await document.documentElement.requestFullscreen();
    return true;
  } catch {
    return false;
  }
}

export async function leaveFullscreen(): Promise<void> {
  if (!inFullscreen()) return;
  try {
    await document.exitFullscreen();
  } catch {
    // Already out of full screen: nothing to do
  }
}

function subscribe(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

// True while the page is in full screen. It changes when the student enters or leaves full screen (also with Esc or F11).
export function useFullscreen(): boolean {
  return useSyncExternalStore(subscribe, inFullscreen, () => false);
}

const noSubscribe = () => () => {};

// True when this browser can do full screen (false on the server and on browsers without the API)
export function useFullscreenSupported(): boolean {
  return useSyncExternalStore(noSubscribe, fullscreenSupported, () => false);
}
