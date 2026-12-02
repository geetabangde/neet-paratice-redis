import { apiRequest, type ApiResult } from "@/lib/api";
import { clearToken } from "@/lib/auth";

// Ends every sign-in of this admin on the server (all browsers and devices, this one too). Their tokens stop working at once.
export async function signOutEverywhere(): Promise<ApiResult<null>> {
  const result = await apiRequest<null>("/api/admin/logout-all", { method: "POST" });
  if (result.ok) clearToken();
  return result;
}
