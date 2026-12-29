"use client";

import Image from "next/image";
import { useState } from "react";
import { questionImageUrl, type DashModule, type DashTopic } from "@/lib/studentContent";
import { moduleLook, topicLook } from "@/lib/subjectLook";
import { ChevronDownIcon } from "./icons";
import ProBadge from "./ProBadge";
import TopicRow from "./TopicRow";

type Filter = "all" | "completed" | "unattempted" | "free";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "completed", label: "Completed" },
  { key: "unattempted", label: "Unattempted" },
  { key: "free", label: "Free" },
];

const isCompleted = (topic: DashTopic) => topic.questionCount > 0 && topic.answeredCount >= topic.questionCount;

function matchesFilter(filter: Filter, mod: DashModule, topic: DashTopic): boolean {
  if (filter === "completed") return isCompleted(topic);
  if (filter === "unattempted") return topic.answeredCount === 0;
  if (filter === "free") return mod.isFree;
  return true;
}

const chipClass = (active: boolean) =>
  `inline-flex items-center rounded-full border px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
    active ? "border-accent bg-accent text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
  }`;

const textButtonClass =
  "rounded px-1 text-xs font-semibold text-accent-dark hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

// The modules of a subject and the topics inside them, made to stay usable with many modules (50 or more): each module is a
// single row that opens and closes, the topics are small rows in two columns, and the student can narrow the list down with
// the buttons (All, Completed, Unattempted, Free) or by typing a name.
export default function SubjectBrowser({ subjectSlug, modules }: { subjectSlug: string; modules: DashModule[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  // The modules that are open. A subject with a few modules shows them all open; one with many opens only the first module the
  // student has not finished, so the page does not start as a very long list.
  const [open, setOpen] = useState<Set<number>>(() => {
    if (modules.length <= 3) return new Set(modules.map((m) => m.id));
    const next = modules.find((m) => m.questionCount === 0 || m.answeredCount < m.questionCount) ?? modules[0];
    return new Set([next.id]);
  });

  const text = query.trim().toLowerCase();
  // While the list is narrowed down, every module that has a match is shown open, so the matches are never hidden in a closed module
  const narrowed = filter !== "all" || text !== "";

  const counts: Record<Filter, number> = { all: 0, completed: 0, unattempted: 0, free: 0 };
  for (const mod of modules) {
    for (const topic of mod.topics) {
      for (const f of FILTERS) if (matchesFilter(f.key, mod, topic)) counts[f.key] += 1;
    }
  }

  const rows = modules
    .map((mod, index) => {
      const moduleHit = text !== "" && mod.name.toLowerCase().includes(text);
      const topics = mod.topics.filter((topic) => matchesFilter(filter, mod, topic) && (text === "" || moduleHit || topic.name.toLowerCase().includes(text)));
      return { mod, number: index + 1, topics };
    })
    .filter((row) => !narrowed || row.topics.length > 0);

  function toggle(id: number) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <>
      {/* Stays at the top while the list is scrolled */}
      <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center gap-2 bg-tint px-4 py-2 sm:-mx-6 sm:px-6">
        <div role="group" aria-label="Show topics" className="flex flex-wrap items-center gap-2">
          {FILTERS.map(({ key, label }) => (
            <button suppressHydrationWarning key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={chipClass(filter === key)}>
              {label} ({counts[key]})
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {modules.length > 1 && !narrowed ? (
            <span className="flex items-center gap-1 text-slate-400">
              <button suppressHydrationWarning type="button" onClick={() => setOpen(new Set(modules.map((m) => m.id)))} className={textButtonClass}>
                Expand all
              </button>
              |
              <button suppressHydrationWarning type="button" onClick={() => setOpen(new Set())} className={textButtonClass}>
                Collapse all
              </button>
            </span>
          ) : null}
          <input
            suppressHydrationWarning
            type="search"
            aria-label="Find a module or a topic"
            placeholder="Find a module or topic"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="w-full rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs outline-none placeholder:text-slate-500 focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 sm:w-56"
          />
        </div>
      </div>

      {rows.length === 0 ? (
        <p role="status" className="mt-2 flex flex-wrap items-center gap-3 rounded-xl bg-white p-4 text-sm text-slate-600">
          No topics match.
          <button
            suppressHydrationWarning
            type="button"
            onClick={() => {
              setFilter("all");
              setQuery("");
            }}
            className="rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-white hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Show everything
          </button>
        </p>
      ) : (
        <ul className="mt-1 space-y-2">
          {rows.map(({ mod, number, topics }) => {
            const isOpen = narrowed || open.has(mod.id);
            // The picture the admin uploaded for the module; without one, the designed picture or the subject's picture
            const ownPicture = mod.imageToken ? questionImageUrl(mod.imageToken) : null;
            const picture = ownPicture ?? moduleLook(subjectSlug, mod.name).src;
            const percent = mod.questionCount > 0 ? Math.min(100, Math.round((mod.answeredCount / mod.questionCount) * 100)) : 0;
            return (
              <li key={mod.id}>
                <h2 className="text-base">
                  <button
                    suppressHydrationWarning
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`module-topics-${mod.id}`}
                    disabled={narrowed}
                    onClick={() => toggle(mod.id)}
                    className="flex w-full items-center gap-3 rounded-xl bg-white p-2 text-left transition-shadow enabled:hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-accent text-[11px] font-medium text-white">{number}</span>
                    {picture ? (
                      <span className="hidden h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-accent-soft sm:flex">
                        {ownPicture ? (
                          // The picture comes from the API server, not from this site: next/image would need that address set up first
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={ownPicture} alt="" loading="lazy" className="h-full w-full object-cover" />
                        ) : (
                          <Image src={picture} alt="" width={96} height={96} className="h-7 w-7 object-contain" />
                        )}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-semibold">{mod.name}</span>
                      <span className="block text-[11px] text-black/70">
                        {mod.topics.length} {mod.topics.length === 1 ? "topic" : "topics"} · {mod.questionCount} MCQs · {mod.answeredCount} done
                      </span>
                    </span>
                    {mod.locked ? null : (
                      <span className="hidden items-center gap-2 sm:flex" aria-hidden="true">
                        <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
                          <span className="block h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
                        </span>
                        <span className="w-9 text-right text-[11px] tabular-nums text-black/70">{percent}%</span>
                      </span>
                    )}
                    {mod.locked ? <ProBadge className="shrink-0" /> : null}
                    <ChevronDownIcon className={`h-4 w-4 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""} ${narrowed ? "opacity-30" : ""}`} />
                  </button>
                </h2>

                {isOpen ? (
                  topics.length > 0 ? (
                    <ul id={`module-topics-${mod.id}`} className="mt-2 grid gap-2 sm:pl-9 md:grid-cols-2">
                      {topics.map((topic) => (
                        <TopicRow
                          key={topic.id}
                          topic={{
                            name: topic.name,
                            mcqs: topic.questionCount,
                            durationMinutes: topic.durationMinutes,
                            done: topic.answeredCount,
                            ...topicLook(subjectSlug, topic.name),
                            // The picture the admin uploaded for the topic, when there is one
                            uploadedSrc: topic.imageToken ? questionImageUrl(topic.imageToken) : undefined,
                            locked: mod.locked,
                          }}
                          // A locked topic leads to the plans, where the student can unlock it
                          href={mod.locked ? "/dashboard/plans" : `/dashboard/${subjectSlug}/topics/${topic.id}`}
                          fullscreen={!mod.locked}
                        />
                      ))}
                    </ul>
                  ) : (
                    <p id={`module-topics-${mod.id}`} className="mt-2 rounded-xl bg-white p-3 text-sm text-slate-600 sm:ml-9">
                      Topics for this module will be added soon.
                    </p>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
