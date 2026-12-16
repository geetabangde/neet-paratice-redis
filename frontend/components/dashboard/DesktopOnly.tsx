"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useIsPhone } from "@/lib/useIsPhone";

// The Test Series is for a laptop or desktop. On a phone this notice is shown instead of the page, and the page behind it
// (which could start a test and its clock) is not even opened.
export default function DesktopOnly({ children }: { children: ReactNode }) {
  const phone = useIsPhone();
  if (!phone) return <>{children}</>;

  return (
    <div role="status" className="mx-auto mt-8 w-full max-w-md rounded-xl bg-white p-6 text-center shadow-sm">
      <span aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent-soft text-2xl">
        💻
      </span>
      <h1 className="mt-4 text-xl font-bold">Test Series works on a laptop or desktop</h1>
      <p className="mt-2 text-sm text-slate-600">
        The tests run in full screen with a timer, so they cannot be taken on a phone. Please open HN QBank on a laptop or desktop computer to take a test.
      </p>
      <Link
        href="/dashboard"
        className="mt-5 inline-block rounded-lg bg-accent px-6 py-2.5 text-xs font-semibold text-white hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        Go to QBank
      </Link>
    </div>
  );
}
