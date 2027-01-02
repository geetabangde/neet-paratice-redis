"use client";

import { FileQuestion, FileText, ImageIcon, Pencil, Plus, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { deleteQuestion, fetchQuestionPage, type QuestionListParams, type QuestionPage } from "@/lib/questions-api";
import { PageHeader } from "@/components/common/page-header";
import { ListCard } from "@/components/common/list-card";
import { RowActions } from "@/components/common/row-actions";
import { DifficultyBadge, QuestionStatusBadge } from "@/components/common/status-badges";
import { useAdminStore } from "@/components/providers/admin-store-provider";
import { useToast } from "@/components/providers/toast-provider";
import { GalleryButton } from "@/components/gallery/image-gallery";
import { Badge } from "@/components/ui/badge";
import { Button, buttonStyles } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/form-controls";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { Tabs } from "@/components/ui/tabs";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { imageUrl } from "@/lib/images-api";
import { preview } from "@/lib/rich-text";
import { indexById } from "@/lib/selectors";
import type { Question } from "@/types";

type StatusFilter = "all" | "published" | "draft";

const PAGE_SIZE = 20;

const typeLabels = { single: "Single correct", multiple: "Multiple correct" } as const;

export function QuestionsView({
  initialQuery = "",
  initialSubject = "all",
  initialTopic = "all",
}: {
  initialQuery?: string;
  initialSubject?: string;
  initialTopic?: string;
}) {
  const { subjects, topics, removeQuestion, contentStatus, reloadContent } = useAdminStore();
  const toast = useToast();

  const [query, setQuery] = useState(initialQuery);
  const [subjectFilter, setSubjectFilter] = useState(initialSubject);
  const [topicFilter, setTopicFilter] = useState(initialTopic);
  const [difficulty, setDifficulty] = useState("all");
  const [type, setType] = useState("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState<Question | null>(null);

  // When the address changes (a link from a subject or topic), the filters follow it. Done while rendering rather than in an
  // effect: React allows setting state this way when it is guarded, and it saves an extra render pass.
  const [syncedWith, setSyncedWith] = useState({ initialSubject, initialTopic });
  if (syncedWith.initialSubject !== initialSubject || syncedWith.initialTopic !== initialTopic) {
    setSyncedWith({ initialSubject, initialTopic });
    if (initialSubject && initialSubject !== "all") setSubjectFilter(initialSubject);
    if (initialTopic && initialTopic !== "all") setTopicFilter(initialTopic);
    setPage(1);
  }

  // The list is not kept in the panel: the server searches, filters and pages it, and sends only the page that is shown.
  // That keeps this screen quick when the bank holds many thousands of questions.
  const searchWords = useDebouncedValue(query.trim(), 300);
  const [reloadKey, setReloadKey] = useState(0);
  const params = useMemo<QuestionListParams>(
    () => ({ page, pageSize: PAGE_SIZE, search: searchWords, subjectId: subjectFilter, topicId: topicFilter, difficulty, type, status }),
    [page, searchWords, subjectFilter, topicFilter, difficulty, type, status],
  );
  // Names the request that was made. The answer is kept with it, so "loading" is simply "the answer is for another request".
  const requestKey = `${reloadKey}|${JSON.stringify(params)}`;
  // The newest page that arrived stays on screen (dimmed) while the next one is loading
  const [loaded, setLoaded] = useState<{ key: string; failed: boolean; data: QuestionPage | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchQuestionPage(params).then((result) => {
      if (cancelled) return;
      setLoaded((previous) => ({ key: requestKey, failed: !result.ok, data: result.ok ? result.data : (previous?.data ?? null) }));
    });
    return () => {
      cancelled = true;
    };
  }, [params, requestKey]);

  const data = loaded?.data ?? null;
  const loading = loaded?.key !== requestKey;
  const failed = loaded?.key === requestKey && loaded.failed;

  // The server may return an earlier page than the one asked for (the last page no longer exists after a delete)
  const total = data?.total ?? 0;
  const shownPage = data?.page ?? page;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const counts = data?.counts ?? { all: 0, published: 0, draft: 0 };

  async function confirmDelete(question: Question) {
    const result = await deleteQuestion(question.id);
    // 404 = already gone, so the list should drop it too
    if (!result.ok && result.status !== 404) {
      return toast({ title: "Could not delete the question", description: result.message, tone: "error" });
    }
    removeQuestion();
    setReloadKey((value) => value + 1);
    toast({ title: "Question deleted", description: `${question.id} was removed from the bank.` });
  }

  const subjectById = indexById(subjects.items);
  const topicById = indexById(topics.items);
  const topicChoices = topics.items.filter((topic) => subjectFilter === "all" || topic.subjectId === subjectFilter);

  const columns: Column<Question>[] = [
    {
      key: "question",
      header: "Question",
      primary: true,
      className: "max-w-md",
      cell: (question) => (
        <div className="flex min-w-0 items-start gap-3">
          {question.imageToken ? (
            // The picture comes from the API, not from this panel: a plain <img> shows it. Click it to see it full size.
            <a href={imageUrl(question.imageToken)} target="_blank" rel="noopener noreferrer" title="Open the image" className="shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(question.imageToken)} alt={`Image of question ${question.id}`} loading="lazy" className="h-12 w-16 rounded-md border border-slate-200 bg-white object-cover" />
            </a>
          ) : null}
          <div className="min-w-0">
            <p className="line-clamp-2 font-medium text-slate-900">{preview(question.text)}</p>
            <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
              {question.id}
              {question.imageToken ? (
                <span className="inline-flex items-center gap-1">
                  <ImageIcon className="h-3 w-3" aria-hidden="true" /> Image
                </span>
              ) : question.imageName ? (
                <span className="inline-flex items-center gap-1 text-amber-600" title="Only the file name was saved earlier. Edit the question and upload the image again.">
                  <ImageIcon className="h-3 w-3" aria-hidden="true" /> Image not uploaded
                </span>
              ) : null}
            </p>
          </div>
        </div>
      ),
    },
    { key: "subject", header: "Subject", cell: (q) => subjectById.get(q.subjectId)?.name ?? "—" },
    { key: "topic", header: "Topic", hideBelow: "lg", cell: (q) => topicById.get(q.topicId)?.name ?? "—" },
    { key: "type", header: "Type", hideBelow: "xl", cell: (q) => <Badge tone="slate">{typeLabels[q.type]}</Badge> },
    { key: "difficulty", header: "Difficulty", cell: (q) => <DifficultyBadge status={q.difficulty} /> },
    { key: "status", header: "Status", cell: (q) => <QuestionStatusBadge status={q.status} /> },
  ];

  const clearFilters = () => {
    setQuery("");
    setSubjectFilter("all");
    setTopicFilter("all");
    setDifficulty("all");
    setType("all");
    setStatus("all");
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Question bank"
        description="Every MCQ students can practise. Filter by subject, topic, difficulty or type."
        actions={
          <>
            <GalleryButton />
            <Link href="/questions/import" className={buttonStyles({ variant: "outline" })}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              Import from file
            </Link>
            <Link href="/questions/import-word" className={buttonStyles({ variant: "outline" })}>
              <FileText className="h-4 w-4" aria-hidden="true" />
              Import from Word
            </Link>
            <Link href="/questions/new" className={buttonStyles()}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add question
            </Link>
          </>
        }
      />

      {contentStatus === "error" || failed ? (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          Could not load questions from the server.
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (contentStatus === "error") reloadContent();
              setReloadKey((value) => value + 1);
            }}
          >
            Try again
          </Button>
        </div>
      ) : null}

      <ListCard
        toolbar={
          <div className="grid w-full gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[1.4fr_repeat(4,1fr)]">
            <SearchInput
              value={query}
              onChange={(value) => {
                setQuery(value);
                setPage(1);
              }}
              placeholder="Search question text or ID"
              className="sm:col-span-2 lg:col-span-3 xl:col-span-1"
            />
            <Select
              aria-label="Filter by subject"
              value={subjectFilter}
              onChange={(e) => {
                setSubjectFilter(e.target.value);
                setTopicFilter("all");
                setPage(1);
              }}
            >
              <option value="all">All subjects</option>
              {subjects.items.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by topic"
              value={topicFilter}
              onChange={(e) => {
                setTopicFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All topics</option>
              {topicChoices.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by difficulty"
              value={difficulty}
              onChange={(e) => {
                setDifficulty(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All difficulties</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </Select>
            <Select
              aria-label="Filter by question type"
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All types</option>
              <option value="single">Single correct</option>
              <option value="multiple">Multiple correct</option>
            </Select>
            <div className="sm:col-span-2 lg:col-span-3 xl:col-span-5">
              <Tabs
                ariaLabel="Filter by status"
                value={status}
                onChange={(value) => {
                  setStatus(value);
                  setPage(1);
                }}
                tabs={[
                  { value: "all", label: "All", count: counts.all },
                  { value: "published", label: "Published", count: counts.published },
                  { value: "draft", label: "Drafts", count: counts.draft },
                ]}
              />
            </div>
          </div>
        }
        footer={
          <Pagination
            page={shownPage}
            pageCount={pageCount}
            onPageChange={setPage}
            from={total === 0 ? 0 : (shownPage - 1) * PAGE_SIZE + 1}
            to={Math.min(shownPage * PAGE_SIZE, total)}
            total={total}
            noun="questions"
          />
        }
      >
        {data === null && !failed ? (
          <p role="status" className="py-16 text-center text-sm text-slate-500">
            Loading questions…
          </p>
        ) : (
          <div aria-busy={loading} className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <DataTable
              caption="Questions"
              columns={columns}
              rows={data?.questions ?? []}
              getRowId={(question) => question.id}
              empty={
                <EmptyState
                  icon={FileQuestion}
                  title="No questions found"
                  description="Nothing matches these filters. Clear them, or add a new question."
                  action={
                    <Button variant="outline" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  }
                />
              }
              actions={(question) => (
                <RowActions
                  actions={[
                    { label: `Edit ${question.id}`, icon: Pencil, href: `/questions/${question.id}/edit` },
                    { label: `Delete ${question.id}`, icon: Trash2, onClick: () => setDeleting(question), danger: true },
                  ]}
                />
              )}
            />
          </div>
        )}
      </ListCard>

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) void confirmDelete(deleting);
        }}
        title="Delete this question?"
        description={
          deleting ? (
            <>
              <strong className="text-slate-900">{deleting.id}</strong> will be removed from the question bank and from every
              test that uses it. This cannot be undone.
            </>
          ) : null
        }
        confirmLabel="Delete question"
      />
    </>
  );
}
