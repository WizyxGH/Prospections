import type {
  NetworkContact,
  Offer,
  OfferCounts,
  Prospect,
  RecommendationsData,
  SearchAlert,
  UserProfile,
  UserSettings,
} from "@/types";

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export async function fetchProspects(params: {
  q?: string;
  loc?: string;
  radius?: string;
  status?: string;
  size?: string;
  min_score?: string;
  has_email?: string;
}, signal?: AbortSignal): Promise<Prospect[]> {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined) sp.set(k, v);
  });
  const res = await fetch(apiUrl(`/api/prospects?${sp.toString()}`), { signal });
  const data = await res.json();
  return data.prospects || [];
}

export async function fetchNetwork(params: {
  q?: string;
  loc?: string;
  radius?: string;
  status?: string;
}, signal?: AbortSignal): Promise<NetworkContact[]> {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined) sp.set(k, v);
  });
  const res = await fetch(apiUrl(`/api/network?${sp.toString()}`), { signal });
  const data = await res.json();
  return data.network || [];
}

export async function fetchOffers(limit = 0, status = "", offset = 0): Promise<{ offers: Offer[]; total: number; counts: OfferCounts }> {
  const sp = new URLSearchParams();
  if (limit > 0) sp.set("limit", String(limit));
  if (offset > 0) sp.set("offset", String(offset));
  if (status) sp.set("status", status);
  const qs = sp.toString() ? `?${sp.toString()}` : "";
  const res = await fetch(apiUrl(`/api/offers${qs}`));
  return res.json();
}

export async function fetchCompanyDetail(
  name: string,
  siren?: string,
  signal?: AbortSignal
): Promise<{ prospect: Prospect | null; offers: Offer[] }> {
  const sp = new URLSearchParams();
  if (name) sp.set("name", name);
  if (siren) sp.set("siren", siren);
  const res = await fetch(apiUrl(`/api/company?${sp.toString()}`), { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function postJson<T = Record<string, unknown>>(endpoint: string, payload: unknown): Promise<T> {
  const attempt = async () => {
    const res = await fetch(apiUrl(endpoint), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const msg = typeof parsed?.error === "string" ? parsed.error : `HTTP ${res.status}`;
      const err = new Error(msg) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    if (!parsed) {
      throw new Error("Réponse serveur invalide");
    }
    return parsed as T;
  };

  try {
    return await attempt();
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === undefined || status >= 500) {
      await new Promise((r) => setTimeout(r, 800));
      return attempt();
    }
    throw err;
  }
}

export async function updateOfferStatusApi(url: string, status: string, notes?: string) {
  return postJson<{ ok?: boolean }>("/api/offers/update", { url, status, notes });
}

export async function fetchCompanyAliasesApi(): Promise<Record<string, string>> {
  try {
    const res = await fetch(apiUrl("/api/company-aliases"));
    if (!res.ok) return {};
    const data = (await res.json()) as { aliases?: Record<string, string> };
    return data.aliases || {};
  } catch {
    return {};
  }
}

export async function mergeOffersApi(payload: {
  keep_url: string;
  drop_url: string;
  keep_company?: string;
  drop_company?: string;
  keep_title?: string;
  drop_title?: string;
}) {
  return postJson<{ ok?: boolean; learned_alias?: { alias: string; canonical: string } | null }>("/api/offers/merge", payload);
}

export async function dismissOfferApi(payload: {
  url: string;
  title?: string;
  company?: string;
  category?: string;
  keyword?: string;
  reason?: string;
  reason_detail?: string;
  block_company?: boolean;
}) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(apiUrl("/api/offers/dismiss"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(text || `HTTP ${res.status}`);
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 350));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Dismiss failed");
}

export async function updateProspectApi(payload: {
  siren: string;
  status?: string;
  notes?: string;
  next_action_at?: string;
  relances?: number;
}) {
  const res = await fetch(apiUrl("/api/prospects/update"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return res.json();
}

export async function markProspectSentApi(siren: string): Promise<Prospect> {
  const res = await fetch(apiUrl("/api/prospects/sent"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ siren }),
  });
  return res.json();
}

export async function updateNetworkApi(payload: {
  linkedin_url: string;
  status?: string;
  notes?: string;
}) {
  const res = await fetch(apiUrl("/api/network/update"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return res.json();
}

export async function fetchRecommendations(): Promise<RecommendationsData> {
  const res = await fetch(apiUrl("/api/recommendations"));
  return res.json();
}

export async function unblockCompanyApi(company: string) {
  return fetch(apiUrl("/api/recommendations/unblock-company"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ company }),
  });
}

export async function unblockKeywordApi(keyword: string) {
  return fetch(apiUrl("/api/recommendations/unblock-keyword"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keyword }),
  });
}

export async function restoreOfferApi(url: string) {
  return fetch(apiUrl("/api/recommendations/restore"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
}

export async function resetRecommendationsApi() {
  return fetch(apiUrl("/api/recommendations/reset"), { method: "POST" });
}

export async function fetchViewedOffersApi(): Promise<string[]> {
  try {
    const res = await fetch(apiUrl("/api/viewed"));
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.urls) ? data.urls : [];
  } catch {
    return [];
  }
}

export async function saveViewedOffersApi(urls: string[]): Promise<void> {
  if (!urls.length) return;
  try {
    await fetch(apiUrl("/api/viewed"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ urls: urls.slice(-500) }),
    });
  } catch {
    // non-fatal background sync
  }
}

export async function fetchUserSettings(): Promise<UserSettings> {
  const res = await fetch(apiUrl("/api/settings"));
  return res.json();
}

export async function saveNotificationSettingsApi(settings: UserSettings) {
  return postJson<{ ok?: boolean; settings?: UserSettings }>("/api/settings/notifications", settings);
}

export async function saveProfileSettingsApi(profile: UserProfile) {
  const res = await fetch(apiUrl("/api/settings/profile"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profile }),
  });
  return res.json();
}

export async function saveSearchAlertsApi(alerts: SearchAlert[]) {
  return postJson<{ ok?: boolean; settings?: UserSettings }>("/api/settings/alerts", { alerts });
}

export async function initServiceWorker() {
  if ("serviceWorker" in navigator) {
    try {
      await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
    } catch {
      // ignore SW registration failure in dev
    }
  }
}

export async function requestPushPermission(): Promise<boolean> {
  if (!("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  const perm = await Notification.requestPermission();
  return perm === "granted";
}

function decodeApplicationServerKey(value: string): ArrayBuffer {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = window.atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer as ArrayBuffer;
}

export async function subscribeToPushApi(): Promise<void> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    throw new Error("Les notifications push ne sont pas prises en charge par ce navigateur.");
  }
  if (!("Notification" in window) || Notification.permission !== "granted") {
    throw new Error("L'autorisation de notification est requise.");
  }

  const registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
  const keyResponse = await fetch(apiUrl("/api/push/public-key"));
  const keyData = await keyResponse.json();
  if (!keyResponse.ok || typeof keyData.publicKey !== "string") {
    throw new Error(typeof keyData.error === "string" ? keyData.error : "Clé push indisponible.");
  }
  const subscription = await registration.pushManager.getSubscription()
    || await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationServerKey(keyData.publicKey),
    });
  await postJson("/api/push/subscribe", subscription.toJSON());
}

export async function unsubscribeFromPushApi(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await postJson("/api/push/unsubscribe", { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}

export async function sendPushTestApi() {
  return postJson<{ sent: number; failed: number; errors?: string[] }>("/api/push/test", {});
}

export async function sendEmailTestApi(email_to?: string) {
  return postJson<{ sent: boolean; id?: string }>("/api/email/test", { email_to });
}

export async function sendSystemNotification(title: string, options: NotificationOptions & { data?: { url?: string } }) {
  if (!("Notification" in window) || Notification.permission !== "granted") return false;
  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && reg.showNotification) {
        await reg.showNotification(title, options);
        return true;
      }
    }
  } catch {
    // fallback
  }
  try {
    const n = new Notification(title, options);
    if (options.data?.url) {
      n.onclick = () => {
        window.focus();
        window.open(options.data!.url, "_blank");
      };
    }
    return true;
  } catch {
    return false;
  }
}
