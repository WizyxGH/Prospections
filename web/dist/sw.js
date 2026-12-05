/**
 * RADAR — Service Worker
 * Gère le cycle de vie PWA et les notifications natives (desktop et mobile).
 * Conforme aux standards W3C (Mobile Chrome, Safari iOS 16.4+, Firefox).
 */

const CACHE_NAME = "radar-sw-v2";

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function resolveTargetUrl(rawUrl, scopeUrl) {
  if (!rawUrl || rawUrl === "/") return scopeUrl;
  try {
    const parsed = new URL(rawUrl, scopeUrl);
    // Si la notif vient d'un autre host (ex: wizyxgh.github.io vs work.wizyx.me), rester sur l'origine du SW
    if (parsed.origin !== self.location.origin) {
      const scope = new URL(scopeUrl);
      const cleanPath = parsed.pathname.replace(/^\/Prospections(?=\/|$)/i, "") || "/";
      return `${scope.origin}${cleanPath}${parsed.search}${parsed.hash}`;
    }
    return parsed.href;
  } catch (_) {
    return scopeUrl;
  }
}

// Clic sur notification push ou notification système locale
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const scopeUrl = self.registration?.scope || "/";
  const targetUrl = resolveTargetUrl(data.url, scopeUrl);

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windowClients) => {
      for (const client of windowClients) {
        if ("focus" in client && client.url && client.url.includes(self.location.origin)) {
          if ("navigate" in client && client.url !== targetUrl) {
            try {
              await client.navigate(targetUrl);
            } catch (_) {}
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});

// Événement push externe (si connecté à un serveur de notifications push Web)
self.addEventListener("push", (event) => {
  const scopeUrl = self.registration?.scope || "/";
  const defaultIcon = new URL("favicon.svg", scopeUrl).href;
  let payload = {
    title: "Prospections — Notification",
    body: "Nouvelle mise à jour disponible.",
    icon: defaultIcon,
    data: { url: scopeUrl }
  };

  if (event.data) {
    try {
      payload = event.data.json();
    } catch (_) {
      payload.body = event.data.text();
    }
  }

  const options = {
    body: payload.body || "",
    icon: payload.icon || defaultIcon,
    badge: payload.badge || defaultIcon,
    tag: payload.tag || "radar-alert",
    data: payload.data || { url: scopeUrl }
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});
