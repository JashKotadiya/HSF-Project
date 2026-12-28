import RequireRole from "@/components/auth/RequireRole";
import RequireOrganizationApproval from "@/components/auth/RequireOrganizationApproval";
import { organizationApprovalEnabled } from "@/lib/organizationRollout";

export default function NonprofitLayout({ children }: { children: React.ReactNode }) {
  return <RequireRole role="nonprofit">
    {organizationApprovalEnabled ? <RequireOrganizationApproval>{children}</RequireOrganizationApproval> : children}
  </RequireRole>;
}
