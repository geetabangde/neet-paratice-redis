import type { Request, Response } from "express";
import { answerTestQuestion, revealTestQuestions } from "../services/graded-practice.service";
import { OPTION_KEYS, type OptionKey } from "../services/question.service";

const FAILED = { success: false, message: "Something went wrong" };
const studentIdOf = (res: Response) => (res.locals.student as { id: number }).id;

// POST /api/student/test-questions/:id/answer   body: { "selected": ["B"] }
// Marks an answer to a question of a test the student has submitted (the Graded Test MCQs of a custom module).
export async function answerTestQuestionHandler(req: Request, res: Response): Promise<void> {
  const raw = req.params.id;
  const questionId = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : NaN;
  const body: unknown = req.body;
  const picked = typeof body === "object" && body !== null && "selected" in body ? body.selected : undefined;
  const valid = Array.isArray(picked) && picked.length >= 1 && picked.length <= OPTION_KEYS.length && picked.every((letter) => (OPTION_KEYS as readonly unknown[]).includes(letter));
  if (!Number.isSafeInteger(questionId) || questionId < 1) {
    res.status(404).json({ success: false, message: "Question not found" });
    return;
  }
  if (!valid) {
    res.status(400).json({ success: false, message: "Choose at least one option (A to D)." });
    return;
  }
  try {
    const outcome = await answerTestQuestion(studentIdOf(res), questionId, [...new Set(picked as OptionKey[])].sort());
    if (!outcome.ok) res.status(outcome.status).json({ success: false, message: outcome.message });
    else res.json({ success: true, message: outcome.feedback.isCorrect ? "Correct" : "Incorrect", data: outcome.feedback });
  } catch (error) {
    console.error("Answer test question failed:", error);
    res.status(500).json(FAILED);
  }
}

// POST /api/student/test-questions/reveal   body: { "ids": [12, 13] }
// The right answers and explanations of questions of tests the student has submitted, for the review.
export async function revealTestQuestionsHandler(req: Request, res: Response): Promise<void> {
  const body: unknown = req.body;
  const raw = typeof body === "object" && body !== null && "ids" in body ? body.ids : undefined;
  const valid = Array.isArray(raw) && raw.length >= 1 && raw.length <= 200 && raw.every((id) => Number.isSafeInteger(id) && id > 0);
  if (!valid) {
    res.status(400).json({ success: false, message: "Send the ids of the questions (1 to 200)." });
    return;
  }
  try {
    res.json({ success: true, message: "Answers", data: { answers: await revealTestQuestions(studentIdOf(res), [...new Set(raw as number[])]) } });
  } catch (error) {
    console.error("Reveal test questions failed:", error);
    res.status(500).json(FAILED);
  }
}
