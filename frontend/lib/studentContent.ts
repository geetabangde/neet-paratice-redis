// What a signed-in student can read from the backend: subjects, and inside them modules and topics.
// The order is subject > module > topic.

import { API_URL, apiDelete, apiGet, apiPost, apiPut, type ApiResult } from "@/lib/api";

export interface DashSubject {
  id: number;
  name: string;
  // Used in the address: /dashboard/<slug>
  slug: string;
  description: string;
  // Only active modules and topics count, and only published questions
  moduleCount: number;
  topicCount: number;
  questionCount: number;
  // How many of those questions this student has answered
  answeredCount: number;
}

export interface DashTopic {
  id: number;
  name: string;
  // The topic's own picture (questionImageUrl(token)), uploaded in the admin panel, or null
  imageToken: string | null;
  durationMinutes: number;
  questionCount: number;
  answeredCount: number;
}

export interface DashModule {
  id: number;
  name: string;
  // The module's own picture (questionImageUrl(token)), uploaded in the admin panel, or null
  imageToken: string | null;
  // Free for every student (the admin sets it)
  isFree: boolean;
  // Not free, and this student has no All Access plan: the topics show a lock and cannot be practised
  locked: boolean;
  questionCount: number;
  answeredCount: number;
  topics: DashTopic[];
}

export function fetchSubjects(token: string): Promise<ApiResult<{ subjects: DashSubject[] }>> {
  return apiGet<{ subjects: DashSubject[] }>("/api/student/subjects", token);
}

export function fetchSubjectWithModules(token: string, slug: string): Promise<ApiResult<{ subject: DashSubject; modules: DashModule[] }>> {
  return apiGet<{ subject: DashSubject; modules: DashModule[] }>(`/api/student/subjects/${encodeURIComponent(slug)}`, token);
}

// ---- Practice ---------------------------------------------------------------------------

export type Letter = "A" | "B" | "C" | "D";

// A question as the student first sees it. The right answer and the explanation are not here on purpose:
// the server sends them only after an answer was submitted.
export interface PracticeQuestion {
  id: number;
  text: string;
  type: "single" | "multiple";
  options: Record<Letter, string>;
  // Token of the question's image, or null when it has none. The picture is at questionImageUrl(token).
  imageToken: string | null;
  // Has this student bookmarked the question?
  bookmarked: boolean;
  // The options the student chose the last time they answered it. Only the topic practice sends it, and only for a question that was answered.
  previous?: Letter[];
}

// Where the picture of a question is shown from. It needs no login, so a plain <img> can load it.
export const questionImageUrl = (token: string): string => `${API_URL}/api/images/${token}`;

export interface PracticeTopic {
  id: number;
  name: string;
  moduleName: string;
  subjectName: string;
  subjectSlug: string;
  durationMinutes: number;
  durationSeconds?: number;
}

// What the server says after marking an answer
export interface AnswerFeedback {
  isCorrect: boolean;
  correct: Letter[];
  explanation: string;
  reference: string;
  // For each option, the share of students (in percent) who chose it
  percents: Record<Letter, number>;
}

export function fetchTopicQuestions(token: string, topicId: string): Promise<ApiResult<{ topic: PracticeTopic; questions: PracticeQuestion[] }>> {
  return apiGet<{ topic: PracticeTopic; questions: PracticeQuestion[] }>(`/api/student/topics/${encodeURIComponent(topicId)}/questions`, token);
}

// The server marks the answer and saves it
export function submitAnswer(token: string, questionId: number, selected: Letter[]): Promise<ApiResult<AnswerFeedback>> {
  return apiPost<AnswerFeedback>(`/api/student/questions/${questionId}/answer`, { selected }, token);
}

// The right answer and the explanation of a question the student did not answer, for the review at the end of a session
export interface RevealedAnswer {
  correct: Letter[];
  explanation: string;
  reference: string;
  percents: Record<Letter, number>;
}

// What the student answered before, with what the server says about it. A topic that is opened again shows these answers filled in.
export type PreviousAnswers = Record<number, { selected: Letter[]; feedback: AnswerFeedback }>;

// The topic and its questions, and the answers the student gave on an earlier visit (the right answers and explanations of those
// come from the same server call the review uses). If those cannot be fetched, the topic simply opens as new.
export async function fetchTopicPractice(
  token: string,
  topicId: string,
): Promise<ApiResult<{ topic: PracticeTopic; questions: PracticeQuestion[]; previousAnswers: PreviousAnswers }>> {
  const result = await fetchTopicQuestions(token, topicId);
  if (!result.ok) return result;
  const earlier = result.data.questions.filter((q) => q.previous !== undefined && q.previous.length > 0);
  const previousAnswers: PreviousAnswers = {};
  if (earlier.length > 0) {
    const revealed = await revealAnswers(token, earlier.map((q) => q.id));
    if (revealed.ok) {
      for (const q of earlier) {
        const known = revealed.data.answers[String(q.id)];
        const selected = q.previous;
        if (!known || !selected) continue;
        const isCorrect = known.correct.length === selected.length && known.correct.every((letter) => selected.includes(letter));
        previousAnswers[q.id] = { selected, feedback: { isCorrect, correct: known.correct, explanation: known.explanation, reference: known.reference, percents: known.percents } };
      }
    }
  }
  return { ok: true, message: result.message, data: { ...result.data, previousAnswers } };
}

export function revealAnswers(token: string, questionIds: number[]): Promise<ApiResult<{ answers: Record<string, RevealedAnswer> }>> {
  return apiPost<{ answers: Record<string, RevealedAnswer> }>("/api/student/questions/reveal", { ids: questionIds }, token);
}

// ---- Custom module -------------------------------------------------------------------------

export interface PickerModule {
  id: number;
  name: string;
  // Not free, and this student has no All Access plan: it cannot be chosen
  locked: boolean;
  // Published questions in it
  questionCount: number;
}

export interface PickerSubject {
  id: number;
  name: string;
  slug: string;
  modules: PickerModule[];
}

export interface CustomModuleRequest {
  count: number;
  difficulty: "easy" | "medium" | "hard";
  source: "all" | "qbank" | "bookmarked" | "graded";
  // For source "qbank": which of the student's own questions to use
  qbank: { attempted: boolean; incorrect: boolean; unattempted: boolean };
  // For source "graded": which of the questions of the tests the student handed in to use, by the student's own result in the test
  graded: { correct: boolean; incorrect: boolean; unanswered: boolean };
  // Not used for source "graded" (a test question has no module)
  moduleIds: number[];
}

export interface CustomModuleSummary {
  id: number;
  title: string;
  // The questions the module got
  questionCount: number;
  // The questions that matched the choices. It is less than asked for when there are not enough.
  matching: number;
}

export function fetchCustomOptions(token: string): Promise<ApiResult<{ subjects: PickerSubject[] }>> {
  return apiGet<{ subjects: PickerSubject[] }>("/api/student/custom-module/options", token);
}

// The server picks the questions at random and saves the module
export function createCustomModule(token: string, request: CustomModuleRequest): Promise<ApiResult<{ module: CustomModuleSummary }>> {
  return apiPost<{ module: CustomModuleSummary }>("/api/student/custom-modules", request, token);
}

// kind: "qbank" (questions of the QBank) or "graded" (questions of tests the student handed in)
export function fetchCustomModule(token: string, id: string): Promise<ApiResult<{ module: { id: number; title: string; kind: "qbank" | "graded" }; questions: PracticeQuestion[] }>> {
  return apiGet<{ module: { id: number; title: string; kind: "qbank" | "graded" }; questions: PracticeQuestion[] }>(`/api/student/custom-modules/${encodeURIComponent(id)}`, token);
}

// ---- Bookmarks -------------------------------------------------------------------------------

// The bookmarks page shows one card per module that has bookmarked questions
export interface BookmarkGroup {
  moduleId: number;
  moduleName: string;
  subjectId: number;
  subjectName: string;
  subjectSlug: string;
  count: number;
}

export function fetchBookmarks(token: string): Promise<ApiResult<{ bookmarks: BookmarkGroup[] }>> {
  return apiGet<{ bookmarks: BookmarkGroup[] }>("/api/student/bookmarks", token);
}

export function fetchBookmarkedModule(
  token: string,
  moduleId: string,
): Promise<ApiResult<{ module: { id: number; name: string; subjectName: string; subjectSlug: string }; questions: PracticeQuestion[] }>> {
  return apiGet<{ module: { id: number; name: string; subjectName: string; subjectSlug: string }; questions: PracticeQuestion[] }>(
    `/api/student/bookmarks/modules/${encodeURIComponent(moduleId)}`,
    token,
  );
}

export function addBookmark(token: string, questionId: number): Promise<ApiResult<null>> {
  return apiPut<null>(`/api/student/bookmarks/${questionId}`, token);
}

export function removeBookmark(token: string, questionId: number): Promise<ApiResult<null>> {
  return apiDelete<null>(`/api/student/bookmarks/${questionId}`, token);
}

// ---- Test Series -----------------------------------------------------------------------------

export type TestKind = "grand" | "mini" | "subject";

export interface SeriesTest {
  id: number;
  title: string;
  kind: TestKind;
  pattern: "NEET" | "INICET";
  // YYYY-MM-DDTHH:mm in timeZone, plus exact ISO-8601 UTC instants
  startAt: string;
  endAt: string;
  timeZone?: string;
  timeZoneLabel?: string;
  startAtIso?: string;
  endAtIso?: string;
  questionCount: number;
  durationMinutes: number;
  status: "published" | "completed";
  // A test that is not free (Mini and Subject tests) is locked until the student has an All Access plan or unlocks that test
  locked: boolean;
  // True when the student has already submitted this test
  attempted?: boolean;
}

// singleTestPrice: what unlocking one test costs (null = that is not offered)
export function fetchSeriesTests(token: string): Promise<ApiResult<{ tests: SeriesTest[]; singleTestPrice: number | null; paymentMode: PaymentMode }>> {
  return apiGet<{ tests: SeriesTest[]; singleTestPrice: number | null; paymentMode: PaymentMode }>("/api/student/tests", token);
}

// ---- Taking a test ---------------------------------------------------------------------------

export interface SavedTestAnswer {
  selected: Letter[];
  marked: boolean;
}

export interface TestResultData {
  score: number;
  totalMarks: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  total: number;
  // Place among the students who finished the test (1 = best), and how many finished it
  position: number;
  finishedBy: number;
}

export interface TestReviewItem {
  questionId: number;
  selected: Letter[];
  correct: Letter[];
  isCorrect: boolean;
  explanation: string;
  reference: string;
}

// A part of the test (Part A, Part B ...). The parts run one after the other, each for its own time: the student cannot go to
// the next part until the time of the part he is in runs out, and cannot go back to a part that is over.
export interface AttemptSection {
  id: number;
  name: string;
  instructions: string;
  durationMinutes: number;
  questionCount: number;
  status: "finished" | "current" | "upcoming";
  // Seconds left in the part that is running (0 for the others)
  secondsLeft: number;
  // Seconds until an upcoming part starts (0 for the others)
  startsInSeconds: number;
}

export interface TestAttemptData {
  id: number;
  testId: number;
  title: string;
  durationMinutes: number;
  marksPerQuestion: number;
  negativeMarking: number;
  negativeRatio?: "1/3" | "1/4";
  status: "running" | "submitted";
  // Counted by the server, so closing the page does not stop the clock
  secondsLeft: number;
  // Empty when the test has no parts: one timer for the whole test
  sections: AttemptSection[];
  // imageToken: the question's picture (questionImageUrl(token)), or null. sectionId: its part, or null.
  questions: { id: number; text: string; type: "single" | "multiple"; options: Record<Letter, string>; imageToken: string | null; sectionId: number | null }[];
  // Keyed by question id
  answers: Record<string, SavedTestAnswer>;
  // Only after the test is submitted
  result?: TestResultData;
  review?: TestReviewItem[];
  // True when the test is over but the answer review is not given: the test is not free and the student's plan has ended
  reviewLocked?: boolean;
}

// One line of a test's leaderboard. Students with equal marks share a rank.
export interface LeaderboardLine {
  rank: number;
  // Other students: first name and one letter ("Rahul S."). The student's own line has the full name.
  name: string;
  score: number;
  totalMarks: number;
  correct: number;
  incorrect: number;
  timeTakenMinutes: number;
  isYou: boolean;
}

export interface TestLeaderboard {
  testTitle: string;
  // How many students handed in the test
  finishedBy: number;
  // The best students
  entries: LeaderboardLine[];
  // The student's own line (also when it is in the list above)
  you: LeaderboardLine;
}

// Only for a test the student has handed in and may still use (a free test, or a paid one during a plan)
export function fetchTestLeaderboard(token: string, testId: number): Promise<ApiResult<{ leaderboard: TestLeaderboard }>> {
  return apiGet<{ leaderboard: TestLeaderboard }>(`/api/student/tests/${testId}/leaderboard`, token);
}

// Starts the test, or gives back the attempt that already exists (a reload does not restart the clock)
export function startTestAttempt(token: string, testId: string): Promise<ApiResult<{ attempt: TestAttemptData }>> {
  return apiPost<{ attempt: TestAttemptData }>(`/api/student/tests/${encodeURIComponent(testId)}/attempt`, {}, token);
}

// The attempt as the server has it now: which part is running and how long it has left
export function fetchTestAttempt(token: string, attemptId: number): Promise<ApiResult<{ attempt: TestAttemptData }>> {
  return apiGet<{ attempt: TestAttemptData }>(`/api/student/attempts/${attemptId}`, token);
}

export function saveTestAnswer(token: string, attemptId: number, questionId: number, answer: SavedTestAnswer): Promise<ApiResult<null>> {
  return apiPut<null>(`/api/student/attempts/${attemptId}/answers/${questionId}`, token, answer);
}

export function submitTestAttempt(token: string, attemptId: number): Promise<ApiResult<{ attempt: TestAttemptData }>> {
  return apiPost<{ attempt: TestAttemptData }>(`/api/student/attempts/${attemptId}/submit`, {}, token);
}

// ---- Plans -----------------------------------------------------------------------------------

export interface CurrentPlan {
  name: string;
  price: number;
  // YYYY-MM-DD, or null when the plan never runs out
  expiresAt: string | null;
  // false once the expiry date has passed
  active: boolean;
  // The test clicked when this plan was activated (if any)
  sourceTestTitle?: string | null;
}

export interface UnlockedTest {
  id: number;
  title: string;
}

// The plan the student has now (plan is null when there is none) and any single tests unlocked
export function fetchMyPlan(token: string): Promise<ApiResult<{ plan: CurrentPlan | null; unlockedTests?: UnlockedTest[] }>> {
  return apiGet<{ plan: CurrentPlan | null; unlockedTests?: UnlockedTest[] }>("/api/student/plan", token);
}

// How paying works on this server: demo (no money, the plan starts at once), payu (the PayU page) or off
export type PaymentMode = "demo" | "payu" | "off";

// The signed form that sends the browser to PayU's payment page (see goToPayu in lib/payu.ts)
export interface PaymentForm {
  action: string;
  fields: Record<string, string>;
}

// Buys a plan for some months. In demo mode the server takes no money and activates it at once (plan). With PayU the answer is
// the form that sends the student to PayU (payment), and the plan starts when PayU confirms.
// Only the name of the plan is sent: the server uses the price and the months saved with the plan
export function purchasePlan(token: string, plan: string, testId?: number): Promise<ApiResult<{ plan?: CurrentPlan; payment?: PaymentForm }>> {
  return apiPost<{ plan?: CurrentPlan; payment?: PaymentForm }>("/api/student/plan/purchase", testId ? { plan, testId } : { plan }, token);
}

// What became of one payment (the page the student lands on after PayU asks this)
export interface PaymentView {
  txnid: string;
  // created = PayU has not confirmed yet
  status: "created" | "success" | "failed";
  kind: "plan" | "test";
  amount: number;
  // The name of the plan, or the title of the test
  title: string;
  message: string;
  plan: CurrentPlan | null;
}

export function fetchPayment(token: string, txnid: string): Promise<ApiResult<{ payment: PaymentView }>> {
  return apiGet<{ payment: PaymentView }>(`/api/student/payments/${encodeURIComponent(txnid)}`, token);
}

// ---- Plans a student can buy and unlocking one test ------------------------------------------------

export interface PlanOffer {
  id: number;
  name: string;
  price: number;
  // all_access: the whole QBank and every test for durationMonths months. single_test: unlocks one test (durationMonths is 0).
  kind: "all_access" | "single_test";
  durationMonths: number;
  features: string[];
}

export function fetchPlanOffers(token: string): Promise<ApiResult<{ plans: PlanOffer[]; paymentMode: PaymentMode }>> {
  return apiGet<{ plans: PlanOffer[]; paymentMode: PaymentMode }>("/api/student/plans", token);
}

// Unlocks one test that is not free, for the price of the single-test plan. In demo mode it is unlocked at once (price); with PayU
// the answer is the form that sends the student to PayU (payment).
export function unlockTest(token: string, testId: number): Promise<ApiResult<{ price?: number; payment?: PaymentForm }>> {
  return apiPost<{ price?: number; payment?: PaymentForm }>(`/api/student/tests/${testId}/unlock`, {}, token);
}

// ---- How many questions a custom module could have ---------------------------------------------------

export interface DifficultyCounts {
  easy: number;
  medium: number;
  hard: number;
}

// For one module: its questions by difficulty, for each kind of source the student can choose.
// attempted / incorrect / unattempted are the three QBank filters (answered right, answered wrong, not answered yet).
export interface CustomCounts {
  all: DifficultyCounts;
  attempted: DifficultyCounts;
  incorrect: DifficultyCounts;
  unattempted: DifficultyCounts;
  bookmarked: DifficultyCounts;
}

// The questions of the tests the student handed in, by the student's own result in the test (they have no module)
export interface GradedCounts {
  correct: number;
  incorrect: number;
  unanswered: number;
  // How many tests the student has handed in
  tests: number;
}

// Asked once when the form opens; the form works out the rest from it (keys are module ids)
export function fetchCustomCounts(token: string): Promise<ApiResult<{ modules: Record<string, CustomCounts>; graded: GradedCounts }>> {
  return apiGet<{ modules: Record<string, CustomCounts>; graded: GradedCounts }>("/api/student/custom-modules/counts", token);
}

// Answering and revealing the questions of a graded module (questions of tests): same as for QBank questions, other addresses
export function submitTestAnswer(token: string, testQuestionId: number, selected: Letter[]): Promise<ApiResult<AnswerFeedback>> {
  return apiPost<AnswerFeedback>(`/api/student/test-questions/${testQuestionId}/answer`, { selected }, token);
}

export function revealTestAnswers(token: string, testQuestionIds: number[]): Promise<ApiResult<{ answers: Record<string, RevealedAnswer> }>> {
  return apiPost<{ answers: Record<string, RevealedAnswer> }>("/api/student/test-questions/reveal", { ids: testQuestionIds }, token);
}

// ---- Student performance analytics ------------------------------------------------------------------

export interface StudentAnalyticsSummary {
  qbankAttempted: number;
  qbankCorrect: number;
  qbankAccuracy: number;
  qbankTotalQuestions: number;
  qbankProgress: number;
  testsAttempted: number;
  averageTestPercent: number;
  bestTestPercent: number;
  bookmarksCount: number;
}

export interface StudentSubjectAnalytics {
  subjectId: number;
  name: string;
  slug: string;
  totalQuestions: number;
  attempted: number;
  correct: number;
  accuracy: number;
  progress: number;
}

export interface StudentDifficultyAnalytics {
  level: "easy" | "medium" | "hard";
  label: string;
  attempted: number;
  correct: number;
  accuracy: number;
}

export interface StudentWeakTopic {
  topicId: number;
  topicName: string;
  moduleName: string;
  subjectName: string;
  subjectSlug: string;
  attempted: number;
  correct: number;
  accuracy: number;
  locked: boolean;
}

export interface StudentTestHistoryItem {
  attemptId: number;
  testId: number;
  title: string;
  kind: TestKind;
  pattern: "NEET" | "INICET";
  totalMarks: number;
  completedAt: string;
  timeTakenMinutes: number;
  // The result is null when the test is locked (canReview false): the plan that opened it has ended
  score: number | null;
  percent: number | null;
  correct: number | null;
  incorrect: number | null;
  unattempted: number | null;
  rank: number | null;
  finishedBy: number | null;
  canReview: boolean;
}

export interface StudentAnalytics {
  summary: StudentAnalyticsSummary;
  subjectPerformance: StudentSubjectAnalytics[];
  difficultyAccuracy: StudentDifficultyAnalytics[];
  weakTopics: StudentWeakTopic[];
  testHistory: StudentTestHistoryItem[];
}

export function fetchStudentAnalytics(token: string): Promise<ApiResult<{ analytics: StudentAnalytics }>> {
  return apiGet<{ analytics: StudentAnalytics }>("/api/student/analytics", token);
}
