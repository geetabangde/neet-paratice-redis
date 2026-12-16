"use client";

import Link from "next/link";
import { fetchStudentAnalytics, type StudentAnalytics, type StudentTestHistoryItem } from "@/lib/studentContent";
import { useStudentFetch } from "@/lib/useStudentFetch";
import FullscreenLink from "./FullscreenLink";
import { ArrowRightIcon, LockIcon } from "./icons";

const messageClass = "mt-5 rounded-xl bg-white p-6 text-sm text-slate-600";

function toneBar(percent: number): string {
  if (percent >= 75) return "bg-emerald-500";
  if (percent >= 50) return "bg-accent";
  return "bg-amber-500";
}

function toneText(percent: number): string {
  if (percent >= 75) return "text-emerald-700 bg-emerald-50";
  if (percent >= 50) return "text-sky-700 bg-sky-50";
  return "text-amber-700 bg-amber-50";
}

function formatKind(kind: StudentTestHistoryItem["kind"]): string {
  if (kind === "grand") return "Grand Test";
  if (kind === "mini") return "Mini Test";
  return "Subject Test";
}

export default function AnalyticsView() {
  const { state, reload } = useStudentFetch(fetchStudentAnalytics);

  if (state.status === "loading") {
    return (
      <p role="status" className={messageClass}>
        Loading your performance analytics...
      </p>
    );
  }

  if (state.status !== "ready") {
    return (
      <div role="alert" className={`${messageClass} flex flex-wrap items-center gap-3`}>
        {state.status === "error" ? state.message : "Could not load your analytics."}
        <button
          suppressHydrationWarning
          type="button"
          onClick={reload}
          className="rounded-full bg-accent px-5 py-2 text-xs font-semibold text-white hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Try again
        </button>
      </div>
    );
  }

  const { analytics } = state.data;
  return <AnalyticsDashboard analytics={analytics} />;
}

function AnalyticsDashboard({ analytics }: { analytics: StudentAnalytics }) {
  const { summary, subjectPerformance, difficultyAccuracy, weakTopics, testHistory } = analytics;
  const practicedSubjects = subjectPerformance.filter((s) => s.attempted > 0);
  // Results the student may see (a test of an ended plan is listed, but its result is locked)
  const visibleTests = testHistory.flatMap((t) => (t.score !== null && t.percent !== null ? [{ ...t, score: t.score, percent: t.percent }] : []));
  const lockedCount = testHistory.length - visibleTests.length;
  // Chronological order for score trend (oldest -> newest)
  const chronologicalTests = [...visibleTests].reverse().slice(-10);

  return (
    <div className="mt-4 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Performance Analytics</h1>
          <p className="mt-1 text-xs text-slate-600">
            Track your QBank accuracy, subject strengths, weak topics, and Test Series scores.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/dashboard"
            className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold hover:bg-slate-50"
          >
            Practise QBank
          </Link>
          <Link
            href="/dashboard/test-series"
            className="rounded-full bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-dark"
          >
            Go to Test Series
          </Link>
        </div>
      </div>

      {/* KPI cards */}
      <section aria-label="Overall performance" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">QBank Accuracy</p>
          <p className="mt-2 text-3xl font-bold text-brand-950">{summary.qbankAccuracy}%</p>
          <p className="mt-1 text-xs text-slate-500">
            {summary.qbankCorrect} correct out of {summary.qbankAttempted} answered
          </p>
        </div>

        <div className="rounded-xl bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">QBank Completion</p>
          <p className="mt-2 text-3xl font-bold text-brand-950">{summary.qbankProgress}%</p>
          <p className="mt-1 text-xs text-slate-500">
            {summary.qbankAttempted} / {summary.qbankTotalQuestions} MCQs attempted
          </p>
        </div>

        <div className="rounded-xl bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Average Test Score</p>
          <p className="mt-2 text-3xl font-bold text-brand-950">{visibleTests.length > 0 || lockedCount === 0 ? `${summary.averageTestPercent}%` : "—"}</p>
          <p className="mt-1 text-xs text-slate-500">
            Across {visibleTests.length} {visibleTests.length === 1 ? "test" : "tests"} (Best: {summary.bestTestPercent}%)
            {lockedCount > 0 ? ` · ${lockedCount} locked` : ""}
          </p>
        </div>

        <div className="rounded-xl bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Bookmarked MCQs</p>
          <p className="mt-2 text-3xl font-bold text-brand-950">{summary.bookmarksCount}</p>
          <p className="mt-1 text-xs">
            <Link href="/dashboard/bookmarks" className="font-semibold text-accent-dark hover:underline">
              Review bookmarks →
            </Link>
          </p>
        </div>
      </section>

      {/* Test Score Trend + Difficulty Breakdown */}
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <section aria-labelledby="score-trend-title" className="rounded-xl bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 id="score-trend-title" className="text-base font-semibold">
                Test Series Score Trend
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">Percentage score across your recent submitted tests</p>
            </div>
            {chronologicalTests.length > 0 ? (
              <span className="text-xs font-semibold text-accent-dark">Latest: {visibleTests[0]?.percent ?? 0}%</span>
            ) : null}
          </div>

          {chronologicalTests.length > 0 ? (
            <div className="mt-5 flex h-44 items-end gap-3 border-b border-slate-100 pb-2">
              {chronologicalTests.map((t) => (
                <div key={t.attemptId} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-700">{t.percent}%</span>
                  <div className="flex h-28 w-full max-w-10 items-end overflow-hidden rounded-t-md bg-slate-100">
                    <div
                      className={`w-full rounded-t-md transition-all ${toneBar(t.percent)}`}
                      style={{ height: `${Math.max(6, t.percent)}%` }}
                      title={`${t.title}: ${t.score}/${t.totalMarks} (${t.percent}%)`}
                    />
                  </div>
                  <span className="max-w-full truncate text-[10px] text-slate-500" title={t.title}>
                    {t.completedAt}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-5 rounded-lg bg-slate-50 p-6 text-center text-xs text-slate-600">
              {lockedCount > 0 ? "The results of your tests are locked." : "No submitted tests yet."}{" "}
              <Link href={lockedCount > 0 ? "/dashboard/plans" : "/dashboard/test-series"} className="font-semibold text-accent-dark hover:underline">
                {lockedCount > 0 ? "Renew your plan to see them" : "Take your first test"}
              </Link>
            </div>
          )}
        </section>

        <section aria-labelledby="difficulty-title" className="rounded-xl bg-white p-5 shadow-sm sm:p-6">
          <h2 id="difficulty-title" className="text-base font-semibold">
            Accuracy by Difficulty
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">Your QBank accuracy across Easy, Medium &amp; Hard questions</p>

          <div className="mt-5 space-y-4">
            {difficultyAccuracy.map((item) => (
              <div key={item.level}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">{item.label}</span>
                  <span className="text-slate-600">
                    {item.attempted > 0 ? `${item.accuracy}% (${item.correct}/${item.attempted})` : "Not attempted"}
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${item.attempted > 0 ? toneBar(item.accuracy) : "bg-slate-200"}`}
                    style={{ width: `${item.attempted > 0 ? item.accuracy : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Subject-wise Performance + Weak Topics */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="subject-perf-title" className="rounded-xl bg-white p-5 shadow-sm sm:p-6">
          <h2 id="subject-perf-title" className="text-base font-semibold">
            Subject-wise QBank Performance
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">Accuracy and completion across subjects</p>

          {practicedSubjects.length > 0 ? (
            <ul className="mt-4 space-y-3.5">
              {[...practicedSubjects]
                .sort((a, b) => b.accuracy - a.accuracy || b.attempted - a.attempted)
                .map((subj) => (
                  <li key={subj.subjectId}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <Link href={`/dashboard/${subj.slug}`} className="truncate font-semibold text-slate-800 hover:text-accent-dark hover:underline">
                        {subj.name}
                      </Link>
                      <span className="shrink-0 text-slate-600">
                        <strong className="text-brand-950">{subj.accuracy}%</strong> · {subj.correct}/{subj.attempted}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                      <div className={`h-full rounded-full ${toneBar(subj.accuracy)}`} style={{ width: `${subj.accuracy}%` }} />
                    </div>
                  </li>
                ))}
            </ul>
          ) : (
            <div className="mt-5 rounded-lg bg-slate-50 p-6 text-center text-xs text-slate-600">
              Start solving QBank questions to see subject-wise accuracy.{" "}
              <Link href="/dashboard" className="font-semibold text-accent-dark hover:underline">
                Open QBank
              </Link>
            </div>
          )}
        </section>

        <section aria-labelledby="weak-topics-title" className="rounded-xl bg-white p-5 shadow-sm sm:p-6">
          <h2 id="weak-topics-title" className="text-base font-semibold">
            Topics to Focus On
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">Lowest-accuracy topics from your attempted QBank practice</p>

          {weakTopics.length > 0 ? (
            <ul className="mt-4 divide-y divide-slate-100">
              {weakTopics.map((topic) => (
                <li key={topic.topicId} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-800">{topic.topicName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {topic.subjectName} · {topic.moduleName} ({topic.correct}/{topic.attempted})
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${toneText(topic.accuracy)}`}>
                      {topic.accuracy}%
                    </span>
                    {topic.locked ? (
                      <Link
                        href="/dashboard/plans"
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <LockIcon className="h-3 w-3" />
                        PRO
                      </Link>
                    ) : (
                      <FullscreenLink
                        href={`/dashboard/${topic.subjectSlug}/topics/${topic.topicId}`}
                        className="rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-dark hover:bg-accent hover:text-white"
                      >
                        Practise
                      </FullscreenLink>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-5 rounded-lg bg-slate-50 p-6 text-center text-xs text-slate-600">
              Practise at least one QBank topic to identify weak areas.
            </div>
          )}
        </section>
      </div>

      {/* Test Series Attempts History */}
      <section aria-labelledby="test-history-title" className="rounded-xl bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 id="test-history-title" className="text-base font-semibold">
              Test Series Results History
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">Your scores, ranks, and answers review</p>
          </div>
          <Link href="/dashboard/test-series" className="text-xs font-semibold text-accent-dark hover:underline">
            All tests →
          </Link>
        </div>

        {testHistory.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="pb-2.5 font-semibold">Test</th>
                  <th className="pb-2.5 font-semibold">Type</th>
                  <th className="pb-2.5 font-semibold">Score</th>
                  <th className="pb-2.5 font-semibold">Accuracy</th>
                  <th className="pb-2.5 font-semibold">Rank</th>
                  <th className="pb-2.5 font-semibold">Date</th>
                  <th className="pb-2.5 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {testHistory.map((item) => (
                  <tr key={item.attemptId}>
                    <td className="py-3 pr-3 font-semibold text-slate-900">{item.title}</td>
                    <td className="py-3 pr-3 text-slate-600">
                      {formatKind(item.kind)} · {item.pattern}
                    </td>
                    {item.score !== null && item.percent !== null ? (
                      <>
                        <td className="py-3 pr-3 font-medium text-slate-900">
                          {item.score}/{item.totalMarks}{" "}
                          <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${toneText(item.percent)}`}>
                            {item.percent}%
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-slate-600">
                          {item.correct}✔ · {item.incorrect}✖ · {item.unattempted}–
                        </td>
                        <td className="py-3 pr-3 font-medium text-slate-800">
                          #{item.rank} <span className="text-slate-400">/ {item.finishedBy}</span>
                        </td>
                      </>
                    ) : (
                      <td colSpan={3} className="py-3 pr-3 text-slate-400">
                        Result locked: your plan has ended
                      </td>
                    )}
                    <td className="py-3 pr-3 whitespace-nowrap text-slate-500">{item.completedAt}</td>
                    <td className="py-3 text-right">
                      {item.canReview ? (
                        <Link
                          href={`/dashboard/test-series/attempt?id=${item.testId}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-dark"
                        >
                          Review
                          <ArrowRightIcon className="h-3.5 w-3.5" />
                        </Link>
                      ) : (
                        <Link
                          href={`/dashboard/plans?testId=${item.testId}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          <LockIcon className="h-3 w-3" />
                          Unlock
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-4 rounded-lg bg-slate-50 p-6 text-center text-xs text-slate-600">
            You haven&apos;t submitted any Test Series exams yet.
          </div>
        )}
      </section>
    </div>
  );
}
