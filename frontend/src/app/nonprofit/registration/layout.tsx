import { notFound } from "next/navigation";
import { organizationApprovalEnabled } from "@/lib/organizationRollout";

export default function RegistrationLayout({ children }: { children: React.ReactNode }) {
  if (!organizationApprovalEnabled) notFound();
  return children;
}
