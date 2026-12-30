import { randomBytes } from "node:crypto";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { pool } from "../config/db";
import { getRedis } from "../config/redis";

// Question images are kept in the database (not on disk): a hosting service that redeploys the site wipes the files
// next to the code, but the database stays. A question points at its image with a long random token, and the picture
// is shown at /api/images/<token>. A new picture gets a new token, so browsers can keep each one forever.
//
// A picture is saved in pieces of 256 KB, one row each (question_image_chunks). A database refuses a single value
// bigger than its "max_allowed_packet" (only 1 MB on a default XAMPP), so one piece at a time works on any server.
export const CREATE_IMAGE_TABLES = [
  `CREATE TABLE IF NOT EXISTS question_images (
    id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
    token      CHAR(32) NOT NULL,
    mime       VARCHAR(30) NOT NULL,
    file_name  VARCHAR(255) NOT NULL DEFAULT '',
    size       INT UNSIGNED NOT NULL,
    in_gallery TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_question_images_token (token)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS question_image_chunks (
    image_id INT UNSIGNED NOT NULL,
    position SMALLINT UNSIGNED NOT NULL,
    data     MEDIUMBLOB NOT NULL,
    PRIMARY KEY (image_id, position),
    CONSTRAINT fk_question_image_chunks_image FOREIGN KEY (image_id) REFERENCES question_images (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
// The database is sent bytes as hex text (two characters for each byte), so a piece of 256 KB is a 512 KB value: well under 1 MB
const CHUNK_BYTES = 256 * 1024;

export const isImageToken = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{32}$/.test(value);

// The type of a picture from its first bytes, never from the name or the type the browser claims.
// SVG is not allowed: it can carry scripts.
export function detectImageType(bytes: Buffer): "image/png" | "image/jpeg" | "image/gif" | "image/webp" | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 6 && (bytes.subarray(0, 6).toString("ascii") === "GIF87a" || bytes.subarray(0, 6).toString("ascii") === "GIF89a")) return "image/gif";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

// Removes the pictures that nothing uses and that are over a week old (their pieces go with them), so replaced and abandoned
// uploads do not pile up. A week, not a day, so an admin who uploads a picture and finishes the question much later does not lose it.
// A picture is in use when a question or a test question names it (image_token), when a module or a topic uses it, or when its address
// is inside the HTML of a question text, an option or an explanation (a picture put in with the editor).
// The pictures of the Image gallery (in_gallery) are never removed here: they stay until an admin deletes them from the gallery.
// It looks at most once an hour: the check inside the texts reads them, and it is not needed on every upload.
let lastCleanup = 0;
const CLEANUP_EVERY_MS = 60 * 60 * 1000;

// True when the address of the picture is inside the text of a question, an option or an explanation
async function usedInTexts(token: string): Promise<boolean> {
  const like = `%/api/images/${token}%`;
  for (const table of ["questions", "test_series_questions"]) {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 1 FROM ${table} WHERE question_text LIKE ? OR option_a LIKE ? OR option_b LIKE ? OR option_c LIKE ? OR option_d LIKE ? OR explanation LIKE ? LIMIT 1`,
      [like, like, like, like, like, like],
    );
    if (rows.length > 0) return true;
  }
  return false;
}

// True when anything uses the picture: a question, a test question, a module or a topic names it, or a text holds its address
async function imageInUse(token: string): Promise<boolean> {
  for (const [table, column] of [["questions", "image_token"], ["test_series_questions", "image_token"], ["modules", "image_token"], ["topics", "image_token"]]) {
    const [rows] = await pool.query<RowDataPacket[]>(`SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`, [token]);
    if (rows.length > 0) return true;
  }
  return usedInTexts(token);
}

async function removeUnusedImages(): Promise<void> {
  if (Date.now() - lastCleanup < CLEANUP_EVERY_MS) return;
  lastCleanup = Date.now();
  const [candidates] = await pool.query<(RowDataPacket & { token: string })[]>(
    "SELECT token FROM question_images WHERE in_gallery = 0 AND created_at < (NOW() - INTERVAL 7 DAY) AND token NOT IN (SELECT image_token FROM questions WHERE image_token IS NOT NULL)" +
      " AND token NOT IN (SELECT image_token FROM test_series_questions WHERE image_token IS NOT NULL)" +
      " AND token NOT IN (SELECT image_token FROM modules WHERE image_token IS NOT NULL)" +
      " AND token NOT IN (SELECT image_token FROM topics WHERE image_token IS NOT NULL) LIMIT 500",
  );
  for (const { token } of candidates) {
    if (!(await usedInTexts(token))) await pool.query("DELETE FROM question_images WHERE token = ?", [token]);
  }
}

// Saves a picture and gives back its token (and removes the pictures nobody uses, see above).
// gallery: the picture goes into the Image gallery, where an admin keeps pictures to copy their links from; it is never removed by itself.
export async function saveImage(fileName: string, mime: string, bytes: Buffer, options: { gallery?: boolean } = {}): Promise<string> {
  try {
    await removeUnusedImages();
  } catch (error) {
    // Tidying up must never stop an upload
    console.error("Removing unused pictures failed:", error instanceof Error ? error.message : error);
  }
  const token = randomBytes(16).toString("hex");
  const connection: PoolConnection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.query<ResultSetHeader>("INSERT INTO question_images (token, mime, file_name, size, in_gallery) VALUES (?, ?, ?, ?, ?)", [token, mime, fileName.slice(0, 255), bytes.length, options.gallery ? 1 : 0]);
    const imageId = result.insertId;
    for (let start = 0, position = 0; start < bytes.length; start += CHUNK_BYTES, position += 1) {
      await connection.query("INSERT INTO question_image_chunks (image_id, position, data) VALUES (?, ?, ?)", [imageId, position, bytes.subarray(start, start + CHUNK_BYTES)]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return token;
}

// A picture never changes under its token, so a copy in Redis never goes out of date (it only goes after a day, to make room).
// Only small pictures are kept there. A Redis that does not answer is the same as a picture that is not in it.
const IMAGE_CACHE_SECONDS = 24 * 60 * 60;
const IMAGE_CACHE_MAX_BYTES = 512 * 1024;

async function cachedImage(token: string): Promise<{ mime: string; data: Buffer } | null> {
  try {
    const stored = await getRedis()?.getBuffer(`img:${token}`);
    if (!stored) return null;
    // Stored as "<mime>\n<the bytes>"
    const cut = stored.indexOf(10);
    return cut < 1 ? null : { mime: stored.subarray(0, cut).toString("ascii"), data: stored.subarray(cut + 1) };
  } catch {
    return null;
  }
}

async function cacheImage(token: string, image: { mime: string; data: Buffer }): Promise<void> {
  if (image.data.length > IMAGE_CACHE_MAX_BYTES) return;
  try {
    await getRedis()?.set(`img:${token}`, Buffer.concat([Buffer.from(`${image.mime}\n`, "ascii"), image.data]), "EX", IMAGE_CACHE_SECONDS);
  } catch {
    // Not cached this time
  }
}

export async function getImage(token: string): Promise<{ mime: string; data: Buffer } | null> {
  const fromCache = await cachedImage(token);
  if (fromCache) return fromCache;
  const image = await loadImage(token);
  if (image) void cacheImage(token, image);
  return image;
}

async function loadImage(token: string): Promise<{ mime: string; data: Buffer } | null> {
  const [images] = await pool.query<(RowDataPacket & { id: number; mime: string })[]>("SELECT id, mime FROM question_images WHERE token = ? LIMIT 1", [token]);
  if (!images[0]) return null;
  const [chunks] = await pool.query<(RowDataPacket & { data: Buffer })[]>("SELECT data FROM question_image_chunks WHERE image_id = ? ORDER BY position ASC", [images[0].id]);
  return { mime: images[0].mime, data: Buffer.concat(chunks.map((chunk) => chunk.data)) };
}

// Where a picture is used: in how many QBank questions, in how many test questions, and as the picture of a module or a topic
export interface GalleryUsage {
  questions: number;
  testQuestions: number;
  other: number;
}

export interface GalleryImage {
  token: string;
  fileName: string;
  mime: string;
  size: number;
  createdAt: string;
  usage: GalleryUsage;
}

export type GallerySort = "date" | "name" | "size";

const RICH_FIELDS = ["question_text", "option_a", "option_b", "option_c", "option_d", "explanation"] as const;

// For each of the wanted pictures, where it is used. One pass over the questions that have a picture in them (the picture of the
// question itself, or a picture in its text, an option or its explanation), so it costs the same for 5 pictures as for 500.
async function usageOfPictures(wanted: Set<string>): Promise<Map<string, GalleryUsage>> {
  const usage = new Map<string, GalleryUsage>();
  const bump = (token: string, key: keyof GalleryUsage, by = 1) => {
    if (!wanted.has(token)) return;
    const entry = usage.get(token) ?? { questions: 0, testQuestions: 0, other: 0 };
    entry[key] += by;
    usage.set(token, entry);
  };
  const anyPicture = RICH_FIELDS.map((field) => `${field} LIKE '%/api/images/%'`).join(" OR ");
  for (const [table, key] of [["questions", "questions"], ["test_series_questions", "testQuestions"]] as const) {
    const [rows] = await pool.query<(RowDataPacket & Record<(typeof RICH_FIELDS)[number], string | null> & { image_token: string | null })[]>(
      `SELECT image_token, ${RICH_FIELDS.join(", ")} FROM ${table} WHERE image_token IS NOT NULL OR ${anyPicture}`,
    );
    for (const row of rows) {
      // A picture counts once for a question, however many times it appears in it
      const seen = new Set<string>();
      if (row.image_token) seen.add(row.image_token);
      for (const field of RICH_FIELDS) for (const match of String(row[field] ?? "").matchAll(/\/api\/images\/([0-9a-f]{32})/g)) seen.add(match[1]);
      for (const token of seen) bump(token, key);
    }
  }
  for (const table of ["modules", "topics"]) {
    const [rows] = await pool.query<(RowDataPacket & { token: string; uses: number })[]>(`SELECT image_token AS token, COUNT(*) AS uses FROM ${table} WHERE image_token IS NOT NULL GROUP BY image_token`);
    for (const row of rows) bump(row.token, "other", Number(row.uses));
  }
  return usage;
}

const isUsed = (usage: GalleryUsage) => usage.questions + usage.testQuestions + usage.other > 0;

const MAX_GALLERY_IMAGES = 5000;

// The pictures in the Image gallery: the ones uploaded to it, and also every picture that is already used somewhere (a question, a test
// question, a module or a topic), so the pictures of the old questions can be found and copied from here too. A picture that was uploaded in a
// question form and is not used (yet) is left out: it is a leftover that the weekly clean-up removes.
// query: a part of the file name. sort and order: how they are put in order (newest first by default).
// usage: all of them, only the ones in use, or only the ones nothing uses. Pages of pageSize. counts: how many there are for each choice of usage.
export async function listGalleryImages(options: {
  query: string;
  page: number;
  pageSize: number;
  sort?: GallerySort;
  order?: "asc" | "desc";
  usage?: "all" | "used" | "unused";
}): Promise<{ items: GalleryImage[]; total: number; counts: { all: number; used: number; unused: number } }> {
  const { query, page, pageSize, sort = "date", order = "desc", usage: usageFilter = "all" } = options;
  const like = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
  const direction = order === "asc" ? "ASC" : "DESC";
  const orderBy = sort === "name" ? `file_name ${direction}, id DESC` : sort === "size" ? `size ${direction}, id DESC` : `id ${direction}`;
  const [rows] = await pool.query<(RowDataPacket & { token: string; fileName: string; mime: string; size: number; createdAt: Date; inGallery: number })[]>(
    `SELECT token, file_name AS fileName, mime, size, created_at AS createdAt, in_gallery AS inGallery FROM question_images WHERE file_name LIKE ? ORDER BY ${orderBy} LIMIT ?`,
    [like, MAX_GALLERY_IMAGES],
  );
  const usage = await usageOfPictures(new Set(rows.map((row) => row.token)));
  const listed = rows.filter((row) => row.inGallery === 1 || isUsed(usage.get(row.token) ?? { questions: 0, testQuestions: 0, other: 0 }));
  const all: GalleryImage[] = listed.map((row) => ({
    token: row.token,
    fileName: row.fileName,
    mime: row.mime,
    size: row.size,
    createdAt: new Date(row.createdAt).toISOString(),
    usage: usage.get(row.token) ?? { questions: 0, testQuestions: 0, other: 0 },
  }));
  const used = all.filter((image) => isUsed(image.usage)).length;
  const shown = usageFilter === "used" ? all.filter((image) => isUsed(image.usage)) : usageFilter === "unused" ? all.filter((image) => !isUsed(image.usage)) : all;
  return { items: shown.slice((page - 1) * pageSize, page * pageSize), total: shown.length, counts: { all: all.length, used, unused: all.length - used } };
}

// Deletes a picture of the gallery. A picture that a question (or a module, topic, test question) still uses is not deleted, whether it was
// uploaded to the gallery or in a question form: it would leave a broken picture in the question. A picture that nothing uses and that did not
// come from the gallery is not listed there, so it is not deleted here either (the weekly clean-up takes it).
export async function deleteGalleryImage(token: string): Promise<"deleted" | "notFound" | "inUse"> {
  const [rows] = await pool.query<(RowDataPacket & { inGallery: number })[]>("SELECT in_gallery AS inGallery FROM question_images WHERE token = ? LIMIT 1", [token]);
  if (rows.length === 0) return "notFound";
  if (await imageInUse(token)) return "inUse";
  if (rows[0].inGallery !== 1) return "notFound";
  await pool.query("DELETE FROM question_images WHERE token = ? AND in_gallery = 1", [token]);
  return "deleted";
}

// Of these tokens, the ones that exist, with the file name each picture was uploaded with (the import checks its picture links with it)
export async function existingImages(tokens: string[]): Promise<Map<string, string>> {
  if (tokens.length === 0) return new Map();
  const [rows] = await pool.query<(RowDataPacket & { token: string; fileName: string })[]>("SELECT token, file_name AS fileName FROM question_images WHERE token IN (?)", [tokens]);
  return new Map(rows.map((row) => [row.token, row.fileName]));
}

export async function imageExists(token: string): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>("SELECT 1 FROM question_images WHERE token = ? LIMIT 1", [token]);
  return rows.length > 0;
}

// An older database has questions without the image_token column: this adds it. Safe to run again.
export async function migrateImageToken(): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'questions' AND COLUMN_NAME = 'image_token'",
  );
  if (rows.length > 0) return false;
  await pool.query("ALTER TABLE questions ADD COLUMN image_token CHAR(32) NULL AFTER image_name");
  return true;
}

// An older database has no in_gallery column on its pictures: this adds it. Safe to run again.
export async function migrateGalleryFlag(): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'question_images' AND COLUMN_NAME = 'in_gallery'",
  );
  if (rows.length > 0) return false;
  await pool.query("ALTER TABLE question_images ADD COLUMN in_gallery TINYINT(1) NOT NULL DEFAULT 0 AFTER size");
  return true;
}

// The first version kept the whole picture in one column (question_images.data). This moves such pictures into pieces
// and drops the column. It does nothing when the column is not there. Safe to run again.
export async function migrateImageChunks(): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'question_images' AND COLUMN_NAME = 'data'",
  );
  if (rows.length === 0) return 0;
  const [images] = await pool.query<(RowDataPacket & { id: number; data: Buffer })[]>("SELECT id, data FROM question_images");
  for (const image of images) {
    for (let start = 0, position = 0; start < image.data.length; start += CHUNK_BYTES, position += 1) {
      await pool.query("INSERT IGNORE INTO question_image_chunks (image_id, position, data) VALUES (?, ?, ?)", [image.id, position, image.data.subarray(start, start + CHUNK_BYTES)]);
    }
  }
  await pool.query("ALTER TABLE question_images DROP COLUMN data");
  return images.length;
}
