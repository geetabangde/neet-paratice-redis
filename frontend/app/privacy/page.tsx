import type { Metadata } from "next";
import PageFrame from "@/components/layout/PageFrame";
import PolicyPage, { type PolicySection } from "@/components/sections/PolicyPage";

export const metadata: Metadata = {
  title: "Privacy Policy | HN QBank",
  description: "How HN QBank collects, uses, and protects student account, practice, and payment data.",
};

const SECTIONS: PolicySection[] = [
  {
    title: "1. Information We Collect",
    paragraphs: [
      "We collect only the information needed to run your study account, verify logins, track your learning analytics, and deliver purchase notifications.",
    ],
    bullets: [
      "Account details: Full name, 10-digit mobile number, and email address.",
      "Study & performance data: QBank answers, bookmarked questions, custom modules, test attempts, scores, and ranks.",
      "Transaction records: Plan/test purchased, amount, order/transaction ID, gateway reference, and payment status.",
    ],
  },
  {
    title: "2. Payment Information Security",
    paragraphs: [
      "HN QBank does not collect or store your credit/debit card numbers, CVV, UPI PIN, or net-banking passwords.",
      "All online payments are processed on PayU's secure hosted checkout page. Our servers only store order IDs, amounts, status, and payment references needed to unlock your plan and issue receipts.",
    ],
  },
  {
    title: "3. How We Use Your Information",
    paragraphs: ["Your data is used to:"],
    bullets: [
      "Authenticate your login via OTP and keep your account secure.",
      "Display your progress, subject accuracy, weak topics, scores, and test leaderboard rank.",
      "Send transactional emails such as welcome messages, payment receipts, plan activation notices, and plan expiry reminders.",
    ],
  },
  {
    title: "4. Data Sharing & Third-Party Services",
    paragraphs: [
      "We do not sell or rent student personal data to third parties. Information is shared only with essential infrastructure providers strictly required to operate the service (such as our SMS OTP provider, transactional email server, and PayU for payments).",
    ],
  },
  {
    title: "5. Data Retention & Security",
    paragraphs: [
      "We implement industry-standard security measures including encrypted transport (HTTPS), hashed session tokens, rate limiting, and access controls to safeguard student accounts.",
    ],
  },
  {
    title: "6. Contact & Data Requests",
    paragraphs: [
      "You can update your name and email address anytime from your Dashboard Profile. For privacy questions or account-related support, contact us at info@hn.askinnovations-dev.com.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <PageFrame>
      <PolicyPage
        title="Privacy Policy"
        subtitle="How HN QBank collects, uses, and safeguards your personal and study data."
        updatedAt="05 Dec 2026"
        sections={SECTIONS}
      />
    </PageFrame>
  );
}
