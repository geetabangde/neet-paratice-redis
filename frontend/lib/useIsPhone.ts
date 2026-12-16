"use client";

import { useSyncExternalStore } from "react";

// Phones, by what the browser says it is, or by a touch screen that is phone sized (this also catches "Request desktop site",
// which changes the browser's name and the page width but not the size of the screen). Laptops, desktops and tablets are not phones.
const PHONE_BROWSER = /Android.+Mobile|iPhone|iPod|Windows Phone|IEMobile|BlackBerry|Opera Mini|webOS/i;
const PHONE_SCREEN = 600;

function isPhone(): boolean {
  if (typeof navigator === "undefined" || typeof screen === "undefined") return false;
  if (PHONE_BROWSER.test(navigator.userAgent)) return true;
  return navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < PHONE_SCREEN;
}

const noSubscribe = () => () => {};

// True on a phone. The first paint (and the server) say false, then it is read from the device.
export function useIsPhone(): boolean {
  return useSyncExternalStore(noSubscribe, isPhone, () => false);
}
