import { Router } from "express";
import { getStudentAnalyticsHandler } from "../controllers/student-analytics.controller";
import { getStudentProfile, updateStudentProfileHandler, changeStudentPasswordHandler } from "../controllers/student-auth.controller";
import { addBookmarkHandler, bookmarkedQuestionsHandler, listBookmarksHandler, removeBookmarkHandler } from "../controllers/bookmark.controller";
import { createCustomModuleHandler, customModuleCountsHandler, customModuleOptionsHandler, getCustomModuleHandler } from "../controllers/custom-module.controller";
import { getSubjectHandler, listSubjectsHandler } from "../controllers/student-content.controller";
import { answerQuestionHandler, getTopicQuestionsHandler, revealAnswersHandler } from "../controllers/student-practice.controller";
import { answerTestQuestionHandler, revealTestQuestionsHandler } from "../controllers/graded-practice.controller";
import { getAttemptHandler, leaderboardHandler, saveAnswerHandler, startAttemptHandler, submitAttemptHandler } from "../controllers/test-attempt.controller";
import { getMyPlanHandler, getPaymentHandler, listPlanOffersHandler, purchasePlanHandler, unlockTestHandler } from "../controllers/student-plan.controller";
import { listStudentTestsHandler } from "../controllers/student-test.controller";
import { requireStudent } from "../middleware/auth.middleware";
import { paymentStartLimiter, studentChangePasswordLimiter } from "../middleware/rate-limit.middleware";

// Mounted at /api/student. Every route here needs a student token (an admin token is refused).
export const studentRouter = Router();

studentRouter.use(requireStudent);
studentRouter.get("/me", getStudentProfile);
// The student changes their own name or email, and their password (the current one is asked again; the answer carries a fresh token)
studentRouter.patch("/me", updateStudentProfileHandler);
studentRouter.post("/change-password", studentChangePasswordLimiter, changeStudentPasswordHandler);
studentRouter.get("/subjects", listSubjectsHandler);
studentRouter.get("/subjects/:slug", getSubjectHandler);
studentRouter.get("/analytics", getStudentAnalyticsHandler);
// Practice: the questions of a topic, and answering one
studentRouter.get("/topics/:id/questions", getTopicQuestionsHandler);
studentRouter.post("/questions/:id/answer", answerQuestionHandler);
studentRouter.post("/questions/reveal", revealAnswersHandler);
// Graded Test MCQs: questions of the tests the student handed in, practised in a custom module
studentRouter.post("/test-questions/:id/answer", answerTestQuestionHandler);
studentRouter.post("/test-questions/reveal", revealTestQuestionsHandler);
// Custom module: choices, making one, and solving it
studentRouter.get("/custom-module/options", customModuleOptionsHandler);
studentRouter.post("/custom-modules", createCustomModuleHandler);
studentRouter.get("/custom-modules/counts", customModuleCountsHandler);
studentRouter.get("/custom-modules/:id", getCustomModuleHandler);
// Test Series
studentRouter.get("/tests", listStudentTestsHandler);
studentRouter.post("/tests/:id/attempt", startAttemptHandler);
// The best students of a test the student has handed in (only while the student may still use that test)
studentRouter.get("/tests/:id/leaderboard", leaderboardHandler);
studentRouter.post("/tests/:id/unlock", paymentStartLimiter, unlockTestHandler);
studentRouter.get("/attempts/:id", getAttemptHandler);
studentRouter.put("/attempts/:id/answers/:questionId", saveAnswerHandler);
studentRouter.post("/attempts/:id/submit", submitAttemptHandler);
// Plan: the plan the student has, and buying one
studentRouter.get("/plan", getMyPlanHandler);
studentRouter.get("/plans", listPlanOffersHandler);
studentRouter.post("/plan/purchase", paymentStartLimiter, purchasePlanHandler);
// One payment of this student (the result page asks it after PayU sent the browser back)
studentRouter.get("/payments/:txnid", getPaymentHandler);
// Bookmarks
studentRouter.get("/bookmarks", listBookmarksHandler);
studentRouter.get("/bookmarks/modules/:moduleId", bookmarkedQuestionsHandler);
studentRouter.put("/bookmarks/:questionId", addBookmarkHandler);
studentRouter.delete("/bookmarks/:questionId", removeBookmarkHandler);
