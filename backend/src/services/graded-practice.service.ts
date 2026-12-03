import type { RowDataPacket } from "mysql2/promise";
import { pool } from "../config/db";
import { OPTION_KEYS, type OptionKey, type QuestionType } from "./question.service";
import { sameOptions, type RevealedAnswer } from "./student-practice.service";
import { testAccessSql } from "./student-plan.service";

// "Graded Test MCQs": the questions of the tests the student has handed in, practised again in a custom module.
// A test question lives in the test only (it has no subject, module or difficulty and is not a QBank question), so it has its
// own way of being answered here. Only the questions of a test the student has submitted can be asked for: a test that was not
// taken (or is still running) keeps its questions and answers to itself.

// The student's own result for every question of every test the student handed in: right, wrong, or no answer.
// The answer the student gave is kept as sorted letters ("A,C"), the same way the right answer is, so they are compared as text.
export const GRADED_STATUS = `CASE WHEN a.selected IS NULL OR a.selected = '' THEN 'unanswered' WHEN a.selected = q.correct THEN 'correct' ELSE 'incorrect' END`;
// Only tests the student may still use: a free test always, a Mini or Subject test while the plan has not ended (or it was unlocked).
export const GRADED_FROM = `
  FROM test_series_questions q
  JOIN tests gt ON gt.id = q.test_id
  JOIN test_attempts att ON att.test_id = q.test_id AND att.student_id = ? AND att.submitted_at IS NOT NULL
       AND ${testAccessSql("att.student_id", "gt.kind", "gt.id")}
  LEFT JOIN test_attempt_answers a ON a.attempt_id = att.id AND a.question_id = q.id`;

export interface GradedCounts {
  correct: number;
  incorrect: number;
  unanswered: number;
  // How many tests the student has handed in
  tests: number;
}

export async function countGradedQuestions(studentId: number): Promise<GradedCounts> {
  const [rows] = await pool.query<(RowDataPacket & { status: "correct" | "incorrect" | "unanswered"; total: number })[]>(
    `SELECT ${GRADED_STATUS} AS status, COUNT(*) AS total ${GRADED_FROM} GROUP BY status`,
    [studentId],
  );
  const [tests] = await pool.query<(RowDataPacket & { total: number })[]>(
    `SELECT COUNT(*) AS total FROM test_attempts att JOIN tests gt ON gt.id = att.test_id
      WHERE att.student_id = ? AND att.submitted_at IS NOT NULL AND ${testAccessSql("att.student_id", "gt.kind", "gt.id")}`,
    [studentId],
  );
  const counts: GradedCounts = { correct: 0, incorrect: 0, unanswered: 0, tests: Number(tests[0]?.total ?? 0) };
  for (const row of rows) counts[row.status] = Number(row.total);
  return counts;
}

// The question, but only when it belongs to a test this student has submitted
async function submittedQuestion(
  studentId: number,
  testQuestionId: number,
): Promise<{ id: number; type: QuestionType; correct: OptionKey[]; explanation: string; reference: string } | null> {
  const [rows] = await pool.query<(RowDataPacket & { id: number; type: QuestionType; correct: string; explanation: string; reference: string })[]>(
    `SELECT q.id, q.type, q.correct, q.explanation, q.reference_text AS reference ${GRADED_FROM} WHERE q.id = ? LIMIT 1`,
    [studentId, testQuestionId],
  );
  const row = rows[0];
  if (!row) return null;
  return { id: row.id, type: row.type, correct: row.correct === "" ? [] : (row.correct.split(",") as OptionKey[]), explanation: row.explanation, reference: row.reference };
}

// For each option, the share of students (in percent) who chose it, among those who answered the question in the test
function shares(selections: string[]): Record<OptionKey, number> {
  const percents = { A: 0, B: 0, C: 0, D: 0 } as Record<OptionKey, number>;
  if (selections.length === 0) return percents;
  for (const key of OPTION_KEYS) percents[key] = Math.round((selections.filter((s) => s.split(",").includes(key)).length / selections.length) * 10000) / 100;
  return percents;
}

async function percentsOf(testQuestionIds: number[]): Promise<Map<number, Record<OptionKey, number>>> {
  const result = new Map<number, Record<OptionKey, number>>();
  if (testQuestionIds.length === 0) return result;
  const [rows] = await pool.query<(RowDataPacket & { questionId: number; selected: string })[]>(
    `SELECT a.question_id AS questionId, a.selected FROM test_attempt_answers a
       JOIN test_attempts att ON att.id = a.attempt_id AND att.submitted_at IS NOT NULL
      WHERE a.question_id IN (?) AND a.selected <> ''`,
    [testQuestionIds],
  );
  const byQuestion = new Map<number, string[]>();
  for (const row of rows) byQuestion.set(row.questionId, [...(byQuestion.get(row.questionId) ?? []), row.selected]);
  for (const id of testQuestionIds) result.set(id, shares(byQuestion.get(id) ?? []));
  return result;
}

export interface GradedFeedback {
  isCorrect: boolean;
  correct: OptionKey[];
  explanation: string;
  reference: string;
  percents: Record<OptionKey, number>;
}

export type GradedAnswerOutcome = { ok: true; feedback: GradedFeedback } | { ok: false; status: number; message: string };

// Marks one answer given while practising the questions of a submitted test. Nothing is saved: the test result stays as it was.
export async function answerTestQuestion(studentId: number, testQuestionId: number, selected: OptionKey[]): Promise<GradedAnswerOutcome> {
  const question = await submittedQuestion(studentId, testQuestionId);
  if (!question) return { ok: false, status: 404, message: "Question not found" };
  if (question.type === "single" && selected.length !== 1) return { ok: false, status: 400, message: "Choose only one option for this question." };
  const percents = (await percentsOf([question.id])).get(question.id) ?? shares([]);
  return {
    ok: true,
    feedback: { isCorrect: sameOptions(selected, question.correct), correct: question.correct, explanation: question.explanation, reference: question.reference, percents },
  };
}

// The right answers of questions the student did not answer, for the review. Questions of tests the student has not submitted are left out.
export async function revealTestQuestions(studentId: number, testQuestionIds: number[]): Promise<Record<number, RevealedAnswer>> {
  if (testQuestionIds.length === 0) return {};
  const [rows] = await pool.query<(RowDataPacket & { id: number; correct: string; explanation: string; reference: string })[]>(
    `SELECT q.id, q.correct, q.explanation, q.reference_text AS reference ${GRADED_FROM} WHERE q.id IN (?)`,
    [studentId, testQuestionIds],
  );
  const percents = await percentsOf(rows.map((row) => row.id));
  const result: Record<number, RevealedAnswer> = {};
  for (const row of rows) {
    result[row.id] = {
      correct: row.correct === "" ? [] : (row.correct.split(",") as OptionKey[]),
      explanation: row.explanation,
      reference: row.reference,
      percents: percents.get(row.id) ?? shares([]),
    };
  }
  return result;
}
