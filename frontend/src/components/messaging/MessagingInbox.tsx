"use client";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import MessagingWorkspace from "@/components/messaging/MessagingWorkspace";
import PushNotificationSettings from "@/components/notifications/PushNotificationSettings";
import { useConversations } from "@/components/messaging/useConversations";
import { messageLink } from "@/lib/messaging";
import type { AppRole } from "@/lib/roles";
import { loginPathFor } from "@/lib/returnPath";
import PageHeader from "@/components/layout/PageHeader";

export default function MessagingInbox() {
  const { user, role, loading } = useAuth();
  const applicationId = useSearchParams().get("application");
  if (loading) return <p role="status" className="p-6">Loading your account...</p>;
  if (!user || !role) return (
    <main className="hsf-page">
      <PageHeader title="Messages" subtitle="Sign in to see your conversations." />
      <div className="hsf-shell py-10">
        <Link
          href={loginPathFor(applicationId ? messageLink(applicationId) : "/messages")}
          className="application-action application-action-primary"
        >
          Log in
        </Link>
      </div>
    </main>
  );
  return <Inbox key={user.id} userId={user.id} role={role} applicationId={applicationId} />;
}
function Inbox({ userId, role, applicationId }: { userId: string; role: AppRole; applicationId: string | null }) {
  const inbox = useConversations();
  const router = useRouter();
  return (
    <main className="hsf-page">
      <PageHeader title="Messages" subtitle="Every conversation, connected to a project." />
      <div className="hsf-shell py-8 sm:py-10">
        <details className="hsf-panel mb-5 px-5">
          <summary className="cursor-pointer py-3 font-semibold text-[#114160]">Message notifications</summary>
          <PushNotificationSettings userId={userId} />
        </details>
        <MessagingWorkspace
          userId={userId}
          role={role}
          inbox={inbox}
          applicationId={applicationId}
          onSelect={id => router.push(id ? messageLink(id) : "/messages", { scroll: false })}
        />
      </div>
    </main>
  );
}
