import Image from "next/image";
import Link from "next/link";
import type { SubjectTopic } from "@/types/dashboard";
import FullscreenLink from "./FullscreenLink";
import ProBadge from "./ProBadge";

type TopicCardProps = {
  topic: SubjectTopic;
  // Where the card leads. Leave it out while there is nowhere to go yet: the card is then a plain box.
  href?: string;
  // The card opens a practice page: it goes to full screen (a locked topic leads to the plans, which stay in the normal window)
  fullscreen?: boolean;
};

const boxClass = "flex items-center gap-4 rounded-xl bg-white p-2";

export default function TopicCard({ topic, href, fullscreen = false }: TopicCardProps) {
  const CardLink = fullscreen ? FullscreenLink : Link;
  const content = (
    <>
      <div className="flex h-[88px] w-36 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-accent-soft">
        {topic.uploadedSrc ? (
          // The picture comes from the API server, not from this site: next/image would need that address set up first
          // eslint-disable-next-line @next/next/no-img-element
          <img src={topic.uploadedSrc} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : topic.image || topic.imageSrc ? (
          <Image
            src={topic.image ? `/topics/${topic.image}.png` : (topic.imageSrc as string)}
            alt=""
            width={400}
            height={400}
            className={topic.fullBleed ? "h-full w-full object-cover" : "h-16 w-28 object-contain"}
          />
        ) : (
          <span aria-hidden="true" className="text-3xl font-bold text-accent-dark">
            {topic.name.charAt(0).toUpperCase()}
          </span>
        )}
      </div>
      <div className="min-w-0">
        <h3 className="text-base font-semibold">{topic.name}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-black/80">
          <span className="flex items-center gap-1">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="h-3.5 w-3.5"
            >
              <rect x="6" y="4" width="12" height="17" rx="2" />
              <path d="M9 9h6M9 13h6M9 17h3" />
            </svg>
            {topic.mcqs} MCQs
          </span>
          <span className="flex items-center gap-1 text-slate-500">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
              <circle cx="12" cy="12" r="9" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            {topic.durationMinutes ?? 15} min
          </span>
          {topic.locked ? (
            <ProBadge />
          ) : topic.done !== undefined ? (
            <span>· {topic.done} done</span>
          ) : null}
        </div>
      </div>
    </>
  );

  return (
    <li>
      {href ? (
        <CardLink
          href={href}
          className={`${boxClass} transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}
        >
          {content}
        </CardLink>
      ) : (
        <div className={boxClass}>{content}</div>
      )}
    </li>
  );
}
