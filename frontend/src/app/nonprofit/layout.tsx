import RequireRole from "@/components/auth/RequireRole";
import RequireOrganizationApproval from "@/components/auth/RequireOrganizationApproval";

export default function NonprofitLayout({ children }: { children: React.ReactNode }) {
  return <RequireRole role="nonprofit">
    <RequireOrganizationApproval>{children}</RequireOrganizationApproval>
  </RequireRole>;
}
