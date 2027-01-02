import { unzipSync } from "fflate";
import type { ImportRow } from "@/lib/import-questions";

// Reading a set of questions written in a Word (.docx) file, in the browser. Nothing is sent to the server here.
//
// The layout of a question in the file (the one the question sets are written in):
//   Question 1  [source | type | difficulty]        (or  Q1  [ ... ]; a tag list is optional)
//   (a picture, then a line with its caption)       optional
//   a. Question: the text
//   b. Options:  A. ...  B. ...  C. ...  D. ...     (one per line)
//   c. Answers:  B. the text of the right option    (or just the letter; A, C when two are right)
//   d. Explanation: the text (lines may start with a bullet)
// "Section 2: ..." lines and any text before the first question or after the last explanation are ignored.
// Bold, italic, underline, superscript and subscript are kept; *word* between asterisks becomes italic.

export const MAX_WORD_BYTES = 25 * 1024 * 1024;
export const MAX_WORD_QUESTIONS = 2000;
// One picture or part of the file may not unpack to more than this (a guard against zip bombs)
const MAX_PART_BYTES = 20 * 1024 * 1024;
const MAX_PARTS = 700;

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export type WordDifficulty = "easy" | "medium" | "hard";
type Letter = "A" | "B" | "C" | "D";
const LETTERS: Letter[] = ["A", "B", "C", "D"];

export interface WordQuestion {
  number: number;
  tags: string;
  // Rich text (or plain text when the Word text has no formatting and one line), the way the question form keeps it
  question: string;
  options: Record<Letter, string>;
  correct: Letter[];
  explanation: string;
  // The line under the picture. It often names the answer, so it goes to the top of the explanation.
  caption: string;
  difficulty: WordDifficulty;
  reference: string;
  // The place of the picture inside the file (a key of WordRead.pictures), or null
  picture: string | null;
}

export interface WordPicture {
  path: string;
  extension: string;
  bytes: Uint8Array;
}

export interface WordProblem {
  // The number written in the file ("Question 7" is 7)
  number: number;
  message: string;
}

export type WordRead =
  | { ok: true; fileName: string; questions: WordQuestion[]; problems: WordProblem[]; notes: string[]; pictures: Map<string, WordPicture> }
  | { ok: false; message: string };

// ---- Characters with their formatting ---------------------------------------------------------

interface Ch {
  c: string;
  b: boolean;
  i: boolean;
  u: boolean;
  sup: boolean;
  sub: boolean;
}

interface Para {
  chars: Ch[];
  plain: string;
  pictures: string[];
  // Inside a table (the cheat sheet after the last question is one): never a continuation of a question
  inTable: boolean;
}

const plainOf = (chars: Ch[]) => chars.map((x) => x.c).join("");

function elementChildren(node: Element): Element[] {
  return Array.from(node.childNodes).filter((n): n is Element => n.nodeType === 1);
}

function firstChild(node: Element | null, localName: string): Element | null {
  if (!node) return null;
  return elementChildren(node).find((el) => el.localName === localName) ?? null;
}

function switchedOn(properties: Element | null, localName: string): boolean {
  const el = firstChild(properties, localName);
  if (!el) return false;
  const value = el.getAttributeNS(W_NS, "val");
  return value !== "0" && value !== "false" && value !== "off" && value !== "none";
}

// The paragraph a node belongs to (a text box inside a paragraph has paragraphs of its own)
function paragraphOf(node: Node | null): Node | null {
  let current: Node | null = node;
  while (current) {
    if (current.nodeType === 1 && (current as Element).localName === "p" && (current as Element).namespaceURI === W_NS) return current;
    current = current.parentNode;
  }
  return null;
}

function insideTable(node: Node | null): boolean {
  for (let current = node; current; current = current.parentNode) {
    if (current.nodeType === 1 && (current as Element).localName === "tbl" && (current as Element).namespaceURI === W_NS) return true;
  }
  return false;
}

// "media/image1.png" in the relationships file is "word/media/image1.png" in the zip
function zipPathOf(target: string): string {
  const parts = (target.startsWith("/") ? target.slice(1) : `word/${target}`).split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (part === "..") out.pop();
    else if (part !== "." && part !== "") out.push(part);
  }
  return out.join("/");
}

function readParagraphs(document: Document, relationships: Map<string, string>): Para[] {
  const paragraphs: Para[] = [];
  for (const p of Array.from(document.getElementsByTagNameNS(W_NS, "p"))) {
    const chars: Ch[] = [];
    const pictures: string[] = [];
    const push = (text: string, style: Omit<Ch, "c">) => {
      for (let k = 0; k < text.length; k += 1) chars.push({ c: text[k], ...style });
    };

    for (const run of Array.from(p.getElementsByTagNameNS(W_NS, "r"))) {
      if (paragraphOf(run) !== p) continue;
      const properties = firstChild(run, "rPr");
      const vertical = firstChild(properties, "vertAlign")?.getAttributeNS(W_NS, "val");
      const style = { b: switchedOn(properties, "b"), i: switchedOn(properties, "i"), u: switchedOn(properties, "u"), sup: vertical === "superscript", sub: vertical === "subscript" };
      const plainStyle = { b: false, i: false, u: false, sup: false, sub: false };

      for (const child of elementChildren(run)) {
        const name = child.localName;
        if (name === "t") push(child.textContent ?? "", style);
        else if (name === "tab") push(" ", plainStyle);
        else if (name === "noBreakHyphen") push("-", style);
        else if (name === "cr") push("\n", plainStyle);
        else if (name === "br") {
          // A page or column break is not a line break
          const type = child.getAttributeNS(W_NS, "type");
          if (!type || type === "textWrapping") push("\n", plainStyle);
        }
      }

      // Pictures: a drawing (blip) or an old-style picture (imagedata). Word may store the same one twice (choice and fallback).
      const found: string[] = [];
      for (const blip of Array.from(run.getElementsByTagNameNS("*", "blip"))) found.push(blip.getAttributeNS(REL_NS, "embed") ?? "");
      for (const image of Array.from(run.getElementsByTagNameNS("*", "imagedata"))) found.push(image.getAttributeNS(REL_NS, "id") ?? "");
      for (const id of found) {
        const target = relationships.get(id);
        if (target && !pictures.includes(target)) pictures.push(target);
      }
    }
    paragraphs.push({ chars, plain: plainOf(chars), pictures, inTable: insideTable(p) });
  }
  return paragraphs;
}

// ---- Characters to rich text --------------------------------------------------------------------

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function splitLines(chars: Ch[]): Ch[][] {
  const lines: Ch[][] = [[]];
  for (const ch of chars) {
    if (ch.c === "\n") lines.push([]);
    else lines[lines.length - 1].push(ch);
  }
  return lines;
}

function trimSpaces(line: Ch[]): Ch[] {
  let start = 0;
  let end = line.length;
  while (start < end && /[ \t]/.test(line[start].c)) start += 1;
  while (end > start && /[ \t]/.test(line[end - 1].c)) end -= 1;
  return line.slice(start, end);
}

// One line of characters as HTML: runs of the same formatting become <strong>, <em>, <u>, <sup> or <sub>
function lineHtml(line: Ch[]): string {
  const runs: { text: string; style: Omit<Ch, "c"> }[] = [];
  for (const ch of line) {
    const last = runs[runs.length - 1];
    if (last && last.style.b === ch.b && last.style.i === ch.i && last.style.u === ch.u && last.style.sup === ch.sup && last.style.sub === ch.sub) last.text += ch.c;
    else runs.push({ text: ch.c, style: { b: ch.b, i: ch.i, u: ch.u, sup: ch.sup, sub: ch.sub } });
  }
  return runs
    .map(({ text, style }) => {
      let html = escapeHtml(text).replace(/\*([^*]+)\*/g, "<em>$1</em>");
      if (text.trim() === "") return html;
      if (style.sub) html = `<sub>${html}</sub>`;
      if (style.sup) html = `<sup>${html}</sup>`;
      if (style.u) html = `<u>${html}</u>`;
      if (style.i) html = `<em>${html}</em>`;
      if (style.b) html = `<strong>${html}</strong>`;
      return html;
    })
    .join("");
}

// Text without any formatting and on one line stays plain text. Otherwise every line becomes a paragraph
// (inline = true: one line of HTML without the paragraph, for an option).
function charsToRichText(chars: Ch[], inline = false): string {
  const text = plainOf(chars).trim();
  if (text === "") return "";
  const styled = chars.some((x) => x.b || x.i || x.u || x.sup || x.sub);
  if (!text.includes("\n") && !styled && !/\*[^*\n]+\*/.test(text)) return text;
  const lines = splitLines(chars).map(trimSpaces).filter((line) => line.length > 0);
  if (inline) return lines.map(lineHtml).join(" ");
  return lines.map((line) => `<p>${lineHtml(line)}</p>`).join("");
}

// ---- Finding the questions ------------------------------------------------------------------------

const HEADER = /^(?:Question|Q)\s*\.?\s*(\d+)\s*(?:\[([^\]]*)\])?/i;
const LABELS = {
  question: /^\s*(?:\(?a[.)]\s*)?Question\s*:\s*/i,
  options: /^\s*(?:\(?b[.)]\s*)?Options?\s*:\s*/i,
  answer: /^\s*(?:\(?c[.)]\s*)?(?:Correct\s+)?Answers?\s*:\s*/i,
  explanation: /^\s*(?:\(?d[.)]\s*)?Explanation\s*:\s*/i,
} as const;
type Field = keyof typeof LABELS;

interface Draft {
  number: number;
  tags: string;
  picture: string | null;
  morePictures: number;
  caption: string;
  fields: Partial<Record<Field, Ch[]>>;
  open: Field | null;
}

function withoutLeading(chars: Ch[], length: number): Ch[] {
  let rest = chars.slice(length);
  while (rest.length > 0 && /\s/.test(rest[0].c)) rest = rest.slice(1);
  return rest;
}

// The difficulty is the last part of the tags ("... | Medium"). A word like "High-Yield" earlier in the tags does not count.
function difficultyOf(tags: string): WordDifficulty {
  const t = (tags.split("|").pop() ?? "").toLowerCase();
  if (t.includes("high") || t.includes("hard")) return "hard";
  if (t.includes("easy")) return "easy";
  return "medium";
}

const sameText = (a: string, b: string) => a.toLowerCase().replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim() === b.toLowerCase().replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim();

function finish(draft: Draft): { question: WordQuestion } | { problem: string } {
  const question = charsToRichText(draft.fields.question ?? []);
  if (question === "") return { problem: 'The question text is missing. The line "a. Question:" was not found or is empty.' };

  if (!draft.fields.options) return { problem: 'The options are missing. The line "b. Options:" was not found.' };
  // Options: one per line, starting with A. B. C. D. A line without a letter continues the option before it.
  const found: { letter: string; chars: Ch[] }[] = [];
  for (const line of splitLines(draft.fields.options).map(trimSpaces)) {
    if (line.length === 0) continue;
    const m = /^([A-H])\s*[.)]\s*/.exec(plainOf(line));
    if (m) found.push({ letter: m[1], chars: line.slice(m[0].length) });
    else if (found.length > 0) found[found.length - 1].chars = [...found[found.length - 1].chars, { c: " ", b: false, i: false, u: false, sup: false, sub: false }, ...line];
  }
  const letters = found.map((f) => f.letter);
  if (letters.length !== 4 || LETTERS.some((l) => !letters.includes(l))) {
    return { problem: `Found ${letters.length === 0 ? "no options" : `the options ${letters.join(", ")}`}. Exactly four options A, B, C and D are needed, each on its own line.` };
  }
  const options = {} as Record<Letter, string>;
  for (const f of found) options[f.letter as Letter] = charsToRichText(f.chars, true);
  for (const l of LETTERS) if (options[l] === "") return { problem: `Option ${l} is empty.` };

  // Answer: "B. text", "B", or several letters like "A, C"
  const answerText = plainOf(draft.fields.answer ?? []).trim();
  if (answerText === "") return { problem: 'The right answer is missing. The line "c. Answers:" was not found or is empty.' };
  let correct: Letter[];
  let rest = "";
  const several = /^([A-D](?:\s*(?:,|&|\+|\/|and)\s*[A-D])+)\s*(?:[.):]|$)/.exec(answerText);
  const single = /^([A-D])\s*(?:[.):]\s*|$)/.exec(answerText);
  if (several) {
    correct = [...new Set(several[1].match(/[A-D]/g) ?? [])] as Letter[];
    rest = answerText.slice(several[0].length);
  } else if (single) {
    correct = [single[1] as Letter];
    rest = answerText.slice(single[0].length);
  } else {
    return { problem: `The right answer "${answerText.slice(0, 60)}" does not start with a letter A to D.` };
  }
  // The letter and the text after it must agree: the text of the answer may not be the text of another option
  if (correct.length === 1 && rest.trim() !== "") {
    const other = LETTERS.find((l) => l !== correct[0] && sameText(options[l].replace(/<[^>]*>/g, ""), rest));
    if (other && !sameText(options[correct[0]].replace(/<[^>]*>/g, ""), rest)) return { problem: `The answer says ${correct[0]}, but the text after it is the text of option ${other}. Check which one is right.` };
  }

  const reference = draft.tags.replace(/\s*\|\s*(?:Medium\s*[–-]\s*High|Medium(?:\s+Difficulty)?|High|Easy|Hard)\s*$/i, "").trim();
  return {
    question: {
      number: draft.number,
      tags: draft.tags,
      question,
      options,
      correct: correct.sort(),
      explanation: charsToRichText(draft.fields.explanation ?? []),
      caption: draft.caption,
      difficulty: difficultyOf(draft.tags),
      reference: reference.slice(0, 255),
      picture: draft.picture,
    },
  };
}

function findQuestions(paragraphs: Para[]): { questions: WordQuestion[]; problems: WordProblem[]; notes: string[] } {
  const drafts: Draft[] = [];
  let current: Draft | null = null;

  for (const original of paragraphs) {
    let par = original;
    if (/^Section\s+\w+\s*[:\-–]/i.test(par.plain.trim())) continue;

    const header = HEADER.exec(par.plain);
    if (header && (header[2] !== undefined || /^[\s:.\-–)]*$/.test(par.plain.slice(header[0].length).split("\n")[0]))) {
      current = { number: Number(header[1]), tags: (header[2] ?? "").trim(), picture: null, morePictures: 0, caption: "", fields: {}, open: null };
      drafts.push(current);
      if (par.pictures.length > 0) {
        current.picture = par.pictures[0];
        current.morePictures += par.pictures.length - 1;
      }
      const chars = withoutLeading(par.chars, header[0].length);
      if (chars.length === 0) continue;
      par = { chars, plain: plainOf(chars), pictures: [], inTable: par.inTable };
    }
    if (!current) continue;

    if (par.pictures.length > 0) {
      if (current.picture === null) current.picture = par.pictures[0];
      else if (current.picture !== par.pictures[0]) current.morePictures += 1;
      if (par.plain.trim() === "") continue;
    }

    const field = (Object.keys(LABELS) as Field[]).find((name) => LABELS[name].test(par.plain));
    if (field) {
      current.fields[field] = withoutLeading(par.chars, LABELS[field].exec(par.plain)![0].length);
      current.open = field;
    } else if (par.plain.trim() === "") {
      continue;
    } else if (par.inTable) {
      continue;
    } else if (current.fields.question === undefined && current.picture !== null && current.caption === "") {
      // The line under the picture, before the question
      current.caption = par.plain.trim();
    } else if (current.open === "options" && /^\s*[A-H]\s*[.)]\s/.test(par.plain)) {
      // Each option in a paragraph of its own
      current.fields.options = [...(current.fields.options ?? []), { c: "\n", b: false, i: false, u: false, sup: false, sub: false }, ...par.chars];
    } else if (current.open === "explanation" && /^\s*[•\-–*]\s/.test(par.plain)) {
      // Each bullet in a paragraph of its own
      current.fields.explanation = [...(current.fields.explanation ?? []), { c: "\n", b: false, i: false, u: false, sup: false, sub: false }, ...par.chars];
    }
    // Anything else (a heading, the cheat sheet after the last question) is not part of a question
  }

  const questions: WordQuestion[] = [];
  const problems: WordProblem[] = [];
  const notes: string[] = [];
  for (const draft of drafts) {
    const result = finish(draft);
    if ("problem" in result) {
      problems.push({ number: draft.number, message: result.problem });
      continue;
    }
    questions.push(result.question);
    if (draft.morePictures > 0) notes.push(`Question ${draft.number} has ${draft.morePictures + 1} pictures in the file. Only the first one is used.`);
    if (draft.picture === null && /image/i.test(draft.tags)) notes.push(`Question ${draft.number} is marked as image-based, but no picture was found for it in the file.`);
  }
  return { questions, problems, notes };
}

// ---- Opening the file -------------------------------------------------------------------------------

export async function readWordFile(file: File): Promise<WordRead> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".doc")) return { ok: false, message: "This is an old .doc file. Open it in Word, choose Save As and pick Word Document (.docx), then choose that file." };
  if (!lower.endsWith(".docx")) return { ok: false, message: "Choose a Word file that ends with .docx." };
  if (file.size > MAX_WORD_BYTES) return { ok: false, message: "The Word file is bigger than 25 MB." };

  let parts: Record<string, Uint8Array>;
  try {
    let count = 0;
    parts = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (entry) => {
        const wanted = entry.name === "word/document.xml" || entry.name === "word/_rels/document.xml.rels" || /^word\/media\/[^/]+$/.test(entry.name);
        if (!wanted) return false;
        count += 1;
        return count <= MAX_PARTS && entry.originalSize <= MAX_PART_BYTES;
      },
    });
  } catch {
    return { ok: false, message: "The file could not be opened. Check that it is a normal Word (.docx) file and not damaged." };
  }
  const documentXml = parts["word/document.xml"];
  if (!documentXml) return { ok: false, message: "This does not look like a Word document: it has no text part." };

  const parser = new DOMParser();
  const text = new TextDecoder("utf-8").decode(documentXml);
  const document = parser.parseFromString(text, "application/xml");
  if (document.getElementsByTagName("parsererror").length > 0) return { ok: false, message: "The text of the Word file could not be read." };

  const relationships = new Map<string, string>();
  const relsXml = parts["word/_rels/document.xml.rels"];
  if (relsXml) {
    const rels = parser.parseFromString(new TextDecoder("utf-8").decode(relsXml), "application/xml");
    for (const rel of Array.from(rels.getElementsByTagName("Relationship"))) {
      const id = rel.getAttribute("Id");
      const target = rel.getAttribute("Target");
      if (id && target && rel.getAttribute("TargetMode") !== "External") relationships.set(id, zipPathOf(target));
    }
  }

  // The questions are in the text of the page. A table (the cheat sheet after the last question) is looked at only when the
  // page itself has no question, for a file whose questions all sit in table cells.
  const paragraphs = readParagraphs(document, relationships);
  let { questions, problems, notes } = findQuestions(paragraphs.filter((p) => !p.inTable));
  if (questions.length + problems.length === 0) ({ questions, problems, notes } = findQuestions(paragraphs));
  if (questions.length + problems.length === 0) {
    return {
      ok: false,
      message: 'No questions were found. Every question must start with a line like "Question 1 [tags]" and have the lines "a. Question:", "b. Options:", "c. Answers:" and "d. Explanation:".',
    };
  }
  if (questions.length + problems.length > MAX_WORD_QUESTIONS) return { ok: false, message: `The file has ${questions.length + problems.length} questions. The limit is ${MAX_WORD_QUESTIONS} per file: split it into smaller files.` };

  // Only the pictures some question uses
  const pictures = new Map<string, WordPicture>();
  for (const question of questions) {
    if (!question.picture || pictures.has(question.picture)) continue;
    const bytes = parts[question.picture];
    const extension = (question.picture.split(".").pop() ?? "").toLowerCase();
    if (!bytes) {
      notes.push(`The picture of question ${question.number} is not inside the file (it may be linked from another place). The question has no picture.`);
      question.picture = null;
      continue;
    }
    pictures.set(question.picture, { path: question.picture, extension, bytes });
  }
  // A question whose picture was dropped above must not keep pointing at it
  for (const question of questions) if (question.picture && !pictures.has(question.picture)) question.picture = null;

  return { ok: true, fileName: file.name, questions, problems, notes, pictures };
}

// ---- What the admin sees and sends -----------------------------------------------------------------------

// "INICET_Renal_Pathology_20Q_With_Images.docx" -> "Renal Pathology"
export function suggestTopicName(fileName: string): string {
  const skip = /^(?:inicet|inicet|neet|pg|ini|cet|final|real|images?|with|master|edition|mcqs?|questions?|qs|set|copy|v\d+|\d+q|\d+|and|for)$/i;
  const words = fileName
    .replace(/\.docx$/i, "")
    .split(/[\s_\-.()]+/)
    .filter((word) => word !== "" && !skip.test(word));
  return words.join(" ").slice(0, 120);
}

export interface WordPlacement {
  subject: string;
  module: string;
  topic: string;
  status: "published" | "draft";
  // Put the caption of the picture at the top of the explanation (it often gives away the answer)
  captionInExplanation: boolean;
}

// The rows the question import takes. pictureTokens: the tokens of the uploaded pictures, by their place in the file.
export function wordRows(questions: WordQuestion[], place: WordPlacement, pictureTokens: Map<string, string> = new Map()): ImportRow[] {
  return questions.map((q) => {
    let explanation = q.explanation;
    if (place.captionInExplanation && q.caption !== "") {
      const caption = `<p><em>Picture: ${escapeHtml(q.caption)}</em></p>`;
      explanation = caption + (explanation === "" ? "" : explanation.startsWith("<p>") ? explanation : `<p>${escapeHtml(explanation)}</p>`);
    }
    return {
      subject: place.subject,
      module: place.module,
      topic: place.topic,
      question: q.question,
      option_a: q.options.A,
      option_b: q.options.B,
      option_c: q.options.C,
      option_d: q.options.D,
      correct: q.correct.join(","),
      explanation,
      difficulty: q.difficulty,
      reference: q.reference,
      status: place.status,
      image: q.picture ? (pictureTokens.get(q.picture) ?? "") : "",
    };
  });
}
