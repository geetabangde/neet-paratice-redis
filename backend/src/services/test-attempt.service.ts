import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { pool } from "../config/db";
import type { OptionKey, QuestionType } from "./question.service";
import { sameOptions } from "./student-practice.service";
import { listSections, type TestSection } from "./test-section.service";
import { negativeFor, type NegativeRatio } from "./test.service";
import { canUseTest, hasPaidPlan, isTestUnlocked, needsPaidPlan, PAID_PLAN_MESSAGE, REVIEW_LOCKED_MESSAGE } from "./student-plan.service";
import { migrateTestTimeZone } from "./test.service";
import { formatWallTimeWithZone, normalizeTimeZone, wallTimeToUtcDate } from "../utils/timezone";

// A student takes a test once. The attempt starts when the student presses "Yes" on the start pop-up and the clock
// runs on the SERVER: the deadline is started_at + the duration of the test, so closing the page or changing the
// clock of the computer does not give extra time. When time is over the attempt is graded with what was saved.
export const CREATE_ATTEMPT_TABLES = [
  `CREATE TABLE IF NOT EXISTS test_attempts (
    id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
    test_id      INT UNSIGNED NOT NULL,
    student_id   INT UNSIGNED NOT NULL,
    started_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    submitted_at DATETIME NULL,
    correct      SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    incorrect    SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    unattempted  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    score        DECIMAL(8,2) NOT NULL DEFAULT 0,
    total_marks  DECIMAL(8,2) NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uq_attempt_student_test (student_id, test_id),
    KEY idx_attempt_test_score (test_id, score),
    CONSTRAINT fk_attempt_test FOREIGN KEY (test_id) REFERENCES tests (id) ON DELETE CASCADE,
    CONSTRAINT fk_attempt_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // One row per question the student has touched: the saved options ("" = none) and the review mark
  `CREATE TABLE IF NOT EXISTS test_attempt_answers (
    attempt_id  INT UNSIGNED NOT NULL,
    question_id INT UNSIGNED NOT NULL,
    selected    VARCHAR(7) NOT NULL DEFAULT '',
    marked      TINYINT(1) NOT NULL DEFAULT 0,
    PRIMARY KEY (attempt_id, question_id),
    CONSTRAINT fk_attempt_answers_attempt FOREIGN KEY (attempt_id) REFERENCES test_attempts (id) ON DELETE CASCADE,
    CONSTRAINT fk_attempt_answers_question FOREIGN KEY (question_id) REFERENCES test_series_questions (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

export interface AttemptQuestion {
  id: number;
  text: string;
  type: QuestionType;
  options: Record<OptionKey, string>;
  // Token of the question's image (shown at /api/images/<token>), or null
  imageToken: string | null;
  // The part (Part A, Part B ...) the question is in, or null when the test has no parts
  sectionId: number | null;
}

// A part of the test as the student sees it. The parts run one after the other, each for its own time: the student cannot
// go to the next part until the time of the part he is in runs out, and cannot go back to a part that is over.
export interface AttemptSection {
  id: number;
  name: string;
  instructions: string;
  durationMinutes: number;
  questionCount: number;
  status: "finished" | "current" | "upcoming";
  // Seconds left in the part that is running (0 for the others)
  secondsLeft: number;
  // Seconds until an upcoming part starts (0 for the others)
  startsInSeconds: number;
}

export interface SavedAnswer {
  selected: OptionKey[];
  marked: boolean;
}

export interface AttemptResult {
  score: number;
  totalMarks: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  total: number;
  // Place among the students who finished this test (1 = best score), and how many finished it
  position: number;
  finishedBy: number;
}

// Shown only after the attempt is over
export interface ReviewItem {
  questionId: number;
  selected: OptionKey[];
  correct: OptionKey[];
  isCorrect: boolean;
  explanation: string;
  reference: string;
}

export interface Attempt {
  id: number;
  testId: number;
  title: string;
  durationMinutes: number;
  marksPerQuestion: number;
  // Marks taken off for a wrong answer (to 2 decimals), and the share of the marks it is: 1/3 or 1/4
  negativeMarking: number;
  negativeRatio: NegativeRatio;
  status: "running" | "submitted";
  secondsLeft: number;
  // Empty when the test has no parts: one timer for the whole test
  sections: AttemptSection[];
  questions: AttemptQuestion[];
  answers: Record<number, SavedAnswer>;
  result?: AttemptResult;
  review?: ReviewItem[];
  // True when the attempt is over but the answer review is not given: the test is not free and the student's plan has ended
  reviewLocked?: boolean;
}

interface AttemptRow extends RowDataPacket {
  id: number;
  testId: number;
  studentId: number;
  title: string;
  // Grand (free), Mini or Subject
  kind: string;
  durationMinutes: number;
  marksPerQuestion: string;
  negativeRatio: NegativeRatio;
  submitted: number;
  secondsLeft: number;
  // Seconds since the student started
  elapsed: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  score: string;
  totalMarks: string;
}

const ATTEMPT_SELECT = `SELECT a.id, a.test_id AS testId, a.student_id AS studentId, t.title, t.kind, t.duration_minutes AS durationMinutes,
    t.marks_per_question AS marksPerQuestion, t.negative_ratio AS negativeRatio, (a.submitted_at IS NOT NULL) AS submitted,
    CAST(t.duration_minutes AS SIGNED) * 60 - TIMESTAMPDIFF(SECOND, a.started_at, NOW()) AS secondsLeft,
    TIMESTAMPDIFF(SECOND, a.started_at, NOW()) AS elapsed,
    a.correct, a.incorrect, a.unattempted, a.score, a.total_marks AS totalMarks
  FROM test_attempts a JOIN tests t ON t.id = a.test_id`;

async function findAttemptRow(where: string, params: unknown[]): Promise<AttemptRow | null> {
  const [rows] = await pool.query<AttemptRow[]>(`${ATTEMPT_SELECT} WHERE ${where} LIMIT 1`, params);
  return rows[0] ?? null;
}

interface QuestionRow extends RowDataPacket {
  id: number;
  text: string;
  type: QuestionType;
  a: string;
  b: string;
  c: string;
  d: string;
  correct: string;
  explanation: string;
  reference: string;
  imageToken: string | null;
  sectionId: number | null;
}

// The questions written inside the test, in order. They are not QBank questions.
async function loadQuestions(testId: number): Promise<QuestionRow[]> {
  const [rows] = await pool.query<QuestionRow[]>(
    `SELECT q.id, q.question_text AS text, q.type, q.option_a AS a, q.option_b AS b, q.option_c AS c, q.option_d AS d,
            q.correct, q.explanation, q.reference_text AS reference, q.image_token AS imageToken, q.section_id AS sectionId
       FROM test_series_questions q LEFT JOIN test_sections s ON s.id = q.section_id
      WHERE q.test_id = ? ORDER BY COALESCE(s.position, 0) ASC, q.position ASC, q.id ASC`,
    [testId],
  );
  return rows;
}

const letters = (text: string): OptionKey[] => (text === "" ? [] : (text.split(",") as OptionKey[]));

async function loadAnswers(attemptId: number): Promise<Record<number, SavedAnswer>> {
  const [rows] = await pool.query<(RowDataPacket & { questionId: number; selected: string; marked: number })[]>(
    "SELECT question_id AS questionId, selected, marked FROM test_attempt_answers WHERE attempt_id = ?",
    [attemptId],
  );
  const answers: Record<number, SavedAnswer> = {};
  for (const row of rows) answers[row.questionId] = { selected: letters(row.selected), marked: row.marked === 1 };
  return answers;
}

function durationOverrideSeconds(): number | null {
  const raw = Number(process.env.TEST_DURATION_SECONDS?.trim());
  return Number.isInteger(raw) && raw > 0 ? raw : null;
}

function secondsLeftOf(row: AttemptRow): number {
  const override = durationOverrideSeconds();
  return override !== null ? override - row.elapsed : row.secondsLeft;
}

function sectionDurationsSeconds(sections: TestSection[], overrideSeconds: number | null): number[] {
  if (overrideSeconds === null || sections.length === 0) {
    return sections.map((s) => s.durationMinutes * 60);
  }
  const totalMinutes = sections.reduce((sum, s) => sum + Math.max(1, s.durationMinutes), 0);
  const durations: number[] = [];
  let remaining = overrideSeconds;
  for (let i = 0; i < sections.length; i++) {
    if (i === sections.length - 1) {
      durations.push(Math.max(1, remaining));
    } else {
      const share = Math.max(1, Math.floor((Math.max(1, sections[i].durationMinutes) / totalMinutes) * overrideSeconds));
      durations.push(share);
      remaining -= share;
    }
  }
  return durations;
}

// Which part is running, from the seconds since the student started. Part 1 runs first for its time, then part 2, and so on:
// the server's clock alone decides, so closing the page or changing the clock of the computer changes nothing.
export function sectionStates(sections: TestSection[], elapsed: number, finished: boolean): AttemptSection[] {
  const durations = sectionDurationsSeconds(sections, durationOverrideSeconds());
  let start = 0;
  return sections.map((section, index) => {
    const end = start + durations[index];
    let status: AttemptSection["status"] = "upcoming";
    let secondsLeft = 0;
    let startsInSeconds = 0;
    if (finished || elapsed >= end) status = "finished";
    else if (elapsed >= start) {
      status = "current";
      secondsLeft = end - elapsed;
    } else startsInSeconds = start - elapsed;
    start = end;
    return { id: section.id, name: section.name, instructions: section.instructions, durationMinutes: section.durationMinutes, questionCount: section.questionCount, status, secondsLeft, startsInSeconds };
  });
}

// Marks the attempt with the saved answers and closes it. Safe to call twice: the second call changes nothing.
async function grade(row: AttemptRow): Promise<void> {
  const questions = await loadQuestions(row.testId);
  const answers = await loadAnswers(row.id);
  const marks = Number(row.marksPerQuestion);
  // Exactly a third or a quarter of the marks; only the final score is rounded
  const negative = marks / (row.negativeRatio === "1/3" ? 3 : 4);
  let correct = 0;
  let incorrect = 0;
  for (const q of questions) {
    const selected = answers[q.id]?.selected ?? [];
    if (selected.length === 0) continue;
    if (sameOptions(selected, letters(q.correct))) correct++;
    else incorrect++;
  }
  const score = Math.round((correct * marks - incorrect * negative) * 100) / 100;
  await pool.query<ResultSetHeader>(
    `UPDATE test_attempts SET submitted_at = NOW(), correct = ?, incorrect = ?, unattempted = ?, score = ?, total_marks = ?
      WHERE id = ? AND submitted_at IS NULL`,
    [correct, incorrect, questions.length - correct - incorrect, score, Math.round(questions.length * marks * 100) / 100, row.id],
  );
}

async function buildAttempt(initial: AttemptRow): Promise<Attempt> {
  let row = initial;
  // Time ran out while the student was away: close it now
  if (row.submitted === 0 && secondsLeftOf(row) <= 0) {
    await grade(row);
    row = (await findAttemptRow("a.id = ?", [row.id])) ?? row;
  }
  const finished = row.submitted === 1;
  const [questions, answers, sections] = await Promise.all([loadQuestions(row.testId), loadAnswers(row.id), listSections(row.testId)]);

  const attempt: Attempt = {
    id: row.id,
    testId: row.testId,
    title: row.title,
    durationMinutes: row.durationMinutes,
    marksPerQuestion: Number(row.marksPerQuestion),
    negativeMarking: negativeFor(Number(row.marksPerQuestion), row.negativeRatio),
    negativeRatio: row.negativeRatio,
    status: finished ? "submitted" : "running",
    secondsLeft: finished ? 0 : Math.max(0, secondsLeftOf(row)),
    sections: sectionStates(sections, row.elapsed, finished),
    questions: questions.map((q) => ({ id: q.id, text: q.text, type: q.type, options: { A: q.a, B: q.b, C: q.c, D: q.d }, imageToken: q.imageToken, sectionId: q.sectionId })),
    answers,
  };

  if (finished) {
    const score = Number(row.score);
    const [[ahead], [done]] = await Promise.all([
      pool.query<(RowDataPacket & { n: number })[]>("SELECT COUNT(*) AS n FROM test_attempts WHERE test_id = ? AND submitted_at IS NOT NULL AND score > ?", [row.testId, score]),
      pool.query<(RowDataPacket & { n: number })[]>("SELECT COUNT(*) AS n FROM test_attempts WHERE test_id = ? AND submitted_at IS NOT NULL", [row.testId]),
    ]);
    attempt.result = {
      score,
      totalMarks: Number(row.totalMarks),
      correct: row.correct,
      incorrect: row.incorrect,
      unattempted: row.unattempted,
      total: questions.length,
      position: Number(ahead[0].n) + 1,
      finishedBy: Number(done[0].n),
    };
    // The answer review (the right options and the explanations) is only for a student who may still use this test
    if (await canUseTest(row.studentId, row.testId, row.kind)) {
      attempt.review = questions.map((q) => {
        const selected = answers[q.id]?.selected ?? [];
        const correct = letters(q.correct);
        return { questionId: q.id, selected, correct, isCorrect: selected.length > 0 && sameOptions(selected, correct), explanation: q.explanation, reference: q.reference };
      });
    } else {
      attempt.reviewLocked = true;
    }
  }
  return attempt;
}

export type StartOutcome = { ok: true; attempt: Attempt } | { ok: false; status: number; message: string };

// Starts the test for this student, or gives back the attempt that is already there (so a reload does not restart it)
export async function startAttempt(testId: number, studentId: number): Promise<StartOutcome> {
  const existing = await findAttemptRow("a.test_id = ? AND a.student_id = ?", [testId, studentId]);
  if (existing) {
    // A test that is over and not free cannot be opened again once the plan has ended (a test still running stays open)
    if (existing.submitted === 1 && !(await canUseTest(studentId, testId, existing.kind))) return { ok: false, status: 402, message: REVIEW_LOCKED_MESSAGE };
    return { ok: true, attempt: await buildAttempt(existing) };
  }

  const query = "SELECT status, kind, DATE_FORMAT(start_at, '%Y-%m-%dT%H:%i') AS startAt, time_zone AS timeZone FROM tests WHERE id = ? LIMIT 1";
  type TestStartRow = RowDataPacket & { status: string; kind: string; startAt: string; timeZone: string };
  let tests: TestStartRow[];
  try {
    [tests] = await pool.query<TestStartRow[]>(query, [testId]);
  } catch (error) {
    if (typeof error === "object" && error !== null && "errno" in error && error.errno === 1054) {
      await migrateTestTimeZone();
      [tests] = await pool.query<TestStartRow[]>(query, [testId]);
    } else {
      throw error;
    }
  }
  const test = tests[0];
  if (!test || test.status === "draft") return { ok: false, status: 404, message: "Test not found" };
  // Mini and Subject tests are not free: they need an All Access plan, or this test must have been unlocked on its own.
  // 402 = payment required. (A test already started stays open, see above.)
  if (needsPaidPlan(test.kind) && !(await hasPaidPlan(studentId)) && !(await isTestUnlocked(studentId, testId))) {
    return { ok: false, status: 402, message: PAID_PLAN_MESSAGE };
  }
  const timeZone = normalizeTimeZone(test.timeZone);
  if (Date.now() < wallTimeToUtcDate(test.startAt, timeZone).getTime()) {
    return { ok: false, status: 409, message: `This test starts on ${formatWallTimeWithZone(test.startAt, timeZone)}.` };
  }
  if ((await loadQuestions(testId)).length === 0) return { ok: false, status: 409, message: "This test has no questions yet." };

  try {
    await pool.query("INSERT INTO test_attempts (test_id, student_id) VALUES (?, ?)", [testId, studentId]);
  } catch (error) {
    // 1062: two taps at once made the attempt already, which is fine
    if (!(typeof error === "object" && error !== null && "errno" in error && error.errno === 1062)) throw error;
  }
  const created = await findAttemptRow("a.test_id = ? AND a.student_id = ?", [testId, studentId]);
  if (!created) return { ok: false, status: 500, message: "Something went wrong" };
  return { ok: true, attempt: await buildAttempt(created) };
}

export type GetOutcome = { ok: true; attempt: Attempt } | { ok: false; status: number; message: string };

export async function getAttempt(attemptId: number, studentId: number): Promise<GetOutcome> {
  const row = await findAttemptRow("a.id = ? AND a.student_id = ?", [attemptId, studentId]);
  if (!row) return { ok: false, status: 404, message: "Attempt not found" };
  if (row.submitted === 1 && !(await canUseTest(studentId, row.testId, row.kind))) return { ok: false, status: 402, message: REVIEW_LOCKED_MESSAGE };
  return { ok: true, attempt: await buildAttempt(row) };
}

export type SaveOutcome = { ok: true } | { ok: false; status: number; message: string };

// Saves what the student chose (an empty list clears it) and the review mark of one question
export async function saveAttemptAnswer(attemptId: number, studentId: number, questionId: number, selected: OptionKey[], marked: boolean): Promise<SaveOutcome> {
  const row = await findAttemptRow("a.id = ? AND a.student_id = ?", [attemptId, studentId]);
  if (!row) return { ok: false, status: 404, message: "Attempt not found" };
  if (row.submitted === 1) return { ok: false, status: 409, message: "This test is already submitted." };
  if (secondsLeftOf(row) <= 0) {
    await grade(row);
    return { ok: false, status: 409, message: "Time is over. Your test was submitted." };
  }
  // Only this one question is needed (an answer is saved on every tap, so loading the whole paper each time would be wasteful)
  const [found] = await pool.query<(RowDataPacket & { type: QuestionType; sectionId: number | null })[]>(
    "SELECT type, section_id AS sectionId FROM test_series_questions WHERE id = ? AND test_id = ? LIMIT 1",
    [questionId, row.testId],
  );
  const question = found[0];
  if (!question) return { ok: false, status: 404, message: "This question is not in the test" };
  if (question.type === "single" && selected.length > 1) return { ok: false, status: 400, message: "Choose only one option for this question." };

  // A test with parts: an answer can only be saved in the part that is running now. 423 = locked (the test itself goes on).
  const sections = await listSections(row.testId);
  if (sections.length > 0) {
    const running = sectionStates(sections, row.elapsed, false).find((section) => section.status === "current");
    if (!running || question.sectionId !== running.id) {
      return { ok: false, status: 423, message: "This part is not open now. You can answer only in the part that is running." };
    }
  }

  await pool.query(
    `INSERT INTO test_attempt_answers (attempt_id, question_id, selected, marked) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE selected = VALUES(selected), marked = VALUES(marked)`,
    [attemptId, questionId, [...selected].sort().join(","), marked ? 1 : 0],
  );
  return { ok: true };
}

export async function submitAttempt(attemptId: number, studentId: number): Promise<Attempt | null> {
  const row = await findAttemptRow("a.id = ? AND a.student_id = ?", [attemptId, studentId]);
  if (!row) return null;
  if (row.submitted === 0) await grade(row);
  const done = await findAttemptRow("a.id = ?", [attemptId]);
  return done ? buildAttempt(done) : null;
}

