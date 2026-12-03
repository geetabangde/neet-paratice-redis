"use client";

import Link from "next/link";
import { useCallback } from "react";
import { fetchTestLeaderboard, type LeaderboardLine, type TestLeaderboard } from "@/lib/studentContent";
import { useStudentFetch } from "@/lib/useStudentFetch";
import { CloseIcon } from "./icons";
import { useModalDialog } from "./useModalDialog";

type LeaderboardDialogProps = {
  testId: number;
  open: boolean;
  onClose: () => void;
};

// The best students of a test, and the student's own place. Only for a test the student has handed in, and only while the student may
// still use it: after a plan ends the server gives no leaderboard (and no answer review) for a test that is not free.
export default function LeaderboardDialog({ testId, open, onClose }: LeaderboardDialogProps) {
  const ref = useModalDialog(open);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby="leaderboard-title"
      className="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-2xl bg-tint p-0 text-brand-950 shadow-2xl backdrop:bg-black/50"
    >
      {/* The list is asked for when the dialog opens, not before */}
      {open ? <Body testId={testId} onClose={onClose} /> : null}
    </dialog>
  );
}

function Body({ testId, onClose }: { testId: number; onClose: () => void }) {
  const load = useCallback((token: string) => fetchTestLeaderboard(token, testId), [testId]);
  const { state, reload } = useStudentFetch(load);

  return (
    <div className="relative p-6 sm:p-8">
      <button
        suppressHydrationWarning
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute right-5 top-5 rounded-lg p-1 hover:bg-slate-200/60 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <CloseIcon className="h-6 w-6" />
      </button>
      <h2 id="leaderboard-title" className="pr-10 text-xl font-semibold">
        Leaderboard
      </h2>

      {state.status === "loading" ? (
        <p role="status" className="mt-4 text-sm text-slate-600">
          Loading the leaderboard...
        </p>
      ) : state.status === "notFound" ? (
        <p role="alert" className="mt-4 text-sm text-slate-600">
          The leaderboard was not found.
        </p>
      ) : state.status === "error" ? (
        <div role="alert" className="mt-4 space-y-3 text-sm text-slate-700">
          <p>{state.message}</p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              suppressHydrationWarning
              type="button"
              onClick={reload}
              className="rounded-full bg-accent px-5 py-2 text-xs font-semibold text-white hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Try again
            </button>
            {state.message.includes("paid plan") ? (
              <Link href="/dashboard/plans" className="rounded-full border border-accent bg-white px-5 py-2 text-xs font-semibold hover:bg-accent-soft">
                View plans
              </Link>
            ) : null}
          </div>
        </div>
      ) : (
        <Board board={state.data.leaderboard} />
      )}
    </div>
  );
}

const marks = (n: number) => String(Math.round(n * 100) / 100);

function Row({ line, highlight }: { line: LeaderboardLine; highlight: boolean }) {
  return (
    <tr className={highlight ? "bg-accent-soft font-semibold" : "border-t border-slate-200"} data-testid={highlight ? "leaderboard-you" : undefined}>
      <td className="whitespace-nowrap px-3 py-2 text-left">#{line.rank}</td>
      <td className="px-3 py-2 text-left">
        {line.name}
        {line.isYou ? <span className="ml-2 rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-white">You</span> : null}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right">
        {marks(line.score)} <span className="font-normal text-slate-500">/ {marks(line.totalMarks)}</span>
      </td>
      <td className="hidden whitespace-nowrap px-3 py-2 text-right sm:table-cell">{line.correct}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right">{line.timeTakenMinutes} min</td>
    </tr>
  );
}

function Board({ board }: { board: TestLeaderboard }) {
  const youInList = board.entries.some((entry) => entry.isYou);
  return (
    <>
      <p className="mt-1 text-sm text-slate-600">{board.testTitle}</p>
      <p className="mt-3 text-base font-semibold" data-testid="leaderboard-summary">
        Your position: <span className="text-accent-dark">#{board.you.rank}</span> <span className="font-normal text-slate-600">of {board.finishedBy}</span>
      </p>
      <div className="mt-4 max-h-[55vh] overflow-auto rounded-xl bg-white shadow-sm">
        <table className="w-full text-sm">
          <caption className="sr-only">The best students of {board.testTitle}</caption>
          <thead className="bg-slate-50 text-xs text-slate-600">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-semibold">
                Rank
              </th>
              <th scope="col" className="px-3 py-2 text-left font-semibold">
                Student
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                Marks
              </th>
              <th scope="col" className="hidden px-3 py-2 text-right font-semibold sm:table-cell">
                Correct
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                Time
              </th>
            </tr>
          </thead>
          <tbody>
            {board.entries.map((entry, i) => (
              <Row key={`${entry.rank}-${i}`} line={entry} highlight={entry.isYou} />
            ))}
            {youInList ? null : (
              <>
                <tr aria-hidden="true">
                  <td colSpan={5} className="px-3 py-1 text-center text-slate-400">
                    ...
                  </td>
                </tr>
                <Row line={board.you} highlight />
              </>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-500">Students with the same marks share a rank. Other students are shown by first name only.</p>
    </>
  );
}
