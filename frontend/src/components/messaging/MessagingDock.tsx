"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import { useConversations } from "@/components/messaging/useConversations";
import MessagingWorkspace from "@/components/messaging/MessagingWorkspace";
import { messageLink } from "@/lib/messaging";
import type { AppRole } from "@/lib/roles";
import HelpAssistant from "@/components/help/HelpAssistant";

export default function MessagingDock() {
  const { user, role, loading } = useAuth();
  const pathname = usePathname();
  if (loading || !user || !role) return null;
  if (pathname === "/messages" || pathname?.startsWith("/messages/")) return <AssistantOnlyDock key={user.id} />;
  const showAssistant = pathname !== "/help" && !pathname?.startsWith("/help/");
  return <Dock key={`${user.id}:${showAssistant}`} userId={user.id} role={role} showAssistant={showAssistant} />;
}
function AssistantOnlyDock() {
  const [open, setOpen] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const close = () => { restoreFocus.current = true; setOpen(false); };
  useEffect(() => {
    if (!open && restoreFocus.current) { launcher.current?.focus(); restoreFocus.current = false; }
  }, [open]);
  return <>
    <div aria-hidden="true" className="h-24" />
    {!open && <div className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[60] sm:right-6">
      <AssistantLauncher launcher={launcher} onClick={() => setOpen(true)} />
    </div>}
    {open && <AssistantPanel onClose={close} />}
  </>;
}
function AssistantLauncher({ launcher, onClick }: { launcher: React.RefObject<HTMLButtonElement | null>; onClick: () => void }) {
  return <button ref={launcher} type="button" aria-haspopup="dialog" aria-expanded={false} aria-controls="assistant-panel" onClick={onClick} title="AI Assistant" className="application-action application-action-secondary h-12 w-12 min-h-12 shrink-0 !rounded-full !p-0 shadow-lg" aria-label="Open AI Assistant">
    AI
  </button>;
}
function Dock({ userId, role, showAssistant }: { userId: string; role: AppRole; showAssistant: boolean }) {
  const [open, setOpen] = useState(false);
  const [applicationId, setApplicationId] = useState<string | null>(null);
  const inbox = useConversations();
  const launcher = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const unread = inbox.conversations.reduce((sum, conversation) => sum + conversation.unread_count, 0);
  const close = () => { restoreFocus.current = true; setOpen(false); };
  useEffect(() => {
    if (!open && restoreFocus.current) { launcher.current?.focus(); restoreFocus.current = false; }
  }, [open]);
  return <>
    <div aria-hidden="true" className="h-24" />
    {!open && <div className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[60] sm:right-6">
      <button ref={launcher} type="button" aria-haspopup="dialog" aria-expanded={false} aria-controls={showAssistant ? "communication-panel" : "messaging-panel"} onClick={() => setOpen(true)} className="application-action application-action-primary min-h-12 gap-2 !rounded-full px-4 py-3 shadow-lg" aria-label={`${showAssistant ? "Open Messages and AI Assistant" : "Open messages"}${!inbox.error && unread ? `, ${unread} unread messages` : ""}`}>
        {showAssistant ? "Messages & AI" : "Messages"}{!inbox.error && unread > 0 && <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[#114160]">{unread > 99 ? "99+" : unread}</span>}
      </button>
    </div>}
    {open && (showAssistant ? <CombinedPanel userId={userId} role={role} inbox={inbox} applicationId={applicationId} onSelect={setApplicationId} onClose={close} /> : <MessagePanel onClose={close}>
      <header className="flex shrink-0 items-center justify-between hsf-message-header gap-2 px-4 py-3"><div><h2 id="messaging-panel-title" className="font-bold">Messages</h2><Link href={applicationId ? messageLink(applicationId) : "/messages"} className="inline-block py-1 text-xs text-[#D3E6F2] underline">Open full inbox</Link></div><button type="button" autoFocus onClick={close} aria-label="Close messages" className="flex h-11 w-11 items-center justify-center rounded-lg text-2xl hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">×</button></header>
      <MessagingWorkspace compact userId={userId} role={role} inbox={inbox} applicationId={applicationId} onSelect={setApplicationId} />
    </MessagePanel>)}
  </>;
}
function CombinedPanel({ userId, role, inbox, applicationId, onSelect, onClose }: { userId: string; role: AppRole; inbox: ReturnType<typeof useConversations>; applicationId: string | null; onSelect: (id: string | null) => void; onClose: () => void }) {
  const [active, setActive] = useState<"messages" | "assistant">("messages");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.show?.();
    dialog.current?.querySelector?.<HTMLButtonElement>('button[aria-label="Close Messages and AI Assistant"]')?.focus();
  }, []);
  return <dialog ref={dialog} id="communication-panel" aria-labelledby="communication-panel-title" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }} className="fixed inset-auto right-2 bottom-[max(.5rem,env(safe-area-inset-bottom))] z-[60] m-0 h-[min(44rem,calc(100dvh-1rem))] max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-md flex-col overflow-hidden rounded-[12px] border border-[rgba(9,33,48,0.08)] bg-white p-0 text-[#1A1A1A] shadow-[0_16px_40px_rgba(9,33,48,0.1)] open:flex sm:right-6 sm:bottom-6 sm:h-[min(44rem,calc(100dvh-3rem))]">
    <header className="hsf-message-header flex shrink-0 items-center justify-between gap-2 px-4 py-3">
      <div><h2 id="communication-panel-title" className="font-bold">Messages &amp; AI</h2><Link href={active === "messages" ? applicationId ? messageLink(applicationId) : "/messages" : "/help"} className="inline-block py-1 text-xs text-[#D3E6F2] underline">{active === "messages" ? "Open full inbox" : "Open full Help page"}</Link></div>
      <button type="button" onClick={onClose} aria-label="Close Messages and AI Assistant" className="flex h-11 w-11 items-center justify-center rounded-lg text-2xl hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">×</button>
    </header>
    <div aria-label="Choose a tool" className="flex shrink-0 border-b border-[#D9DFF0] bg-white p-2">
      <button type="button" aria-pressed={active === "messages"} onClick={() => setActive("messages")} className={`min-h-11 flex-1 rounded-lg px-3 text-sm font-semibold ${active === "messages" ? "bg-[#EDE9FF] text-[#4A0E99]" : "text-[#5B6B7C] hover:bg-[#F7F8FB]"}`}>Messages</button>
      <button type="button" aria-pressed={active === "assistant"} onClick={() => setActive("assistant")} className={`min-h-11 flex-1 rounded-lg px-3 text-sm font-semibold ${active === "assistant" ? "bg-[#EDE9FF] text-[#4A0E99]" : "text-[#5B6B7C] hover:bg-[#F7F8FB]"}`}>AI Assistant</button>
    </div>
    {active === "messages" && <div className="flex min-h-0 flex-1 flex-col"><MessagingWorkspace compact userId={userId} role={role} inbox={inbox} applicationId={applicationId} onSelect={onSelect} /></div>}
    <div hidden={active !== "assistant"} className={active === "assistant" ? "flex min-h-0 flex-1 flex-col overflow-y-auto p-3 sm:p-4" : "hidden"}><HelpAssistant compact questionId="dock-help-question" /></div>
  </dialog>;
}
function AssistantPanel({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.show?.();
    dialog.current?.querySelector?.<HTMLButtonElement>('button[aria-label="Close AI Assistant"]')?.focus();
  }, []);
  return <dialog ref={dialog} id="assistant-panel" aria-labelledby="assistant-panel-title" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }} className="fixed inset-auto right-2 bottom-[max(.5rem,env(safe-area-inset-bottom))] z-[60] m-0 flex-col overflow-hidden rounded-[12px] border border-[rgba(9,33,48,0.08)] bg-white p-0 text-[#1A1A1A] shadow-[0_16px_40px_rgba(9,33,48,0.1)] open:flex h-[min(42rem,calc(100dvh-1rem))] max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-md sm:right-6 sm:bottom-6 sm:h-[min(42rem,calc(100dvh-3rem))]">
    <header className="hsf-message-header flex shrink-0 items-center justify-between gap-2 px-4 py-3">
      <div><h2 id="assistant-panel-title" className="font-bold">AI Assistant</h2><Link href="/help" className="inline-block py-1 text-xs text-[#D3E6F2] underline">Open full Help page</Link></div>
      <button type="button" onClick={onClose} aria-label="Close AI Assistant" className="flex h-11 w-11 items-center justify-center rounded-lg text-2xl hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">×</button>
    </header>
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3 sm:p-4"><HelpAssistant compact questionId="dock-help-question" /></div>
  </dialog>;
}
function MessagePanel({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.show?.();
    dialog.current?.querySelector?.<HTMLButtonElement>('button[aria-label="Close messages"]')?.focus();
  }, []);
  return <dialog ref={dialog} id="messaging-panel" aria-labelledby="messaging-panel-title" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }} className="fixed inset-auto right-2 bottom-[max(.5rem,env(safe-area-inset-bottom))] z-[60] m-0 h-[min(44rem,calc(100dvh-1rem))] max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-md flex-col overflow-hidden rounded-[12px] border border-[rgba(9,33,48,0.08)] bg-white p-0 text-[#1A1A1A] shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_16px_40px_rgba(9,33,48,0.1)] open:flex sm:right-6 sm:bottom-6 sm:h-[min(44rem,calc(100dvh-3rem))]">{children}</dialog>;
}
