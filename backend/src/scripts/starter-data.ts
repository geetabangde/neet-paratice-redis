// The starter content shared by the seed scripts and the SQL export.
import type { PlanInput } from "../services/plan.service";

export const STARTER_SUBJECTS: [name: string, icon: string, description: string][] = [
  ["Anatomy", "bone", "Gross anatomy, embryology, histology and neuroanatomy."],
  ["Physiology", "activity", "Body systems, nerve and muscle physiology and homeostasis."],
  ["Biochemistry", "flask", "Metabolism, enzymes, molecular biology and clinical biochemistry."],
  ["Pathology", "microscope", "General and systemic pathology with haematology."],
  ["Pharmacology", "pill", "General pharmacology, autonomic drugs and chemotherapy."],
  ["Microbiology", "dna", "Bacteriology, virology, immunology and general microbiology."],
  ["Community Medicine", "heart", "Epidemiology, biostatistics, preventive and social medicine."],
  ["Ophthalmology", "eye", "Eye anatomy, refractive errors and common eye diseases."],
  ["Anaesthesia", "syringe", "General and regional anaesthesia and perioperative care."],
  ["Psychiatry", "brain", "Mood and psychotic disorders and psychiatric management."],
];

export const STARTER_PLANS: PlanInput[] = [
  {
    name: "Free Trial",
    price: 0,
    durationMonths: 1,
    kind: "all_access",
    status: "active",
    features: ["Sample modules in every subject", "Answers with explanations", "Free tests"],
  },
  {
    name: "Single Test",
    price: 29,
    durationMonths: 0,
    kind: "single_test",
    status: "active",
    features: ["Unlocks 1 test that is not free", "You choose the test", "Answers and explanations of that test"],
  },
  {
    name: "All Access 1 Month",
    price: 129,
    durationMonths: 1,
    kind: "all_access",
    status: "active",
    features: ["Full access to QBank and Test Series", "Every test unlocked, free or not", "Valid for 1 month"],
  },
  {
    name: "All Access 3 Months",
    price: 360,
    durationMonths: 3,
    kind: "all_access",
    status: "active",
    features: ["Full access to QBank and Test Series", "Every test unlocked, free or not", "Valid for 3 months"],
  },
  {
    name: "All Access 6 Months",
    price: 599,
    durationMonths: 6,
    kind: "all_access",
    status: "active",
    features: ["Full access to QBank and Test Series", "Every test unlocked, free or not", "Valid for 6 months"],
  },
];

