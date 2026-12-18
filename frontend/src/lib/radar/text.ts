export function formatTimeAgo(isoString?: string): string {
  if (!isoString) return "";
  try {
    const normalized = isoString.trim().replace(" ", "T");
    const d = new Date(normalized);
    if (isNaN(d.getTime())) return "";
    const diffMs = Math.max(0, Date.now() - d.getTime());
    const hasTime = /[T ]\d{2}:\d{2}/.test(isoString);
    if (diffMs < 86_400_000) {
      if (!hasTime) return "aujourd'hui";
      const diffMin = Math.floor(diffMs / 60_000);
      if (diffMin < 1) return "à l'instant";
      if (diffMin < 60) return `il y a ${diffMin} min`;
      return `il y a ${Math.floor(diffMs / 3_600_000)} h`;
    }
    const diffDays = Math.floor(diffMs / 86_400_000);
    if (diffDays === 1) return "hier";
    return `il y a ${diffDays} j`;
  } catch {
    return "";
  }
}

export function formatFrenchDate(dateStr?: string): string {
  if (!dateStr) return "";
  try {
    const d = new Date(String(dateStr).replace(" ", "T"));
    if (isNaN(d.getTime())) return dateStr;
    const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    return `${d.getDate()} ${months[d.getMonth()] || ""} ${d.getFullYear()}`;
  } catch {
    return dateStr;
  }
}

export function decodeAndStripHtml(raw: string): string {
  if (!raw) return "";
  let s = raw;
  for (let pass = 0; pass < 2; pass++) {
    s = s
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&nbsp;/gi, " ");
  }
  s = s.replace(/<\s*(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, " ");
  if (/<[a-z!/][^>]*>/i.test(s)) {
    s = s
      .replace(/<\s*br\s*\/?>/gi, "\n")
      .replace(/<\/\s*(?:p|div|li|ul|ol|h[1-6]|tr|section|article)\s*>/gi, "\n")
      .replace(/<\s*li\b[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, " ");
  }
  return s.replace(/<[a-z!/][^>]*$/i, "").replace(/[ \t]{2,}/g, " ").trim();
}

export function cleanOfferSummary(
  text?: string,
  dedupe?: { company?: string; location?: string; city?: string; rate?: string; metier?: string }
): string {
  if (!text) return "";
  let formatted = text
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/<[^>]{1,120}>/g, " ")
    .replace(
      /Cr[eé]ez\s+votre\s+compte\s+Hellowork\s+et\s+activez\s+votre\s+alerte[\s\S]*?(?:Stage\s+de\s+lyc[eé]e(?:\s+Postuler)?|Postuler)\b/gi,
      ""
    )
    .replace(/\s{2,}/g, " ")
    .replace(/publi[ée]e?\s*le\s*(\d{4})-(\d{2})-(\d{2})/gi, (_, y, m, d) => {
    const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    const monthStr = months[parseInt(m, 10) - 1] || m;
    return `publiée le ${parseInt(d, 10)} ${monthStr} ${y}`;
  });
  if (!dedupe) return formatted;

  const redundant = [
    dedupe.company,
    dedupe.location,
    dedupe.city,
    dedupe.rate,
    dedupe.metier,
    "emploi local",
    "full remote",
    "remote partiel",
    "lieu non précisé",
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => v.trim().toLowerCase());

  const kept = formatted
    .split("·")
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false;
      const low = part.toLowerCase();
      return !redundant.some((r) => low === r);
    });

  return kept.join(" · ");
}


function normalizeUnicodeText(s: string, form: "NFD" | "NFKD"): string {
  return (s || "")
    .normalize(form)
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function normalizeFold(s: string): string {
  return normalizeUnicodeText(s, "NFD").trim();
}

export function normalizeForDedupe(s: string): string {
  return normalizeUnicodeText(s, "NFKD");
}
