"use client";

import { FileQuestion } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAdminStore } from "@/components/providers/admin-store-provider";
import { Button, buttonStyles } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { fetchQuestion } from "@/lib/questions-api";
import type { Question } from "@/types";
import { QuestionForm } from "./question-form";

type Outcome = { status: "ready"; question: Question } | { status: "missing" } | { status: "error" };

// Asks the server for the question to edit (only that one: the whole bank is never loaded) and shows the edit form for it
export function QuestionEditor({ id }: { id: string }) {
  const { contentStatus, reloadContent } = useAdminStore();
  const [attempt, setAttempt] = useState(0);
  // The answer, and which question and try it belongs to
  const [loaded, setLoaded] = useState<{ id: string; attempt: number; outcome: Outcome } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchQuestion(id).then((result) => {
      if (cancelled) return;
      const outcome: Outcome = result.ok ? { status: "ready", question: result.data } : result.status === 404 ? { status: "missing" } : { status: "error" };
      setLoaded({ id, attempt, outcome });
    });
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  // An answer for another question (or an older try) does not count
  const outcome = loaded && loaded.id === id && loaded.attempt === attempt ? loaded.outcome : null;

  const tryAgain = () => {
    setAttempt((value) => value + 1);
    if (contentStatus === "error") reloadContent();
  };

  if (outcome?.status === "error" || contentStatus === "error") {
    return (
      <Card>
        <EmptyState
          icon={FileQuestion}
          title="Could not load the question"
          description="The server did not respond. Check that the backend is running."
          action={<Button onClick={tryAgain}>Try again</Button>}
        />
      </Card>
    );
  }

  // The form also needs the subjects, modules and topics, so it waits for them too
  if (!outcome || contentStatus === "loading") {
    return (
      <p role="status" className="py-16 text-center text-sm text-slate-500">
        Loading question…
      </p>
    );
  }

  if (outcome.status === "missing") {
    return (
      <Card>
        <EmptyState
          icon={FileQuestion}
          title="Question not found"
          description="This question does not exist. It may have been deleted."
          action={
            <Link href="/questions" className={buttonStyles()}>
              Back to question bank
            </Link>
          }
        />
      </Card>
    );
  }

  // The key makes the form start fresh if another question is opened
  return <QuestionForm key={outcome.question.id} question={outcome.question} />;
}
