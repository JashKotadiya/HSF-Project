"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import supabase from "@/lib/supabase";
import { AppRole, dashboardPathForRole } from "@/lib/roles";
import { useAuth } from "@/components/auth/AuthProvider";
import { releasePushBeforeSignOut } from "@/lib/pushNotifications";
import { getOrganizationReviewPermissions } from "@/lib/organizationApproval";
import { organizationApprovalEnabled } from "@/lib/organizationRollout";

/** Each role only sees its own area: volunteers find and track projects, nonprofits manage theirs. */
const NAV_LINKS: Record<AppRole, { href: string; label: string }[]> = {
  volunteer: [
    { href: "/projects", label: "Browse Projects" },
    { href: "/volunteer/projects", label: "My Projects" },
    { href: "/volunteer/profile", label: "My Profile" },
    { href: "/messages", label: "Messages" },
    { href: "/help", label: "Help" },
  ],
  nonprofit: [
    { href: "/nonprofit/dashboard", label: "My Projects" },
    { href: "/nonprofit/dashboard/applicants", label: "Applicants" },
    { href: "/nonprofit/settings", label: "Settings" },
    { href: "/messages", label: "Messages" },
    { href: "/help", label: "Help" },
  ],
};

/** The most specific nav link matching the current path, so parent links don't also light up. */
function activeHref(pathname: string | null, links: { href: string }[]) {
  if (!pathname) return null;
  return (
    links
      .filter((l) => pathname === l.href || pathname.startsWith(`${l.href}/`))
      .sort((a, b) => b.href.length - a.href.length)[0]?.href ?? null
  );
}

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { loading, user, role } = useAuth();
  const accountId = user?.id;
  const [access, setAccess] = useState<{ accountId: string; reviewer: boolean; registration: boolean }>();

  useEffect(() => {
    if (!organizationApprovalEnabled || !accountId) return;
    let cancelled = false;
    getOrganizationReviewPermissions().then(({ reviewer, registration }) => {
      if (!cancelled) setAccess({ accountId, reviewer, registration });
    }, () => {
      if (!cancelled) setAccess(undefined);
    });
    return () => { cancelled = true; };
  }, [accountId, pathname]);

  const handleSignOut = async () => {
    // Revoke this device's message notifications while the session can still do it.
    await releasePushBeforeSignOut();
    await supabase.auth.signOut();
    router.replace("/");
  };

  const roleLinks = user && role ? NAV_LINKS[role] : [];
  const links = [
    ...roleLinks,
    ...(user?.app_metadata?.hsf_impact_admin === true ? [{ href: "/impact", label: "HSF Impact" }] : []),
    ...(role === "nonprofit" && access && access.accountId === accountId && access.registration ? [{ href: "/nonprofit/registration", label: "Registration" }] : []),
    ...(access && access.accountId === accountId && access.reviewer ? [{ href: "/staff/organization-review", label: "Organization Review" }] : []),
  ];
  const homeHref = user && role ? dashboardPathForRole(role) : "/";
  const currentHref = activeHref(pathname, links);

  return (
    <nav aria-label="Main navigation" className="hsf-nav">
      <div className="hsf-shell flex min-h-16 flex-wrap items-center justify-between gap-x-2 gap-y-0 py-2 sm:gap-x-4 lg:flex-nowrap lg:py-0">
        <Link href={homeHref} className="flex min-w-0 shrink-0 items-center gap-2.5">
          <Image src="/hsf-cube.webp" alt="" width={29} height={32} style={{ width: "auto", height: "auto" }} />
          <span className="hsf-heading text-base font-semibold text-[#4A0E99] sm:text-lg">
            Human Service Forum
          </span>
          {role === "nonprofit" && (
            <span className="hidden text-xs font-medium text-[#5B6B7C] xl:inline">
              Organization
            </span>
          )}
        </Link>

        <div className={links.length ? "hsf-nav-links" : "flex items-center"}>
          {loading ? (
            <div className="h-8 w-20 animate-pulse rounded-[8px] bg-[#F7F8FB]" />
          ) : (
            <>
              {links.map((link) => {
                const active = currentHref === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={active ? "page" : undefined}
                    className="hsf-nav-link"
                  >
                    {link.label}
                  </Link>
                );
              })}

              {user ? (
                <button
                  onClick={handleSignOut}
                  className="application-action application-action-secondary whitespace-nowrap"
                >
                  Sign Out
                </button>
              ) : (
                pathname !== "/" && (
                  <Link
                    href="/"
                    className="application-action application-action-primary whitespace-nowrap"
                  >
                    Log In
                  </Link>
                )
              )}
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
