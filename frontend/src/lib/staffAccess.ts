import supabase from "@/lib/supabase";
import { getOrganizationReviewPermissions, type StaffAccess } from "@/lib/organizationApproval";
import { organizationApprovalEnabled } from "@/lib/organizationRollout";

export async function getStaffAccess(reportingHint: boolean): Promise<StaffAccess> {
  if (organizationApprovalEnabled) {
    try {
      return await getOrganizationReviewPermissions();
    } catch (error) {
      if ((error as { code?: string })?.code !== "PGRST202") throw error;
    }
  }
  // Older installations have only the reporting function. Verify its permission
  // on the server before showing the report, even if the session claims staff access.
  const access = { impact: false, reviewer: false, registration: false, admin: false };
  if (!reportingHint) return access;
  const { data, error } = await supabase.rpc("get_project_outcome_metrics").single();
  if (error && error.code !== "42501") throw error;
  return { ...access, impact: !error && !!data };
}
