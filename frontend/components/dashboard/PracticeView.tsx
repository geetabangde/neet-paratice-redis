"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { enterFullscreen, leaveFullscreen, useFullscreen, useFullscreenSupported } from "@/lib/fullscreen";
import type { AnswerFeedback, Letter, PracticeQuestion, RevealedAnswer } from "@/lib/studentContent";
import InHeader, { HEADER_LEFT, HEADER_RIGHT } from "./InHeader";
import { ArrowLeftIcon, BookmarkIcon, ClockIcon } from "./icons";
import { useModalDialog } from "./useModalDialog";
import QuestionImage from "./QuestionImage";
import RichText from "./RichText";
import ReviewFilterBar, { type ReviewFilter } from "./ReviewFilterBar";
import useArrowKeys from "./useArrowKeys";
import Countdown from "./Countdown";
import TestResult from "./TestResult";
import Timer from "./Timer";
import type { ToggleBookmark } from "./useToggleBookmark";

const LETTERS: Letter[] = ["A", "B", "C", "D"];


// What a screen needs to know after the student answered: what was chosen, and what the server said
type Answered = { selected: Letter[]; feedback: AnswerFeedback };

const CLOCK_PREFIX = "hn_practice_clock_";

// The seconds left for a practice: the whole time, or (after a reload of the page) what was left when the page was reloaded
function secondsLeftAtOpen(total: number | undefined, clockKey: string | undefined): number | undefined {
  if (total === undefined || !clockKey) return total;
  try {
    const endsAt = Number(sessionStorage.getItem(CLOCK_PREFIX + clockKey));
    const left = Math.ceil((endsAt - Date.now()) / 1000);
    if (endsAt > 0 && left > 0) return Math.min(left, total);
  } catch {
    // no browser storage: the whole time
  }
  return total;
}

export type SubmitAnswer = (questionId: number, selected: Letter[]) => Promise<{ ok: true; feedback: AnswerFeedback } | { ok: false; message: string }>;

// Asks the server for the right answers of the questions that were not answered, for the review
export type RevealAnswers = (questionIds: number[]) => Promise<{ ok: true; answers: Record<number, RevealedAnswer> } | { ok: false; message: string }>;

type PracticeViewProps = {
  title: string;
  questions: PracticeQuestion[];
  durationMinutes?: number;
  durationSeconds?: number;
  // Sends the answer to the server, which marks it and saves it
  submit: SubmitAnswer;
  // regular: each answer is marked at once, with its explanation. exam: the choices are only kept until the student submits the
  // module; then every answer is marked and the review shows the right answers.
  mode?: "regular" | "exam";
  // Gives the right answers of the questions that were not answered, so the review shows them too. Leave it out and the review
  // shows only the questions that were answered.
  reveal?: RevealAnswers;
  // Saves or removes the bookmark of a question. Leave it out to show no bookmark button.
  toggleBookmark?: ToggleBookmark;
  // Where the Back button goes. Leave it out to show no Back button.
  backHref?: string;
  // Where "Finish" goes at the end of the review. Leave it out and "Finish" opens the result again.
  finishHref?: string;
  // The answers the student gave on an earlier visit (a topic opened again): they are shown filled in, with the marking and the
  // explanation, and the practice opens at the first question that was not answered yet. "Retake" clears them from the screen.
  previousAnswers?: Record<number, Answered>;
  // Names this practice for a reload of the page: the time that is left is kept in the browser, so a reload does not start the clock again
  clockKey?: string;
};

const roundButtonClass =
  "inline-flex items-center gap-2 rounded px-6 py-2 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5ec6e0] disabled:cursor-not-allowed disabled:opacity-50";

// Practice: one question at a time. A single-answer question is marked the moment an option is picked.
// A multiple-answer question lets the student pick several options and then press "Check answer".
// The right answer and the explanation come from the server only after the answer was sent.
export default function PracticeView({ title, questions, durationMinutes, durationSeconds, submit, mode = "regular", reveal, toggleBookmark, backHref, finishHref, previousAnswers, clockKey }: PracticeViewProps) {
  const fullscreenOk = useFullscreenSupported();
  const fullscreen = useFullscreen();
  // A topic opened again starts at the first question that was not answered yet
  const [index, setIndex] = useState(() => {
    const first = questions.findIndex((q) => !previousAnswers?.[q.id]);
    return first === -1 ? 0 : first;
  });
  const [attemptKey, setAttemptKey] = useState(0);
  const totalSeconds = durationSeconds ?? (durationMinutes ? durationMinutes * 60 : undefined);
  const [countdownSeconds, setCountdownSeconds] = useState(() => secondsLeftAtOpen(totalSeconds, clockKey));
  // Options picked but not sent yet (multiple-answer questions), by question id
  const [draft, setDraft] = useState<Record<number, Letter[]>>({});
  const [answered, setAnswered] = useState<Record<number, Answered>>(() => previousAnswers ?? {});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  // The review: after "Review answer" every question is shown again with the right answer, the answer the student gave and the explanation.
  // A topic that was finished on an earlier visit (every question has an earlier answer) opens straight in the review, with Retake
  // where the clock would be: it is not a new attempt.
  const [reviewing, setReviewing] = useState(() => mode !== "exam" && previousAnswers !== undefined && questions.length > 0 && questions.every((q) => previousAnswers[q.id] !== undefined));
  useEffect(() => {
    // No clock runs in the review
    if (!clockKey || countdownSeconds === undefined || reviewing) return;
    const key = CLOCK_PREFIX + clockKey;
    try {
      sessionStorage.setItem(key, String(Date.now() + countdownSeconds * 1000));
    } catch {
      // no browser storage: a reload starts the time again
    }
    // Leaving the practice (not reloading it) forgets the clock
    return () => {
      try {
        sessionStorage.removeItem(key);
      } catch {
        // nothing to remove
      }
    };
  }, [clockKey, countdownSeconds, attemptKey, reviewing]);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [revealed, setRevealed] = useState<Record<number, RevealedAnswer>>({});
  const [revealing, setRevealing] = useState(false);
  // Exam mode: the module was submitted (all the answers are marked now), the "Submit?" box, and the answers being sent
  const [examDone, setExamDone] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submittingExam, setSubmittingExam] = useState(false);
  const confirmRef = useModalDialog(confirmOpen);
  // Which questions are bookmarked: what the server said at the start, then what the student changes
  const [bookmarked, setBookmarked] = useState<Record<number, boolean>>(() => Object.fromEntries(questions.map((q) => [q.id, q.bookmarked])));
  const [marking, setMarking] = useState(false);

  const question = questions[index];
  const result = answered[question.id];
  // What is known about the question: what the server said to the answer, or (in the review) the right answer it revealed
  const known: { correct: Letter[]; explanation: string; percents: Record<Letter, number> } | undefined = result?.feedback ?? (reviewing ? revealed[question.id] : undefined);
  const picked = result?.selected ?? (reviewing ? [] : (draft[question.id] ?? []));
  // The questions that are on offer (their numbers in the module): all of them, or in the review the ones of the chosen filter
  const verdictOf = (id: number): Exclude<ReviewFilter, "all"> => (answered[id] ? (answered[id].feedback.isCorrect ? "right" : "wrong") : "unanswered");
  const reviewCounts: Record<ReviewFilter, number> = {
    all: questions.length,
    right: questions.filter((q) => verdictOf(q.id) === "right").length,
    wrong: questions.filter((q) => verdictOf(q.id) === "wrong").length,
    unanswered: questions.filter((q) => verdictOf(q.id) === "unanswered").length,
  };
  const activeFilter: ReviewFilter = reviewing && reviewCounts[reviewFilter] > 0 ? reviewFilter : "all";
  const shown = questions.map((_, i) => i).filter((i) => activeFilter === "all" || verdictOf(questions[i].id) === activeFilter);
  const position = Math.max(0, shown.indexOf(index));
  const isLast = position === shown.length - 1;
  // In exam mode, until the module is submitted nothing is marked
  const examRunning = mode === "exam" && !examDone;

  // The left and right arrow keys: the previous and the next question (not while an answer is being sent)
  useArrowKeys(
    !sending && !submittingExam && !resultOpen && !confirmOpen,
    () => {
      if (position > 0) goTo(shown[position - 1]);
    },
    () => {
      if (!isLast) goTo(shown[position + 1]);
    },
  );

  const rightShare = known ? Math.round(known.correct.reduce((sum, l) => sum + (known.percents[l] ?? 0), 0) * 100) / 100 : 0;

  const answeredList = Object.values(answered);
  const correctCount = answeredList.filter((a) => a.feedback.isCorrect).length;
  const incorrectCount = answeredList.length - correctCount;

  async function send(selected: Letter[]) {
    setSending(true);
    setError(null);
    const outcome = await submit(question.id, selected);
    setSending(false);
    if (!outcome.ok) return setError(outcome.message);
    setAnswered((prev) => ({ ...prev, [question.id]: { selected, feedback: outcome.feedback } }));
  }

  function choose(letter: Letter) {
    if (result || sending || reviewing || submittingExam) return;
    // Exam mode: the choice is only kept. Nothing is sent, and nothing is marked, until the module is submitted.
    if (examRunning) {
      setDraft((prev) => {
        const now = prev[question.id] ?? [];
        const next = question.type === "single" ? [letter] : now.includes(letter) ? now.filter((l) => l !== letter) : [...now, letter].sort();
        return { ...prev, [question.id]: next };
      });
      return;
    }
    if (question.type === "single") {
      // One answer only: choosing it is answering it
      void send([letter]);
      return;
    }
    setDraft((prev) => {
      const now = prev[question.id] ?? [];
      return { ...prev, [question.id]: now.includes(letter) ? now.filter((l) => l !== letter) : [...now, letter].sort() };
    });
  }

  // The button changes only after the server has saved the change
  async function flipBookmark() {
    if (!toggleBookmark || marking) return;
    const next = !bookmarked[question.id];
    setMarking(true);
    setError(null);
    const outcome = await toggleBookmark(question.id, next);
    setMarking(false);
    if (!outcome.ok) return setError(outcome.message);
    setBookmarked((prev) => ({ ...prev, [question.id]: next }));
  }

  // The question on screen stays when it belongs to the new filter; otherwise the review goes to the first question that does
  function chooseFilter(next: ReviewFilter) {
    setError(null);
    setReviewFilter(next);
    if (next === "all" || verdictOf(question.id) === next) return;
    const first = questions.findIndex((q) => verdictOf(q.id) === next);
    if (first !== -1) setIndex(first);
  }

  function goTo(next: number) {
    setError(null);
    setIndex(next);
  }

  // "Review answer": the questions that were not answered get their right answers from the server, then the review starts at the first question
  async function startReview() {
    if (revealing) return;
    setError(null);
    const missing = questions.filter((q) => !answered[q.id]).map((q) => q.id);
    if (missing.length > 0 && reveal) {
      setRevealing(true);
      const outcome = await reveal(missing);
      setRevealing(false);
      if (outcome.ok) setRevealed(outcome.answers);
      else setError(outcome.message);
    }
    setReviewing(true);
    setReviewFilter("all");
    setIndex(0);
    setResultOpen(false);
  }

  // Exam mode: sends every choice to the server (which marks and saves them), then the result box opens. Choices that were already
  // sent (an earlier try that stopped half way) are not sent again.
  async function submitExam() {
    setConfirmOpen(false);
    setSubmittingExam(true);
    setError(null);
    const marked: Record<number, Answered> = {};
    for (const [id, selected] of Object.entries(draft)) {
      if (selected.length === 0 || answered[Number(id)]) continue;
      const outcome = await submit(Number(id), selected);
      if (!outcome.ok) {
        setAnswered((prev) => ({ ...prev, ...marked }));
        setSubmittingExam(false);
        setError(`${outcome.message} Some answers were not sent: press Submit again.`);
        return;
      }
      marked[Number(id)] = { selected, feedback: outcome.feedback };
    }
    setAnswered((prev) => ({ ...prev, ...marked }));
    setDraft({});
    setExamDone(true);
    setSubmittingExam(false);
    setResultOpen(true);
  }

  function retake() {
    setAnswered({});
    setExamDone(false);
    setRevealed({});
    setReviewing(false);
    setReviewFilter("all");
    setDraft({});
    setError(null);
    setIndex(0);
    setResultOpen(false);
    setCountdownSeconds(totalSeconds);
    setAttemptKey((k) => k + 1);
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* Back sits in the header bar, next to the page title (InHeader) */}
        {backHref ? (
          <InHeader slot={HEADER_LEFT}>
            <Link
              href={backHref}
              aria-label="Back"
              onClick={(event) => {
                // Exam mode keeps the choices only on this page until the module is submitted: ask before they are lost
                const unsent = examRunning && Object.values(draft).some((letters) => letters.length > 0);
                if (unsent && !window.confirm("Your answers are not submitted yet. If you leave now they are lost. Leave anyway?")) event.preventDefault();
                // Leaving the practice brings the normal window back (it went full screen when the practice started)
                else void leaveFullscreen();
              }}
              className="mr-1 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <ArrowLeftIcon className="h-4 w-4" />
              <span className="hidden sm:inline">Back</span>
            </Link>
          </InHeader>
        ) : null}
        <div className="mr-auto">
          <h1 className="text-xl font-bold">{title}</h1>
          <h2 className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold uppercase text-slate-500">
            <span>MCQs · Question {index + 1} of {questions.length}</span>
            {activeFilter !== "all" ? (
              <>
                <span>·</span>
                <span className="text-slate-700">
                  {position + 1} of {shown.length} {activeFilter}
                </span>
              </>
            ) : null}
            {examRunning ? (
              <>
                <span>·</span>
                <span className="text-accent-dark">Exam Mode</span>
              </>
            ) : null}
            {durationSeconds ? (
              <>
                <span>·</span>
                <span className="text-slate-700">{durationSeconds} sec</span>
              </>
            ) : durationMinutes ? (
              <>
                <span>·</span>
                <span className="text-slate-700">{durationMinutes} min</span>
              </>
            ) : null}
          </h2>
        </div>
        <div className="flex items-center gap-3">
          {/* Full screen sits in the header bar, next to Search (InHeader). Phones do not get it. */}
          {fullscreenOk ? (
            <InHeader slot={HEADER_RIGHT}>
              <button
                suppressHydrationWarning
                type="button"
                aria-pressed={fullscreen}
                onClick={() => void (fullscreen ? leaveFullscreen() : enterFullscreen())}
                className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:inline-flex"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-4 w-4">
                  {fullscreen ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
                </svg>
                {fullscreen ? "Exit full screen" : "Full screen"}
              </button>
            </InHeader>
          ) : null}
          {reviewing ? (
            <>
              {/* In the review the Retake button sits where the Time Left clock was */}
              <button
                suppressHydrationWarning
                type="button"
                onClick={retake}
                className="rounded-full border border-accent bg-white px-5 py-2 text-sm font-semibold text-accent-dark hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Retake
              </button>
              <div className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold">Review</div>
            </>
          ) : countdownSeconds ? (
            <div className="flex items-center gap-2 rounded-full border border-accent/40 bg-accent/5 px-4 py-2 text-sm font-semibold text-accent-dark" title="Time remaining for this topic">
              <ClockIcon className="h-4 w-4" />
              <span>Time Left: </span>
              <Countdown key={attemptKey} secondsLeft={countdownSeconds} onEnd={() => setResultOpen(true)} />
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium">
              <ClockIcon className="h-4 w-4" />
              <Timer key={index} />
            </div>
          )}
        </div>
      </div>

      <section aria-labelledby="practice-question" className="mx-auto mt-4 w-full max-w-5xl rounded-xl bg-white px-4 py-5 sm:px-8">
        {/* The review: show every question, or only the right ones, the wrong ones or the ones that were not answered */}
        {reviewing ? <ReviewFilterBar active={activeFilter} counts={reviewCounts} onChange={chooseFilter} className="mb-4" /> : null}

        <ol aria-label="Questions" className="flex flex-wrap gap-1">
          {questions.map((q, i) => {
            if (!shown.includes(i)) return null;
            const a = answered[q.id];
            const color = a
              ? a.feedback.isCorrect
                ? "bg-green-500"
                : "bg-red-400"
              : examRunning && (draft[q.id]?.length ?? 0) > 0
                ? "bg-sky-500"
                : i === index
                  ? "bg-slate-500"
                  : "bg-slate-200";
            return (
              <li key={q.id}>
                <button
                  suppressHydrationWarning
                  type="button"
                  onClick={() => goTo(i)}
                  aria-label={`Go to question ${i + 1}`}
                  aria-current={i === index ? "true" : undefined}
                  className="flex h-3 w-3 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <span className={`block rounded-full ${i === index ? "h-2.5 w-2.5" : "h-2 w-2"} ${color}`} />
                </button>
              </li>
            );
          })}
        </ol>

        <div className="mt-4 flex items-start justify-between gap-4">
          <h3 id="practice-question" className="text-lg font-bold leading-snug text-slate-600">
            {index + 1}. <RichText value={question.text} inline />
          </h3>
          {toggleBookmark ? (
            <button
              suppressHydrationWarning
              type="button"
              aria-label={bookmarked[question.id] ? "Remove bookmark" : "Bookmark this question"}
              aria-pressed={bookmarked[question.id] === true}
              disabled={marking}
              onClick={() => void flipBookmark()}
              className={`flex shrink-0 flex-col items-center gap-0.5 rounded p-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 ${
                bookmarked[question.id] ? "text-accent-dark" : "text-slate-400 hover:text-slate-600"
              }`}
            >
              {/* Filled when the question is bookmarked, an outline when it is not */}
              <BookmarkIcon className="h-6 w-6" fill={bookmarked[question.id] ? "currentColor" : "none"} />
              <span className="text-xs font-medium">{marking ? "Saving..." : bookmarked[question.id] ? "Bookmarked" : "Bookmark"}</span>
            </button>
          ) : null}
        </div>

        {question.imageToken ? <QuestionImage key={question.id} token={question.imageToken} label={`Image for question ${index + 1}`} /> : null}

        <div
          role={question.type === "single" ? "radiogroup" : "group"}
          aria-labelledby="practice-question"
          className="mt-8 grid gap-4 md:grid-cols-2"
        >
          {LETTERS.map((letter) => {
            const selected = picked.includes(letter);
            const isRight = known?.correct.includes(letter) ?? false;
            const isWrong = known !== undefined && selected && !isRight;
            return (
              <button
                suppressHydrationWarning
                key={letter}
                type="button"
                role={question.type === "single" ? "radio" : "checkbox"}
                aria-checked={selected}
                disabled={result !== undefined || reviewing || sending}
                onClick={() => choose(letter)}
                className={`grid min-h-[3.25rem] grid-cols-[1fr_auto] items-start gap-3 rounded-sm px-4 py-3 text-left text-[15px] shadow-[0_1px_4px_rgba(0,0,0,0.12)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  // After the answer: the right option(s) are green, only the option the student picked that is not right is red
                  isRight
                    ? "bg-green-100 ring-1 ring-green-600"
                    : isWrong
                      ? "bg-red-100 ring-1 ring-red-500"
                      : selected && !known
                        ? "bg-sky-50"
                        : "bg-white hover:bg-slate-50"
                }`}
              >
                <span className="flex min-w-0 flex-1 items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={`mt-1 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                      selected ? "border-slate-500" : "border-slate-300"
                    }`}
                  >
                    {selected ? <span className="h-1.5 w-1.5 rounded-full bg-slate-500" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold text-slate-700">
                      {letter}. <RichText value={question.options[letter]} inline option />
                    </span>
                    {isRight ? (
                      <span className="mt-1 flex items-center gap-1 font-medium text-green-600">
                        <span aria-hidden="true">✔</span> Correct
                      </span>
                    ) : null}
                    {isWrong ? (
                      <span className="mt-1 flex items-center gap-1 font-medium text-red-600">
                        <span aria-hidden="true">✖</span> Incorrect
                      </span>
                    ) : null}
                  </span>
                </span>
                {/* How many students chose each option appears once the question is answered */}
                {known ? (
                  <span className={`text-[13px] ${isRight ? "text-green-700" : isWrong ? "text-red-600" : "text-slate-400"}`}>{known.percents[letter].toFixed(2)}%</span>
                ) : null}
              </button>
            );
          })}
        </div>

        {question.type === "multiple" && !result && !reviewing && !examRunning ? (
          <button
            suppressHydrationWarning
            type="button"
            disabled={picked.length === 0 || sending}
            onClick={() => void send(picked)}
            className={`${roundButtonClass} mt-5 bg-[#5ec6e0] text-white hover:bg-[#46b5d1]`}
          >
            {sending ? "Checking..." : "Check answer"}
          </button>
        ) : null}

        <div role="status" aria-live="polite">
          {error ? <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p> : null}
          {submittingExam ? <p className="mt-4 text-sm text-slate-600">Checking your answers...</p> : null}
        </div>

        {reviewing ? (
          <p className="mt-6 text-base font-semibold" data-testid="review-verdict">
            <span className={!result ? "text-slate-600" : result.feedback.isCorrect ? "text-green-700" : "text-red-700"}>
              {!result ? "Not answered" : result.feedback.isCorrect ? "Correct!" : "Incorrect"}
            </span>
            {result ? <span className="font-medium"> · Your answer: {result.selected.join(" and ")}</span> : null}
            {known && !result?.feedback.isCorrect ? (
              <span className="font-medium text-green-700">
                {" "}
                · Right {known.correct.length > 1 ? "options" : "option"}: {known.correct.join(" and ")}
              </span>
            ) : null}
          </p>
        ) : null}

        {known ? (
          <div className="mt-6">
            <p className="flex items-center gap-2 text-sm text-slate-800">
              <span
                aria-hidden="true"
                className="inline-block h-4 w-4 rounded-full"
                style={{ background: `conic-gradient(#8bc34a ${rightShare * 3.6}deg, #e5e7eb 0)` }}
              />
              {rightShare}% answered this question correctly.
            </p>

            <p className="mt-5 text-sm font-semibold text-slate-500">Explanation</p>
            {known.explanation ? (
              <RichText value={known.explanation} className="mt-3 max-w-3xl text-[15px] leading-relaxed text-slate-800" />
            ) : (
              <p className="mt-3 text-sm text-slate-500">No explanation was added for this question.</p>
            )}
          </div>
        ) : null}
      </section>

      <dialog
        ref={confirmRef}
        onClose={() => setConfirmOpen(false)}
        aria-labelledby="exam-submit-title"
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-tint p-0 text-brand-950 shadow-2xl backdrop:bg-black/50"
      >
        <div className="p-6 text-center sm:p-8">
          <h2 id="exam-submit-title" className="text-xl font-semibold">
            Submit the module?
          </h2>
          <p className="mt-3 text-sm">
            {(() => {
              const left = questions.filter((q) => (draft[q.id]?.length ?? 0) === 0 && !answered[q.id]).length;
              return left === 0 ? "You answered every question." : `${left} ${left === 1 ? "question is" : "questions are"} not answered.`;
            })()}{" "}
            After you submit, your answers are marked and you can review them.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              suppressHydrationWarning
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="rounded-lg border border-accent bg-white px-6 py-2.5 text-sm font-semibold hover:bg-accent-soft"
            >
              Keep solving
            </button>
            <button
              suppressHydrationWarning
              type="button"
              onClick={() => void submitExam()}
              className="rounded-lg bg-accent px-6 py-2.5 text-sm font-semibold text-white hover:bg-accent-dark"
            >
              Submit
            </button>
          </div>
        </div>
      </dialog>

      <TestResult
        open={resultOpen}
        onClose={() => setResultOpen(false)}
        onReview={() => void startReview()}
        onRetake={retake}
        backHref={backHref}
        onBack={() => void leaveFullscreen()}
        canGrade
        correct={correctCount}
        incorrect={incorrectCount}
        total={questions.length}
      />

      <div className="sticky bottom-0 z-10 mx-auto mt-6 flex w-full max-w-5xl items-center justify-end gap-3 bg-white px-4 py-3 shadow-[0_-2px_8px_rgba(0,0,0,0.12)]">
        <button
          suppressHydrationWarning
          type="button"
          disabled={position === 0}
          onClick={() => goTo(shown[position - 1])}
          className={`${roundButtonClass} border border-slate-200 bg-white text-[#5ec6e0] hover:bg-slate-50`}
        >
          Previous
        </button>
        {/* Exam mode: the module can be submitted from any question, not only the last one */}
        {examRunning && !isLast ? (
          <button
            suppressHydrationWarning
            type="button"
            disabled={sending || submittingExam}
            onClick={() => setConfirmOpen(true)}
            className={`${roundButtonClass} border border-[#5ec6e0] bg-white text-[#2a9db8] hover:bg-slate-50`}
          >
            Submit
          </button>
        ) : null}
        {/* The answers were reviewed once: "Finish" now leaves, it does not open the result (and its Review button) again */}
        {reviewing && isLast && finishHref ? (
          <Link href={finishHref} onClick={() => void leaveFullscreen()} className={`${roundButtonClass} bg-[#5ec6e0] px-8 text-white hover:bg-[#46b5d1]`}>
            Finish
          </Link>
        ) : (
          <button
            suppressHydrationWarning
            type="button"
            disabled={sending || submittingExam}
            onClick={() => (isLast ? (examRunning ? setConfirmOpen(true) : setResultOpen(true)) : goTo(shown[position + 1]))}
            className={`${roundButtonClass} bg-[#5ec6e0] px-8 text-white hover:bg-[#46b5d1]`}
          >
            {isLast ? (examRunning ? "Submit" : "Finish") : "Next"}
          </button>
        )}
      </div>
    </div>
  );
}
