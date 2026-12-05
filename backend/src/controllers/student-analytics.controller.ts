import type { Request, Response } from "express";
import { getStudentPerformanceAnalytics } from "../services/student-analytics.service";

const studentIdOf = (res: Response) => (res.locals.student as { id: number }).id;

// GET /api/student/analytics -> QBank accuracy, subject/difficulty/weak-topic breakdown, and test score history for the signed-in student
export async function getStudentAnalyticsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const analytics = await getStudentPerformanceAnalytics(studentIdOf(res));
    res.json({ success: true, message: "Analytics", data: { analytics } });
  } catch (error) {
    console.error("Student analytics failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}
