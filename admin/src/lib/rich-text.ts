import { API_URL } from "@/lib/auth";

// The question text, the explanation and the options of a question may be written in the editor: then the saved text is HTML.
// Older questions and imported ones are plain text. These helpers let every screen handle both.
//
// Pictures: the editor puts a picture it uploaded into the text. The saved text names it as /api/images/<token> (without the
// server's address, so the text does not depend on where the API runs); the editor shows it from API_URL/api/images/<token>.

// True when the text holds HTML tags (a "<" followed by a tag name). "x < y" is not HTML.
export const looksLikeHtml = (value: string): boolean => /<\/?[a-z][a-z0-9]*(\s[^>]*)?>/i.test(value);

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const IMAGES_PATH = "/api/images/";

// What the editor starts with: HTML as it is (its pictures pointed at this API), plain text turned into paragraphs (a line break starts a new one)
export function toEditorHtml(value: string): string {
  if (value.trim() === "") return "";
  if (looksLikeHtml(value)) return value.replace(/(src=["'])\/api\/images\//gi, `$1${API_URL}${IMAGES_PATH}`);
  return value
    .split(/\r?\n/)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
}

// What the editor hands to the form: its pictures named without the server's address
export const fromEditorHtml = (html: string): string => html.split(`${API_URL}${IMAGES_PATH}`).join(IMAGES_PATH);

// True when the text holds a picture
export const hasImage = (value: string): boolean => /<img[\s>]/i.test(value);

// The words of the text without tags, for length checks and short previews
export function plainText(value: string): string {
  if (!looksLikeHtml(value)) return value.trim();
  if (typeof document === "undefined") return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  // DOMParser builds an inert document: nothing in it loads or runs. (Setting innerHTML on an element, even one that is not on
  // the page, would still start loading an <img> and run its onerror.)
  const parsed = new DOMParser().parseFromString(value, "text/html");
  return (parsed.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

// True when nothing is written: no words and no picture (a text of only a picture is not blank)
export const isBlank = (value: string): boolean => plainText(value) === "" && !hasImage(value) && !/<table[\s>]/i.test(value);

// One line for a list or a search result: the words, and "[image]" when the text holds a picture
export function preview(value: string): string {
  const words = plainText(value);
  return hasImage(value) ? `${words} [image]`.trim() : words;
}

// First uploaded image token inside a rich-text string, or null when there is none
export function extractImageToken(value: string): string | null {
  const match = /\/api\/images\/([0-9a-f]{32})/i.exec(value);
  return match ? match[1] : null;
}

// Replaces or appends an option image (<img src="/api/images/<token>">) while preserving any existing text
export function withOptionImage(value: string, token: string, alt: string): string {
  const trimmed = value.trim();
  if (trimmed === "") return `<p><img src="/api/images/${token}" alt="${escapeHtml(alt)}"></p>`;
  const base = looksLikeHtml(trimmed)
    ? trimmed
    : trimmed
        .split(/\r?\n/)
        .map((line) => `<p>${escapeHtml(line)}</p>`)
        .join("");
  if (hasImage(base)) {
    return base.replace(/\/api\/images\/[0-9a-f]{32}/i, `/api/images/${token}`);
  }
  return `${base}<p><img src="/api/images/${token}" alt="${escapeHtml(alt)}"></p>`;
}

// Removes all embedded images from an option value while keeping any text
export function withoutOptionImages(value: string): string {
  if (!hasImage(value)) return value;
  const cleaned = value
    .replace(/<img\b[^>]*>/gi, "")
    .replace(/<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, "")
    .trim();
  return cleaned;
}
