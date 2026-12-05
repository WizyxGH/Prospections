/** Synchronisation centralisée des paramètres de recherche dans `window.location.search`. */

export function getUrlParam(
  sp: URLSearchParams | null | undefined,
  key: string,
  legacyKey?: string
): string | null {
  if (!sp) return null;
  const direct = sp.get(key);
  if (direct !== null) return direct;
  return legacyKey ? sp.get(legacyKey) : null;
}

export function syncUrlSearchParams(
  basePath: string,
  entries: Array<{ key: string; value: string; isDefault?: boolean }>,
  clearKeys: string[] = []
): void {
  const sp = new URLSearchParams(window.location.search);
  for (const k of clearKeys) {
    sp.delete(k);
  }
  for (const { key, value, isDefault } of entries) {
    if (!value || isDefault) sp.delete(key);
    else sp.set(key, value);
  }
  const qs = sp.toString();
  const nextUrl = `${basePath}${qs ? `?${qs}` : ""}`;
  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.replaceState(null, "", nextUrl);
  }
}
