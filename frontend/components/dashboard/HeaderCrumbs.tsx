"use client";

import Link from "next/link";
import { Fragment } from "react";
import InHeader, { HEADER_CRUMBS } from "./InHeader";

export type Crumb = { label: string; href?: string };

// The path of the page (for example Anatomy > Upper Limb), written in the header bar right after the title ("QBank > Anatomy"),
// so the page does not need a row of its own for it. The last step is the page the student is on.
export default function HeaderCrumbs({ trail }: { trail: Crumb[] }) {
  return (
    <InHeader slot={HEADER_CRUMBS}>
      <nav aria-label="Breadcrumb" className="min-w-0">
        <ol className="flex min-w-0 items-center gap-2 text-base font-semibold sm:text-lg">
          {trail.map((crumb, index) => {
            const last = index === trail.length - 1;
            return (
              <Fragment key={`${index}-${crumb.label}`}>
                <li aria-hidden="true" className="shrink-0 font-normal text-slate-400">
                  &gt;
                </li>
                <li className={last ? "min-w-0 truncate" : "shrink-0"} aria-current={last ? "page" : undefined}>
                  {crumb.href && !last ? (
                    <Link href={crumb.href} className="text-accent-dark hover:underline">
                      {crumb.label}
                    </Link>
                  ) : (
                    crumb.label
                  )}
                </li>
              </Fragment>
            );
          })}
        </ol>
      </nav>
    </InHeader>
  );
}
