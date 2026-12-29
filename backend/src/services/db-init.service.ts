import { pool } from "../config/db";
import { CREATE_ACTIVITY_TABLE } from "./admin-activity.service";
import { CREATE_ADMIN_SESSIONS_TABLE } from "./admin-session.service";
import { CREATE_WEEKLY_DIGEST_TABLE } from "./admin-digest.service";
import { CREATE_ADMINS_TABLE, CREATE_ADMIN_RESET_TABLE, migrateAdminPasswordChangedAt, migrateAdminProfileColumns } from "./auth.service";
import { CREATE_SUBJECTS_TABLE } from "./subject.service";
import { CREATE_BOOKMARKS_TABLE } from "./bookmark.service";
import { CREATE_CUSTOM_MODULE_TABLES, migrateCustomModuleKind } from "./custom-module.service";
import { CREATE_IMAGE_TABLES, migrateGalleryFlag, migrateImageChunks, migrateImageToken } from "./image.service";
import { CREATE_MODULES_TABLE, migrateModuleFree, migrateModuleImage, migrateTopicsToModules } from "./module.service";
import { CREATE_PLAN_TABLES, migratePlanKind } from "./plan.service";
import { CREATE_QUESTIONS_TABLE } from "./question.service";
import { CREATE_ATTEMPT_TABLES } from "./test-attempt.service";
import { migrateOptionColumns, sanitizeStoredRichText } from "./rich-text.service";
import { migrateTestQuestionImage, migrateTestQuestions } from "./test-paper.service";
import { migrateTestSections } from "./test-section.service";
import { CREATE_TEST_TABLES, migrateCompletedTests, migrateNegativeRatio, migrateTestKind, migrateTestTimeZone } from "./test.service";
import { CREATE_ANSWERS_TABLE } from "./student-practice.service";
import { CREATE_PURCHASE_TABLES, migratePaymentOrderMail, migratePaymentTracking, migratePlanSourceTest } from "./student-plan.service";
import { CREATE_STUDENT_TABLES, migrateStudentPassword } from "./student.service";
import { CREATE_TOPICS_TABLE, migrateTopicDuration, migrateTopicImage } from "./topic.service";

export interface DbReadyReport {
  // Whether topics were moved into modules now, test questions copied from the QBank, and questions whose HTML was cleaned
  topicsToModules: "already done" | "migrated";
  copiedTestQuestions: number;
  cleanedQuestions: number;
}

// Creates the tables that are missing and brings an older database up to date. Existing data is never thrown away, and it is
// safe to run any number of times. The server runs it when it starts, and so does `npm run db:setup`: there is only this one
// list, so the two cannot drift apart.
export async function ensureDbReady(): Promise<DbReadyReport> {
  // 1. Tables. The order matters: a table must exist before another one points to it.
  await pool.query(CREATE_ADMINS_TABLE);
  await pool.query(CREATE_ADMIN_RESET_TABLE);
  await pool.query(CREATE_ADMIN_SESSIONS_TABLE);
  await pool.query(CREATE_ACTIVITY_TABLE);
  await pool.query(CREATE_WEEKLY_DIGEST_TABLE);
  await pool.query(CREATE_SUBJECTS_TABLE);
  await pool.query(CREATE_MODULES_TABLE);
  await pool.query(CREATE_TOPICS_TABLE);
  await pool.query(CREATE_QUESTIONS_TABLE);
  for (const statement of CREATE_IMAGE_TABLES) await pool.query(statement);
  for (const statement of CREATE_TEST_TABLES) await pool.query(statement);
  for (const statement of CREATE_PLAN_TABLES) await pool.query(statement);
  for (const statement of CREATE_STUDENT_TABLES) await pool.query(statement);
  await pool.query(CREATE_ANSWERS_TABLE);
  await pool.query(CREATE_BOOKMARKS_TABLE);
  for (const statement of CREATE_CUSTOM_MODULE_TABLES) await pool.query(statement);
  for (const statement of CREATE_ATTEMPT_TABLES) await pool.query(statement);
  for (const statement of CREATE_PURCHASE_TABLES) await pool.query(statement);

  // 2. Columns and data for an older database (only after every table exists)
  await migrateAdminPasswordChangedAt();
  await migrateAdminProfileColumns();
  await migrateStudentPassword();
  // An older database has topics without modules: this moves them into a module called "General"
  const topicsToModules = await migrateTopicsToModules();
  await migrateTestKind();
  // An older database typed the negative marks as a number: it becomes 1/3 or 1/4 of the marks
  await migrateNegativeRatio();
  await migrateTestTimeZone();
  // Tests that an admin marked "completed" (an option that was removed) are published tests now
  await migrateCompletedTests();
  await migrateTopicDuration();
  // An older database made tests out of QBank questions: every test gets its own copy of its questions
  const copied = await migrateTestQuestions();
  // The option columns become TEXT, so an option written in the editor (HTML) fits
  await migrateOptionColumns();
  // Pictures of questions (an older database has no image_token column, or keeps a picture in one piece)
  await migrateImageToken();
  await migrateImageChunks();
  await migrateGalleryFlag();
  await migrateModuleImage();
  await migrateModuleFree();
  await migrateCustomModuleKind();
  await migrateTopicImage();
  await migratePlanKind();
  await migratePlanSourceTest();
  await migratePaymentOrderMail();
  await migratePaymentTracking();
  await migrateTestQuestionImage();
  // Test questions can be in a part (Part A, Part B ...)
  await migrateTestSections();
  // The question text, options and explanations are shown as HTML: rows that were saved before everything was cleaned get cleaned now
  const cleanedQuestions = await sanitizeStoredRichText();

  return { topicsToModules, copiedTestQuestions: copied ? copied.copied : 0, cleanedQuestions };
}
