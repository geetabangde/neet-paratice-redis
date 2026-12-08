import type { RowDataPacket } from "mysql2/promise";
import { pool } from "../config/db";
import { slugify } from "./student-content.service";
import { hasPaidPlan, listUnlockedTestIds, needsPaidPlan } from "./student-plan.service";

export interface StudentAnalyticsSummary {
  qbankAttempted: number;
  qbankCorrect: number;
  qbankAccuracy: number;
  qbankTotalQuestions: number;
  qbankProgress: number;
  testsAttempted: number;
  averageTestPercent: number;
  bestTestPercent: number;
  bookmarksCount: number;
}

export interface StudentSubjectAnalytics {
  subjectId: number;
  name: string;
  slug: string;
  totalQuestions: number;
  attempted: number;
  correct: number;
  accuracy: number;
  progress: number;
}

export interface StudentDifficultyAnalytics {
  level: "easy" | "medium" | "hard";
  label: string;
  attempted: number;
  correct: number;
  accuracy: number;
}

export interface StudentWeakTopic {
  topicId: number;
  topicName: string;
  moduleName: string;
  subjectName: string;
  subjectSlug: string;
  attempted: number;
  correct: number;
  accuracy: number;
  locked: boolean;
}

export interface StudentTestHistoryItem {
  attemptId: number;
  testId: number;
  title: string;
  kind: "grand" | "mini" | "subject";
  pattern: "NEET" | "INICET";
  totalMarks: number;
  completedAt: string;
  timeTakenMinutes: number;
  // The result is null when the test is locked (canReview false): the plan that opened it has ended
  score: number | null;
  percent: number | null;
  correct: number | null;
  incorrect: number | null;
  unattempted: number | null;
  rank: number | null;
  finishedBy: number | null;
  canReview: boolean;
}

export interface StudentAnalytics {
  summary: StudentAnalyticsSummary;
  subjectPerformance: StudentSubjectAnalytics[];
  difficultyAccuracy: StudentDifficultyAnalytics[];
  weakTopics: StudentWeakTopic[];
  testHistory: StudentTestHistoryItem[];
}

interface SubjectRow extends RowDataPacket {
  subjectId: number;
  name: string;
  totalQuestions: number;
  attempted: number;
  correct: number | null;
}

interface DifficultyRow extends RowDataPacket {
  difficulty: "easy" | "medium" | "hard";
  attempted: number;
  correct: number | null;
}

interface TopicRow extends RowDataPacket {
  topicId: number;
  topicName: string;
  moduleName: string;
  subjectName: string;
  isFree: number;
  attempted: number;
  correct: number | null;
}

interface AttemptRow extends RowDataPacket {
  attemptId: number;
  testId: number;
  title: string;
  kind: "grand" | "mini" | "subject";
  pattern: "NEET" | "INICET";
  score: string;
  totalMarks: string;
  correct: number;
  incorrect: number;
  unattempted: number;
  completedAt: string;
  seconds: number;
  durationMinutes: number;
  rank: number;
  finishedBy: number;
}

const ACTIVE_QB_CHAIN = "t.status = 'active' AND m.status = 'active' AND s.status = 'active' AND q.status = 'published'";
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

export async function getStudentPerformanceAnalytics(studentId: number): Promise<StudentAnalytics> {
  const [paid, unlockedIdsList, [subjectRows], [difficultyRows], [topicRows], [attemptRows], [bookmarkRows]] = await Promise.all([
    hasPaidPlan(studentId),
    listUnlockedTestIds(studentId),
    pool.query<SubjectRow[]>(
      `SELECT s.id AS subjectId, s.name,
              COUNT(q.id) AS totalQuestions,
              COUNT(sa.question_id) AS attempted,
              SUM(CASE WHEN sa.is_correct = 1 THEN 1 ELSE 0 END) AS correct
         FROM subjects s
         LEFT JOIN modules m ON m.subject_id = s.id AND m.status = 'active'
         LEFT JOIN topics t ON t.module_id = m.id AND t.status = 'active'
         LEFT JOIN questions q ON q.topic_id = t.id AND q.status = 'published'
         LEFT JOIN student_answers sa ON sa.question_id = q.id AND sa.student_id = ?
        WHERE s.status = 'active'
        GROUP BY s.id, s.name
        ORDER BY s.id ASC`,
      [studentId],
    ),
    pool.query<DifficultyRow[]>(
      `SELECT q.difficulty, COUNT(*) AS attempted, SUM(CASE WHEN sa.is_correct = 1 THEN 1 ELSE 0 END) AS correct
         FROM student_answers sa
         JOIN questions q ON q.id = sa.question_id
         JOIN topics t ON t.id = q.topic_id
         JOIN modules m ON m.id = t.module_id
         JOIN subjects s ON s.id = t.subject_id
        WHERE sa.student_id = ? AND ${ACTIVE_QB_CHAIN}
        GROUP BY q.difficulty`,
      [studentId],
    ),
    pool.query<TopicRow[]>(
      `SELECT t.id AS topicId, t.name AS topicName, m.name AS moduleName, s.name AS subjectName, m.is_free AS isFree,
              COUNT(*) AS attempted, SUM(CASE WHEN sa.is_correct = 1 THEN 1 ELSE 0 END) AS correct
         FROM student_answers sa
         JOIN questions q ON q.id = sa.question_id
         JOIN topics t ON t.id = q.topic_id
         JOIN modules m ON m.id = t.module_id
         JOIN subjects s ON s.id = t.subject_id
        WHERE sa.student_id = ? AND ${ACTIVE_QB_CHAIN}
        GROUP BY t.id, t.name, m.name, s.name, m.is_free`,
      [studentId],
    ),
    pool.query<AttemptRow[]>(
      `SELECT a.id AS attemptId, a.test_id AS testId, te.title, te.kind, te.pattern,
              a.score, a.total_marks AS totalMarks, a.correct, a.incorrect, a.unattempted,
              DATE_FORMAT(a.submitted_at, '%d %b %Y') AS completedAt,
              TIMESTAMPDIFF(SECOND, a.started_at, a.submitted_at) AS seconds,
              CAST(te.duration_minutes AS SIGNED) AS durationMinutes,
              (SELECT COUNT(*) + 1 FROM test_attempts a2 WHERE a2.test_id = a.test_id AND a2.submitted_at IS NOT NULL AND a2.score > a.score) AS \`rank\`,
              (SELECT COUNT(*) FROM test_attempts a3 WHERE a3.test_id = a.test_id AND a3.submitted_at IS NOT NULL) AS finishedBy
         FROM test_attempts a
         JOIN tests te ON te.id = a.test_id
        WHERE a.student_id = ? AND a.submitted_at IS NOT NULL AND te.status <> 'draft'
        ORDER BY a.submitted_at DESC, a.id DESC
        LIMIT 100`,
      [studentId],
    ),
    pool.query<(RowDataPacket & { cnt: number })[]>(
      `SELECT COUNT(*) AS cnt
         FROM student_bookmarks b
         JOIN questions q ON q.id = b.question_id
         JOIN topics t ON t.id = q.topic_id
         JOIN modules m ON m.id = t.module_id
         JOIN subjects s ON s.id = t.subject_id
        WHERE b.student_id = ? AND ${ACTIVE_QB_CHAIN}`,
      [studentId],
    ),
  ]);

  const unlockedSet = new Set(unlockedIdsList);

  const subjectPerformance: StudentSubjectAnalytics[] = subjectRows.map((row) => {
    const totalQuestions = Number(row.totalQuestions);
    const attempted = Number(row.attempted);
    const correct = Number(row.correct ?? 0);
    return {
      subjectId: row.subjectId,
      name: row.name,
      slug: slugify(row.name),
      totalQuestions,
      attempted,
      correct,
      accuracy: pct(correct, attempted),
      progress: Math.min(100, pct(attempted, totalQuestions)),
    };
  });

  const qbankTotalQuestions = subjectPerformance.reduce((sum, s) => sum + s.totalQuestions, 0);
  const qbankAttempted = subjectPerformance.reduce((sum, s) => sum + s.attempted, 0);
  const qbankCorrect = subjectPerformance.reduce((sum, s) => sum + s.correct, 0);

  const diffMap = new Map<string, { attempted: number; correct: number }>();
  for (const row of difficultyRows) {
    diffMap.set(row.difficulty, { attempted: Number(row.attempted), correct: Number(row.correct ?? 0) });
  }
  const difficultyAccuracy: StudentDifficultyAnalytics[] = (["easy", "medium", "hard"] as const).map((level) => {
    const entry = diffMap.get(level) ?? { attempted: 0, correct: 0 };
    return {
      level,
      label: level[0].toUpperCase() + level.slice(1),
      attempted: entry.attempted,
      correct: entry.correct,
      accuracy: pct(entry.correct, entry.attempted),
    };
  });

  const weakTopics: StudentWeakTopic[] = topicRows
    .map((row) => {
      const attempted = Number(row.attempted);
      const correct = Number(row.correct ?? 0);
      return {
        topicId: row.topicId,
        topicName: row.topicName,
        moduleName: row.moduleName,
        subjectName: row.subjectName,
        subjectSlug: slugify(row.subjectName),
        attempted,
        correct,
        accuracy: pct(correct, attempted),
        locked: !paid && Number(row.isFree) !== 1,
      };
    })
    .filter((t) => t.attempted > 0)
    .sort((a, b) => a.accuracy - b.accuracy || b.attempted - b.correct - (a.attempted - a.correct))
    .slice(0, 6);

  const testHistory: StudentTestHistoryItem[] = attemptRows.map((row) => {
    const score = Number(row.score);
    const totalMarks = Number(row.totalMarks);
    const percent = totalMarks > 0 ? Math.max(0, Math.round((score / totalMarks) * 100)) : 0;
    const rawMinutes = Math.max(1, Math.round(Number(row.seconds) / 60));
    const canReview = !needsPaidPlan(row.kind) || paid || unlockedSet.has(row.testId);
    return {
      attemptId: row.attemptId,
      testId: row.testId,
      title: row.title,
      kind: row.kind,
      pattern: row.pattern,
      totalMarks,
      completedAt: row.completedAt,
      timeTakenMinutes: Math.min(Number(row.durationMinutes), rawMinutes),
      // The same rule as the review and the leaderboard of this test: nothing of the result leaves the server when it is locked
      score: canReview ? score : null,
      percent: canReview ? percent : null,
      correct: canReview ? Number(row.correct) : null,
      incorrect: canReview ? Number(row.incorrect) : null,
      unattempted: canReview ? Number(row.unattempted) : null,
      rank: canReview ? Number(row.rank) : null,
      finishedBy: canReview ? Number(row.finishedBy) : null,
      canReview,
    };
  });

  const testsAttempted = testHistory.length;
  // Average and best are of the results the student may see
  const percents = testHistory.flatMap((t) => (t.percent === null ? [] : [t.percent]));
  const averageTestPercent = percents.length > 0 ? Math.round(percents.reduce((sum, percent) => sum + percent, 0) / percents.length) : 0;
  const bestTestPercent = percents.reduce((best, percent) => Math.max(best, percent), 0);

  return {
    summary: {
      qbankAttempted,
      qbankCorrect,
      qbankAccuracy: pct(qbankCorrect, qbankAttempted),
      qbankTotalQuestions,
      qbankProgress: Math.min(100, pct(qbankAttempted, qbankTotalQuestions)),
      testsAttempted,
      averageTestPercent,
      bestTestPercent,
      bookmarksCount: Number(bookmarkRows[0]?.cnt ?? 0),
    },
    subjectPerformance,
    difficultyAccuracy,
    weakTopics,
    testHistory,
  };
}
