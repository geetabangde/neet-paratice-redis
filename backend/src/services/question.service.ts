import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { pool } from "../config/db";

export const OPTION_KEYS = ["A", "B", "C", "D"] as const;
export type OptionKey = (typeof OPTION_KEYS)[number];
export type Difficulty = "easy" | "medium" | "hard";
export type QuestionType = "single" | "multiple";
export type QuestionStatus = "published" | "draft";

export interface Question {
  id: number;
  // A draft may not have a subject or topic yet
  subjectId: number | null;
  topicId: number | null;
  text: string;
  difficulty: Difficulty;
  type: QuestionType;
  options: Record<OptionKey, string>;
  correct: OptionKey[];
  explanation: string;
  reference: string;
  // The name of the file the admin chose
  imageName: string;
  // Token of the saved picture (shown at /api/images/<token>), or null when the question has no image
  imageToken: string | null;
  status: QuestionStatus;
  createdAt: string;
}

export type QuestionInput = Omit<Question, "id" | "createdAt">;

// One row as MySQL returns it: the four options and the correct letters are flat columns
interface QuestionRow extends RowDataPacket {
  id: number;
  subjectId: number | null;
  topicId: number | null;
  text: string;
  difficulty: Difficulty;
  type: QuestionType;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correct: string;
  explanation: string;
  reference: string;
  imageName: string;
  imageToken: string | null;
  status: QuestionStatus;
  createdAt: string;
}

// Column AS alias: the API uses camelCase, MySQL keeps snake_case
const COLUMNS = `id, subject_id AS subjectId, topic_id AS topicId, question_text AS text, difficulty, type,
  option_a AS optionA, option_b AS optionB, option_c AS optionC, option_d AS optionD, correct,
  explanation, reference_text AS reference, image_name AS imageName, image_token AS imageToken, status,
  DATE_FORMAT(created_at, '%Y-%m-%d') AS createdAt`;

// Deleting a subject or topic deletes its questions (ON DELETE CASCADE).
// "correct" holds the right letters joined by commas, e.g. "A" or "A,C".
export const CREATE_QUESTIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS questions (
    id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
    subject_id    INT UNSIGNED NULL,
    topic_id      INT UNSIGNED NULL,
    question_text TEXT NOT NULL,
    difficulty    ENUM('easy','medium','hard') NOT NULL DEFAULT 'medium',
    type          ENUM('single','multiple') NOT NULL DEFAULT 'single',
    option_a      TEXT NOT NULL,
    option_b      TEXT NOT NULL,
    option_c      TEXT NOT NULL,
    option_d      TEXT NOT NULL,
    correct       VARCHAR(7) NOT NULL DEFAULT '',
    explanation   TEXT NOT NULL,
    reference_text VARCHAR(255) NOT NULL DEFAULT '',
    image_name    VARCHAR(255) NOT NULL DEFAULT '',
    image_token   CHAR(32) NULL,
    status        ENUM('published','draft') NOT NULL DEFAULT 'draft',
    created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_questions_subject (subject_id),
    KEY idx_questions_topic (topic_id),
    KEY idx_questions_status (status),
    CONSTRAINT fk_questions_subject FOREIGN KEY (subject_id) REFERENCES subjects (id) ON DELETE CASCADE,
    CONSTRAINT fk_questions_topic FOREIGN KEY (topic_id) REFERENCES topics (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`;

function toQuestion(row: QuestionRow): Question {
  return {
    id: row.id,
    subjectId: row.subjectId,
    topicId: row.topicId,
    text: row.text,
    difficulty: row.difficulty,
    type: row.type,
    options: { A: row.optionA, B: row.optionB, C: row.optionC, D: row.optionD },
    correct: row.correct === "" ? [] : (row.correct.split(",") as OptionKey[]),
    explanation: row.explanation,
    reference: row.reference,
    imageName: row.imageName,
    imageToken: row.imageToken,
    status: row.status,
    createdAt: row.createdAt,
  };
}

// The rules for the finished question. A draft only needs text; a published question must be complete.
export function findQuestionProblem(q: QuestionInput): string | null {
  if (q.type === "single" && q.correct.length > 1) return "A single correct question can have only one correct option";
  if (q.topicId !== null && q.subjectId === null) return "Choose the subject of this topic";
  if (q.status === "draft") return null;

  if (q.subjectId === null) return "Choose a subject";
  if (q.topicId === null) return "Choose a topic";
  for (const key of OPTION_KEYS) if (q.options[key] === "") return `Write option ${key}`;
  if (q.correct.length === 0) return "Mark the correct answer";
  if (q.type === "multiple" && q.correct.length < 2) return "A multiple correct question needs at least two correct options";
  if (q.explanation === "") return "Write the explanation students will see";
  return null;
}

// 1452 = subject_id or topic_id points to a row that does not exist
export function isMissingParent(error: unknown): boolean {
  return typeof error === "object" && error !== null && "errno" in error && error.errno === 1452;
}

export async function topicBelongsToSubject(topicId: number, subjectId: number): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>("SELECT id FROM topics WHERE id = ? AND subject_id = ? LIMIT 1", [
    topicId,
    subjectId,
  ]);
  return rows.length === 1;
}

// What the admin's Question Bank can search and filter by. A null filter is not applied.
export interface QuestionFilters {
  // Matched against the question text and the id
  search: string;
  subjectId: number | null;
  topicId: number | null;
  difficulty: Difficulty | null;
  type: QuestionType | null;
  status: QuestionStatus | null;
}

export interface QuestionPage {
  questions: Question[];
  // How many questions match all the filters (not only this page)
  total: number;
  // The page that was returned: the one asked for, or the last page when that no longer exists
  page: number;
  pageSize: number;
  // How many match every filter except the status, for the All / Published / Drafts tabs
  counts: { all: number; published: number; draft: number };
}

// The question text may be HTML (the editor): searching it as it is would find "p", "img" or "src" in every question that has a
// paragraph or a picture. So the tags are taken out first, in the database. A database without REGEXP_REPLACE (MySQL before 8,
// MariaDB before 10.0.5) searches the text as it is.
let regexpReplaceWorks: boolean | null = null;
async function searchableText(): Promise<string> {
  if (regexpReplaceWorks === null) {
    try {
      await pool.query("SELECT REGEXP_REPLACE('<b>a</b>', '<[^>]*>', ' ')");
      regexpReplaceWorks = true;
    } catch {
      regexpReplaceWorks = false;
    }
  }
  return regexpReplaceWorks ? "REGEXP_REPLACE(question_text, '<[^>]*>', ' ')" : "question_text";
}

// A "%" or "_" typed by the admin must be searched for, not act as a wildcard
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

// One page of the question bank. Search, filters and paging all run in the database, so the list stays quick
// when the bank holds many thousands of questions: only the questions of the page leave the database.
export async function listQuestionPage(filters: QuestionFilters, requestedPage: number, pageSize: number): Promise<QuestionPage> {
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  const term = filters.search.trim();
  if (term !== "") {
    const like = `%${escapeLike(term)}%`;
    conditions.push(`(${await searchableText()} LIKE ? OR CAST(id AS CHAR) LIKE ?)`);
    params.push(like, like);
  }
  if (filters.subjectId !== null) {
    conditions.push("subject_id = ?");
    params.push(filters.subjectId);
  }
  if (filters.topicId !== null) {
    conditions.push("topic_id = ?");
    params.push(filters.topicId);
  }
  if (filters.difficulty !== null) {
    conditions.push("difficulty = ?");
    params.push(filters.difficulty);
  }
  if (filters.type !== null) {
    conditions.push("type = ?");
    params.push(filters.type);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  // The tab counts ignore the status filter, so each tab shows how many it would give
  const [countRows] = await pool.query<(RowDataPacket & { status: QuestionStatus; total: number })[]>(
    `SELECT status, COUNT(*) AS total FROM questions ${where} GROUP BY status`,
    params,
  );
  const counts = { all: 0, published: 0, draft: 0 };
  for (const row of countRows) {
    counts[row.status] = Number(row.total);
    counts.all += Number(row.total);
  }

  const total = filters.status === null ? counts.all : counts[filters.status];
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, requestedPage), pageCount);

  const pageConditions = filters.status === null ? conditions : [...conditions, "status = ?"];
  const pageParams = filters.status === null ? params : [...params, filters.status];
  const pageWhere = pageConditions.length > 0 ? `WHERE ${pageConditions.join(" AND ")}` : "";
  const [rows] = await pool.query<QuestionRow[]>(
    `SELECT ${COLUMNS} FROM questions ${pageWhere} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...pageParams, pageSize, (page - 1) * pageSize],
  );
  return { questions: rows.map(toQuestion), total, page, pageSize, counts };
}

// How many questions the bank holds, and how many belong to each subject and topic. The admin uses it for the dashboard and
// the subject pages, which only need numbers: they must not load every question for that.
export interface QuestionCounts {
  total: number;
  published: number;
  draft: number;
  bySubject: Record<string, number>;
  byTopic: Record<string, number>;
}

export async function getQuestionCounts(): Promise<QuestionCounts> {
  const [rows] = await pool.query<(RowDataPacket & { subjectId: number | null; topicId: number | null; status: QuestionStatus; total: number })[]>(
    "SELECT subject_id AS subjectId, topic_id AS topicId, status, COUNT(*) AS total FROM questions GROUP BY subject_id, topic_id, status",
  );
  const counts: QuestionCounts = { total: 0, published: 0, draft: 0, bySubject: {}, byTopic: {} };
  for (const row of rows) {
    const n = Number(row.total);
    counts.total += n;
    counts[row.status] += n;
    if (row.subjectId !== null) counts.bySubject[String(row.subjectId)] = (counts.bySubject[String(row.subjectId)] ?? 0) + n;
    if (row.topicId !== null) counts.byTopic[String(row.topicId)] = (counts.byTopic[String(row.topicId)] ?? 0) + n;
  }
  return counts;
}

export async function getQuestion(id: number): Promise<Question | null> {
  const [rows] = await pool.query<QuestionRow[]>(`SELECT ${COLUMNS} FROM questions WHERE id = ? LIMIT 1`, [id]);
  return rows[0] ? toQuestion(rows[0]) : null;
}

// The values of a question in the order of the INSERT column list (used here and by the bulk import)
export function questionValues(input: QuestionInput): (string | number | null)[] {
  return [
    input.subjectId,
    input.topicId,
    input.text,
    input.difficulty,
    input.type,
    input.options.A,
    input.options.B,
    input.options.C,
    input.options.D,
    input.correct.join(","),
    input.explanation,
    input.reference,
    input.imageName,
    input.imageToken,
    input.status,
  ];
}

export async function createQuestion(input: QuestionInput): Promise<Question> {
  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO questions (subject_id, topic_id, question_text, difficulty, type, option_a, option_b, option_c, option_d,
       correct, explanation, reference_text, image_name, image_token, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    questionValues(input),
  );
  const created = await getQuestion(result.insertId);
  if (!created) throw new Error("Question was inserted but could not be read back");
  return created;
}

// Writes a complete, already validated question. Returns false when no question has this id.
export async function replaceQuestion(id: number, input: QuestionInput): Promise<boolean> {
  const [result] = await pool.query<ResultSetHeader>(
    `UPDATE questions SET subject_id = ?, topic_id = ?, question_text = ?, difficulty = ?, type = ?,
       option_a = ?, option_b = ?, option_c = ?, option_d = ?, correct = ?, explanation = ?,
       reference_text = ?, image_name = ?, image_token = ?, status = ?
     WHERE id = ?`,
    [...questionValues(input), id],
  );
  return result.affectedRows === 1;
}

export async function deleteQuestion(id: number): Promise<boolean> {
  const [result] = await pool.query<ResultSetHeader>("DELETE FROM questions WHERE id = ?", [id]);
  return result.affectedRows === 1;
}
