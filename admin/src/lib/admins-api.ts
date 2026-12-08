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

// currentPassword is the password of the admin who is adding (the server checks it). emailSent says whether the new admin got the email.
export function createAdmin(fields: { name: string; email: string; currentPassword: string }): Promise<ApiResult<{ admin: AdminMember; emailSent: boolean }>> {
  return apiRequest<{ admin: AdminMember; emailSent: boolean }>("/api/admin/admins", { method: "POST", body: fields });
}
