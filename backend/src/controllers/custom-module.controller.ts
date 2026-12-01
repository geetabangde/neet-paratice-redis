import type { Request, Response } from "express";
import { cached } from "../services/cache.service";
import { countGradedQuestions } from "../services/graded-practice.service";
import { hasPaidPlan } from "../services/student-plan.service";
import {
  MAX_QUESTIONS,
  createCustomModule,
  getCustomModule,
  countCustomModuleQuestions,
  listPickerSubjects,
  type CustomModuleRequest,
} from "../services/custom-module.service";

const FAILED = { success: false, message: "Something went wrong" };

// "12" or 12 -> 12; anything else -> null
function toId(raw: unknown): number | null {
  const id = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : typeof raw === "number" ? raw : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function studentIdOf(res: Response): number {
  return (res.locals.student as { id: number }).id;
}

// GET /api/student/custom-module/options  ->  the subjects and modules the student can choose from
export async function customModuleOptionsHandler(_req: Request, res: Response): Promise<void> {
  try {
    // The list is the same for every student, and the question counts behind it are heavy to work out: it comes from the cache.
    // Which modules are locked depends on the student (a module that is not free needs an All Access plan), so that is added here.
    const [subjects, paid] = await Promise.all([cached("picker-subjects", 120, listPickerSubjects), hasPaidPlan(studentIdOf(res))]);
    res.json({
      success: true,
      message: "Options",
      data: { subjects: subjects.map((subject) => ({ ...subject, modules: subject.modules.map((module) => ({ ...module, locked: !paid && !module.isFree })) })) },
    });
  } catch (error) {
    console.error("Custom module options failed:", error);
    res.status(500).json(FAILED);
  }
}

type Parsed = { ok: true; value: CustomModuleRequest } | { ok: false; message: string };

function parseRequest(body: unknown): Parsed {
  const bad = (message: string): Parsed => ({ ok: false, message });
  if (typeof body !== "object" || body === null) return bad("Send the choices as JSON.");
  const data = body as Record<string, unknown>;

  const count = typeof data.count === "number" && Number.isInteger(data.count) ? data.count : NaN;
  if (!(count >= 1 && count <= MAX_QUESTIONS)) return bad(`Choose between 1 and ${MAX_QUESTIONS} questions.`);

  if (data.difficulty !== "easy" && data.difficulty !== "medium" && data.difficulty !== "hard") return bad("Choose a difficulty level.");

  if (data.source !== "all" && data.source !== "qbank" && data.source !== "bookmarked" && data.source !== "graded") return bad("Choose where the questions come from.");

  const qbankRaw = typeof data.qbank === "object" && data.qbank !== null ? (data.qbank as Record<string, unknown>) : {};
  const qbank = { attempted: qbankRaw.attempted === true, incorrect: qbankRaw.incorrect === true, unattempted: qbankRaw.unattempted === true };
  if (data.source === "qbank" && !qbank.attempted && !qbank.incorrect && !qbank.unattempted) {
    return bad("Choose at least one of Attempted, Incorrect or Unattempted.");
  }

  // Graded Test MCQs: the questions of the student's submitted tests, by the student's own result in the test
  const gradedRaw = typeof data.graded === "object" && data.graded !== null ? (data.graded as Record<string, unknown>) : {};
  const graded = { correct: gradedRaw.correct === true, incorrect: gradedRaw.incorrect === true, unanswered: gradedRaw.unanswered === true };
  if (data.source === "graded") {
    if (!graded.correct && !graded.incorrect && !graded.unanswered) return bad("Choose at least one of Correct, Incorrect or Unanswered.");
    // A test question has no subject or module: nothing to choose there
    return { ok: true, value: { count, difficulty: data.difficulty, source: "graded", qbank, graded, moduleIds: [] } };
  }

  const raw = data.moduleIds;
  const moduleIds = Array.isArray(raw) && raw.length >= 1 && raw.length <= 500 ? raw.map(toId) : null;
  if (!moduleIds || moduleIds.some((id) => id === null)) return bad("Choose at least one subject with a module.");

  return { ok: true, value: { count, difficulty: data.difficulty, source: data.source, qbank, graded, moduleIds: [...new Set(moduleIds as number[])] } };
}

// POST /api/student/custom-modules  ->  picks the questions, saves the module, and tells its id
export async function createCustomModuleHandler(req: Request, res: Response): Promise<void> {
  const parsed = parseRequest(req.body);
  if (!parsed.ok) {
    res.status(400).json({ success: false, message: parsed.message });
    return;
  }
  try {
    const made = await createCustomModule(studentIdOf(res), parsed.value, await hasPaidPlan(studentIdOf(res)));
    if (!made) {
      const message =
        parsed.value.source === "bookmarked"
          ? "You have no bookmarked questions in the chosen modules."
          : parsed.value.source === "graded"
            ? "No question of your tests matches your choices. Submit a test first, or choose other results."
            : "No questions match your choices. Try other subjects, modules or settings.";
      res.status(400).json({ success: false, message });
      return;
    }
    res.status(201).json({ success: true, message: "Custom module ready", data: { module: made } });
  } catch (error) {
    console.error("Create custom module failed:", error);
    res.status(500).json(FAILED);
  }
}

// GET /api/student/custom-modules/:id  ->  the questions (without answers) of one of the student's own modules
export async function getCustomModuleHandler(req: Request, res: Response): Promise<void> {
  const id = toId(req.params.id);
  try {
    const module = id === null ? null : await getCustomModule(studentIdOf(res), id);
    if (!module) {
      res.status(404).json({ success: false, message: "Custom module not found" });
      return;
    }
    res.json({ success: true, message: "Custom module", data: { module: { id: module.id, title: module.title, kind: module.kind }, questions: module.questions } });
  } catch (error) {
    console.error("Get custom module failed:", error);
    res.status(500).json(FAILED);
  }
}

// GET /api/student/custom-modules/counts
// For every module the student may practise: how many questions it has by difficulty, for each kind of source. Nothing is saved.
export async function customModuleCountsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const studentId = studentIdOf(res);
    const [modules, graded] = await Promise.all([countCustomModuleQuestions(studentId, await hasPaidPlan(studentId)), countGradedQuestions(studentId)]);
    // graded: the questions of the tests the student has submitted, by the student's result in the test (they have no module)
    res.json({ success: true, message: "Counts", data: { modules, graded } });
  } catch (error) {
    console.error("Count custom module questions failed:", error);
    res.status(500).json(FAILED);
  }
}
