// Creates the tables if they do not exist yet and brings an older database up to date. Run with: npm run db:setup
// It does the same as the server does when it starts (see services/db-init.service.ts). Existing data is never thrown away.
import "dotenv/config";
import { pool } from "../config/db";
import { ensureDbReady } from "../services/db-init.service";

async function main(): Promise<void> {
  const report = await ensureDbReady();
  if (report.copiedTestQuestions) console.log(`Test questions: ${report.copiedTestQuestions} QBank questions were copied into the tests they were used in.`);
  if (report.cleanedQuestions) console.log(`Rich text: ${report.cleanedQuestions} question(s) had HTML that was cleaned.`);
  console.log(`Tables ready (topics to modules: ${report.topicsToModules}).`);
}

main()
  .catch((error: unknown) => {
    console.error("Setup failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
