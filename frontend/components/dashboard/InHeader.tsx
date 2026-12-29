"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

// The places in the header bar of every dashboard page (DashboardShell): just before the page title, just after it (the path of the
// page, see HeaderCrumbs), and just before Search
export const HEADER_LEFT = "shell-header-left";
export const HEADER_CRUMBS = "shell-header-crumbs";
export const HEADER_RIGHT = "shell-header-right";

const noSubscribe = () => () => {};

// Shows its children in the header bar instead of where they are written. Where there is no header (the page is not inside
// DashboardShell) they stay where they are written, so nothing is lost.
export default function InHeader({ slot, children }: { slot: typeof HEADER_LEFT | typeof HEADER_CRUMBS | typeof HEADER_RIGHT; children: ReactNode }) {
  const target = useSyncExternalStore(
    noSubscribe,
    () => document.getElementById(slot),
    () => null,
  );
  return target ? createPortal(children, target) : <>{children}</>;
}
