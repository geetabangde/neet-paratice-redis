import { apiRequest, type ApiResult } from "@/lib/api";

export type ActivityAction = "created" | "updated" | "deleted" | "published" | "unpublished" | "reordered" | "imported";
export type ActivityEntity = "subject" | "module" | "topic" | "question" | "test" | "test question" | "test part" | "plan" | "student" | "admin";

export const ACTIVITY_ACTIONS: { value: ActivityAction; label: string }[] = [
  { value: "created", label: "Created" },
  { value: "updated", label: "Updated" },
  { value: "deleted", label: "Deleted" },
  { value: "published", label: "Published" },
  { value: "unpublished", label: "Unpublished" },
  { value: "reordered", label: "Reordered" },
  { value: "imported", label: "Imported" },
];

export const ACTIVITY_ENTITIES: { value: ActivityEntity; label: string }[] = [
  { value: "subject", label: "Subject" },
  { value: "module", label: "Module" },
  { value: "topic", label: "Topic" },
  { value: "question", label: "Question" },
  { value: "test", label: "Test" },
  { value: "test question", label: "Test question" },
  { value: "test part", label: "Test part" },
  { value: "plan", label: "Plan" },
  { value: "student", label: "Student" },
  { value: "admin", label: "Admin" },
];

export interface ActivityItem {
  id: number;
  // Null once the admin has been removed (the name and email below are kept)
  adminId: number | null;
  adminName: string;
  adminEmail: string;
  action: ActivityAction;
  entity: ActivityEntity;
  entityId: number | null;
  // The name of the thing, as it was when the change was made
  label: string;
  details: string;
  // When it happened: milliseconds since 1970
  at: number;
}

export interface ActivityPage {
  items: ActivityItem[];
  total: number;
  // The page the server returned (lower than the one asked for when that page does not exist)
  page: number;
  pageSize: number;
  admins: { id: number | null; name: string }[];
}

// What the log screen asks for: one page, and the search and filters the server runs. "all" and "" mean no filter.
export interface ActivityListParams {
  page: number;
  pageSize: number;
  search: string;
  entity: string;
  action: string;
  // An admin's id, or "removed" for the admins who are gone
  adminId: string;
}

export function fetchActivityPage(params: ActivityListParams): Promise<ApiResult<ActivityPage>> {
  const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) });
  const term = params.search.trim();
  if (term) query.set("search", term);
  for (const key of ["entity", "action", "adminId"] as const) {
    if (params[key] && params[key] !== "all") query.set(key, params[key]);
  }
  return apiRequest<ActivityPage>(`/api/admin/activity?${query}`);
}
