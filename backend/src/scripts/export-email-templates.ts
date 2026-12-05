// Generates HN_QBank_Email_Templates_Preview.html (interactive browser preview + print/PDF template)
// and HN_QBank_All_Email_Templates.pdf (all 12 Admin + Student emails rendered to PDF) at repo root.
// Run from backend/: npm run emails:preview
import "dotenv/config";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildAdminWeeklySummaryEmail } from "../services/admin-digest.service";
import {
  buildAdminPasswordChangedEmail,
  buildAdminWelcomeEmail,
  escapeHtml,
} from "../services/admin-password.service";
import {
  buildPaymentProblemEmail,
  buildPlanActivatedEmail,
  buildPlanExpiredEmail,
  buildPlanExpiringEmail,
  buildReceiptEmail,
  buildTestUnlockedEmail,
  buildWelcomeEmail,
} from "../services/student-email.service";

interface EmailPreviewEntry {
  id: number;
  site: "Admin" | "Student";
  title: string;
  trigger: string;
  subject: string;
  text: string;
  html: string;
}

const extractBodyInnerHtml = (fullHtml: string): string => {
  const match = fullHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return match ? match[1].trim() : fullHtml;
};

function buildCatalog(): EmailPreviewEntry[] {
  const adminUrl = (process.env.ADMIN_ORIGIN ?? "http://localhost:3001").replace(/\/+$/, "");
  const studentUrl = (process.env.FRONTEND_ORIGIN ?? "http://localhost:3000").replace(/\/+$/, "");
  const supportEmail = process.env.SUPPORT_EMAIL?.trim() || "info@hn.askinnovations-dev.com";

  // 1. Admin Forgot Password (matches sendAdminResetLink in admin-password.service.ts)
  const resetLink = `${adminUrl}/reset-password#token=sample-one-time-token`;
  const adminForgotHtml =
    `<div style="background:#eef6f8;padding:24px 12px;">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;color:#1f2937;">` +
    `<p style="margin:0 0 12px 0;">Hello Super Admin,</p>` +
    `<p style="margin:0 0 12px 0;">Someone asked to reset the password of your HN QBank admin account. To choose a new password, open this link within 30 minutes:</p>` +
    `<p style="margin:0 0 12px 0;"><a href="${escapeHtml(resetLink)}" style="color:#0a7e99;font-weight:bold;">Choose a new password</a></p>` +
    `<p style="margin:0;">The link works once. If you did not ask for this, ignore this email: your password stays as it is.</p>` +
    `</div></div>`;
  const adminForgotText = [
    "Hello Super Admin,",
    "",
    "Someone asked to reset the password of your HN QBank admin account. To choose a new password, open this link within 30 minutes:",
    "",
    resetLink,
    "",
    "The link works once. If you did not ask for this, ignore this email: your password stays as it is.",
  ].join("\n");

  const adminPwdChanged = buildAdminPasswordChangedEmail({
    name: "Super Admin",
    mode: "changed",
    changedAt: "05 Dec 2026, 03:20 PM IST",
    device: "Chrome on Windows (127.0.0.1)",
    resetUrl: `${adminUrl}/forgot-password`,
    settingsUrl: `${adminUrl}/settings`,
  });

  const adminWelcome = buildAdminWelcomeEmail({
    name: "Riya Verma",
    addedBy: "Super Admin",
    setPasswordUrl: `${adminUrl}/reset-password#token=sample-invite-token`,
    adminPanelUrl: `${adminUrl}/login`,
  });

  const adminWeekly = buildAdminWeeklySummaryEmail({
    name: "Super Admin",
    periodLabel: "23 Nov 2026 - 29 Nov 2026",
    signups: 18,
    paymentsCount: 7,
    revenue: 1546,
    failedPaymentsCount: 1,
    failedPaymentsAmount: 129,
    testsTaken: 42,
    qbankQuestionsAdded: 25,
    testQuestionsAdded: 30,
    analyticsUrl: `${adminUrl}/analytics`,
    paymentsUrl: `${adminUrl}/payments`,
  });

  const studentWelcome = buildWelcomeEmail({
    name: "Meena Sharma",
    dashboardUrl: `${studentUrl}/dashboard`,
    supportEmail,
  });

  const studentPlanActivated = buildPlanActivatedEmail({
    name: "Meena Sharma",
    planName: "PRO 3 Months",
    mode: "started",
    startsOn: "05 Dec 2026",
    validUntil: "05 Mar 2027",
    features: [
      "Full access to QBank and Test Series",
      "Every test unlocked, free or not",
      "Valid for 3 months",
    ],
    dashboardUrl: `${studentUrl}/dashboard`,
    supportEmail,
  });

  const studentTestUnlocked = buildTestUnlockedEmail({
    name: "Meena Sharma",
    testTitle: "[Demo] Mini Test 2 - Pharmacology and Microbiology",
    startsAt: "05 Dec 2026, 09:00 AM",
    endsAt: "31 Dec 2026, 11:59 PM",
    durationMinutes: 60,
    questionCount: 50,
    marksPerQuestion: 4,
    negativeMarking: 1,
    negativeRatio: "1/4",
    instructionsUrl: `${studentUrl}/dashboard/tests/12/instructions`,
    supportEmail,
  });

  const studentReceipt = buildReceiptEmail({
    name: "Meena Sharma",
    kind: "plan",
    title: "PRO 3 Months",
    amount: 360,
    receiptNumber: "HN-2026-000042",
    paidOn: "05 Dec 2026",
    access: "Valid until 05 Mar 2027",
    payuId: "403993715532018888",
    orderId: "HNMI928374AABBCC",
    dashboardUrl: `${studentUrl}/dashboard`,
    supportEmail,
  });

  const studentPending = buildPaymentProblemEmail({
    name: "Meena Sharma",
    state: "pending",
    kind: "test",
    title: "[Demo] Mini Test 2 - Pharmacology and Microbiology",
    amount: 1,
    orderId: "HNMI928374PENDING",
    reason: null,
    retryUrl: `${studentUrl}/dashboard/tests`,
    dashboardUrl: `${studentUrl}/dashboard`,
    supportEmail,
  });

  const studentFailed = buildPaymentProblemEmail({
    name: "Meena Sharma",
    state: "failed",
    kind: "plan",
    title: "PRO 1 Month",
    amount: 129,
    orderId: "HNMI928374FAILED",
    reason: "Transaction declined by issuing bank.",
    retryUrl: `${studentUrl}/dashboard/plans`,
    dashboardUrl: `${studentUrl}/dashboard`,
    supportEmail,
  });

  const studentExpiring = buildPlanExpiringEmail({
    name: "Meena Sharma",
    planName: "PRO 1 Month",
    daysLeft: 3,
    endsOn: "08 Dec 2026",
    renewUrl: `${studentUrl}/dashboard/plans`,
    dashboardUrl: `${studentUrl}/dashboard`,
    supportEmail,
  });

  const studentExpired = buildPlanExpiredEmail({
    name: "Meena Sharma",
    planName: "PRO 1 Month",
    endedOn: "04 Dec 2026",
    renewUrl: `${studentUrl}/dashboard/plans`,
    dashboardUrl: `${studentUrl}/dashboard`,
    supportEmail,
  });

  return [
    {
      id: 1,
      site: "Admin",
      title: "Forgot Password",
      trigger: "When an admin requests a password reset link on /forgot-password",
      subject: "Reset your HN QBank admin password",
      text: adminForgotText,
      html: adminForgotHtml,
    },
    {
      id: 2,
      site: "Admin",
      title: "Password Changed Security Alert",
      trigger: "When an admin changes or resets their password",
      ...adminPwdChanged,
    },
    {
      id: 3,
      site: "Admin",
      title: "New Admin Account / Welcome Invite",
      trigger: "When a super admin adds a new admin in Settings",
      ...adminWelcome,
    },
    {
      id: 4,
      site: "Admin",
      title: "Weekly Summary Digest",
      trigger: "Sent automatically once per week for the previous Mon-Sun period",
      ...adminWeekly,
    },
    {
      id: 5,
      site: "Student",
      title: "Welcome Email",
      trigger: "When a new student signs up (via Signup or Instant Free Trial)",
      ...studentWelcome,
    },
    {
      id: 6,
      site: "Student",
      title: "Plan Activated / Extended",
      trigger: "When a PRO plan is activated or extended (PayU, Demo, or Admin assignment)",
      ...studentPlanActivated,
    },
    {
      id: 7,
      site: "Student",
      title: "Single Test Unlocked",
      trigger: "When a student purchases/unlocks a single Mini or Subject test",
      ...studentTestUnlocked,
    },
    {
      id: 8,
      site: "Student",
      title: "Payment Receipt",
      trigger: "When a PayU online payment succeeds (PAYMENT_MODE=payu)",
      ...studentReceipt,
    },
    {
      id: 9,
      site: "Student",
      title: "Payment Pending",
      trigger: "When PayU reports a bank/UPI delay (pending) for a checkout",
      ...studentPending,
    },
    {
      id: 10,
      site: "Student",
      title: "Payment Failed",
      trigger: "When a PayU online payment fails",
      ...studentFailed,
    },
    {
      id: 11,
      site: "Student",
      title: "Plan Expiring Soon",
      trigger: "Automated hourly reminder when PRO plan ends within 7 days or 3 days",
      ...studentExpiring,
    },
    {
      id: 12,
      site: "Student",
      title: "Plan Expired + Renew",
      trigger: "Automated reminder once PRO plan has expired",
      ...studentExpired,
    },
  ];
}

function renderPreviewHtml(entries: EmailPreviewEntry[]): string {
  const fromAddress = process.env.MAIL_FROM?.trim() || "HN QBank <info@hn.askinnovations-dev.com>";
  const total = entries.length;
  const adminCount = entries.filter((e) => e.site === "Admin").length;
  const studentCount = entries.filter((e) => e.site === "Student").length;

  const tocRows = entries
    .map(
      (item) => `
      <tr class="toc-row" data-site="${item.site}">
        <td class="td-num">${item.id}</td>
        <td><span class="pill ${item.site === "Admin" ? "pill-admin" : "pill-student"}">${item.site}</span></td>
        <td class="td-title"><a href="#email-${item.id}" class="toc-link">${escapeHtml(item.title)}</a></td>
        <td class="td-subject">${escapeHtml(item.subject)}</td>
      </tr>`,
    )
    .join("");

  const cards = entries
    .map((item) => {
      const innerBody = extractBodyInnerHtml(item.html);
      return `
  <section id="email-${item.id}" class="email-page" data-site="${item.site}">
    <div class="meta-bar">
      <div class="meta-top">
        <span class="pill ${item.site === "Admin" ? "pill-admin" : "pill-student"}">${item.site} Site &middot; #${item.id} of ${total}</span>
        <h2 class="meta-title">${escapeHtml(item.title)}</h2>
      </div>
      <p class="meta-line"><strong>Subject:</strong> ${escapeHtml(item.subject)}</p>
      <p class="meta-line"><strong>Trigger:</strong> ${escapeHtml(item.trigger)}</p>
    </div>
    <div class="email-frame-wrap">
      <div class="email-frame">${innerBody}</div>
    </div>
    <details class="plain-text-box no-print">
      <summary>View Plain-Text Fallback</summary>
      <pre>${escapeHtml(item.text)}</pre>
    </details>
  </section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>HN QBank - All Email Templates Preview &amp; PDF</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  html { scroll-behavior: smooth; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #0f172a; background: #f1f5f9; }
  .toolbar {
    position: sticky; top: 0; z-index: 50;
    background: #04202a; color: #ffffff;
    padding: 12px 20px; border-bottom: 1px solid #0f3a4a;
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    box-shadow: 0 2px 10px rgba(4, 32, 42, 0.18);
  }
  .toolbar-left { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .toolbar-brand { font-weight: 700; font-size: 15px; letter-spacing: 0.02em; }
  .toolbar-count { font-size: 12px; background: rgba(255,255,255,0.14); padding: 4px 10px; border-radius: 999px; }
  .toolbar-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .btn {
    border: 1px solid rgba(255,255,255,0.24); background: rgba(255,255,255,0.08);
    color: #ffffff; padding: 7px 13px; border-radius: 999px; font-size: 12px; font-weight: 700;
    cursor: pointer; transition: background 0.15s ease;
  }
  .btn:hover { background: rgba(255,255,255,0.18); }
  .btn.active { background: #0a7e99; border-color: #0a7e99; }
  .btn-print { background: #ffffff; color: #04202a; border-color: #ffffff; }
  .btn-print:hover { background: #e2e8f0; }
  .divider { width: 1px; height: 22px; background: rgba(255,255,255,0.22); margin: 0 2px; }

  .container { max-width: 900px; margin: 24px auto 48px auto; padding: 0 16px; }
  .cover {
    background: #ffffff; border: 1px solid #cbd5e1; border-radius: 14px; padding: 28px 28px 24px 28px;
    margin-bottom: 24px;
  }
  .brand { font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #0a7e99; margin: 0 0 6px 0; }
  h1 { font-size: 26px; margin: 0 0 8px 0; color: #04202a; }
  .sub { font-size: 13px; color: #475569; margin: 0 0 18px 0; line-height: 1.5; }
  table.toc { width: 100%; border-collapse: collapse; font-size: 12px; }
  table.toc th { text-align: left; padding: 9px 10px; background: #f1f5f9; border-bottom: 2px solid #cbd5e1; color: #334155; font-size: 11px; text-transform: uppercase; }
  table.toc td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  .td-num { font-weight: 700; color: #0f172a; }
  .td-title { font-weight: 600; color: #0f172a; }
  .td-subject { color: #334155; }
  .toc-link { color: #04202a; text-decoration: none; }
  .toc-link:hover { color: #0a7e99; text-decoration: underline; }

  .email-page { margin-bottom: 28px; scroll-margin-top: 70px; }
  .meta-bar { border: 1px solid #cbd5e1; border-radius: 12px; padding: 14px 18px; background: #ffffff; margin-bottom: 12px; }
  .meta-top { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; flex-wrap: wrap; }
  .meta-title { margin: 0; font-size: 17px; color: #04202a; }
  .meta-line { margin: 3px 0; font-size: 12px; color: #334155; }
  .pill { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .pill-admin { background: #e0e7ff; color: #3730a3; }
  .pill-student { background: #cffafe; color: #155e75; }

  .email-frame-wrap { background: #e2e8f0; border: 1px solid #cbd5e1; border-radius: 14px; padding: 14px; }
  .email-frame { border-radius: 10px; overflow: hidden; background: #eef6f8; margin: 0 auto; transition: max-width 0.2s ease; }
  body.mobile-width .email-frame { max-width: 390px; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.14); }

  .plain-text-box { margin-top: 8px; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 8px 14px; font-size: 12px; }
  .plain-text-box summary { cursor: pointer; font-weight: 700; color: #334155; }
  .plain-text-box pre { margin: 10px 0 4px 0; white-space: pre-wrap; word-break: break-word; font-family: Consolas, monospace; font-size: 12px; color: #1e293b; background: #f8fafc; padding: 10px; border-radius: 6px; }
  .hidden { display: none !important; }

  @media print {
    body { background: #ffffff !important; }
    .no-print, .toolbar { display: none !important; }
    .container { max-width: none; margin: 0; padding: 0; }
    .cover { border: none; border-radius: 0; padding: 8px 4px; margin-bottom: 0; }
    .email-page { page-break-before: always; break-before: page; margin-bottom: 0; }
    .meta-bar { background: #f8fafc; border-radius: 10px; padding: 12px 16px; margin-bottom: 14px; }
    .email-frame-wrap { padding: 0; border-radius: 12px; background: #eef6f8; }
    .email-frame { max-width: none !important; box-shadow: none !important; padding: 10px 0; }
  }
</style>
</head>
<body>
  <header class="toolbar no-print">
    <div class="toolbar-left">
      <span class="toolbar-brand">HN QBank &middot; Email Templates Preview</span>
      <span class="toolbar-count">${total} Templates (${adminCount} Admin &middot; ${studentCount} Student)</span>
    </div>
    <div class="toolbar-controls">
      <button type="button" class="btn active" data-filter="All">All (${total})</button>
      <button type="button" class="btn" data-filter="Admin">Admin (${adminCount})</button>
      <button type="button" class="btn" data-filter="Student">Student (${studentCount})</button>
      <span class="divider"></span>
      <button type="button" class="btn active" id="btn-desktop">Desktop</button>
      <button type="button" class="btn" id="btn-mobile">Mobile (390px)</button>
      <span class="divider"></span>
      <button type="button" class="btn btn-print" onclick="window.print()">Print / Save PDF</button>
    </div>
  </header>

  <main class="container">
    <section class="cover">
      <p class="brand">HN QBank &middot; Sender: ${escapeHtml(fromAddress)}</p>
      <h1>Admin &amp; Student Email Templates</h1>
      <p class="sub">Complete visual preview &amp; printable PDF template of all ${total} transactional and notification emails (${adminCount} Admin Site + ${studentCount} Student Site) configured on HN QBank.</p>
      <table class="toc">
        <thead>
          <tr>
            <th style="width:42px;">#</th>
            <th style="width:88px;">Site</th>
            <th style="width:220px;">Email Template</th>
            <th>Subject Line</th>
          </tr>
        </thead>
        <tbody>${tocRows}</tbody>
      </table>
    </section>

    ${cards}
  </main>

  <script>
    (function () {
      var filterBtns = document.querySelectorAll('[data-filter]');
      var pages = document.querySelectorAll('.email-page');
      var rows = document.querySelectorAll('.toc-row');
      filterBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var target = btn.getAttribute('data-filter');
          filterBtns.forEach(function (b) { b.classList.toggle('active', b === btn); });
          pages.forEach(function (el) {
            el.classList.toggle('hidden', target !== 'All' && el.getAttribute('data-site') !== target);
          });
          rows.forEach(function (el) {
            el.classList.toggle('hidden', target !== 'All' && el.getAttribute('data-site') !== target);
          });
        });
      });

      var btnDesktop = document.getElementById('btn-desktop');
      var btnMobile = document.getElementById('btn-mobile');
      btnDesktop.addEventListener('click', function () {
        document.body.classList.remove('mobile-width');
        btnDesktop.classList.add('active');
        btnMobile.classList.remove('active');
      });
      btnMobile.addEventListener('click', function () {
        document.body.classList.add('mobile-width');
        btnMobile.classList.add('active');
        btnDesktop.classList.remove('active');
      });
    })();
  </script>
</body>
</html>`;
}

function findHeadlessBrowser(): string | null {
  const candidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

function main(): void {
  const repoRoot = path.resolve(__dirname, "../../..");
  const htmlPath = path.join(repoRoot, "HN_QBank_Email_Templates_Preview.html");
  const pdfPath = path.join(repoRoot, "HN_QBank_All_Email_Templates.pdf");

  const entries = buildCatalog();
  const html = renderPreviewHtml(entries);
  writeFileSync(htmlPath, html, "utf8");
  console.log(`Preview HTML written: ${htmlPath} (${entries.length} templates)`);

  const browser = findHeadlessBrowser();
  if (!browser) {
    console.warn("No headless Edge/Chrome binary found. Open the HTML file in a browser and click 'Print / Save PDF'.");
    return;
  }

  const profileDir = path.join(tmpdir(), `hn-qbank-email-pdf-${Date.now()}`);
  mkdirSync(profileDir, { recursive: true });
  try {
    const fileUrl = pathToFileURL(htmlPath).href;
    const result = spawnSync(
      browser,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-pdf-header-footer",
        `--user-data-dir=${profileDir}`,
        `--print-to-pdf=${pdfPath}`,
        fileUrl,
      ],
      { encoding: "utf8", timeout: 60000 },
    );
    if (result.status !== 0 || !existsSync(pdfPath)) {
      throw new Error(`Browser PDF export failed (exit ${result.status}): ${result.stderr || result.stdout}`);
    }
    console.log(`PDF written: ${pdfPath}`);
  } finally {
    rmSync(profileDir, { recursive: true, force: true });
  }
}

main();
