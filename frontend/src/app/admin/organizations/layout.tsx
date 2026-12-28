import { notFound } from "next/navigation";
import { organizationApprovalEnabled } from "@/lib/organizationRollout";

export default function OrganizationReviewLayout({ children }: { children: React.ReactNode }) {
  if (!organizationApprovalEnabled) notFound();
  return children;
}
