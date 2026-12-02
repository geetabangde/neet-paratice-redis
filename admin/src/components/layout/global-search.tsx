"use client";

import { BookOpen, ClipboardList, FileQuestion, Search, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAdminStore } from "@/components/providers/admin-store-provider";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useDismiss } from "@/hooks/use-dismiss";
import { cn } from "@/lib/cn";
import { fetchQuestionPage } from "@/lib/questions-api";
import { preview } from "@/lib/rich-text";

interface SearchHit {
  id: string;
  group: string;
  title: string;
  detail: string;
  href: string;
  icon: LucideIcon;
}

const MAX_HITS = 8;
const NO_HITS: SearchHit[] = [];

// The search box in the header. It looks through students, subjects, questions and tests
// and links straight to what it finds. The students, subjects and tests are searched in the panel; the questions are searched
// by the server (the question bank can be very large), a moment after the admin stops typing.
export function GlobalSearch({ className }: { className?: string }) {
  const router = useRouter();
  const { students, subjects, tests } = useAdminStore();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useDismiss(ref, open, () => setOpen(false));

  const term = query.trim();
  const searchTerm = useDebouncedValue(term, 250);
  // The questions the server found, and for which words
  const [found, setFound] = useState<{ term: string; hits: SearchHit[] }>({ term: "", hits: [] });

  useEffect(() => {
    if (searchTerm.length < 2) return;
    let cancelled = false;
    void fetchQuestionPage({ page: 1, pageSize: MAX_HITS, search: searchTerm, subjectId: "", topicId: "", difficulty: "", type: "", status: "" }).then((result) => {
      if (cancelled) return;
      const hits: SearchHit[] = result.ok
        ? result.data.questions.map((q) => ({ id: q.id, group: "Questions", title: preview(q.text), detail: q.id, href: `/questions/${q.id}/edit`, icon: FileQuestion }))
        : [];
      setFound({ term: searchTerm, hits });
    });
    return () => {
      cancelled = true;
    };
  }, [searchTerm]);

  // Questions are shown only for the words that were asked about. Until the server answers, the others show alone.
  const searching = term.length >= 2 && found.term !== term;
  const questionHits = term.length >= 2 && found.term === term ? found.hits : NO_HITS;

  const hits = useMemo<SearchHit[]>(() => {
    const lower = term.toLowerCase();
    if (lower.length < 2) return [];
    const has = (...texts: string[]) => texts.some((text) => text.toLowerCase().includes(lower));

    return [
      ...students.items
        .filter((s) => has(s.name, s.email, s.phone))
        .map((s) => ({ id: s.id, group: "Students", title: s.name, detail: s.email, href: `/students/${s.id}`, icon: Users })),
      ...subjects.items
        .filter((s) => has(s.name))
        .map((s) => ({ id: s.id, group: "Subjects", title: s.name, detail: "Subject", href: "/subjects", icon: BookOpen })),
      ...questionHits,
      ...tests.items
        .filter((t) => has(t.title))
        .map((t) => ({ id: t.id, group: "Tests", title: t.title, detail: t.status, href: `/tests/${t.id}/edit`, icon: ClipboardList })),
    ].slice(0, MAX_HITS);
  }, [term, students.items, subjects.items, questionHits, tests.items]);

  function go(href: string) {
    setOpen(false);
    setQuery("");
    router.push(href);
  }

  return (
    <div ref={ref} className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <input
        type="search"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && hits[0]) go(hits[0].href);
        }}
        placeholder="Search students, questions, tests…"
        aria-label="Search students, subjects, questions and tests"
        className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 transition [&::-webkit-search-cancel-button]:hidden focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100"
      />

      <p className="sr-only" aria-live="polite">
        {open && term.length >= 2 && !searching ? `${hits.length} results` : ""}
      </p>

      {open && term.length >= 2 ? (
        <div className="absolute inset-x-0 top-full z-40 mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          {hits.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">
              {searching ? "Searching…" : <>Nothing found for &ldquo;{term}&rdquo;</>}
            </p>
          ) : (
            <ul className="max-h-80 overflow-y-auto py-1.5">
              {hits.map((hit) => {
                const Icon = hit.icon;
                return (
                  <li key={`${hit.group}-${hit.id}`}>
                    <Link
                      href={hit.href}
                      onClick={() => go(hit.href)}
                      className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900">{hit.title}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {hit.group} · {hit.detail}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
