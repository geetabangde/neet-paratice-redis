"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { enterFullscreen } from "@/lib/fullscreen";

// A link that opens a QBank practice page and puts the page in full screen, the same way a test starts in full screen.
// Full screen is asked for here because the browser allows it only while the student's click is happening. The page the link
// opens stays in full screen (it is the same page, only the content changes). A browser that has no full screen just follows the link.
export default function FullscreenLink({ onClick, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      {...props}
      onClick={(event) => {
        // Ctrl / Shift / Cmd / middle click open another tab or window: this page stays as it is
        const plainClick = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
        if (plainClick) void enterFullscreen();
        onClick?.(event);
      }}
    />
  );
}
