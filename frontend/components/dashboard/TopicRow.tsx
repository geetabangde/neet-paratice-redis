import Image from "next/image";
import Link from "next/link";
import type { SubjectTopic } from "@/types/dashboard";
import FullscreenLink from "./FullscreenLink";
import ProBadge from "./ProBadge";

type TopicRowProps = {
  topic: SubjectTopic;
  // Where the row leads: the practice page, or the plans for a locked topic
  href: string;
  // The row opens a practice page: it goes to full screen (a locked topic leads to the plans, which stay in the normal window)
  fullscreen?: boolean;
};

// One topic as a compact row: a small picture, the name, the number of MCQs and the time, and how far the student has got.
// Rows are small on purpose, so a subject with many modules and topics does not need a lot of scrolling.
export default function TopicRow({ topic, href, fullscreen = false }: TopicRowProps) {
  const RowLink = fullscreen ? FullscreenLink : Link;
  const done = topic.done ?? 0;
  const percent = topic.mcqs > 0 ? Math.min(100, Math.round((done / topic.mcqs) * 100)) : 0;
  const finished = topic.mcqs > 0 && done >= topic.mcqs;

  return (
    <li>
      <RowLink
        href={href}
        className="flex items-center gap-3 rounded-xl bg-white p-2 transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-accent-soft">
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
              className={topic.fullBleed ? "h-full w-full object-cover" : "h-9 w-16 object-contain"}
            />
          ) : (
            <span aria-hidden="true" className="text-xl font-bold text-accent-dark">
              {topic.name.charAt(0).toUpperCase()}
            </span>
          )}
        </span>

        <span className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{topic.name}</h3>
          <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-black/70">
            {topic.mcqs} MCQs
            <span aria-hidden="true">·</span>
            {topic.durationMinutes ?? 15} min
          </span>
          {topic.locked ? null : (
            <span className="mt-1.5 flex items-center gap-2">
              <span
                role="progressbar"
                aria-label="Questions done"
                aria-valuemin={0}
                aria-valuemax={topic.mcqs}
                aria-valuenow={done}
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200"
              >
                <span className={`block h-full rounded-full ${finished ? "bg-green-500" : "bg-accent"}`} style={{ width: `${percent}%` }} />
              </span>
              <span className="text-[11px] tabular-nums text-black/70">
                {done}/{topic.mcqs}
              </span>
            </span>
          )}
        </span>

        {topic.locked ? (
          <ProBadge className="shrink-0" />
        ) : finished ? (
          <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-green-500" aria-label="Completed" role="img">
            <circle cx="12" cy="12" r="10" fill="currentColor" />
            <path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : null}
      </RowLink>
    </li>
  );
}
