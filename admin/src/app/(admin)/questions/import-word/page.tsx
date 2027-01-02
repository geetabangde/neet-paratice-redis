import type { Metadata } from "next";
import { QuestionImportWord } from "@/components/questions/question-import-word";

export const metadata: Metadata = {
  title: "Import from Word",
};

export default function ImportQuestionsFromWordPage() {
  return <QuestionImportWord />;
}
