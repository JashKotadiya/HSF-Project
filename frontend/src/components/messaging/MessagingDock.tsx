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
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [applicationId, setApplicationId] = useState<string | null>(null);
  const inbox = useConversations();
  const launcher = useRef<HTMLButtonElement>(null);
  const firstMenuAction = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const unread = inbox.conversations.reduce((sum, conversation) => sum + conversation.unread_count, 0);
  const close = () => { restoreFocus.current = true; setOpen(false); };
  const closeAssistant = () => { restoreFocus.current = true; setAssistantOpen(false); };
  useEffect(() => {
    if (menuOpen) firstMenuAction.current?.focus();
    if (!open && !assistantOpen && restoreFocus.current) { launcher.current?.focus(); restoreFocus.current = false; }
  }, [open, assistantOpen, menuOpen]);
  return <>
    <div aria-hidden="true" className="h-24" />
    {!open && !assistantOpen && <div className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[60] flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2 sm:right-6">
      {showAssistant && menuOpen && <div id="quick-access-actions" role="group" aria-label="Messages and AI Assistant" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); setMenuOpen(false); launcher.current?.focus(); } }} className="flex w-52 flex-col gap-1 rounded-[12px] border border-[#D9DFF0] bg-white p-2 shadow-lg">
        <button ref={firstMenuAction} type="button" onClick={() => { setMenuOpen(false); setOpen(true); }} className="application-action application-action-secondary min-h-12 justify-start">Messages{!inbox.error && unread > 0 ? ` (${unread > 99 ? "99+" : unread} unread)` : ""}</button>
        <button type="button" onClick={() => { setMenuOpen(false); setAssistantOpen(true); }} className="application-action application-action-secondary min-h-12 justify-start">AI Assistant</button>
      </div>}
      {showAssistant ? (
        <button ref={launcher} type="button" aria-expanded={menuOpen} aria-controls="quick-access-actions" onClick={() => setMenuOpen(value => !value)} className="application-action application-action-primary min-h-12 gap-2 !rounded-full px-4 py-3 shadow-lg" aria-label={`${menuOpen ? "Close" : "Open"} Messages and AI Assistant${!inbox.error && unread ? `, ${unread} unread messages` : ""}`}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-3 2V11.5A8.5 8.5 0 0 1 9.5 3h3a8.5 8.5 0 0 1 8.5 8.5Z" /></svg>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z" /></svg>
          Messages &amp; AI{!inbox.error && unread > 0 && <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[#114160]">{unread > 99 ? "99+" : unread}</span>}
        </button>
      ) : (
        <button ref={launcher} type="button" aria-haspopup="dialog" aria-expanded={false} aria-controls="messaging-panel" onClick={() => setOpen(true)} className="application-action application-action-primary min-h-12 gap-3 rounded-full px-5 py-3 shadow-lg" aria-label={`Open messages${!inbox.error && unread ? `, ${unread} unread` : ""}`}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-3 2V11.5A8.5 8.5 0 0 1 9.5 3h3a8.5 8.5 0 0 1 8.5 8.5Z" /></svg>
          Messages{!inbox.error && unread > 0 && <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[#114160]">{unread > 99 ? "99+" : unread}</span>}
        </button>
      )}
    </div>}
    {open && <MessagePanel onClose={close}>
      <header className="flex shrink-0 items-center justify-between hsf-message-header gap-2 px-4 py-3"><div><h2 id="messaging-panel-title" className="font-bold">Messages</h2><Link href={applicationId ? messageLink(applicationId) : "/messages"} className="inline-block py-1 text-xs text-[#D3E6F2] underline">Open full inbox</Link></div><button type="button" autoFocus onClick={close} aria-label="Close messages" className="flex h-11 w-11 items-center justify-center rounded-lg text-2xl hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">×</button></header>
      <MessagingWorkspace compact userId={userId} role={role} inbox={inbox} applicationId={applicationId} onSelect={setApplicationId} />
    </MessagePanel>}
    {assistantOpen && <AssistantPanel onClose={closeAssistant} />}
  </>;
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
    <div className="min-h-0 overflow-y-auto p-3 sm:p-4"><HelpAssistant compact questionId="dock-help-question" /></div>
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
