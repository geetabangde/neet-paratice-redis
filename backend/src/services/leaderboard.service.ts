import type { RowDataPacket } from "mysql2/promise";
import { pool } from "../config/db";
import { canUseTest, REVIEW_LOCKED_MESSAGE } from "./student-plan.service";

// The leaderboard of a test (Test Series). The rank is the same one the admin Results screen and the result pop-up show:
// 1 + the number of students who handed in the same test with more marks (students with equal marks share a rank).
// Within equal marks the faster one is listed first.
//
// Who may see it: a student who has handed in that test, and who may still use it. That is the same rule as the answer review:
// a free test (Grand) always, a Mini or Subject test while the student has an All Access plan that has not run out or has
// unlocked that test on its own. After the subscription ends there is no leaderboard (and no review) for such a test.
// Other students are shown by first name and the first letter of the last name only ("Rahul S."): no phone, no email.

export const LEADERBOARD_SIZE = 10;

export interface LeaderboardEntry {
  rank: number;
  name: string;
  score: number;
  totalMarks: number;
  correct: number;
  incorrect: number;
  timeTakenMinutes: number;
  // True for the student who asks (the page shows "You")
  isYou: boolean;
}

export interface Leaderboard {
  testTitle: string;
  // How many students have handed in this test
  finishedBy: number;
  // The best LEADERBOARD_SIZE students
  entries: LeaderboardEntry[];
  // The student's own line (also when it is inside the list above)
  you: LeaderboardEntry;
}

export type LeaderboardOutcome = { ok: true; leaderboard: Leaderboard } | { ok: false; status: number; message: string };

// "Rahul Kumar Sharma" -> "Rahul S."; one word stays as it is
export function publicName(name: string): string {
  const words = name.trim().split(/\s+/).filter((word) => word !== "");
  if (words.length === 0) return "Student";
  if (words.length === 1) return words[0];
  const last = [...words[words.length - 1]][0] ?? "";
  return `${words[0]} ${last.toUpperCase()}.`;
}

interface BoardRow extends RowDataPacket {
  studentId: number;
  name: string;
  score: string;
  totalMarks: string;
  correct: number;
  incorrect: number;
  seconds: number;
}

interface MineRow extends BoardRow {
  title: string;
  kind: string;
  testId: number;
  durationMinutes: number;
}

export async function getLeaderboard(testId: number, studentId: number): Promise<LeaderboardOutcome> {
  const [mine] = await pool.query<MineRow[]>(
    `SELECT a.student_id AS studentId, s.name, a.score, a.total_marks AS totalMarks, a.correct, a.incorrect,
            TIMESTAMPDIFF(SECOND, a.started_at, a.submitted_at) AS seconds, t.title, t.kind, t.id AS testId, CAST(t.duration_minutes AS SIGNED) AS durationMinutes
       FROM test_attempts a JOIN tests t ON t.id = a.test_id JOIN students s ON s.id = a.student_id
      WHERE a.test_id = ? AND a.student_id = ? AND a.submitted_at IS NOT NULL LIMIT 1`,
    [testId, studentId],
  );
  const me = mine[0];
  // 409, not 403: the student site treats 401 and 403 as "logged out"
  if (!me) return { ok: false, status: 409, message: "Hand in the test to see its leaderboard." };
  if (!(await canUseTest(studentId, testId, me.kind))) return { ok: false, status: 402, message: REVIEW_LOCKED_MESSAGE };

  const [top] = await pool.query<BoardRow[]>(
    `SELECT a.student_id AS studentId, s.name, a.score, a.total_marks AS totalMarks, a.correct, a.incorrect,
            TIMESTAMPDIFF(SECOND, a.started_at, a.submitted_at) AS seconds
       FROM test_attempts a JOIN students s ON s.id = a.student_id
      WHERE a.test_id = ? AND a.submitted_at IS NOT NULL
      ORDER BY a.score DESC, seconds ASC, a.id ASC LIMIT ?`,
    [testId, LEADERBOARD_SIZE],
  );
  const myScore = Number(me.score);
  const [[ahead], [finished]] = await Promise.all([
    pool.query<(RowDataPacket & { n: number })[]>("SELECT COUNT(*) AS n FROM test_attempts WHERE test_id = ? AND submitted_at IS NOT NULL AND score > ?", [testId, myScore]),
    pool.query<(RowDataPacket & { n: number })[]>("SELECT COUNT(*) AS n FROM test_attempts WHERE test_id = ? AND submitted_at IS NOT NULL", [testId]),
  ]);

  // At least a minute, and never more than the test allows (an attempt is closed when the student comes back, not at the exact end)
  const minutes = (row: BoardRow) => Math.min(me.durationMinutes, Math.max(1, Math.ceil(row.seconds / 60)));
  const line = (row: BoardRow, rank: number): LeaderboardEntry => ({
    rank,
    name: row.studentId === studentId ? row.name : publicName(row.name),
    score: Number(row.score),
    totalMarks: Number(row.totalMarks),
    correct: row.correct,
    incorrect: row.incorrect,
    timeTakenMinutes: minutes(row),
    isYou: row.studentId === studentId,
  });

  // Students with equal marks share a rank: the rank is the place of the first one with those marks in this list
  // (every better score is listed before it, so it is inside the list too)
  const entries = top.map((row) => line(row, top.findIndex((other) => Number(other.score) === Number(row.score)) + 1));
  return {
    ok: true,
    leaderboard: { testTitle: me.title, finishedBy: Number(finished[0].n), entries, you: line(me, Number(ahead[0].n) + 1) },
  };
}
