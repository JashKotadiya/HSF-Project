import supabase, { getMessagePushPublicKey } from "@/lib/supabase";

/**
 * Browser side of message push (#102). The database side (#101) is in
 * supabase/message_push.sql; see docs/message-push.md for the RPC contract.
 */
export const PUSH_WORKER_PATH = "/message-push-sw.js";
const OWNER_KEY = "hsf-message-push-owner";
let publicKey = process.env.NEXT_PUBLIC_MESSAGE_PUSH_VAPID_PUBLIC_KEY ?? "";
let keyRequest: Promise<string> | undefined;
const STORAGE_ERROR = "Allow site storage in your browser to turn on notifications on this device.";
let cleanupVersion = 0;

export type PushState =
  | "unsupported" // no service worker / Push API (e.g. iPhone Safari outside a Home Screen app)
  | "insecure" // not HTTPS (localhost is fine)
  | "unconfigured" // the public VAPID key isn't set for this deployment
  | "blocked" // the user denied permission in the browser
  | "off"
  | "on"
  | "expired"; // the browser has a subscription but the server no longer has it for this account

export class PushError extends Error {}

function getBrowserPushSupport() {
  if (!window.isSecureContext) return "insecure";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return "unsupported";
  }
  return "supported";
}

export function getPushSupport(): PushState | "supported" {
  const support = getBrowserPushSupport();
  return support === "supported" && !publicKey ? "unconfigured" : support;
}

export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

type Owner = { userId: string };

function readOwner(): Owner | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(OWNER_KEY) ?? "null");
    return parsed && typeof parsed.userId === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function writeOwner(owner: Owner | null) {
  try {
    if (owner) localStorage.setItem(OWNER_KEY, JSON.stringify(owner));
    else localStorage.removeItem(OWNER_KEY);
    return true;
  } catch {
    return false;
  }
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function usesOurKey(subscription: PushSubscription) {
  const key = subscription.options?.applicationServerKey;
  if (!key) return true; // Some browsers don't expose it; registration will catch a mismatch.
  const ours = urlBase64ToUint8Array(publicKey);
  const theirs = new Uint8Array(key);
  return theirs.length === ours.length && theirs.every((byte, i) => byte === ours[i]);
}

async function unsubscribeBrowser() {
  try {
    await (await currentSubscription())?.unsubscribe();
  } catch {
    // Nothing more to do; an unused endpoint expires and the backend removes it.
  }
}

async function findMyRegistration(endpoint: string): Promise<string | null> {
  const { data, error } = await supabase.rpc("get_my_message_push_subscription", { p_endpoint: endpoint });
  if (error) throw new PushError("We couldn't check notification settings. Check your connection and try again.");
  return (data as string | null) ?? null;
}

/** The real state for this device and account — never assumes "on". */
export async function readPushState(): Promise<PushState> {
  const support = getBrowserPushSupport();
  if (support !== "supported") return support;
  if (Notification.permission === "denied") return "blocked";
  // Fetch before the user clicks so requestPermission stays inside the gesture.
  if (!publicKey) {
    keyRequest ??= getMessagePushPublicKey().catch(() => "").finally(() => { keyRequest = undefined; });
    publicKey = await keyRequest;
    if (!publicKey) return "unconfigured";
  }
  const subscription = await currentSubscription();
  if (!subscription) return "off";
  if (Notification.permission !== "granted") return "off";
  if (!usesOurKey(subscription)) return "expired";
  return (await findMyRegistration(subscription.endpoint)) ? "on" : "expired";
}

function registrationError(error: { code?: string; message?: string }) {
  if (error.message?.includes("Remove an existing device")) {
    return "Notifications are already on for 10 of your devices. Turn them off on a device you no longer use, then try again.";
  }
  if (error.code === "22023") return "This browser gave us a notification address we can't use. Try another browser.";
  return "We couldn't turn on notifications. Check your connection and try again.";
}

/**
 * Must be called straight from a click on "Enable notifications" — browsers only
 * show the permission prompt in response to a user action.
 */
export async function enablePush(userId: string): Promise<PushState> {
  const support = getPushSupport();
  if (support !== "supported") return support;
  try {
    localStorage.setItem(OWNER_KEY, localStorage.getItem(OWNER_KEY) ?? "null");
  } catch {
    throw new PushError(STORAGE_ERROR);
  }

  const version = cleanupVersion;
  const permission = await Notification.requestPermission();
  if (version !== cleanupVersion) return "off";
  if (permission === "denied") return "blocked";
  if (permission !== "granted") return "off"; // prompt dismissed

  let registration: ServiceWorkerRegistration;
  try {
    await navigator.serviceWorker.register(PUSH_WORKER_PATH, { scope: "/", updateViaCache: "none" });
    registration = await navigator.serviceWorker.ready;
  } catch {
    throw new PushError("We couldn't set up notifications in this browser. Reload the page and try again.");
  }

  let subscription = await registration.pushManager.getSubscription();
  const owner = readOwner();
  // A subscription left by another account, or made with an old key, is never reused.
  if (subscription && (owner?.userId !== userId || !usesOurKey(subscription))) {
    await subscription.unsubscribe().catch(() => undefined);
    subscription = null;
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    if (version !== cleanupVersion) return "off";
    try {
      subscription ??= await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    } catch {
      throw new PushError("Your browser couldn't create a notification subscription. Try again in a moment.");
    }
    if (version !== cleanupVersion) {
      await subscription.unsubscribe().catch(() => undefined);
      return "off";
    }

    const keys = subscription.toJSON().keys ?? {};
    const { data: id, error } = await supabase.rpc("register_message_push_subscription", {
      p_endpoint: subscription.endpoint,
      p_p256dh: keys.p256dh,
      p_auth: keys.auth,
    });
    if (!error) {
      const cancelled = version !== cleanupVersion;
      if (!cancelled && writeOwner({ userId })) return "on";

      await subscription.unsubscribe().catch(() => undefined);
      if (id) await supabase.rpc("revoke_message_push_subscription", { p_subscription_id: id });
      if (cancelled) return "off";
      throw new PushError(STORAGE_ERROR);
    }

    // 42501: this endpoint is registered to another account. Get a fresh one once.
    await subscription.unsubscribe().catch(() => undefined);
    subscription = null;
    if (error.code !== "42501" || attempt === 1) throw new PushError(registrationError(error));
  }
  throw new PushError(registrationError({}));
}

/** "Turn off on this device": remove the server registration, then the browser subscription. */
export async function disablePush(): Promise<PushState> {
  const support = getBrowserPushSupport();
  if (support !== "supported") return support;
  const subscription = await currentSubscription();
  if (subscription) {
    const id = await findMyRegistration(subscription.endpoint);
    if (id) {
      const { error } = await supabase.rpc("revoke_message_push_subscription", { p_subscription_id: id });
      if (error) throw new PushError("We couldn't turn off notifications. Check your connection and try again.");
    }
    await subscription.unsubscribe().catch(() => undefined);
  }
  writeOwner(null);
  return Notification.permission === "denied" ? "blocked" : "off";
}

/** Call before signing out, while the session can still revoke this device. Never throws. */
export async function releasePushBeforeSignOut() {
  if (typeof window === "undefined" || getBrowserPushSupport() !== "supported") return;
  cleanupVersion++;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      disablePush(),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("timeout")), 4000); }),
    ]);
  } catch {
    await unsubscribeBrowser();
    writeOwner(null);
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Runs whenever the signed-in account changes (including sign-out in another tab or
 * an expired session). If this device was subscribed for a different account, drop the
 * browser subscription so the old account stops getting notifications here.
 */
export async function syncPushOwner(userId: string | null) {
  if (typeof window === "undefined" || getBrowserPushSupport() !== "supported") return;
  const owner = readOwner();
  if (owner?.userId !== userId) {
    cleanupVersion++;
    await unsubscribeBrowser();
    writeOwner(null);
  }
}
