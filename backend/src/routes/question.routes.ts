import { Router } from "express";
import { importQuestionsHandler } from "../controllers/question-import.controller";
import {
  createQuestionHandler,
  deleteQuestionHandler,
  getQuestionHandler,
  listQuestionsHandler,
  questionCountsHandler,
  updateQuestionHandler,
} from "../controllers/question.controller";

// Mounted at /api/admin/questions, behind requireAdmin (see admin.routes.ts)
export const questionRouter = Router();

// One page of questions with search and filters (see listQuestionPage in question.service.ts)
questionRouter.get("/", listQuestionsHandler);
// Totals for the dashboard and the subject pages. It must come before "/:id".
questionRouter.get("/counts", questionCountsHandler);
// Bulk import from a spreadsheet (see question-import.service.ts)
questionRouter.post("/import", importQuestionsHandler);
questionRouter.post("/", createQuestionHandler);
questionRouter.get("/:id", getQuestionHandler);
questionRouter.patch("/:id", updateQuestionHandler);
questionRouter.delete("/:id", deleteQuestionHandler);
