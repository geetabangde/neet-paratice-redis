import type { RowDataPacket } from "mysql2";
import { pool } from "../config/db";

// The activity log: what the admins changed in the panel, who did it, to what, and when. One row for every change that worked
// (a thing made, changed, deleted, published ...). The name and email of the admin are kept as they were, so the log still reads
// well after an admin is removed. It never keeps what was typed: only the names of the fields that were changed.
export const CREATE_ACTIVITY_TABLE = `
  CREATE TABLE IF NOT EXISTS admin_activity (
    id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    admin_id     INT UNSIGNED NULL,
    admin_name   VARCHAR(100) NOT NULL,
    admin_email  VARCHAR(190) NOT NULL,
    -- created, updated, deleted, published, unpublished, reordered, imported
    action       VARCHAR(20) NOT NULL,
    -- subject, module, topic, question, test, test question, test part, plan, student, admin
    entity       VARCHAR(30) NOT NULL,
    entity_id    INT UNSIGNED NULL,
    -- The name of the thing, as it was when the change was made
    entity_label VARCHAR(255) NOT NULL DEFAULT '',
    details      VARCHAR(500) NOT NULL DEFAULT '',
    created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_admin_activity_created (created_at),
    KEY idx_admin_activity_entity (entity, entity_id),
    KEY idx_admin_activity_admin (admin_id),
    CONSTRAINT fk_admin_activity_admin FOREIGN KEY (admin_id) REFERENCES admins (id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`;

export const ACTIVITY_ACTIONS = ["created", "updated", "deleted", "published", "unpublished", "reordered", "imported"] as const;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

export const ACTIVITY_ENTITIES = ["subject", "module", "topic", "question", "test", "test question", "test part", "plan", "student", "admin"] as const;
export type ActivityEntity = (typeof ACTIVITY_ENTITIES)[number];

export interface ActivityEntry {
  adminId: number;
  adminName: string;
  adminEmail: string;
  action: ActivityAction;
  entity: ActivityEntity;
  entityId: number | null;
  label: string;
  details: string;
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 3)}...` : text);

// Text of a question (HTML written in the editor) as a short plain line
export function plainLabel(text: string): string {
  return cut(
    text
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim(),
    120,
  );
}

export async function recordActivity(entry: ActivityEntry): Promise<void> {
  await pool.query(
    "INSERT INTO admin_activity (admin_id, admin_name, admin_email, action, entity, entity_id, entity_label, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [entry.adminId, cut(entry.adminName, 100), cut(entry.adminEmail, 190), entry.action, entry.entity, entry.entityId, cut(entry.label, 255), cut(entry.details, 500)],
  );
}

// The name (and the status, when the thing has one) of something that is about to change, read before the change: after a delete
// or a rename the old name could not be found any more.
const LOOKUP_SQL: Record<ActivityEntity, string> = {
  subject: "SELECT name AS label, status FROM subjects WHERE id = ?",
  module: "SELECT name AS label, status FROM modules WHERE id = ?",
  topic: "SELECT name AS label, status FROM topics WHERE id = ?",
  question: "SELECT question_text AS label, status FROM questions WHERE id = ?",
  test: "SELECT title AS label, status FROM tests WHERE id = ?",
  "test question": "SELECT CONCAT('question ', q.position, ' of ', t.title) AS label, NULL AS status FROM test_series_questions q JOIN tests t ON t.id = q.test_id WHERE q.id = ?",
  "test part": "SELECT CONCAT(s.name, ' of ', t.title) AS label, NULL AS status FROM test_sections s JOIN tests t ON t.id = s.test_id WHERE s.id = ?",
  plan: "SELECT name AS label, status FROM plans WHERE id = ?",
  student: "SELECT name AS label, status FROM students WHERE id = ?",
  admin: "SELECT name AS label, status FROM admins WHERE id = ?",
};

export async function lookupBeforeChange(entity: ActivityEntity, id: number): Promise<{ label: string; status: string | null }> {
  const [rows] = await pool.query<(RowDataPacket & { label: string | null; status: string | null })[]>(LOOKUP_SQL[entity], [id]);
  const row = rows[0];
  return row ? { label: plainLabel(String(row.label ?? "")), status: row.status ?? null } : { label: "", status: null };
}

export interface ActivityFilters {
  search?: string;
  entity?: ActivityEntity;
  action?: ActivityAction;
  // An admin's id, or "removed" for the actions of admins who have been removed since
  adminId?: number | "removed";
}

export interface ActivityItem {
  id: number;
  adminId: number | null;
  adminName: string;
  adminEmail: string;
  action: ActivityAction;
  entity: ActivityEntity;
  entityId: number | null;
  label: string;
  details: string;
  // When it happened, as milliseconds since 1970: the panel shows it in the time of whoever looks
  at: number;
}

export interface ActivityPage {
  items: ActivityItem[];
  // How many entries match the filters in all
  total: number;
  // The page that was returned. It is lower than the one asked for when that page does not exist.
  page: number;
  pageSize: number;
  // The admins that appear in the log, for the filter
  admins: { id: number | null; name: string }[];
}

// One page of the log, newest first. The search looks at the admin (name, email), the name of the thing and the details.
export async function listActivity(filters: ActivityFilters, page: number, pageSize: number): Promise<ActivityPage> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  const term = filters.search?.trim();
  if (term) {
    const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
    where.push("(admin_name LIKE ? OR admin_email LIKE ? OR entity_label LIKE ? OR details LIKE ?)");
    params.push(like, like, like, like);
  }
  if (filters.entity) {
    where.push("entity = ?");
    params.push(filters.entity);
  }
  if (filters.action) {
    where.push("action = ?");
    params.push(filters.action);
  }
  if (filters.adminId === "removed") where.push("admin_id IS NULL");
  else if (filters.adminId !== undefined) {
    where.push("admin_id = ?");
    params.push(filters.adminId);
  }
  const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  const [countRows] = await pool.query<(RowDataPacket & { total: number })[]>(`SELECT COUNT(*) AS total FROM admin_activity ${clause}`, params);
  const total = Number(countRows[0].total);
  const shownPage = Math.max(1, Math.min(page, Math.ceil(total / pageSize) || 1));

  const [rows] = await pool.query<(RowDataPacket & Omit<ActivityItem, "at"> & { at: number | string })[]>(
    `SELECT id, admin_id AS adminId, admin_name AS adminName, admin_email AS adminEmail, action, entity, entity_id AS entityId,
            entity_label AS label, details, UNIX_TIMESTAMP(created_at) * 1000 AS at
       FROM admin_activity ${clause}
      ORDER BY created_at DESC, id DESC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, (shownPage - 1) * pageSize],
  );
  const [adminRows] = await pool.query<(RowDataPacket & { id: number | null; name: string })[]>(
    "SELECT admin_id AS id, MAX(admin_name) AS name FROM admin_activity GROUP BY admin_id ORDER BY name ASC",
  );
  return {
    items: rows.map((row) => ({ ...row, at: Number(row.at) })),
    total,
    page: shownPage,
    pageSize,
    admins: adminRows.map((row) => ({ id: row.id, name: row.name })),
  };
}
