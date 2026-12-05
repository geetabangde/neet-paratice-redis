import type { Metadata } from "next";
import PageFrame from "@/components/layout/PageFrame";
import PolicyPage, { type PolicySection } from "@/components/sections/PolicyPage";

export const metadata: Metadata = {
  title: "Terms of Use | HN QBank",
  description: "Terms of Use governing access to HN QBank question banks, test series, and subscriptions.",
};

const SECTIONS: PolicySection[] = [
  {
    title: "1. Acceptance of Terms",
    paragraphs: [
      "By creating an account, browsing, or purchasing any plan or single test on HN QBank, you agree to be bound by these Terms of Use and our Privacy and Refund policies.",
      "If you do not agree with any part of these terms, please do not use the platform.",
    ],
  },
  {
    title: "2. Account Registration & Usage",
    paragraphs: [
      "Access to QBank modules, Custom Modules, Bookmarks, Analytics, and the Test Series requires a registered student account using your valid name, 10-digit mobile number (verified via OTP), and email address.",
    ],
    bullets: [
      "Each account is strictly for individual personal exam preparation and may not be shared, transferred, or resold.",
      "We reserve the right to suspend or deactivate accounts involved in suspicious sharing, automated scraping, or misuse.",
    ],
  },
  {
    title: "3. Subscriptions, Free Trial & Test Access",
    paragraphs: [
      "HN QBank offers Free Trial modules and free Grand Tests alongside paid PRO plans (1, 3, or 6 Months) and paid Single Test unlocks.",
    ],
    bullets: [
      "PRO subscription plans unlock all paid QBank modules, Custom Modules, Bookmarks, and Mini/Subject Tests for the duration specified at checkout.",
      "Once a paid subscription expires, access to paid QBank modules and paid Test Series tests (including answer review and retakes for paid content) ends automatically until renewed.",
      "Single Test purchases unlock the chosen test individually without an expiry date for your account.",
    ],
  },
  {
    title: "4. Intellectual Property & Non-Disclosure",
    paragraphs: [
      "All questions, clinical vignettes, images, explanations, test series papers, and platform software on HN QBank are the intellectual property of HN QBank.",
    ],
    bullets: [
      "You may not copy, screenshot in bulk, record, publish, redistribute, or commercially exploit any question, image, or explanation.",
      "Test Series exams are additionally subject to the Non-Disclosure Agreement accepted before starting each test.",
    ],
  },
  {
    title: "5. Payments & Pricing",
    paragraphs: [
      "All prices are listed in Indian Rupees (INR). Online payments are processed securely through PayU (or an authorized payment gateway shown at checkout). Access is granted only after payment confirmation.",
    ],
  },
  {
    title: "6. Disclaimer & Limitation of Liability",
    paragraphs: [
      "HN QBank content is designed strictly for medical exam preparation and educational practice. While we strive for high academic accuracy, content is not a substitute for clinical judgement or official exam notifications.",
    ],
  },
  {
    title: "7. Contact & Governing Law",
    paragraphs: [
      "These terms are governed by the laws of India. For questions regarding these Terms of Use, please email us at info@hn.askinnovations-dev.com.",
    ],
  },
];

export default function TermsPage() {
  return (
    <PageFrame>
      <PolicyPage
        title="Terms of Use"
        subtitle="Rules and guidelines for using HN QBank, QBank modules, and Test Series."
        updatedAt="05 Dec 2026"
        sections={SECTIONS}
      />
    </PageFrame>
  );
}
