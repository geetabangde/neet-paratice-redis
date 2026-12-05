import type { RowDataPacket } from "mysql2";
import { pool } from "../config/db";
import { sendMail } from "./email.service";
import { negativeFor, type NegativeRatio } from "./test.service";
import { formatWallTimeWithZone, normalizeTimeZone } from "../utils/timezone";

// Emails to students. Today: the welcome email (sent once when a student has signed up), the payment receipt (sent once when a
// payment through PayU has been confirmed and the plan or the test has been given), the two emails about a payment that has not
// worked out ("did not go through" and "pending"), "plan activated" (sent when a student's plan starts or is extended), "test unlocked"
// (sent when a single test is purchased), and "plan expiring soon" + "plan expired + renew" (sent by the hourly job in plan-reminder.service.ts).
// (The list of the planned emails is in HN-Email-Templates.xlsx.)
//
// Every email is built here as plain text and as HTML. The student's name is typed by the student, so in the HTML it is always
// escaped, and in the subject line breaks are taken out (a line break in a header could add a header of its own).

export interface WelcomeEmailInput {
  name: string;
  // Where the "Open my dashboard" button goes, for example https://hn.example.com/dashboard
  dashboardUrl: string;
  // Where students can write for help (SUPPORT_EMAIL in .env). Without it the support line is left out.
  supportEmail: string | null;
}

export interface BuiltEmail {
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// One line, no control characters (a line break, a tab, a separator), not longer than a subject should be.
// Built from text so that no invisible character sits in this file.
const CONTROL_CHARACTERS = new RegExp("[\u0000-\u001f\u007f\u2028\u2029]+", "g");
const oneLine = (value: string, max: number): string => value.replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim().slice(0, max);

// The frame every email sits in. `inner` is the HTML of the card (already escaped by the caller), `footer` one plain sentence.
function emailShell(title: string, inner: string, footer: string): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#eef6f8;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef6f8;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;font-family:Arial,Helvetica,sans-serif;">
<tr><td style="background:#04202a;border-radius:12px 12px 0 0;padding:20px 28px;font-size:20px;font-weight:bold;color:#ffffff;">HN QBank</td></tr>
<tr><td style="padding:28px;">
${inner}
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e5e7eb;font-size:12px;line-height:18px;color:#6b7280;">${escapeHtml(footer)}</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}

const button = (href: string, label: string): string =>
  `<p style="margin:20px 0 0 0;"><a href="${escapeHtml(href)}" style="display:inline-block;background:#0a7e99;color:#ffffff;text-decoration:none;font-size:15px;font-weight:bold;padding:12px 28px;border-radius:999px;">${escapeHtml(label)}</a></p>`;

const supportLine = (supportEmail: string | null): string =>
  supportEmail
    ? `<p style="margin:24px 0 0 0;font-size:14px;line-height:21px;color:#4b5563;">Need help? Write to us at <a href="mailto:${escapeHtml(supportEmail)}" style="color:#0a7e99;">${escapeHtml(supportEmail)}</a>.</p>`
    : "";

const POINTS: { title: string; text: string }[] = [
  { title: "QBank", text: "Practise MCQs topic by topic. You see the right answer and the explanation as you go, and you can bookmark questions to come back to." },
  { title: "Test Series", text: "Take full-length tests with a timer and negative marking, then review every answer and see where you stand on the leaderboard." },
  { title: "Custom Module", text: "Build your own practice set from the topics you choose, and practise the questions of your past tests again." },
];

export function buildWelcomeEmail({ name, dashboardUrl, supportEmail }: WelcomeEmailInput): BuiltEmail {
  const shownName = oneLine(name, 100) || "there";
  const subject = `Welcome to HN QBank, ${shownName}!`;

  const text = [
    `Hi ${shownName},`,
    "",
    "Welcome to HN QBank! Your account is ready.",
    "",
    "What you can do now:",
    ...POINTS.map((point) => `- ${point.title}: ${point.text}`),
    "",
    `Start here: ${dashboardUrl}`,
    "",
    "You can log in any time with your mobile number and an OTP. If you like, set a password under Profile and use that instead.",
    ...(supportEmail ? ["", `Need help? Write to us at ${supportEmail}.`] : []),
    "",
    "Happy practising,",
    "Team HN QBank",
    "",
    "You are receiving this email because an account was created with this address on HN QBank.",
  ].join("\n");

  const points = POINTS.map(
    (point) =>
      `<tr><td style="padding:0 0 12px 0;font-size:15px;line-height:22px;color:#1f2937;"><strong style="color:#0a7e99;">${escapeHtml(point.title)}</strong><br>${escapeHtml(point.text)}</td></tr>`,
  ).join("");
  const html = emailShell(
    subject,
    `<h1 style="margin:0 0 12px 0;font-size:22px;line-height:28px;color:#04202a;">Welcome, ${escapeHtml(shownName)}!</h1>
<p style="margin:0 0 20px 0;font-size:15px;line-height:22px;color:#1f2937;">Your HN QBank account is ready. Here is what you can do now:</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${points}</table>
${button(dashboardUrl, "Open my dashboard")}
<p style="margin:20px 0 0 0;font-size:14px;line-height:21px;color:#4b5563;">You can log in any time with your mobile number and an OTP. If you like, set a password under Profile and use that instead.</p>
${supportLine(supportEmail)}
<p style="margin:24px 0 0 0;font-size:15px;line-height:22px;color:#1f2937;">Happy practising,<br>Team HN QBank</p>`,
    "You are receiving this email because an account was created with this address on HN QBank.",
  );

  return { subject, text, html };
}

// The student site's address, for the link in the email (FRONTEND_ORIGIN, the same one the payment page sends students back to)
function studentSiteUrl(): string {
  return (process.env.FRONTEND_ORIGIN?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}

// Sends the welcome email to a student who has just signed up. The caller does not wait for it and ignores a failure: a mail
// server that is slow or down must never stop a signup. Nothing is written to the log about the student (no name, no address).
export async function sendWelcomeEmail(student: { name: string; email: string }): Promise<void> {
  const email = buildWelcomeEmail({
    name: student.name,
    dashboardUrl: `${studentSiteUrl()}/dashboard`,
    supportEmail: process.env.SUPPORT_EMAIL?.trim() || null,
  });
  await sendMail({ to: student.email, ...email }, { description: "welcome email" });
}

// ================= Payment receipt =================

export interface ReceiptEmailInput {
  name: string;
  // "plan": an All Access plan was bought. "test": one test was unlocked.
  kind: "plan" | "test";
  // The name of the plan, or the title of the test
  title: string;
  // Whole rupees, the price from the database that the order was made with
  amount: number;
  receiptNumber: string;
  // For example 04 Dec 2026
  paidOn: string;
  // What the student got, in words: "Valid until 04 Jan 2027" or "Yours to keep: it has no expiry date"
  access: string;
  // PayU's own id of the payment (may be empty), and this site's order id
  payuId: string;
  orderId: string;
  dashboardUrl: string;
  supportEmail: string | null;
}

const rupees = (amount: number): string => amount.toLocaleString("en-IN");

export function buildReceiptEmail(input: ReceiptEmailInput): BuiltEmail {
  const shownName = oneLine(input.name, 100) || "there";
  const title = oneLine(input.title, 100) || (input.kind === "plan" ? "your plan" : "your test");
  const subject = `Payment received: ${oneLine(title, 80)}, Rs ${rupees(input.amount)}`;
  // The plan is called by its own name (the site calls the plans PRO 1 Month, PRO 3 Months ...)
  const item = input.kind === "plan" ? title : `Test unlocked: ${title}`;

  const rows: [string, string][] = [
    ["Receipt number", input.receiptNumber],
    ["Date", input.paidOn],
    ["Item", item],
    ["Amount paid", `\u20B9${rupees(input.amount)}`],
    [input.kind === "plan" ? "Validity" : "Access", input.access],
    ...(input.payuId ? ([["PayU payment ID", input.payuId]] as [string, string][]) : []),
    ["Order ID", input.orderId],
  ];

  const text = [
    `Hi ${shownName},`,
    "",
    "Thank you! We have received your payment.",
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    `Open your dashboard: ${input.dashboardUrl}`,
    ...(input.supportEmail ? ["", `Questions about this payment? Write to us at ${input.supportEmail} and quote the receipt number.`] : []),
    "",
    "Please keep this email as your receipt.",
    "",
    "Team HN QBank",
  ].join("\n");

  const tableRows = rows
    .map(
      ([label, value], index) =>
        `<tr><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#6b7280;width:40%;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#111827;font-weight:bold;vertical-align:top;word-break:break-word;">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  const html = emailShell(
    subject,
    `<h1 style="margin:0 0 12px 0;font-size:22px;line-height:28px;color:#04202a;">Payment received</h1>
<p style="margin:0 0 16px 0;font-size:15px;line-height:22px;color:#1f2937;">Thank you, ${escapeHtml(shownName)}! We have received your payment. Your receipt:</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #04202a;border-bottom:1px solid #e5e7eb;">${tableRows}</table>
${button(input.dashboardUrl, "Open my dashboard")}
${input.supportEmail ? `<p style="margin:24px 0 0 0;font-size:14px;line-height:21px;color:#4b5563;">Questions about this payment? Write to us at <a href="mailto:${escapeHtml(input.supportEmail)}" style="color:#0a7e99;">${escapeHtml(input.supportEmail)}</a> and quote the receipt number.</p>` : ""}
<p style="margin:24px 0 0 0;font-size:15px;line-height:22px;color:#1f2937;">Team HN QBank</p>`,
    "Please keep this email as your receipt for this payment.",
  );
  return { subject, text, html };
}

interface ReceiptRow extends RowDataPacket {
  id: number;
  txnid: string;
  kind: "plan" | "test";
  amount: number;
  payuId: string | null;
  paidOn: string;
  year: number;
  name: string;
  email: string;
  expiresOn: string | null;
  planName: string | null;
  testTitle: string | null;
}

// Sends the receipt of a paid order. Called once, by the one request that finished the order (see payu.service.ts), after the plan
// or the test has been given. The caller does not wait for it and ignores a failure: the payment is done either way.
export async function sendPaymentReceiptEmail(orderId: number): Promise<void> {
  const [rows] = await pool.query<ReceiptRow[]>(
    `SELECT o.id, o.txnid, o.kind, o.amount, o.gateway_id AS payuId, DATE_FORMAT(o.paid_at, '%d %b %Y') AS paidOn, YEAR(o.paid_at) AS year,
            s.name, s.email, DATE_FORMAT(s.plan_expires_at, '%d %b %Y') AS expiresOn, p.name AS planName, t.title AS testTitle
       FROM payment_orders o JOIN students s ON s.id = o.student_id
       LEFT JOIN plans p ON p.id = o.plan_id LEFT JOIN tests t ON t.id = o.test_id
      WHERE o.id = ? AND o.status = 'success' LIMIT 1`,
    [orderId],
  );
  const row = rows[0];
  if (!row) return;

  const plan = row.kind === "plan";
  const email = buildReceiptEmail({
    name: row.name,
    kind: row.kind,
    title: (plan ? row.planName : row.testTitle) ?? "",
    amount: Number(row.amount),
    // The same number every time for the same order: the year it was paid and the order's own number
    receiptNumber: `HN-${row.year}-${String(row.id).padStart(6, "0")}`,
    paidOn: row.paidOn,
    // A plan has an end date (the student's plan now). A test that was unlocked on its own stays open.
    access: plan ? (row.expiresOn ? `Valid until ${row.expiresOn}` : "No expiry date") : "Yours to keep: it has no expiry date",
    payuId: row.payuId ?? "",
    orderId: row.txnid,
    dashboardUrl: `${studentSiteUrl()}/dashboard`,
    supportEmail: process.env.SUPPORT_EMAIL?.trim() || null,
  });
  await sendMail({ to: row.email, ...email }, { description: "payment receipt" });
}

// ================= A payment that did not work out =================

export interface PaymentProblemEmailInput {
  name: string;
  // "failed": PayU said the payment did not go through. "pending": PayU holds it and has not decided yet (a bank or UPI delay).
  state: "failed" | "pending";
  kind: "plan" | "test";
  // The name of the plan, or the title of the test
  title: string;
  // Whole rupees
  amount: number;
  orderId: string;
  // What PayU said was wrong (failed only). Null when it said nothing useful.
  reason: string | null;
  // Where the student can try again (the plans, or the test list)
  retryUrl: string;
  dashboardUrl: string;
  supportEmail: string | null;
}

export function buildPaymentProblemEmail(input: PaymentProblemEmailInput): BuiltEmail {
  const failed = input.state === "failed";
  const shownName = oneLine(input.name, 100) || "there";
  const title = oneLine(input.title, 100) || (input.kind === "plan" ? "your plan" : "your test");
  const amount = `\u20B9${rupees(input.amount)}`;
  const reason = input.reason ? oneLine(input.reason, 200) : "";
  const subject = failed ? `Your payment of Rs ${rupees(input.amount)} did not go through` : `Your payment of Rs ${rupees(input.amount)} is pending`;

  const lead = failed
    ? `Your payment of ${amount} for ${title} did not go through, so ${input.kind === "plan" ? "your plan was not started" : "the test was not unlocked"}.`
    : `Your payment of ${amount} for ${title} is pending: PayU has not confirmed it yet. This can take a little while when a bank or UPI is slow.`;
  const next = failed
    ? "You can try again whenever you like."
    : "As soon as PayU confirms the payment we will email you a receipt, and " + (input.kind === "plan" ? "your plan starts" : "the test opens") + " then. Please do not pay again until you hear from us.";
  const money = input.supportEmail
    ? `If money was deducted from your account, please write to us at ${input.supportEmail} and quote the order ID below.`
    : "If money was deducted from your account, please contact us and quote the order ID below.";

  const rows: [string, string][] = [
    ["Item", input.kind === "plan" ? title : `Test: ${title}`],
    ["Amount", amount],
    ...(failed && reason ? ([["Reason given", reason]] as [string, string][]) : []),
    ["Order ID", input.orderId],
  ];

  const text = [
    `Hi ${shownName},`,
    "",
    lead,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    next,
    ...(failed ? [`Try again: ${input.retryUrl}`] : [`Your dashboard: ${input.dashboardUrl}`]),
    "",
    money,
    "",
    "Team HN QBank",
  ].join("\n");

  const tableRows = rows
    .map(
      ([label, value], index) =>
        `<tr><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#6b7280;width:40%;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#111827;font-weight:bold;vertical-align:top;word-break:break-word;">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  const html = emailShell(
    subject,
    `<h1 style="margin:0 0 12px 0;font-size:22px;line-height:28px;color:${failed ? "#b91c1c" : "#b45309"};">${failed ? "Your payment did not go through" : "Your payment is pending"}</h1>
<p style="margin:0 0 16px 0;font-size:15px;line-height:22px;color:#1f2937;">Hi ${escapeHtml(shownName)}, ${escapeHtml(lead.charAt(0).toLowerCase() + lead.slice(1))}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #04202a;border-bottom:1px solid #e5e7eb;">${tableRows}</table>
<p style="margin:16px 0 0 0;font-size:15px;line-height:22px;color:#1f2937;">${escapeHtml(next)}</p>
${failed ? button(input.retryUrl, "Try again") : button(input.dashboardUrl, "Open my dashboard")}
<p style="margin:24px 0 0 0;font-size:14px;line-height:21px;color:#4b5563;">${input.supportEmail ? `If money was deducted from your account, please write to us at <a href="mailto:${escapeHtml(input.supportEmail)}" style="color:#0a7e99;">${escapeHtml(input.supportEmail)}</a> and quote the order ID above.` : "If money was deducted from your account, please contact us and quote the order ID above."}</p>
<p style="margin:24px 0 0 0;font-size:15px;line-height:22px;color:#1f2937;">Team HN QBank</p>`,
    "You are receiving this email because a payment was started with your HN QBank account.",
  );
  return { subject, text, html };
}

interface ProblemRow extends RowDataPacket {
  txnid: string;
  kind: "plan" | "test";
  amount: number;
  message: string;
  name: string;
  email: string;
  planName: string | null;
  testTitle: string | null;
}

// What PayU says when it has nothing to say, and what this site writes when PayU gave no reason: neither tells the student anything
const NO_REASON = /^(no error|the payment did not go through\.?)$/i;

// Sends the "did not go through" or the "pending" email of an order. Called once per order by payu.service.ts (the order says whether
// it is still in the state the email is about). The caller does not wait for it and ignores a failure.
export async function sendPaymentProblemEmail(orderId: number, state: "failed" | "pending"): Promise<void> {
  const [rows] = await pool.query<ProblemRow[]>(
    `SELECT o.txnid, o.kind, o.amount, o.gateway_message AS message, s.name, s.email, p.name AS planName, t.title AS testTitle
       FROM payment_orders o JOIN students s ON s.id = o.student_id
       LEFT JOIN plans p ON p.id = o.plan_id LEFT JOIN tests t ON t.id = o.test_id
      WHERE o.id = ? AND o.status = ? LIMIT 1`,
    [orderId, state === "failed" ? "failed" : "created"],
  );
  const row = rows[0];
  if (!row) return;

  const plan = row.kind === "plan";
  const site = studentSiteUrl();
  const email = buildPaymentProblemEmail({
    name: row.name,
    state,
    kind: row.kind,
    title: (plan ? row.planName : row.testTitle) ?? "",
    amount: Number(row.amount),
    orderId: row.txnid,
    reason: state === "failed" && row.message && !NO_REASON.test(row.message.trim()) ? row.message : null,
    retryUrl: plan ? `${site}/dashboard/plans` : `${site}/dashboard/test-series`,
    dashboardUrl: `${site}/dashboard`,
    supportEmail: process.env.SUPPORT_EMAIL?.trim() || null,
  });
  await sendMail({ to: row.email, ...email }, { description: state === "failed" ? "payment-failed email" : "payment-pending email" });
}

// ================= Plan activated =================

export interface PlanActivatedEmailInput {
  name: string;
  planName: string;
  // "started": the plan has just begun. "extended": the student already had it and it now runs longer.
  mode: "started" | "extended";
  // For example 04 Dec 2026 (shown for a plan that has just started)
  startsOn: string;
  // The last day of the plan, or null when it has no end date
  validUntil: string | null;
  // What the plan gives, as the admin wrote it on the plan (the same list as on the Plans page)
  features: string[];
  dashboardUrl: string;
  supportEmail: string | null;
}

export function buildPlanActivatedEmail(input: PlanActivatedEmailInput): BuiltEmail {
  const shownName = oneLine(input.name, 100) || "there";
  const plan = oneLine(input.planName, 100) || "your plan";
  const subject = `Your ${oneLine(plan, 80)} plan is active${input.validUntil ? ` till ${input.validUntil}` : ""}`;
  const features = input.features.map((feature) => oneLine(feature, 200)).filter((feature) => feature !== "");
  const lead = input.mode === "started" ? `Your ${plan} plan is now active.` : `Your ${plan} plan has been extended.`;

  const rows: [string, string][] = [
    ["Plan", plan],
    ...(input.mode === "started" ? ([["Starts", input.startsOn]] as [string, string][]) : []),
    ["Valid until", input.validUntil ?? "No end date"],
  ];

  const text = [
    `Hi ${shownName},`,
    "",
    lead,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    ...(features.length > 0 ? ["", "What you get:", ...features.map((feature) => `- ${feature}`)] : []),
    "",
    `Start practising: ${input.dashboardUrl}`,
    ...(input.supportEmail ? ["", `Questions about your plan? Write to us at ${input.supportEmail}.`] : []),
    "",
    "Happy practising,",
    "Team HN QBank",
  ].join("\n");

  const tableRows = rows
    .map(
      ([label, value], index) =>
        `<tr><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#6b7280;width:40%;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#111827;font-weight:bold;vertical-align:top;word-break:break-word;">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  const featureList =
    features.length > 0
      ? `<p style="margin:20px 0 8px 0;font-size:15px;line-height:22px;font-weight:bold;color:#04202a;">What you get</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${features
          .map((feature) => `<tr><td style="width:22px;vertical-align:top;padding:0 0 8px 0;font-size:15px;line-height:22px;color:#0a7e99;">&#10003;</td><td style="padding:0 0 8px 0;font-size:15px;line-height:22px;color:#1f2937;">${escapeHtml(feature)}</td></tr>`)
          .join("")}</table>`
      : "";
  const html = emailShell(
    subject,
    `<h1 style="margin:0 0 12px 0;font-size:22px;line-height:28px;color:#04202a;">${escapeHtml(input.mode === "started" ? "Your plan is active" : "Your plan has been extended")}</h1>
<p style="margin:0 0 16px 0;font-size:15px;line-height:22px;color:#1f2937;">Hi ${escapeHtml(shownName)}, ${escapeHtml(lead.charAt(0).toLowerCase() + lead.slice(1))}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #04202a;border-bottom:1px solid #e5e7eb;">${tableRows}</table>
${featureList}
${button(input.dashboardUrl, "Start practising")}
${input.supportEmail ? `<p style="margin:24px 0 0 0;font-size:14px;line-height:21px;color:#4b5563;">Questions about your plan? Write to us at <a href="mailto:${escapeHtml(input.supportEmail)}" style="color:#0a7e99;">${escapeHtml(input.supportEmail)}</a>.</p>` : ""}
<p style="margin:24px 0 0 0;font-size:15px;line-height:22px;color:#1f2937;">Happy practising,<br>Team HN QBank</p>`,
    "You are receiving this email because a plan was started or extended on your HN QBank account.",
  );
  return { subject, text, html };
}

interface PlanRow extends RowDataPacket {
  name: string;
  email: string;
  planId: number;
  planName: string;
  kind: string;
  expiresOn: string | null;
  today: string;
  active: number;
}

// Tells a student that their plan has started (or been made longer). Called after the plan was given: by the payment (PayU or the demo
// purchase) and when an admin gives or extends a plan. It looks at the plan the student has now: only an All Access plan that is still
// running gets an email (a single-test plan is not "a plan the student has", and a plan with an end date in the past is not active).
// The caller does not wait for it and ignores a failure.
export async function sendPlanActivatedEmail(studentId: number, mode: "started" | "extended"): Promise<void> {
  const [rows] = await pool.query<PlanRow[]>(
    `SELECT s.name, s.email, p.id AS planId, p.name AS planName, p.kind, DATE_FORMAT(s.plan_expires_at, '%d %b %Y') AS expiresOn,
            DATE_FORMAT(NOW(), '%d %b %Y') AS today, (s.plan_expires_at IS NULL OR s.plan_expires_at > NOW()) AS active
       FROM students s JOIN plans p ON p.id = s.plan_id WHERE s.id = ? LIMIT 1`,
    [studentId],
  );
  const row = rows[0];
  if (!row || row.kind !== "all_access" || Number(row.active) !== 1) return;

  const [features] = await pool.query<(RowDataPacket & { feature: string })[]>("SELECT feature FROM plan_features WHERE plan_id = ? ORDER BY position", [row.planId]);
  const email = buildPlanActivatedEmail({
    name: row.name,
    planName: row.planName,
    mode,
    startsOn: row.today,
    validUntil: row.expiresOn,
    features: features.map((item) => item.feature),
    dashboardUrl: `${studentSiteUrl()}/dashboard`,
    supportEmail: process.env.SUPPORT_EMAIL?.trim() || null,
  });
  await sendMail({ to: row.email, ...email }, { description: "plan-activated email" });
}

// ================= Plan expiring soon =================

export interface PlanExpiringEmailInput {
  name: string;
  planName: string;
  // Whole days from today to the last day of the plan: 0 = it ends today
  daysLeft: number;
  // For example 04 Mar 2027
  endsOn: string;
  renewUrl: string;
  dashboardUrl: string;
  supportEmail: string | null;
}

const daysWords = (days: number): string => (days <= 0 ? "today" : days === 1 ? "in 1 day" : `in ${days} days`);

export function buildPlanExpiringEmail(input: PlanExpiringEmailInput): BuiltEmail {
  const shownName = oneLine(input.name, 100) || "there";
  const plan = oneLine(input.planName, 100) || "your plan";
  const when = daysWords(input.daysLeft);
  const subject = `Your plan ends ${when}`;
  const lead = `Your ${plan} plan ends ${when}${input.daysLeft <= 0 ? "" : `, on ${input.endsOn}`}.`;
  const timeLeft = input.daysLeft <= 0 ? "Ends today" : input.daysLeft === 1 ? "1 day" : `${input.daysLeft} days`;
  const rows: [string, string][] = [
    ["Plan", plan],
    ["Time left", timeLeft],
    ["Last day", input.endsOn],
  ];
  // What really changes when a plan ends: see canUseTest and the QBank rules in the README
  const after = [
    "Paid QBank modules, and the Mini and Subject tests (with the answer review and leaderboard of the ones you have taken), close.",
    "Free modules and Grand tests stay open, and so do tests you unlocked one by one.",
  ];
  const renew = "Renew with the same plan before it ends and the new months are added after your current last day, so you lose no days.";

  const text = [
    `Hi ${shownName},`,
    "",
    lead,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    "When your plan ends:",
    ...after.map((line) => `- ${line}`),
    "",
    renew,
    `Renew my plan: ${input.renewUrl}`,
    ...(input.supportEmail ? ["", `Questions? Write to us at ${input.supportEmail}.`] : []),
    "",
    "Team HN QBank",
  ].join("\n");

  const tableRows = rows
    .map(
      ([label, value], index) =>
        `<tr><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#6b7280;width:40%;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#111827;font-weight:bold;vertical-align:top;word-break:break-word;">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  const afterList = after
    .map((line) => `<tr><td style="width:18px;vertical-align:top;padding:0 0 8px 0;font-size:15px;line-height:22px;color:#b45309;">&bull;</td><td style="padding:0 0 8px 0;font-size:15px;line-height:22px;color:#1f2937;">${escapeHtml(line)}</td></tr>`)
    .join("");
  const html = emailShell(
    subject,
    `<h1 style="margin:0 0 12px 0;font-size:22px;line-height:28px;color:#b45309;">${escapeHtml(input.daysLeft <= 0 ? "Your plan ends today" : `Your plan ends ${when}`)}</h1>
<p style="margin:0 0 16px 0;font-size:15px;line-height:22px;color:#1f2937;">Hi ${escapeHtml(shownName)}, ${escapeHtml(lead.charAt(0).toLowerCase() + lead.slice(1))}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #04202a;border-bottom:1px solid #e5e7eb;">${tableRows}</table>
<p style="margin:20px 0 8px 0;font-size:15px;line-height:22px;font-weight:bold;color:#04202a;">When your plan ends</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${afterList}</table>
<p style="margin:8px 0 0 0;font-size:15px;line-height:22px;color:#1f2937;">${escapeHtml(renew)}</p>
${button(input.renewUrl, "Renew my plan")}
${input.supportEmail ? `<p style="margin:24px 0 0 0;font-size:14px;line-height:21px;color:#4b5563;">Questions? Write to us at <a href="mailto:${escapeHtml(input.supportEmail)}" style="color:#0a7e99;">${escapeHtml(input.supportEmail)}</a>.</p>` : ""}
<p style="margin:24px 0 0 0;font-size:15px;line-height:22px;color:#1f2937;">Team HN QBank</p>`,
    "You are receiving this email because the plan on your HN QBank account ends soon.",
  );
  return { subject, text, html };
}

// Sends the "plan expiring soon" email of one student. It is called by plan-reminder.service.ts, which decides who gets it and when, and
// which counts a thrown error as "not sent" (so it is tried again).
export async function sendPlanExpiringEmail(student: { name: string; email: string; planName: string; daysLeft: number; endsOn: string }): Promise<void> {
  const site = studentSiteUrl();
  const email = buildPlanExpiringEmail({
    name: student.name,
    planName: student.planName,
    daysLeft: student.daysLeft,
    endsOn: student.endsOn,
    renewUrl: `${site}/dashboard/plans`,
    dashboardUrl: `${site}/dashboard`,
    supportEmail: process.env.SUPPORT_EMAIL?.trim() || null,
  });
  await sendMail({ to: student.email, ...email }, { description: "plan-expiry reminder" });
}

// ================= Plan expired + renew =================

export interface PlanExpiredEmailInput {
  name: string;
  planName: string;
  // For example 04 Dec 2026
  endedOn: string;
  renewUrl: string;
  dashboardUrl: string;
  supportEmail: string | null;
}

export function buildPlanExpiredEmail(input: PlanExpiredEmailInput): BuiltEmail {
  const shownName = oneLine(input.name, 100) || "there";
  const plan = oneLine(input.planName, 100) || "your plan";
  const subject = "Your plan has ended: renew to keep access";
  const lead = `Your ${plan} plan ended on ${input.endedOn}.`;
  const rows: [string, string][] = [
    ["Plan", plan],
    ["Status", "Expired"],
    ["Ended on", input.endedOn],
  ];
  // Exact access impact from canUseTest and student-practice rules
  const closed = [
    "Paid QBank modules are now locked.",
    "Mini and Subject tests (including answer reviews and leaderboards of past attempts) are now closed.",
    "Free QBank modules, Grand tests, and any tests you unlocked individually stay open.",
  ];
  const renew = "Renew your plan any time to restore full access — all your progress, bookmarks, and test history remain saved.";

  const text = [
    `Hi ${shownName},`,
    "",
    lead,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    "What changed:",
    ...closed.map((line) => `- ${line}`),
    "",
    renew,
    `Renew my plan: ${input.renewUrl}`,
    `Open your dashboard: ${input.dashboardUrl}`,
    ...(input.supportEmail ? ["", `Questions? Write to us at ${input.supportEmail}.`] : []),
    "",
    "Team HN QBank",
  ].join("\n");

  const tableRows = rows
    .map(
      ([label, value], index) =>
        `<tr><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#6b7280;width:40%;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#111827;font-weight:bold;vertical-align:top;word-break:break-word;">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  const closedList = closed
    .map((line) => `<tr><td style="width:18px;vertical-align:top;padding:0 0 8px 0;font-size:15px;line-height:22px;color:#b91c1c;">&bull;</td><td style="padding:0 0 8px 0;font-size:15px;line-height:22px;color:#1f2937;">${escapeHtml(line)}</td></tr>`)
    .join("");
  const html = emailShell(
    subject,
    `<h1 style="margin:0 0 12px 0;font-size:22px;line-height:28px;color:#b91c1c;">Your plan has ended</h1>
<p style="margin:0 0 16px 0;font-size:15px;line-height:22px;color:#1f2937;">Hi ${escapeHtml(shownName)}, ${escapeHtml(lead.charAt(0).toLowerCase() + lead.slice(1))}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #04202a;border-bottom:1px solid #e5e7eb;">${tableRows}</table>
<p style="margin:20px 0 8px 0;font-size:15px;line-height:22px;font-weight:bold;color:#04202a;">What is closed now</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${closedList}</table>
<p style="margin:8px 0 0 0;font-size:15px;line-height:22px;color:#1f2937;">${escapeHtml(renew)}</p>
${button(input.renewUrl, "Renew my plan")}
${input.supportEmail ? `<p style="margin:24px 0 0 0;font-size:14px;line-height:21px;color:#4b5563;">Questions? Write to us at <a href="mailto:${escapeHtml(input.supportEmail)}" style="color:#0a7e99;">${escapeHtml(input.supportEmail)}</a>.</p>` : ""}
<p style="margin:24px 0 0 0;font-size:15px;line-height:22px;color:#1f2937;">Team HN QBank</p>`,
    "You are receiving this email because the plan on your HN QBank account has ended.",
  );
  return { subject, text, html };
}

// Sends the "plan expired + renew" email of one student. Called by plan-reminder.service.ts on expiry (stage 0).
export async function sendPlanExpiredEmail(student: { name: string; email: string; planName: string; endedOn: string }): Promise<void> {
  const site = studentSiteUrl();
  const email = buildPlanExpiredEmail({
    name: student.name,
    planName: student.planName,
    endedOn: student.endedOn,
    renewUrl: `${site}/dashboard/plans`,
    dashboardUrl: `${site}/dashboard`,
    supportEmail: process.env.SUPPORT_EMAIL?.trim() || null,
  });
  await sendMail({ to: student.email, ...email }, { description: "plan-expired email" });
}

// ================= Test unlocked (single test purchased) =================

export interface TestUnlockedEmailInput {
  name: string;
  testTitle: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  questionCount: number;
  marksPerQuestion: number;
  negativeMarking: number;
  negativeRatio: NegativeRatio;
  instructionsUrl: string;
  supportEmail: string | null;
}

export function buildTestUnlockedEmail(input: TestUnlockedEmailInput): BuiltEmail {
  const shownName = oneLine(input.name, 100) || "there";
  const testTitle = oneLine(input.testTitle, 100) || "your test";
  const subject = `You are in: ${oneLine(testTitle, 80)} is unlocked`;
  const totalMarks = Math.round(input.questionCount * input.marksPerQuestion * 100) / 100;
  const marksText =
    input.questionCount > 0
      ? `${totalMarks} marks (${input.questionCount} MCQs × ${input.marksPerQuestion})`
      : `${input.marksPerQuestion} marks per MCQ`;
  const negativeText =
    input.negativeMarking > 0 ? `-${input.negativeMarking} per wrong answer (${input.negativeRatio})` : "None";

  const rows: [string, string][] = [
    ["Test", testTitle],
    ["Schedule", `${input.startsAt} to ${input.endsAt}`],
    ["Duration", `${input.durationMinutes} mins`],
    ["Marks", marksText],
    ["Negative marking", negativeText],
  ];

  const text = [
    `Hi ${shownName},`,
    "",
    `Your test "${testTitle}" is now unlocked. You can review the instructions and take it during the scheduled window.`,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    `Instructions & start test: ${input.instructionsUrl}`,
    ...(input.supportEmail ? ["", `Questions? Write to us at ${input.supportEmail}.`] : []),
    "",
    "Best of luck,",
    "Team HN QBank",
  ].join("\n");

  const tableRows = rows
    .map(
      ([label, value], index) =>
        `<tr><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#6b7280;width:40%;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#111827;font-weight:bold;vertical-align:top;word-break:break-word;">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  const html = emailShell(
    subject,
    `<h1 style="margin:0 0 12px 0;font-size:22px;line-height:28px;color:#04202a;">Your test is unlocked</h1>
<p style="margin:0 0 16px 0;font-size:15px;line-height:22px;color:#1f2937;">Hi ${escapeHtml(shownName)}, <strong>${escapeHtml(testTitle)}</strong> is now unlocked for you.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #04202a;border-bottom:1px solid #e5e7eb;">${tableRows}</table>
${button(input.instructionsUrl, "Read instructions & start")}
${input.supportEmail ? `<p style="margin:24px 0 0 0;font-size:14px;line-height:21px;color:#4b5563;">Questions? Write to us at <a href="mailto:${escapeHtml(input.supportEmail)}" style="color:#0a7e99;">${escapeHtml(input.supportEmail)}</a>.</p>` : ""}
<p style="margin:24px 0 0 0;font-size:15px;line-height:22px;color:#1f2937;">Best of luck,<br>Team HN QBank</p>`,
    "You are receiving this email because you unlocked a test on your HN QBank account.",
  );
  return { subject, text, html };
}

interface UnlockedTestRow extends RowDataPacket {
  name: string;
  email: string;
  title: string;
  durationMinutes: number;
  marksPerQuestion: string;
  negativeRatio: NegativeRatio;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  questionCount: number;
}

// Sends the "test unlocked" email when a student purchases a single test (PayU or demo purchase).
// The caller does not wait for it and ignores a failure.
export async function sendTestUnlockedEmail(studentId: number, testId: number): Promise<void> {
  const [rows] = await pool.query<UnlockedTestRow[]>(
    `SELECT s.name, s.email, t.title, t.duration_minutes AS durationMinutes, t.marks_per_question AS marksPerQuestion,
            t.negative_ratio AS negativeRatio, DATE_FORMAT(t.start_at, '%Y-%m-%dT%H:%i') AS startsAt,
            DATE_FORMAT(t.end_at, '%Y-%m-%dT%H:%i') AS endsAt, t.time_zone AS timeZone, COUNT(q.id) AS questionCount
       FROM students s
       JOIN tests t ON t.id = ?
       LEFT JOIN test_series_questions q ON q.test_id = t.id
      WHERE s.id = ? AND t.status <> 'draft'
      GROUP BY s.id, s.name, s.email, t.id, t.title, t.duration_minutes, t.marks_per_question, t.negative_ratio, t.start_at, t.end_at, t.time_zone
      LIMIT 1`,
    [testId, studentId],
  );
  const row = rows[0];
  if (!row) return;

  const marksPerQuestion = Number(row.marksPerQuestion);
  const timeZone = normalizeTimeZone(row.timeZone);
  const email = buildTestUnlockedEmail({
    name: row.name,
    testTitle: row.title,
    startsAt: formatWallTimeWithZone(row.startsAt, timeZone),
    endsAt: formatWallTimeWithZone(row.endsAt, timeZone),
    durationMinutes: row.durationMinutes,
    questionCount: Number(row.questionCount),
    marksPerQuestion,
    negativeMarking: negativeFor(marksPerQuestion, row.negativeRatio),
    negativeRatio: row.negativeRatio,
    instructionsUrl: `${studentSiteUrl()}/dashboard/test-series/instructions?id=${testId}`,
    supportEmail: process.env.SUPPORT_EMAIL?.trim() || null,
  });
  await sendMail({ to: row.email, ...email }, { description: "test-unlocked email" });
}
