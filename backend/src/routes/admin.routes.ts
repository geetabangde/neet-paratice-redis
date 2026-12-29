import { Router } from "express";
import { adminLogoutAll, changePasswordHandler, createAdminHandler, getAdminProfile, listAdminsHandler, updateAdminProfileHandler } from "../controllers/auth.controller";
import { listActivityHandler } from "../controllers/activity.controller";
import { getAnalyticsHandler, getDashboardHandler } from "../controllers/analytics.controller";
import { deleteGalleryImageHandler, listGalleryHandler, uploadImageHandler } from "../controllers/image.controller";
import { listPaymentsHandler } from "../controllers/payment-admin.controller";
import { listResultsHandler } from "../controllers/result.controller";
import { moduleRouter } from "./module.routes";
import { studentAdminRouter } from "./student-admin.routes";
import { subjectRouter } from "./subject.routes";
import { planRouter } from "./plan.routes";
import { questionRouter } from "./question.routes";
import { testRouter } from "./test.routes";
import { topicRouter } from "./topic.routes";
import { logAdminActivity } from "../middleware/activity.middleware";
import { requireAdmin } from "../middleware/auth.middleware";
import { adminChangePasswordLimiter } from "../middleware/rate-limit.middleware";

export const adminRouter = Router();

// Every route in this file needs a valid admin token
adminRouter.use(requireAdmin);
// Every change an admin makes that works is written to the activity log (who did what to what)
adminRouter.use(logAdminActivity);
adminRouter.get("/profile", getAdminProfile);
// The signed-in admin saves their own name, email, phone and about text. A new email needs the current password; the limiter counts only wrong passwords.
adminRouter.patch("/profile", adminChangePasswordLimiter, updateAdminProfileHandler);
// The signed-in admin changes their own password (answers with a fresh token; the old tokens stop working)
adminRouter.post("/change-password", adminChangePasswordLimiter, changePasswordHandler);
// Ends every sign-in of this admin, this one included
adminRouter.post("/logout-all", adminLogoutAll);
// View admins and invite a new admin (emails them a set-password link). Inviting asks for the current password, so that a signed-in
// panel left open (or a stolen token) cannot make a lasting new admin; the limiter counts only wrong passwords.
adminRouter.get("/admins", listAdminsHandler);
adminRouter.post("/admins", adminChangePasswordLimiter, createAdminHandler);
adminRouter.use("/subjects", subjectRouter);
adminRouter.use("/modules", moduleRouter);
adminRouter.use("/topics", topicRouter);
adminRouter.use("/questions", questionRouter);
adminRouter.use("/tests", testRouter);
adminRouter.use("/plans", planRouter);
adminRouter.use("/students", studentAdminRouter);
adminRouter.get("/results", listResultsHandler);
adminRouter.get("/payments", listPaymentsHandler);
adminRouter.post("/images", uploadImageHandler);
// The Image gallery: the pictures an admin uploaded to copy their links from
adminRouter.get("/images", listGalleryHandler);
adminRouter.delete("/images/:token", deleteGalleryImageHandler);
adminRouter.get("/analytics", getAnalyticsHandler);
adminRouter.get("/dashboard", getDashboardHandler);
// The activity log: what the admins changed, newest first
adminRouter.get("/activity", listActivityHandler);
