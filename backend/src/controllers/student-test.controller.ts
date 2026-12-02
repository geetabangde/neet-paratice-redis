import type { Request, Response } from "express";
import { cached } from "../services/cache.service";
import { getSingleTestPlan, hasPaidPlan, listUnlockedTestIds, needsPaidPlan, paymentMode } from "../services/student-plan.service";
import { listStudentTests } from "../services/test.service";

// GET /api/student/tests  ->  the tests of the Test Series (published and completed ones that have questions).
// Each test says whether it is locked for this student: Mini and Subject tests (the tests that are not free) need an
// All Access plan, or must be unlocked one by one. singleTestPrice is what unlocking one test costs (null: not offered).
export async function listStudentTestsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const studentId = (res.locals.student as { id: number }).id;
    // The list of tests is the same for every student (only "locked" depends on the student), so it comes from the cache
    const [tests, paid, unlocked, single] = await Promise.all([
      cached("student-tests", 60, listStudentTests),
      hasPaidPlan(studentId),
      listUnlockedTestIds(studentId),
      getSingleTestPlan(),
    ]);
    const unlockedIds = new Set(unlocked);
    res.json({
      success: true,
      message: "Tests",
      data: {
        tests: tests.map((test) => ({ ...test, locked: !paid && needsPaidPlan(test.kind) && !unlockedIds.has(test.id) })),
        singleTestPrice: single ? single.price : null,
        paymentMode: paymentMode(),
      },
    });
  } catch (error) {
    console.error("List student tests failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}
