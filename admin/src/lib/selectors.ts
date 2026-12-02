import type { MockTest, Module, QuestionCounts, TestResult, Topic } from "@/types";

// Small calculations that are used on more than one page

export function indexById<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

export function subjectStats(subjectId: string, modules: Module[], topics: Topic[], counts: QuestionCounts) {
  return {
    totalModules: modules.filter((m) => m.subjectId === subjectId).length,
    totalTopics: topics.filter((t) => t.subjectId === subjectId).length,
    totalQuestions: counts.bySubject[subjectId] ?? 0,
  };
}

export function topicQuestionCount(topicId: string, counts: QuestionCounts): number {
  return counts.byTopic[topicId] ?? 0;
}

export function testTotals(test: MockTest) {
  const totalQuestions = test.questionCount;
  return { totalQuestions, totalMarks: totalQuestions * test.marksPerQuestion };
}

// Share of attempted questions that were answered correctly, in percent
export function resultAccuracy(result: Pick<TestResult, "correct" | "incorrect">): number {
  const attempted = result.correct + result.incorrect;
  return attempted === 0 ? 0 : Math.round((result.correct / attempted) * 100);
}

// Colour band for a percentage, used by progress bars and badges
export function scoreTone(percent: number): "green" | "amber" | "red" {
  if (percent >= 70) return "green";
  if (percent >= 50) return "amber";
  return "red";
}
