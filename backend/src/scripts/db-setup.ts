// Creates the content tables (subjects, modules, topics, questions, tests, plans, students) if they do not exist yet. Run with: npm run db:setup
// Order matters: topics points to subjects, questions point to both, and tests point to all three. Existing data is never touched.
import "dotenv/config";
import { pool } from "../config/db";
import { CREATE_ADMIN_SESSIONS_TABLE } from "../services/admin-session.service";
import { CREATE_WEEKLY_DIGEST_TABLE } from "../services/admin-digest.service";
import { CREATE_ADMINS_TABLE, CREATE_ADMIN_RESET_TABLE, migrateAdminPasswordChangedAt, migrateAdminProfileColumns } from "../services/auth.service";
import { CREATE_SUBJECTS_TABLE } from "../services/subject.service";
import { CREATE_BOOKMARKS_TABLE } from "../services/bookmark.service";
import { CREATE_CUSTOM_MODULE_TABLES, migrateCustomModuleKind } from "../services/custom-module.service";
import { CREATE_MODULES_TABLE, migrateModuleFree, migrateModuleImage, migrateTopicsToModules } from "../services/module.service";
import { CREATE_PLAN_TABLES, migratePlanKind } from "../services/plan.service";
import { CREATE_QUESTIONS_TABLE } from "../services/question.service";
import { CREATE_ATTEMPT_TABLES } from "../services/test-attempt.service";
import { CREATE_IMAGE_TABLES, migrateImageChunks, migrateImageToken } from "../services/image.service";
import { migrateOptionColumns, sanitizeStoredRichText } from "../services/rich-text.service";
import { migrateTestQuestionImage, migrateTestQuestions } from "../services/test-paper.service";
import { migrateTestSections } from "../services/test-section.service";
import { CREATE_TEST_TABLES, migrateNegativeRatio, migrateTestKind } from "../services/test.service";
import { CREATE_ANSWERS_TABLE } from "../services/student-practice.service";
import { CREATE_PURCHASE_TABLES, migratePaymentOrderMail, migratePaymentTracking, migratePlanSourceTest } from "../services/student-plan.service";
import { CREATE_STUDENT_TABLES, migrateStudentPassword } from "../services/student.service";
import { CREATE_TOPICS_TABLE, migrateTopicDuration, migrateTopicImage } from "../services/topic.service";

async function main(): Promise<void> {
  // The admins and the "forgot password" links (an older admins table gets the password_changed_at column)
  await pool.query(CREATE_ADMINS_TABLE);
  await pool.query(CREATE_ADMIN_RESET_TABLE);
  await pool.query(CREATE_ADMIN_SESSIONS_TABLE);
  await pool.query(CREATE_WEEKLY_DIGEST_TABLE);
  await migrateAdminPasswordChangedAt();
  await migrateAdminProfileColumns();
  await migrateStudentPassword();
  await pool.query(CREATE_SUBJECTS_TABLE);
  await pool.query(CREATE_MODULES_TABLE);
  await pool.query(CREATE_TOPICS_TABLE);
  await pool.query(CREATE_QUESTIONS_TABLE);
  // The first version of the image table kept the picture in one column: move it into pieces before the new table is used
  for (const statement of CREATE_IMAGE_TABLES) await pool.query(statement);
  for (const statement of CREATE_TEST_TABLES) await pool.query(statement);
  for (const statement of CREATE_PLAN_TABLES) await pool.query(statement);
  for (const statement of CREATE_STUDENT_TABLES) await pool.query(statement);
  await pool.query(CREATE_ANSWERS_TABLE);
  await pool.query(CREATE_BOOKMARKS_TABLE);
  for (const statement of CREATE_CUSTOM_MODULE_TABLES) await pool.query(statement);
  for (const statement of CREATE_ATTEMPT_TABLES) await pool.query(statement);
  for (const statement of CREATE_PURCHASE_TABLES) await pool.query(statement);
  // An older database has topics without modules: this moves them into a module called "General"
  const moved = await migrateTopicsToModules();
  await migrateTestKind();
  // An older database typed the negative marks as a number: it becomes 1/3 or 1/4 of the marks
  await migrateNegativeRatio();
  await migrateTopicDuration();
  // An older database made tests out of QBank questions: every test gets its own copy of its questions (after the attempt tables exist)
  const copied = await migrateTestQuestions();
  if (copied) console.log(`Test questions: ${copied.copied} QBank questions were copied into the tests they were used in.`);
  // The option columns become TEXT, so an option written in the editor (HTML) fits
  await migrateOptionColumns();
  // Questions get an image_token column (an older database does not have it)
  await migrateImageToken();
  await migrateImageChunks();
  // Modules and topics get a picture too
  await migrateModuleImage();
  // Modules are free or need an All Access plan
  await migrateModuleFree();
  // Custom modules are of the QBank or graded (questions of submitted tests)
  await migrateCustomModuleKind();
  await migrateTopicImage();
  // Plans get a kind (all access, or one test)
  await migratePlanKind();
  await migratePlanSourceTest();
  await migratePaymentOrderMail();
  await migratePaymentTracking();
  // Test questions get image columns too
  await migrateTestQuestionImage();
  // Test questions can be in a part (Part A, Part B ...)
  await migrateTestSections();
  // Options and explanations saved before every write path was cleaned (the bulk import) get cleaned now
  const cleaned = await sanitizeStoredRichText();
  if (cleaned) console.log(`Rich text: ${cleaned} question(s) had HTML that was cleaned.`);
  console.log(`Tables ready: subjects, modules, topics, questions, tests, plans, students (topics to modules: ${moved})`);
}

main()
  .catch((error: unknown) => {
    console.error("Setup failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
