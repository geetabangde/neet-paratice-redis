import { pool } from "../config/db";
import { CREATE_ADMIN_SESSIONS_TABLE } from "./admin-session.service";
import { CREATE_WEEKLY_DIGEST_TABLE } from "./admin-digest.service";
import { CREATE_ADMINS_TABLE, CREATE_ADMIN_RESET_TABLE, migrateAdminPasswordChangedAt, migrateAdminProfileColumns } from "./auth.service";
import { CREATE_SUBJECTS_TABLE } from "./subject.service";
import { CREATE_BOOKMARKS_TABLE } from "./bookmark.service";
import { CREATE_CUSTOM_MODULE_TABLES, migrateCustomModuleKind } from "./custom-module.service";
import { CREATE_MODULES_TABLE, migrateModuleFree, migrateModuleImage, migrateTopicsToModules } from "./module.service";
import { CREATE_PLAN_TABLES, migratePlanKind } from "./plan.service";
import { CREATE_QUESTIONS_TABLE } from "./question.service";
import { CREATE_ATTEMPT_TABLES } from "./test-attempt.service";
import { sanitizeStoredRichText } from "./rich-text.service";
import { migrateTestQuestions } from "./test-paper.service";
import { CREATE_TEST_TABLES, migrateNegativeRatio, migrateTestKind, migrateTestTimeZone } from "./test.service";
import { CREATE_ANSWERS_TABLE } from "./student-practice.service";
import { CREATE_PURCHASE_TABLES, migratePaymentOrderMail, migratePaymentTracking, migratePlanSourceTest } from "./student-plan.service";
import { CREATE_STUDENT_TABLES, migrateStudentPassword } from "./student.service";
import { CREATE_TOPICS_TABLE, migrateTopicDuration, migrateTopicImage } from "./topic.service";

export async function ensureDbReady(): Promise<void> {
  // 1. Core tables
  await pool.query(CREATE_ADMINS_TABLE);
  await pool.query(CREATE_ADMIN_RESET_TABLE);
  await pool.query(CREATE_ADMIN_SESSIONS_TABLE);
  await pool.query(CREATE_WEEKLY_DIGEST_TABLE);
  await pool.query(CREATE_SUBJECTS_TABLE);
  await pool.query(CREATE_MODULES_TABLE);
  await pool.query(CREATE_TOPICS_TABLE);
  await pool.query(CREATE_QUESTIONS_TABLE);
  for (const statement of CREATE_TEST_TABLES) await pool.query(statement);
  for (const statement of CREATE_PLAN_TABLES) await pool.query(statement);
  for (const statement of CREATE_STUDENT_TABLES) await pool.query(statement);
  await pool.query(CREATE_ANSWERS_TABLE);
  await pool.query(CREATE_BOOKMARKS_TABLE);
  for (const statement of CREATE_CUSTOM_MODULE_TABLES) await pool.query(statement);
  for (const statement of CREATE_ATTEMPT_TABLES) await pool.query(statement);
  for (const statement of CREATE_PURCHASE_TABLES) await pool.query(statement);

  // 2. Incremental column and data migrations
  await migrateAdminPasswordChangedAt();
  await migrateAdminProfileColumns();
  await migrateStudentPassword();
  await migrateTopicsToModules();
  await migrateModuleImage();
  await migrateModuleFree();
  await migrateCustomModuleKind();
  await migratePlanKind();
  await migratePlanSourceTest();
  await migratePaymentOrderMail();
  await migratePaymentTracking();
  await migrateTestKind();
  await migrateNegativeRatio();
  await migrateTestTimeZone();
  await migrateTopicDuration();
  await migrateTopicImage();
  await migrateTestQuestions();
  // The question text, options and explanations are shown as HTML: rows that were saved before everything was cleaned get cleaned now
  await sanitizeStoredRichText();
}
