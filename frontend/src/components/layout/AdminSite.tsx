"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { dashboardPathForRole } from "@/lib/roles";
import { loginPathFor } from "@/lib/returnPath";
import { getStaffAccess } from "@/lib/staffAccess";
import { releasePushBeforeSignOut } from "@/lib/pushNotifications";
import supabase from "@/lib/supabase";

export const AdminTools = createContext({ reviewer: false, impact: false });

type Check = { key: string; reviewer: boolean; impact: boolean; failed?: boolean };

export default function AdminSite({ children }: { children: React.ReactNode }) {
  const { user, role, loading } = useAuth();
  const path = usePathname();
  const router = useRouter();
  const [result, setResult] = useState<Check>();
  const [retry, setRetry] = useState(0);
  const account = user?.id;
  const reportingHint = user?.app_metadata?.hsf_impact_admin === true;
  const key = JSON.stringify([account, path, reportingHint, retry]);
  const access = result?.key === key ? result : undefined;
  const home = role ? dashboardPathForRole(role) : "/";

  useEffect(() => {
    if (!account || loading) return;
    let version = 0;
    async function check() {
      const current = ++version;
      try {
        const permissions = await getStaffAccess(reportingHint);
        if (version === current) setResult({
          key, reviewer: permissions.reviewer === true, impact: permissions.impact === true,
        });
      } catch {
        if (version === current) setResult({ key, reviewer: false, impact: false, failed: true });
      }
    }
    void check();
    window.addEventListener("focus", check);
    return () => { version++; window.removeEventListener("focus", check); };
  }, [account, key, loading, reportingHint]);

  async function signOut() {
    await releasePushBeforeSignOut();
    await supabase.auth.signOut();
    router.replace("/");
  }

  if (loading || (user && !access)) return <p className="hsf-shell py-12" role="status">Checking staff access…</p>;
  const allowed = path === "/admin" ? access?.reviewer || access?.impact
    : path === "/admin/impact" ? access?.impact : access?.reviewer;

  if (!user || !access || !allowed) return <main className="hsf-shell max-w-xl py-16">
    <section className="hsf-card space-y-4 p-7">
      <h1 className="hsf-heading text-2xl font-semibold">HSF Admin</h1>
      {!user ? <>
        <p>Sign in with your HSF staff account to continue.</p>
        <Link className="application-action application-action-primary" href={loginPathFor(path)}>Sign in</Link>
      </> : access?.failed ? <>
        <p role="alert">We couldn’t verify your staff access.</p>
        <button className="hsf-link" onClick={() => setRetry(retry + 1)}>Try again</button>
      </> : <>
        <p role="alert">Your account does not have access to this area.</p>
        {(access?.reviewer || access?.impact) && <Link className="hsf-link" href="/admin">Admin home</Link>}
      </>}
      <p><Link className="hsf-link" href={home}>Back to HSF</Link></p>
    </section>
  </main>;

  const links = [
    { href: "/admin", label: "Overview" },
    ...(access.reviewer ? [{ href: "/admin/organizations", label: "Organization review" }] : []),
    ...(access.impact ? [{ href: "/admin/impact", label: "HSF Impact" }] : []),
  ];
  return <AdminTools.Provider value={access}>
    <header className="bg-[#102F46] text-white">
      <div className="hsf-shell flex flex-wrap items-center justify-between gap-4 py-4">
        <Link href="/admin" className="hsf-heading flex items-center gap-3 text-xl font-semibold">
          <Image src="/hsf-cube.webp" alt="" width={34} height={34} className="rounded-lg bg-white p-1" />
          HSF Admin
        </Link>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span className="break-all text-[#C9DCE9]">{user.email}</span>
          <Link href={home} className="font-semibold underline underline-offset-4">Back to HSF</Link>
          <button className="rounded-lg border border-white/50 px-3 py-2 font-semibold hover:bg-white/10" onClick={signOut}>Sign out</button>
        </div>
      </div>
      <nav aria-label="HSF administration" className="hsf-shell flex flex-wrap gap-x-5">
        {links.map(({ href, label }) => {
          const active = path === href || (href !== "/admin" && path.startsWith(href + "/"));
          return <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={`border-b-4 py-3 text-sm font-semibold hover:text-white ${active ? "border-[#86DDD4] text-white" : "border-transparent text-[#C9DCE9]"}`}>
            {label}
          </Link>;
        })}
      </nav>
    </header>
    <div key={account}>{children}</div>
  </AdminTools.Provider>;
}
