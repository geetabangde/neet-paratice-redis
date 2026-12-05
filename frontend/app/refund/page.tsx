import type { Metadata } from "next";
import PageFrame from "@/components/layout/PageFrame";
import PolicyPage, { type PolicySection } from "@/components/sections/PolicyPage";

export const metadata: Metadata = {
  title: "Refund & Cancellation Policy | HN QBank",
  description: "Refund, duplicate payment, and cancellation rules for HN QBank plans and Single Test unlocks.",
};

const SECTIONS: PolicySection[] = [
  {
    title: "1. Digital Subscription & Single Test Policy",
    paragraphs: [
      "All HN QBank PRO subscription plans and Single Test unlocks provide instant digital access to MCQs, Test Series exams, answers, and detailed explanations upon payment confirmation.",
      "Because digital access is delivered immediately, completed purchases are generally non-refundable and non-transferable once the plan or test is activated on your account.",
      "We encourage students to try our Free Trial modules and Free Grand Tests before purchasing a paid plan.",
    ],
  },
  {
    title: "2. Eligible Refund Cases",
    paragraphs: [
      "A full or partial refund will be issued in the following verified cases:",
    ],
    bullets: [
      "Duplicate Payment: You were accidentally charged more than once for the same plan or test order.",
      "Failed Order with Bank Debit: Money was debited from your bank account/UPI/card, but the payment stayed failed/pending and the plan or test was not activated (and was not automatically reversed by your bank).",
    ],
  },
  {
    title: "3. Cancellation & No Auto-Renewal",
    paragraphs: [
      "HN QBank does not auto-charge your card or UPI at the end of a subscription period. Your PRO plan automatically ends on its expiry date, so you do not need to cancel anything to stop future charges.",
    ],
  },
  {
    title: "4. How to Request a Refund",
    paragraphs: [
      "If you experienced a duplicate debit or unactivated paid transaction, please write to info@hn.askinnovations-dev.com within 7 days of the transaction with the following details:",
    ],
    bullets: [
      "Registered Name, Email Address, and 10-digit Mobile Number",
      "Transaction / Order ID (txnid) and PayU Payment ID (if available)",
      "Transaction Date, Amount, and bank/UPI debit screenshot",
    ],
  },
  {
    title: "5. Refund Processing Timeline",
    paragraphs: [
      "Once verified with our payment gateway (PayU), approved refunds are initiated to your original payment method (UPI, card, or bank account) and typically reflect within 5–7 business days depending on your bank.",
    ],
  },
];

export default function RefundPage() {
  return (
    <PageFrame>
      <PolicyPage
        title="Refund & Cancellation Policy"
        subtitle="Clear guidelines on digital plan purchases, cancellations, and duplicate/failed payment refunds."
        updatedAt="05 Dec 2026"
        sections={SECTIONS}
      />
    </PageFrame>
  );
}
