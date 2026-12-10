"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { STATUS_LABELS } from "@/lib/applications";
import { ConversationStore } from "@/lib/conversationStore";
import { MESSAGE_LIMIT, MESSAGE_POLL_MS, messagingAPI } from "@/lib/messaging";

const buttonClass = "message-action";
// Access storage lazily so server rendering and browsers that block storage work.
const drafts = {
  getItem: (key: string) => window.sessionStorage.getItem(key),
  setItem: (key: string, value: string) => window.sessionStorage.setItem(key, value),
  removeItem: (key: string) => window.sessionStorage.removeItem(key),
};

export default function ConversationView({ userId, applicationId, onChange, onBack, compact = false }: { userId: string; applicationId: string; onChange: () => void; onBack: () => void; compact?: boolean }) {
  const [store] = useState(() => new ConversationStore(userId, applicationId, messagingAPI, drafts, () => crypto.randomUUID(), onChange, () => document.visibilityState === "visible"));
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const history = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const olderAnchor = useRef<{ height: number; top: number } | null>(null);
  const sending = state.outgoing.some(item => item.state === "sending");

  useEffect(() => {
    void store.start();
    const refresh = () => { if (document.visibilityState === "visible") void store.refresh(); };
    const timer = window.setInterval(refresh, MESSAGE_POLL_MS);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      store.stop();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [store]);

  useLayoutEffect(() => {
    const element = history.current;
    if (!element) return;
    if (olderAnchor.current) {
      if (!state.loadingOlder) {
        element.scrollTop = olderAnchor.current.top + element.scrollHeight - olderAnchor.current.height;
        olderAnchor.current = null;
      }
    } else if (nearBottom.current) element.scrollTop = element.scrollHeight;
  }, [state.messages, state.outgoing, state.loadingOlder, state.status]);

  const loadOlder = () => {
    if (history.current) olderAnchor.current = { height: history.current.scrollHeight, top: history.current.scrollTop };
    void store.loadOlder();
  };

  return (
    <section aria-label="Conversation" className={`${compact ? "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain" : "hsf-panel overflow-hidden"} min-w-0 bg-white`}>
      <div className={`hsf-message-header shrink-0 p-4 ${compact ? "" : "sm:p-6"}`}>
        <button type="button" onClick={onBack} className={`${compact ? "" : "lg:hidden"} min-h-10 text-sm font-semibold text-white underline`}>Back to conversations</button>
        {state.conversation && <><h2 className="mt-2 break-words text-xl font-bold text-white">{state.conversation.participant_name}</h2><p className="my-2 break-words text-sm text-white/80">{state.conversation.project_title}</p><p className="text-sm text-white/80">{STATUS_LABELS[state.conversation.application_status]}</p></>}
      </div>
      {state.status === "loading" && <p role="status" className="p-6">Loading conversation...</p>}
      {state.error && <div role="alert" className="m-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900"><p>{state.error}</p><button type="button" disabled={state.refreshing} onClick={() => void (state.status === "error" ? store.start() : store.refresh())} className="mt-2 font-semibold underline disabled:opacity-50">Retry conversation</button></div>}
      {state.status === "ready" && <>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-2">
          <button type="button" disabled={state.refreshing} onClick={() => void store.refresh()} className={buttonClass}>{state.refreshing ? "Refreshing..." : "Refresh messages"}</button>
          <button type="button" onClick={() => { if (history.current) { history.current.scrollTop = history.current.scrollHeight; nearBottom.current = true; } }} className="text-sm font-semibold text-[#114160] underline">Jump to latest</button>
        </div>
        <p role="status" className="sr-only">{state.messages.length} messages loaded. {state.outgoing.filter(item => item.state === "failed").length} failed sends.</p>
        <div ref={history} tabIndex={0} role="region" aria-label="Message history" onScroll={event => { const node = event.currentTarget; nearBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80; }} className={`${compact ? "min-h-16 flex-1" : "h-[45dvh] min-h-48"} overflow-y-auto overscroll-contain px-4 py-4 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#2182BF]`}>
          {state.hasOlder && <div className="mb-4 text-center"><button type="button" onClick={loadOlder} disabled={state.loadingOlder} className={buttonClass}>{state.loadingOlder ? "Loading older messages..." : "Load older messages"}</button></div>}
          {state.messages.length === 0 && state.outgoing.length === 0 && <p className="py-8 text-center text-sm text-[#5B6B7C]">{state.conversation?.can_send ? "No messages yet. Send a message about this application." : "No messages in this conversation."}</p>}
          <ol className="space-y-4">
            {state.messages.map(message => <li key={message.id} className={`max-w-[95%] rounded-[12px] p-3 sm:max-w-[85%] ${message.sender_id === userId ? "ml-auto bg-[#EDE9FF]" : "mr-auto bg-[#EAF3F9]"}`}>
              <p className="mb-1 text-xs font-semibold text-[#5B6B7C]">{message.sender_id === userId ? "You" : state.conversation?.participant_name}</p>
              <p className="whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">{message.body}</p>
              <p className="mt-2 text-xs text-[#5B6B7C]"><time dateTime={message.created_at}>{new Date(message.created_at).toLocaleString()}</time>{message.sender_id === userId ? " · Sent" : ""}</p>
            </li>)}
          </ol>
          <ul className="mt-4 space-y-4" aria-label="Outgoing messages">
            {state.outgoing.map(item => <li key={item.clientId} className="ml-auto max-w-[95%] rounded-[12px] border border-[#D9E2EC] p-3 sm:max-w-[85%]">
              <p className="whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">{item.body}</p>
              <p role="status" className="mt-2 text-xs text-[#5B6B7C]">{item.state === "sending" ? "Sending..." : "Send failed. Your text is kept here for retry."}</p>
              {item.state === "failed" && <button type="button" disabled={sending || !state.conversation?.can_send} onClick={() => void store.retry(item.clientId)} className={`${buttonClass} mt-2`}>Retry send</button>}
            </li>)}
          </ul>
        </div>
        {state.readError && <div role="alert" className="px-4 py-2 text-sm text-amber-900">Couldn&apos;t update your unread count. <button type="button" onClick={() => void store.markRead()} className="font-semibold underline">Retry read status</button></div>}
        <form onSubmit={event => { event.preventDefault(); void store.send(); }} className={`shrink-0 space-y-2 border-t border-[#D9E2EC] bg-white p-4 ${compact ? "max-h-[42dvh] overflow-y-auto" : "sm:p-6"}`}>
          {!state.conversation?.can_send && <p className="rounded-md bg-[#F7F8FB] p-3 text-sm text-[#5B6B7C]">This conversation is read only. You can still view its history and copy any unsent text.</p>}
          <label htmlFor="message-draft" className="block text-sm font-semibold">Your message</label>
          <textarea id="message-draft" value={state.draft} readOnly={!state.conversation?.can_send} maxLength={MESSAGE_LIMIT} rows={compact ? 2 : 3} aria-describedby="message-help" onChange={event => store.setDraft(event.target.value)} className="hsf-input block max-h-48 resize-y" />
          <div className="flex flex-wrap items-center justify-between gap-3"><p id="message-help" className="text-xs text-[#5B6B7C]">{state.draft.length}/{MESSAGE_LIMIT} characters</p><button type="submit" disabled={!state.conversation?.can_send || sending || !state.draft.trim() || state.draft.trim().length > MESSAGE_LIMIT} className="application-action application-action-primary">Send message</button></div>
        </form>
      </>}
    </section>
  );
}
