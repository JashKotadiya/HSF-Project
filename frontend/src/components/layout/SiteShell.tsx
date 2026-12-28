"use client";

import { usePathname } from "next/navigation";
import Navbar from "@/components/layout/Navbar";
import MessagingDock from "@/components/messaging/MessagingDock";
import TutorialHost from "@/components/tutorial/TutorialHost";
import ApplicationUpdateBanners from "@/components/applications/ApplicationUpdateBanners";

export default function SiteShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (path === "/admin" || path.startsWith("/admin/")) return children;
  return <>
    <Navbar />
    <ApplicationUpdateBanners />
    {children}
    <MessagingDock />
    <TutorialHost />
  </>;
}
