"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import { getOrganizationRegistration } from "@/lib/organizationApproval";

const registrationPath = "/nonprofit/registration";

export default function RequireOrganizationApproval({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const accountId = useAuth().user?.id;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; state: "allowed" | "blocked" | "error" }>();
  const key = `${accountId}:${pathname}:${attempt}`;

  useEffect(() => {
    if (!accountId || pathname === registrationPath) return;
    let cancelled = false;
    getOrganizationRegistration().then(({ can_manage }) => {
      if (cancelled) return;
      setResult({ key, state: can_manage ? "allowed" : "blocked" });
      if (!can_manage) router.replace(registrationPath);
    }, () => {
      if (!cancelled) setResult({ key, state: "error" });
    });
    return () => { cancelled = true; };
  }, [accountId, key, pathname, router]);

  if (pathname === registrationPath || (result?.key === key && result.state === "allowed")) return children;
  if (result?.key === key && result.state === "error") {
    return <div className="hsf-shell py-10">
      <p role="alert">We couldn&apos;t check your organization access.</p>
      <button className="application-action application-action-secondary mt-4" onClick={() => setAttempt(attempt + 1)}>
        Try again
      </button>
    </div>;
  }
  return <p className="hsf-shell py-10" role="status">Checking organization access…</p>;
}
