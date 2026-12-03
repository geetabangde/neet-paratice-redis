// Fills the database with sample modules, topics, questions and tests so the student site can be tried out.
//   npm run seed:demo             adds the sample data (safe to run again: nothing is added twice)
//   npm run seed:demo -- --remove removes only the sample data again
//
// The structure is subject > module > topic. Every sample question and test starts with "[Demo]", and every
// question says in its text which option is correct, so it is easy to check that marking works.
// Your own data is never changed. It needs the ten starter subjects (npm run seed:subjects).
// Do not run it on the live site.
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type { RowDataPacket } from "mysql2";
import { pool } from "../config/db";
import { saveImage } from "../services/image.service";
import { createModule, isDuplicateModule, type ModuleStatus } from "../services/module.service";
import { createQuestion, type Difficulty, type OptionKey, type QuestionInput } from "../services/question.service";
import { addPaperQuestions, type PaperQuestionInput } from "../services/test-paper.service";
import { createSection, listSections } from "../services/test-section.service";
import { createTest, replaceTest, type TestStatus } from "../services/test.service";
import { createTopic, isDuplicateTopic } from "../services/topic.service";

const DEMO_PREFIX = "[Demo]";

// Two modules per subject, two real topic names in each
const CURRICULUM: Record<string, { module: string; topics: string[] }[]> = {
  Anatomy: [
    { module: "Limbs", topics: ["Upper Limb", "Lower Limb"] },
    { module: "Thorax and Nervous System", topics: ["Thorax", "Neuroanatomy"] },
  ],
  Physiology: [
    { module: "General and Excitable Tissue", topics: ["General Physiology", "Nerve and Muscle"] },
    { module: "Organ Systems", topics: ["Cardiovascular System", "Renal Physiology"] },
  ],
  Biochemistry: [
    { module: "Biomolecules", topics: ["Carbohydrates", "Amino Acids and Proteins"] },
    { module: "Lipids and Enzymes", topics: ["Lipids", "Enzymes"] },
  ],
  Pathology: [
    { module: "Basics", topics: ["General Pathology", "Neoplasia"] },
    { module: "Systemic Pathology", topics: ["Haematology", "Cardiovascular Pathology"] },
  ],
  Pharmacology: [
    { module: "Basics and ANS", topics: ["General Pharmacology", "Autonomic Nervous System"] },
    { module: "Drug Classes", topics: ["Antimicrobials", "CNS Drugs"] },
  ],
  Microbiology: [
    { module: "Fundamentals", topics: ["General Microbiology", "Immunology"] },
    { module: "Organisms", topics: ["Bacteriology", "Virology"] },
  ],
  "Community Medicine": [
    { module: "Methods", topics: ["Epidemiology", "Biostatistics"] },
    { module: "Public Health", topics: ["Preventive Medicine", "Health Programmes"] },
  ],
  Ophthalmology: [
    { module: "Structure and Optics", topics: ["Anatomy of the Eye", "Refractive Errors"] },
    { module: "Eye Diseases", topics: ["Glaucoma", "Retina"] },
  ],
  Anaesthesia: [
    { module: "General and Local", topics: ["General Anaesthesia", "Local Anaesthesia"] },
    { module: "Airway and Drugs", topics: ["Airway Management", "Muscle Relaxants"] },
  ],
  Psychiatry: [
    { module: "Mood and Psychosis", topics: ["Mood Disorders", "Psychotic Disorders"] },
    { module: "Anxiety and Substance Use", topics: ["Anxiety Disorders", "Substance Use"] },
  ],
};

// Things the student site must hide, to try those rules (all in Anatomy)
const HIDDEN = {
  subject: "Anatomy",
  // an inactive topic inside an active module
  inactiveTopic: { module: "Limbs", name: "Demo Inactive Topic" },
  // an inactive module: its topics are hidden too, even though the topic itself is active
  inactiveModule: { name: "Demo Inactive Module", topic: "Hidden Topic" },
};

const QUESTIONS_PER_TOPIC = 5;
const LETTERS: OptionKey[] = ["A", "B", "C", "D"];
const DIFFICULTIES: Difficulty[] = ["easy", "medium", "hard"];

// ---- helpers --------------------------------------------------------------------------------

async function subjectsByName(): Promise<Map<string, number>> {
  const [rows] = await pool.query<(RowDataPacket & { id: number; name: string })[]>("SELECT id, name FROM subjects");
  return new Map(rows.map((row) => [row.name, row.id]));
}

async function findModule(subjectId: number, name: string): Promise<number | null> {
  const [rows] = await pool.query<RowDataPacket[]>("SELECT id FROM modules WHERE subject_id = ? AND name = ?", [subjectId, name]);
  return (rows[0]?.id as number | undefined) ?? null;
}

async function findTopic(moduleId: number, name: string): Promise<number | null> {
  const [rows] = await pool.query<RowDataPacket[]>("SELECT id FROM topics WHERE module_id = ? AND name = ?", [moduleId, name]);
  return (rows[0]?.id as number | undefined) ?? null;
}

// The id of the module; made if it does not exist yet. "created" says whether this call made it.
async function ensureModule(subjectId: number, name: string, status: ModuleStatus, isFree = false): Promise<{ id: number; created: boolean }> {
  const existing = await findModule(subjectId, name);
  if (existing !== null) return { id: existing, created: false };
  try {
    return { id: (await createModule({ subjectId, name, status, isFree })).id, created: true };
  } catch (error) {
    if (!isDuplicateModule(error)) throw error;
    return { id: (await findModule(subjectId, name)) as number, created: false };
  }
}

async function ensureTopic(moduleId: number, name: string, status: "active" | "inactive"): Promise<{ id: number; created: boolean }> {
  const existing = await findTopic(moduleId, name);
  if (existing !== null) return { id: existing, created: false };
  try {
    return { id: (await createTopic({ moduleId, name, status })).id, created: true };
  } catch (error) {
    if (!isDuplicateTopic(error)) throw error;
    return { id: (await findTopic(moduleId, name)) as number, created: false };
  }
}

// The id of a question with this exact text, made first if needed
async function ensureQuestion(input: QuestionInput): Promise<{ id: number; created: boolean }> {
  const [rows] = await pool.query<RowDataPacket[]>("SELECT id FROM questions WHERE question_text = ? LIMIT 1", [input.text]);
  if (rows[0]) return { id: rows[0].id as number, created: false };
  return { id: (await createQuestion(input)).id, created: true };
}

// Cuts a test into parts (Part A, Part B ...) and puts its questions into them in order: the first part gets the first
// questions, and so on. Returns false (and changes nothing) when the test already has parts, or when a student has already
// started it: new parts would change the timing of an attempt that is running.
async function ensureParts(
  testId: number,
  parts: { name: string; minutes: number; questions: number; instructions: string }[],
): Promise<boolean> {
  const [have] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM test_sections WHERE test_id = ?", [testId]);
  if (Number(have[0].n) > 0) return false;
  const [started] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM test_attempts WHERE test_id = ?", [testId]);
  if (Number(started[0].n) > 0) return false;

  for (const part of parts) {
    const made = await createSection(testId, { name: part.name, durationMinutes: part.minutes, instructions: part.instructions });
    if (!made.ok) throw new Error(`Could not add ${part.name}: ${made.message}`);
  }
  const sections = await listSections(testId);
  const [questions] = await pool.query<RowDataPacket[]>("SELECT id FROM test_series_questions WHERE test_id = ? ORDER BY position ASC, id ASC", [testId]);
  let next = 0;
  for (const [index, section] of sections.entries()) {
    const ids = questions.slice(next, next + parts[index].questions).map((row) => row.id as number);
    next += ids.length;
    if (ids.length > 0) await pool.query("UPDATE test_series_questions SET section_id = ? WHERE id IN (?)", [section.id, ids]);
  }
  return true;
}

// "2026-11-14T09:00": today plus some days, at the given hour
function when(daysFromToday: number, hour: number, minute = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromToday);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(hour)}:${pad(minute)}`;
}

// Builds a small valid PNG buffer with a solid color (fallback if sample PNG files are not next to backend)
function solidPng(r: number, g: number, b: number): Buffer {
  const width = 96;
  const height = 64;
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y += 1) {
    const row = y * (1 + width * 3);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const px = row + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 4, "ascii");
    data.copy(out, 8);
    let c = 0xffffffff;
    for (let i = 4; i < 8 + data.length; i += 1) c = crcTable[(c ^ out[i]) & 0xff] ^ (c >>> 8);
    out.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const DEMO_OPTION_ASSETS: Record<OptionKey, { fileName: string; sampleFile: string; color: [number, number, number] }> = {
  A: { fileName: "demo-option-a.png", sampleFile: "anatomy.png", color: [12, 193, 224] },
  B: { fileName: "demo-option-b.png", sampleFile: "physiology.png", color: [16, 185, 129] },
  C: { fileName: "demo-option-c.png", sampleFile: "pathology.png", color: [245, 158, 11] },
  D: { fileName: "demo-option-d.png", sampleFile: "pharmacology.png", color: [99, 102, 241] },
};

export async function ensureDemoOptionTokens(): Promise<Record<OptionKey, string>> {
  const tokens = {} as Record<OptionKey, string>;
  const subjectsDir = path.resolve(__dirname, "../../../frontend/public/subjects");
  for (const key of LETTERS) {
    const asset = DEMO_OPTION_ASSETS[key];
    const [existing] = await pool.query<(RowDataPacket & { token: string })[]>(
      "SELECT token FROM question_images WHERE file_name = ? LIMIT 1",
      [asset.fileName],
    );
    if (existing[0]?.token) {
      tokens[key] = existing[0].token;
      continue;
    }
    const samplePath = path.join(subjectsDir, asset.sampleFile);
    const bytes = fs.existsSync(samplePath) ? fs.readFileSync(samplePath) : solidPng(...asset.color);
    tokens[key] = await saveImage(asset.fileName, "image/png", bytes);
  }
  return tokens;
}

export function optionHtmlWithImage(label: string, token: string, key: OptionKey): string {
  return `<p>${label}</p><p><img src="/api/images/${token}" alt="Option ${key} sample image"></p>`;
}

// ---- add ----------------------------------------------------------------------------------

function demoQuestion(
  where: { subject: string; module: string; topic: string },
  ids: { subjectId: number; topicId: number },
  n: number,
  multiple: boolean,
  optionTokens?: Record<OptionKey, string>,
): QuestionInput {
  const first = LETTERS[(n - 1) % 4];
  const second = LETTERS[(n + 1) % 4];
  const correct = (multiple ? [first, second] : [first]).sort() as OptionKey[];
  const answerWords = multiple ? `options ${correct.join(" and ")}` : `option ${first}`;

  return {
    subjectId: ids.subjectId,
    topicId: ids.topicId,
    text: `${DEMO_PREFIX} ${where.subject} > ${where.module} > ${where.topic}: question ${n}. Choose ${answerWords}.`,
    difficulty: DIFFICULTIES[(n - 1) % 3],
    type: multiple ? "multiple" : "single",
    options: optionTokens
      ? {
          A: optionHtmlWithImage(`Option A (${where.topic})`, optionTokens.A, "A"),
          B: optionHtmlWithImage(`Option B (${where.topic})`, optionTokens.B, "B"),
          C: optionHtmlWithImage(`Option C (${where.topic})`, optionTokens.C, "C"),
          D: optionHtmlWithImage(`Option D (${where.topic})`, optionTokens.D, "D"),
        }
      : { A: `Option A (${where.topic})`, B: `Option B (${where.topic})`, C: `Option C (${where.topic})`, D: `Option D (${where.topic})` },
    correct,
    explanation: `Demo explanation: ${answerWords} ${multiple ? "are" : "is"} correct for this sample question.`,
    reference: "Demo data",
    imageName: "",
    imageToken: null,
    status: "published",
  };
}

async function add(): Promise<void> {
  const subjects = await subjectsByName();
  const missing = Object.keys(CURRICULUM).filter((name) => !subjects.has(name));
  if (missing.length > 0) console.warn(`Skipped (subject not found, run npm run seed:subjects): ${missing.join(", ")}`);

  const optionTokens = await ensureDemoOptionTokens();
  const counts = { modules: 0, topics: 0, questions: 0, tests: 0, partedTests: 0 };
  // For building the tests: the questions and topics made for each subject, in order
  const questionsBySubject = new Map<string, number[]>();
  const topicsBySubject = new Map<string, number[]>();

  for (const [subject, modules] of Object.entries(CURRICULUM)) {
    const subjectId = subjects.get(subject);
    if (subjectId === undefined) continue;
    questionsBySubject.set(subject, []);
    topicsBySubject.set(subject, []);

    for (const [moduleIndex, moduleDef] of modules.entries()) {
      // The first module of every subject is free, so a student without a plan can still practise; the others need an All Access plan
      const module = await ensureModule(subjectId, moduleDef.module, "active", moduleIndex === 0);
      if (module.created) counts.modules += 1;

      for (const [topicIndex, topicName] of moduleDef.topics.entries()) {
        const topic = await ensureTopic(module.id, topicName, "active");
        if (topic.created) counts.topics += 1;
        topicsBySubject.get(subject)?.push(topic.id);

        for (let n = 1; n <= QUESTIONS_PER_TOPIC; n += 1) {
          // The very first topic of each subject gets one "multiple correct" question, to try that type
          const multiple = n === QUESTIONS_PER_TOPIC && moduleIndex === 0 && topicIndex === 0;
          const made = await ensureQuestion(
            demoQuestion(
              { subject, module: moduleDef.module, topic: topicName },
              { subjectId, topicId: topic.id },
              n,
              multiple,
              optionTokens,
            ),
          );
          if (made.created) counts.questions += 1;
          questionsBySubject.get(subject)?.push(made.id);
        }
      }
    }
  }

  // The things the student site must hide
  const hiddenSubjectId = subjects.get(HIDDEN.subject);
  if (hiddenSubjectId !== undefined) {
    const where = (module: string, topic: string) => ({ subject: HIDDEN.subject, module, topic });

    const limbs = await findModule(hiddenSubjectId, HIDDEN.inactiveTopic.module);
    if (limbs !== null) {
      const inactive = await ensureTopic(limbs, HIDDEN.inactiveTopic.name, "inactive");
      if (inactive.created) counts.topics += 1;
      for (let n = 1; n <= 2; n += 1) {
        const q = demoQuestion(where(HIDDEN.inactiveTopic.module, HIDDEN.inactiveTopic.name), { subjectId: hiddenSubjectId, topicId: inactive.id }, n, false, optionTokens);
        if ((await ensureQuestion(q)).created) counts.questions += 1;
      }

      const upperLimb = await findTopic(limbs, "Upper Limb");
      if (upperLimb !== null) {
        for (let n = 1; n <= 2; n += 1) {
          const draft: QuestionInput = {
            ...demoQuestion(where("Limbs", "Upper Limb"), { subjectId: hiddenSubjectId, topicId: upperLimb }, n, false, optionTokens),
            text: `${DEMO_PREFIX} Anatomy > Limbs > Upper Limb: DRAFT question ${n} (students must not see this).`,
            status: "draft",
          };
          if ((await ensureQuestion(draft)).created) counts.questions += 1;
        }
      }
    }

    const hiddenModule = await ensureModule(hiddenSubjectId, HIDDEN.inactiveModule.name, "inactive");
    if (hiddenModule.created) counts.modules += 1;
    const hiddenTopic = await ensureTopic(hiddenModule.id, HIDDEN.inactiveModule.topic, "active");
    if (hiddenTopic.created) counts.topics += 1;
    for (let n = 1; n <= 2; n += 1) {
      const q = demoQuestion(
        where(HIDDEN.inactiveModule.name, HIDDEN.inactiveModule.topic),
        { subjectId: hiddenSubjectId, topicId: hiddenTopic.id },
        n,
        false,
        optionTokens,
      );
      if ((await ensureQuestion(q)).created) counts.questions += 1;
    }
  }

  // Tests. Each test gets questions of its own, written inside it: Test Series questions are separate from the QBank
  // questions and have no subject or topic. A test is skipped when one with the same title exists.
  // A test can be cut into parts, each with its own timer. A student in Part A cannot open Part B until the time of Part A is over.
  type DemoPart = { name: string; minutes: number; questions: number; instructions: string };
  const makeParts = (count: number, minutes: number, perPart: number): DemoPart[] =>
    Array.from({ length: count }, (_, i) => ({
      name: `Part ${String.fromCharCode(65 + i)}`,
      minutes,
      questions: perPart,
      instructions: `Answer the ${perPart} questions of this part. When its ${minutes === 1 ? "minute is" : `${minutes} minutes are`} over the next part opens, and you cannot come back to this one.`,
    }));
  type DemoTest = { title: string; status: TestStatus; questions: number; minutes: number; start: string; end: string; ratio: "1/3" | "1/4"; parts?: DemoPart[] };
  const tests: DemoTest[] = [
    { title: `${DEMO_PREFIX} Grand Test 1 - NEET Pattern`, status: "completed", questions: 50, minutes: 180, start: when(-30, 9), end: when(-30, 12), ratio: "1/3", parts: makeParts(5, 36, 10) },
    { title: `${DEMO_PREFIX} Grand Test 2 - INICET Pattern`, status: "published", questions: 50, minutes: 180, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/3", parts: makeParts(5, 36, 10) },
    { title: `${DEMO_PREFIX} Grand Test 3 - NEET Pattern`, status: "published", questions: 50, minutes: 180, start: when(7, 9), end: when(7, 12), ratio: "1/3", parts: makeParts(5, 36, 10) },
    { title: `${DEMO_PREFIX} Anatomy Subject Test`, status: "published", questions: 20, minutes: 30, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/4" },
    { title: `${DEMO_PREFIX} Biochemistry Subject Test`, status: "published", questions: 20, minutes: 30, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/4" },
    { title: `${DEMO_PREFIX} Mini Test - Mixed (draft)`, status: "draft", questions: 12, minutes: 20, start: when(3, 9), end: when(3, 10), ratio: "1/4" },
    { title: `${DEMO_PREFIX} Mini Test 1 - Physiology and Pathology`, status: "published", questions: 10, minutes: 20, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/3", parts: makeParts(2, 10, 5) },
    { title: `${DEMO_PREFIX} Mini Test 2 - Pharmacology and Microbiology`, status: "published", questions: 10, minutes: 20, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/4" },
    { title: `${DEMO_PREFIX} Mini Test 3 - Anatomy, Biochemistry and Community Medicine`, status: "published", questions: 15, minutes: 24, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/3", parts: makeParts(3, 8, 5) },
    { title: `${DEMO_PREFIX} Mini Test 4 - Upcoming`, status: "published", questions: 12, minutes: 15, start: when(5, 9), end: when(5, 12), ratio: "1/4" },
    { title: `${DEMO_PREFIX} Physiology Subject Test`, status: "published", questions: 20, minutes: 30, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/3" },
    { title: `${DEMO_PREFIX} Pathology Subject Test`, status: "published", questions: 20, minutes: 30, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/4" },
    { title: `${DEMO_PREFIX} Pharmacology Subject Test`, status: "published", questions: 20, minutes: 30, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/3" },
    { title: `${DEMO_PREFIX} Microbiology Subject Test`, status: "published", questions: 20, minutes: 30, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/4" },
    { title: `${DEMO_PREFIX} Community Medicine Subject Test`, status: "completed", questions: 20, minutes: 30, start: when(-20, 9), end: when(-10, 23, 59), ratio: "1/3" },
    // Two tests that are open now and have parts: five parts like the real exam screen, and a short one (1 minute a part) to see a part end and the next one open
    { title: `${DEMO_PREFIX} Grand Test 4 - 5 Parts (NEET Pattern)`, status: "published", questions: 50, minutes: 180, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/3", parts: makeParts(5, 36, 10) },
    { title: `${DEMO_PREFIX} Quick Part Test - 1 minute per part`, status: "published", questions: 12, minutes: 3, start: when(-1, 9), end: when(30, 23, 59), ratio: "1/4", parts: makeParts(3, 1, 4) },
  ];

  const letters: OptionKey[] = ["A", "B", "C", "D"];
  // Every seventh question has two right options, so the "select all that apply" screen can be tried too
  const demoPaperQuestion = (test: string, n: number, withOptionImages = false): PaperQuestionInput => {
    const multiple = n % 7 === 0;
    const right: OptionKey[] = multiple ? ["A", "C"] : [letters[(n - 1) % 4]];
    return {
      text: `${DEMO_PREFIX} ${test}: question ${n}. Choose ${right.length > 1 ? "options A and C" : "option " + right[0]}.`,
      type: multiple ? "multiple" : "single",
      options: withOptionImages
        ? {
            A: optionHtmlWithImage(`Option A (question ${n})`, optionTokens.A, "A"),
            B: optionHtmlWithImage(`Option B (question ${n})`, optionTokens.B, "B"),
            C: optionHtmlWithImage(`Option C (question ${n})`, optionTokens.C, "C"),
            D: optionHtmlWithImage(`Option D (question ${n})`, optionTokens.D, "D"),
          }
        : { A: `Option A (question ${n})`, B: `Option B (question ${n})`, C: `Option C (question ${n})`, D: `Option D (question ${n})` },
      correct: right,
      explanation: `Demo explanation: ${right.length > 1 ? "options A and C are" : "option " + right[0] + " is"} correct for this sample question.`,
      reference: "Demo data",
      imageName: "",
      imageToken: null,
      sectionId: null,
    };
  };

  for (const test of tests) {
    const [existing] = await pool.query<RowDataPacket[]>("SELECT id FROM tests WHERE title = ? LIMIT 1", [test.title]);
    if (existing.length > 0) {
      // The test is already there (an older run): it only gets its parts, and only if it has none and nobody has started it
      if (test.parts && (await ensureParts(existing[0].id as number, test.parts))) counts.partedTests += 1;
      continue;
    }
    // A test is made as a draft first and gets its questions, then it is published (a published test needs questions)
    const made = await createTest({
      title: test.title,
      description: "Sample test for trying out the student site.",
      kind: test.title.includes("Subject Test") ? "subject" : test.title.includes("Mini") ? "mini" : "grand",
      pattern: "NEET",
      durationMinutes: test.minutes,
      marksPerQuestion: 4,
      negativeRatio: test.ratio,
      startAt: test.start,
      endAt: test.end,
      status: "draft",
    });
    await addPaperQuestions(
      made.id,
      Array.from({ length: test.questions }, (_, i) => demoPaperQuestion(test.title.replace(DEMO_PREFIX + " ", ""), i + 1, true)),
    );
    if (test.parts && (await ensureParts(made.id, test.parts))) counts.partedTests += 1;
    if (test.status !== "draft") await replaceTest(made.id, { ...made, status: test.status });
    counts.tests += 1;
  }

  console.log(`Demo data added: ${counts.modules} modules, ${counts.topics} topics, ${counts.questions} questions, ${counts.tests} tests, ${counts.partedTests} test(s) cut into parts.`);
  if (counts.modules + counts.topics + counts.questions + counts.tests + counts.partedTests === 0) console.log("(Everything was already there, so nothing was added.)");
}

// ---- remove -------------------------------------------------------------------------------

async function remove(): Promise<void> {
  // Tests first, then questions (a question leaves the tests that use it by itself), then empty demo topics, then empty demo modules
  const [tests] = await pool.query("DELETE FROM tests WHERE title LIKE ?", [`${DEMO_PREFIX}%`]);
  const [questions] = await pool.query("DELETE FROM questions WHERE question_text LIKE ?", [`${DEMO_PREFIX}%`]);
  await pool.query("DELETE FROM question_images WHERE file_name LIKE 'demo-option-%.png'");

  const subjects = await subjectsByName();
  const demoModules: { subject: string; name: string; topics: string[] }[] = [
    ...Object.entries(CURRICULUM).flatMap(([subject, modules]) => modules.map((m) => ({ subject, name: m.module, topics: m.topics }))),
    { subject: HIDDEN.subject, name: HIDDEN.inactiveModule.name, topics: [HIDDEN.inactiveModule.topic] },
  ];
  // The inactive topic sits inside the first Anatomy module
  const limbs = demoModules.find((m) => m.subject === HIDDEN.subject && m.name === HIDDEN.inactiveTopic.module);
  limbs?.topics.push(HIDDEN.inactiveTopic.name);

  let topicsRemoved = 0;
  let modulesRemoved = 0;
  const count = (result: unknown) => (typeof result === "object" && result !== null && "affectedRows" in result ? Number(result.affectedRows) : 0);

  for (const demoModule of demoModules) {
    const subjectId = subjects.get(demoModule.subject);
    if (subjectId === undefined) continue;
    for (const topicName of demoModule.topics) {
      // A topic that still holds someone's own questions stays
      const [result] = await pool.query(
        `DELETE t FROM topics t JOIN modules m ON m.id = t.module_id
         WHERE m.subject_id = ? AND m.name = ? AND t.name = ? AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.topic_id = t.id)`,
        [subjectId, demoModule.name, topicName],
      );
      topicsRemoved += count(result);
    }
    // A module that still holds a topic (someone's own) stays
    const [result] = await pool.query(
      "DELETE FROM modules WHERE subject_id = ? AND name = ? AND NOT EXISTS (SELECT 1 FROM topics t WHERE t.module_id = modules.id)",
      [subjectId, demoModule.name],
    );
    modulesRemoved += count(result);
  }

  console.log(`Demo data removed: ${count(tests)} tests, ${count(questions)} questions, ${topicsRemoved} topics, ${modulesRemoved} modules.`);
}

const removing = process.argv.includes("--remove");

if (require.main === module) {
  (removing ? remove() : add())
    .catch((error: unknown) => {
      console.error("Seed failed:", error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
