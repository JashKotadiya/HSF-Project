// Service worker for message push notifications (#102). The backend (#101) sends a
// generic payload { title, body, url, tag } — never the message text itself.
const DEFAULT_PATH = "/messages";
const FALLBACK = { title: "New message", body: "Open HSF to read your message." };

/** Only ever open the messages page on this site, whatever the payload says. */
function safeMessagesPath(value) {
  if (typeof value !== "string" || !value.startsWith("/")) return DEFAULT_PATH;
  let url;
  try {
    url = new URL(value, self.location.origin);
  } catch {
    return DEFAULT_PATH;
  }
  if (url.origin !== self.location.origin || url.pathname !== DEFAULT_PATH) return DEFAULT_PATH;
  return url.pathname + url.search;
}

function text(value, fallback) {
  return typeof value === "string" && value.trim() ? value.slice(0, 200) : fallback;
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const options = {
    body: text(data.body, FALLBACK.body),
    data: { url: safeMessagesPath(data.url) },
  };
  // The same tag replaces a duplicate notification instead of stacking it.
  if (typeof data.tag === "string" && data.tag) options.tag = data.tag.slice(0, 64);
  event.waitUntil(self.registration.showNotification(text(data.title, FALLBACK.title), options));
});

async function openConversation(target) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const sameSite = windows.filter((client) => new URL(client.url).origin === self.location.origin);

  // 1. A tab already showing this conversation: just bring it forward.
  const exact = sameSite.find((client) => client.url === target);
  if (exact) return exact.focus();

  // 2. Another HSF tab: focus it and move it to the conversation.
  for (const client of sameSite) {
    try {
      const focused = await client.focus();
      const moved = await (focused ?? client).navigate(target);
      if (moved) return moved;
    } catch {
      // Tabs opened before this worker took control cannot be navigated; try the next one.
    }
  }

  // 3. No usable tab: open a new one.
  return self.clients.openWindow(target);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = safeMessagesPath(event.notification.data && event.notification.data.url);
  event.waitUntil(openConversation(new URL(path, self.location.origin).href));
});

// The browser replaced or dropped the subscription. The worker has no sign-in, so it
// tells open tabs to recheck; the settings panel then offers to turn notifications on again.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windows) => windows.forEach((client) => client.postMessage({ type: "hsf-push-changed" })))
  );
});