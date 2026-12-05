import { apiRequest, type ApiResult } from "@/lib/api";

export interface AdminMember {
  id: number;
  name: string;
  email: string;
  role: string;
  status: "active" | "inactive";
  createdAt: string;
}

export function fetchAdmins(): Promise<ApiResult<{ admins: AdminMember[] }>> {
  return apiRequest<{ admins: AdminMember[] }>("/api/admin/admins");
}

export function createAdmin(fields: { name: string; email: string }): Promise<ApiResult<{ admin: AdminMember }>> {
  return apiRequest<{ admin: AdminMember }>("/api/admin/admins", { method: "POST", body: fields });
}
