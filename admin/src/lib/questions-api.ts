import { apiRequest, type ApiResult } from "@/lib/api";
import type { Question, QuestionCounts } from "@/types";

// What the backend sends: the same question, but with numeric ids (and null while a draft has no subject or topic)
interface ApiQuestion extends Omit<Question, "id" | "subjectId" | "topicId"> {
  id: number;
  subjectId: number | null;
  topicId: number | null;
}

// The admin panel keeps ids as strings, and "" means "not chosen yet". Convert once, here.
function toQuestion(question: ApiQuestion): Question {
  return {
    ...question,
    id: String(question.id),
    subjectId: question.subjectId === null ? "" : String(question.subjectId),
    topicId: question.topicId === null ? "" : String(question.topicId),
  };
}

// What the form sends. createdAt is set by the database.
export type QuestionFields = Omit<Question, "id" | "createdAt">;

function toApiBody(fields: QuestionFields) {
  return { ...fields, subjectId: fields.subjectId || null, topicId: fields.topicId || null };
}

async function mapQuestion(request: Promise<ApiResult<{ question: ApiQuestion }>>): Promise<ApiResult<Question>> {
  const result = await request;
  return result.ok ? { ok: true, data: toQuestion(result.data.question) } : result;
}

// What the Question Bank asks for: one page, and the search and filters that run on the server. "all" and "" mean no filter.
export interface QuestionListParams {
  page: number;
  pageSize: number;
  search: string;
  subjectId: string;
  topicId: string;
  difficulty: string;
  type: string;
  status: string;
}

export interface QuestionPage {
  questions: Question[];
  // How many questions match the filters in all, not only on this page
  total: number;
  // The page the server returned. It can be lower than the one asked for, when that page no longer exists.
  page: number;
  pageSize: number;
  // How many match every filter except the status, for the All / Published / Drafts tabs
  counts: { all: number; published: number; draft: number };
}

// One page of the question bank. Search, filters and paging are done by the database, so this stays fast for any bank size.
export async function fetchQuestionPage(params: QuestionListParams): Promise<ApiResult<QuestionPage>> {
  const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) });
  const term = params.search.trim();
  if (term) query.set("search", term);
  for (const key of ["subjectId", "topicId", "difficulty", "type", "status"] as const) {
    if (params[key] && params[key] !== "all") query.set(key, params[key]);
  }
  const result = await apiRequest<Omit<QuestionPage, "questions"> & { questions: ApiQuestion[] }>(`/api/admin/questions?${query}`);
  return result.ok ? { ok: true, data: { ...result.data, questions: result.data.questions.map(toQuestion) } } : result;
}

// One question by its id (the edit page opens the question it needs, not the whole bank)
export async function fetchQuestion(id: string): Promise<ApiResult<Question>> {
  return mapQuestion(apiRequest(`/api/admin/questions/${encodeURIComponent(id)}`));
}

// Totals for the dashboard and the subject pages
export async function fetchQuestionCounts(): Promise<ApiResult<QuestionCounts>> {
  const result = await apiRequest<{ counts: QuestionCounts }>("/api/admin/questions/counts");
  return result.ok ? { ok: true, data: result.data.counts } : result;
}

export function createQuestion(fields: QuestionFields): Promise<ApiResult<Question>> {
  return mapQuestion(apiRequest("/api/admin/questions", { method: "POST", body: toApiBody(fields) }));
}

// The form always sends the whole question, so an edit replaces every field
export function updateQuestion(id: string, fields: QuestionFields): Promise<ApiResult<Question>> {
  return mapQuestion(apiRequest(`/api/admin/questions/${id}`, { method: "PATCH", body: toApiBody(fields) }));
}

export function deleteQuestion(id: string): Promise<ApiResult<null>> {
  return apiRequest<null>(`/api/admin/questions/${id}`, { method: "DELETE" });
}
