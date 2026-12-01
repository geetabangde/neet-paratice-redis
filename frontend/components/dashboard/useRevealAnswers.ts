"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { clearToken, getToken } from "@/lib/studentAuth";
import { revealAnswers, revealTestAnswers } from "@/lib/studentContent";
import type { RevealAnswers } from "./PracticeView";

// Asks the server for the right answers and explanations of the questions the student did not answer, for the review at the end
// of a practice session. A login the server refuses sends the student back to /login.
// kind "graded": the questions are questions of tests the student handed in (the Graded Test MCQs of a custom module).
export function useRevealAnswers(kind: "qbank" | "graded" = "qbank"): RevealAnswers {
  const router = useRouter();

  return useCallback(
    async (questionIds: number[]) => {
      const token = getToken();
      if (!token) {
        router.replace("/login");
        return { ok: false, message: "Please log in again." };
      }
      const result = kind === "graded" ? await revealTestAnswers(token, questionIds) : await revealAnswers(token, questionIds);
      if (result.ok) return { ok: true, answers: Object.fromEntries(Object.entries(result.data.answers).map(([id, answer]) => [Number(id), answer])) };
      if (result.status === 401 || result.status === 403) {
        clearToken();
        router.replace("/login");
      }
      return { ok: false, message: result.message };
    },
    [router, kind],
  );
}
