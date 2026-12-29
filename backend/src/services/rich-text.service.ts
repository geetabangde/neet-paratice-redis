import type { RowDataPacket } from "mysql2/promise";
import sanitizeHtml from "sanitize-html";
import { pool } from "../config/db";

// The question text, the explanation and the four options of a question can be written in the admin panel's editor (bold, lists,
// tables, pictures ...). What is stored is then HTML, cleaned here so that nothing but plain formatting can get in. Older questions
// and imported ones are plain text: that stays as it is, and the screens show it as text.
//
// Pictures: the editor uploads a picture to this server (POST /api/admin/images) and puts <img src="/api/images/<token>"> in the text.
// Only such pictures survive the cleaning: a picture from another website, a "data:" picture or anything else is removed, and an
// address with the API's host in front is shortened to /api/images/<token> (the screens put the host back where they show it).

// True when the text holds HTML tags (a "<" followed by a tag name). "x < y" is not HTML.
export const looksLikeHtml = (value: string): boolean => /<\/?[a-z][a-z0-9]*(\s[^>]*)?>/i.test(value);

// The address of one of this server's pictures, with or without the host in front
const OWN_IMAGE = /(?:^|\/\/[^/]+)\/api\/images\/([0-9a-f]{32})(?:[?#].*)?$/;
const KEPT_IMAGE = /^\/api\/images\/[0-9a-f]{32}$/;

const ALLOWED: sanitizeHtml.IOptions = {
  allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "sub", "sup", "ul", "ol", "li", "h3", "h4", "blockquote", "hr", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "a", "img"],
  allowedAttributes: { a: ["href", "target", "rel"], th: ["colspan", "rowspan"], td: ["colspan", "rowspan"], img: ["src", "alt"] },
  allowedSchemes: ["http", "https", "mailto"],
  transformTags: {
    a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer", target: "_blank" }),
    // A picture keeps only its own address (and a short description); with any other address it loses its src and is removed below
    img: (_tag, attribs) => {
      const match = OWN_IMAGE.exec((attribs.src ?? "").trim());
      const kept: Record<string, string> = match ? { src: `/api/images/${match[1]}`, alt: (attribs.alt ?? "").slice(0, 200) } : {};
      return { tagName: "img", attribs: kept };
    },
  },
  exclusiveFilter: (frame) => frame.tag === "img" && !KEPT_IMAGE.test(frame.attribs.src ?? ""),
};

// A picture link written as plain text (the link copied from the Image gallery, like https://api.example.com/api/images/<token>) becomes a
// picture. A link that is already the address of an <img> or an <a> (right after src=" or href=") is left alone.
const BARE_IMAGE_LINK = /(?<![=\w"'/])(?:https?:\/\/[^\s"'<>]+?)?\/api\/images\/([0-9a-f]{32})(?![0-9a-f])/gi;
export const linkPictures = (value: string): string => value.replace(BARE_IMAGE_LINK, (_match, token: string) => `<img src="/api/images/${token.toLowerCase()}">`);

// The tokens of the pictures that sit inside a piece of HTML
export function imageTokensIn(value: string): string[] {
  return [...value.matchAll(/\/api\/images\/([0-9a-f]{32})/g)].map((match) => match[1]);
}

// The words of a piece of text or HTML, without tags
export function plainText(value: string): string {
  const stripped = looksLikeHtml(value) ? sanitizeHtml(value, { allowedTags: [], allowedAttributes: {} }) : value;
  return stripped.replace(/&[a-z0-9#]+;/gi, "x").trim();
}

// How long the text looks to a reader: tags are not counted
export const plainLength = (value: string): number => plainText(value).length;

// Plain text is kept as it is (trimmed). HTML is cleaned to the allowed tags; an editor that holds nothing ("<p></p>") becomes "".
export function cleanRich(value: string): string {
  const trimmed = value.trim();
  if (!looksLikeHtml(trimmed)) return trimmed;
  const clean = sanitizeHtml(trimmed, ALLOWED).trim();
  // A text of only a table or only a picture is not empty
  return plainText(clean) === "" && !/<(table|img)[\s>]/i.test(clean) ? "" : clean;
}

// Cleans options and explanations that were stored before every write went through cleanRich (the bulk import used to save
// them as they came). Only rows that contain a "<" are looked at, and only rows that change are written. Safe to run again.
export async function sanitizeStoredRichText(): Promise<number> {
  const fields = ["question_text", "option_a", "option_b", "option_c", "option_d", "explanation"] as const;
  const anyTag = fields.map((field) => `${field} LIKE '%<%'`).join(" OR ");
  let changed = 0;
  for (const table of ["questions", "test_series_questions"]) {
    const [rows] = await pool.query<(RowDataPacket & Record<(typeof fields)[number] | "id", string | number>)[]>(
      `SELECT id, ${fields.join(", ")} FROM ${table} WHERE ${anyTag}`,
    );
    for (const row of rows) {
      const cleaned = fields.map((field) => cleanRich(String(row[field])));
      if (fields.every((field, index) => cleaned[index] === row[field])) continue;
      await pool.query(`UPDATE ${table} SET ${fields.map((field) => `${field} = ?`).join(", ")} WHERE id = ?`, [...cleaned, row.id]);
      changed += 1;
    }
  }
  return changed;
}

// The option columns used to be VARCHAR(500), too small for HTML. This makes them TEXT in both question tables.
// It does nothing when they already are. Safe to run again.
export async function migrateOptionColumns(): Promise<number> {
  let changed = 0;
  for (const table of ["questions", "test_series_questions"]) {
    const [rows] = await pool.query<(RowDataPacket & { type: string })[]>(
      "SELECT DATA_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'option_a'",
      [table],
    );
    if (rows.length === 0 || rows[0].type.toLowerCase() === "text") continue;
    await pool.query(`ALTER TABLE ${table} MODIFY option_a TEXT NOT NULL, MODIFY option_b TEXT NOT NULL, MODIFY option_c TEXT NOT NULL, MODIFY option_d TEXT NOT NULL`);
    changed += 1;
  }
  return changed;
}
