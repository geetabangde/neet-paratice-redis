import { Router } from "express";
import { adminLogoutAll, changePasswordHandler, getAdminProfile, updateAdminProfileHandler } from "../controllers/auth.controller";
import { getAnalyticsHandler } from "../controllers/analytics.controller";
import { uploadImageHandler } from "../controllers/image.controller";
import { listResultsHandler } from "../controllers/result.controller";
import { moduleRouter } from "./module.routes";
import { studentAdminRouter } from "./student-admin.routes";
import { subjectRouter } from "./subject.routes";
import { planRouter } from "./plan.routes";
import { questionRouter } from "./question.routes";
import { testRouter } from "./test.routes";
import { topicRouter } from "./topic.routes";
import { requireAdmin } from "../middleware/auth.middleware";
import { adminChangePasswordLimiter } from "../middleware/rate-limit.middleware";

export const adminRouter = Router();

// Every route in this file needs a valid admin token
adminRouter.use(requireAdmin);
adminRouter.get("/profile", getAdminProfile);
// The signed-in admin saves their own name, email, phone and about text. A new email needs the current password; the limiter counts only wrong passwords.
adminRouter.patch("/profile", adminChangePasswordLimiter, updateAdminProfileHandler);
// The signed-in admin changes their own password (answers with a fresh token; the old tokens stop working)
adminRouter.post("/change-password", adminChangePasswordLimiter, changePasswordHandler);
// Ends every sign-in of this admin, this one included
adminRouter.post("/logout-all", adminLogoutAll);
adminRouter.use("/subjects", subjectRouter);
adminRouter.use("/modules", moduleRouter);
adminRouter.use("/topics", topicRouter);
adminRouter.use("/questions", questionRouter);
adminRouter.use("/tests", testRouter);
adminRouter.use("/plans", planRouter);
adminRouter.use("/students", studentAdminRouter);
adminRouter.get("/results", listResultsHandler);
adminRouter.post("/images", uploadImageHandler);
adminRouter.get("/analytics", getAnalyticsHandler);
