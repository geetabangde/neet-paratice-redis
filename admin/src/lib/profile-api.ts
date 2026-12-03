import { apiRequest, type ApiResult } from "@/lib/api";
import type { AdminUser } from "@/lib/auth";

export interface ProfileFields {
  name: string;
  email: string;
  phone: string;
  about: string;
  // Needed only when the email address changes: the backend asks for it again, so a stolen login cannot move the account to another email
  currentPassword?: string;
}

// Saves the signed-in admin's own details (PATCH /api/admin/profile) and gives back the saved admin
export function updateProfile(fields: ProfileFields): Promise<ApiResult<{ admin: AdminUser }>> {
  return apiRequest<{ admin: AdminUser }>("/api/admin/profile", { method: "PATCH", body: fields });
}
