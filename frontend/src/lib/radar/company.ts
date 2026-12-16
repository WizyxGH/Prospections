import type { NetworkContact, Offer, Prospect } from "@/types";
import { parseOfferFlags } from "./flags.ts";
import companyGroups from "../../../../config/company_groups.json" with { type: "json" };
import companyDomains from "../../../../config/company_domains.json" with { type: "json" };

export const CRM_STATUS_LIST = [
  "à contacter",
  "prise de contact",
  "email envoyé",
  "relance 1",
  "relance 2",
  "a répondu",
  "en discussion",
  "rendez-vous",
  "intéressé",
  "devis envoyé",
  "client",
  "en veille",
  "ne recrute pas",
  "pas intéressé",
  "refusé",
  "blacklisté",
  "archivé",
];

export const FILTER_STORAGE_KEY = "radar_filters_v1";
export const STARRED_PROSPECTS_KEY = "radar_starred_prospects_v1";

export function getStarredProspects(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STARRED_PROSPECTS_KEY) || "{}");
  } catch {
    return {};
  }
}

export function setStarredProspects(map: Record<string, boolean>) {
  try {
    localStorage.setItem(STARRED_PROSPECTS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function isProspectStarred(item: Partial<Prospect & NetworkContact>, isClient = true): boolean {
  const starred = getStarredProspects();
  const key = isClient
    ? item.siren || item.name || ""
    : item.linkedin_url || item.name || "";
  if (key && starred[key]) return true;
  const s = String(item.status || "").toLowerCase();
  return s === "intéressé" || s === "client";
}

export function toggleStarProspectInStorage(item: Partial<Prospect & NetworkContact>, isClient = true): boolean {
  const starred = getStarredProspects();
  const key = isClient
    ? item.siren || item.name || ""
    : item.linkedin_url || item.name || "";
  if (!key) return false;
  const next = !starred[key];
  if (next) starred[key] = true;
  else delete starred[key];
  setStarredProspects(starred);
  return next;
}

export function inferCompanyFromOffer(offer: Pick<Offer, "title" | "company" | "summary" | "details_snippet">): string {
  const existing = cleanCompanyName(offer.company || "");
  if (existing && existing !== "Entreprise non précisée") return existing;

  const text = `${offer.details_snippet || ""} ${offer.summary || ""}`.trim();
  if (!text) return "";

  const noiseRe = /^(?:notre\s+[eé]quipe|nos\s+[eé]quipes|nous|vous|l['’][eé]quipe|une?\s+entreprise|cette\s+entreprise|un\s+client|une?\s+soci[eé]t[eé]|un\s+groupe|ce\s+poste|notre\s+client|france\s+travail|p[oô]le\s+emploi)$/i;
  const patterns = [
    /(?:[Nn]otre\s+client|[Ee]ntreprise\s+utilisatrice|[Pp]our\s+le\s+compte\s+de|[Rr]ecrutons\s+pour)\s*[,:]?\s*(?:[Ll]a\s+soci[eé]t[eé]|[Ll]e\s+groupe|[Ll]['’]entreprise|[Ll]a\s+maison)?\s*([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ0-9&'’.\- ]{2,45}?)(?=[,.;!\n]|(?:\s+(?:recrute|recherche|bas[eé]|situ[eé]|un\s+|une\s+|dans\s+le\s+cadre))|$)/,
    /(?:[Rr]ejoignez|[Rr]ejoindre|[Bb]ienvenue\s+chez|[Cc]hez)\s+(?:la\s+maison\s+|le\s+groupe\s+|l['’]enseigne\s+)?([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ0-9&'’.\- ]{2,40}?)(?=[,.;!\n]|(?:\s+(?:est|nous|vous|en\s+tant|c['’]est|acteur|marque))|$)/,
    /(?:[Ll]a\s+maison|[Ll]a\s+soci[eé]t[eé]|[Ll]e\s+groupe|[Ll]['’]entreprise|[Ll]['’]h[oô]tel|[Ll]e\s+restaurant|[Ll]a\s+brasserie|(?:[Ll]e|[Nn]otre|[Nn]os)\s+magasins?|(?:[Ll]a|[Nn]otre)\s+boutique|(?:[Ll]['’]|[Nn]otre\s+)enseigne|[Ll]a\s+clinique|[Ll]e\s+cabinet)\s*,?\s*([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ0-9&'’.\- ]{2,40}?)(?=[,.;!\n]|(?:\s+(?:recrute|recherche|bas[eé]|situ[eé]|est\s+un|valorise|compte))|$)/,
    /[Aa]mbassadeur(?:\s*\/\s*[Aa]mbassadrice)?\s+(?:de\s+|d['’])([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ0-9&'’.\- ]{2,40}?)(?=[,.;!\n]|(?:\s+(?:aupr[eè]s|recrute|recherche|situ[eé]))|$)/,
    /(?:fid[eé]lit[eé]\s+des\s+clients|satisfaction(?:\s+et\s+la\s+fid[eé]lit[eé])?\s+des\s+clients|clients\s+de\s+la\s+marque)\s+([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ0-9&'’.\-]{2,35})(?=[,.;!\n\s]|$)/,
  ];
  for (const rx of patterns) {
    const m = text.slice(0, 3000).match(rx);
    if (m) {
      const cand = m[1].trim().replace(/[,\-–|:.\s]+$/, "");
      if (cand.length >= 2 && !noiseRe.test(cand)) {
        return formatCompanyName(cand);
      }
    }
  }
  const emailM = text.match(/[a-z0-9._%+-]+@([a-z0-9-]+)\.[a-z]{2,}/i);
  if (emailM) {
    const dom = emailM[1].toLowerCase();
    if (!/^(?:gmail|yahoo|outlook|hotmail|orange|free|sfr|wanadoo|laposte|icloud|proton|protonmail|live|msn|francetravail|pole-emploi|indeed|hellowork|linkedin|meteojob)$/.test(dom)) {
      return formatCompanyName(dom.replace(/-/g, " "));
    }
  }
  return "";
}

export function formatCompanyName(raw?: string): string {
  if (!raw || /^(?:entreprise|entreprise\s+anonyme|confidentiel|non\s+communiqu[eé]|n\/a)$/i.test(raw.trim())) {
    return "Entreprise non précisée";
  }
  const clean = raw.replace(/(\([^)]*\))(\s*\1)+/g, "$1").trim();
  const naturalCase = (str: string) =>
    str
      .split(/(\s+|[-/])/)
      .map((w) => {
        if (/^(sas|sarl|sa|sasu|eurl|sci)$/i.test(w)) return w.toUpperCase();
        if (w.includes(".") && w === w.toLowerCase() && /\.(?:fr|com|net|org|io|me|eu|co\.uk)$/i.test(w)) return w.toLowerCase();
        if (/^[a-z]\.[a-z]/i.test(w)) return w.charAt(0).toUpperCase() + "." + w.charAt(2).toUpperCase() + w.slice(3);
        if (w.length <= 1) return w.toUpperCase();
        return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      })
      .join("");

  const match = clean.match(/^(.*?)\s*\((.*?)\)(.*)$/);
  if (match) {
    const legal = match[1].trim();
    const commercial = match[2].trim();
    if (commercial && legal && commercial.toLowerCase() !== legal.toLowerCase()) {
      return `${naturalCase(commercial)} (${naturalCase(legal)})`;
    }
    return naturalCase(commercial || legal);
  }
  return naturalCase(clean);
}

export function cleanCompanyName(name?: string): string {
  if (!name) return "";
  let s = name.replace(/\s*\(.*?\)\s*/g, "").trim();
  s = s.replace(/\s*[-–]\s*(?:\d{2,3}|2[AB])\s*$/i, "").trim();
  s = s.replace(/\s+(?:0[1-9]|[1-8]\d|9[0-5]|2[AB])$/i, "").trim();
  s = s.replace(/\b(SAS|SASU|SARL|EURL|SA|SNC|GIE|INC|LTD|CORP)\b/gi, "").trim();
  const withoutGroup = s.replace(/(?<!\.)\b(?:GROUP|GROUPE)\b/gi, "").replace(/\s+/g, " ").trim();
  if (withoutGroup.replace(/[^a-zA-Z0-9À-ÿ]/g, "").length >= 3) s = withoutGroup;
  s = s.replace(/\s+/g, " ");
  s = s.replace(/(?:\s*[-–]\s*|\s+)(?:H\s*\/\s*F(?:\s*\/\s*X)?|F\s*\/\s*H(?:\s*\/\s*X)?|H\s*\/\s*F\s*\/\s*NB)\s*[-–]?\s*$/i, "").replace(/\s*[-–]\s*$/i, "").trim();
  if (/^(?:\d{2,3}|2[AB]|entreprise|temps\s+partiel(?:\s+(?:h\s*\/\s*f|f\s*\/\s*h))?\s*[-–]*|temps\s+plein(?:\s+(?:h\s*\/\s*f|f\s*\/\s*h))?\s*[-–]*|tp|cdi|cdd|non\s+communiqu[eé]|confidentiel)$/i.test(s) || /^settings_/i.test(s)) return "";
  return s;
}

export interface CompanyGroupInfo {
  id: string;
  label: string;
  aliases: string[];
}

const _normGroupToken = (raw: string): string =>
  (raw || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(?:\s*[-–]\s*|\s+)(?:h\s*\/\s*f(?:\s*\/\s*x)?|f\s*\/\s*h(?:\s*\/\s*x)?|h\s*\/\s*f\s*\/\s*nb)\s*[-–]?\s*$/i, "")
    .replace(/\b(?:sasu?|sarl|eurl|sa|sci|snc|gie|inc|ltd|corp|group|groupe|france)\b/g, " ")
    .replace(/[^a-z0-9]/g, "");

const _COMPANY_GROUP_BY_ALIAS = new Map<string, CompanyGroupInfo>();
for (const [id, info] of Object.entries(companyGroups as Record<string, { label: string; aliases: string[] }>)) {
  const entry: CompanyGroupInfo = { id, label: info.label, aliases: info.aliases || [] };
  for (const alias of entry.aliases) {
    const tk = _normGroupToken(alias);
    if (tk.length >= 3 && !_COMPANY_GROUP_BY_ALIAS.has(tk)) {
      _COMPANY_GROUP_BY_ALIAS.set(tk, entry);
    }
  }
}

const _COMPANY_GROUP_ENTRIES = Array.from(_COMPANY_GROUP_BY_ALIAS.entries());
const _GROUP_INFO_CACHE = new Map<string, CompanyGroupInfo | null>();
export const _LEARNED_COMPANY_ALIASES = new Map<string, string>();

export const _normLearnedAliasKey = (raw?: string): string =>
  (raw || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(?:sasu?|sarl|eurl|sa|sci|snc|gie|inc|ltd|corp|group|groupe|france|recrutement)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");

export function setLearnedCompanyAliases(aliases: Record<string, string>) {
  _LEARNED_COMPANY_ALIASES.clear();
  for (const [k, v] of Object.entries(aliases || {})) {
    const ak = _normLearnedAliasKey(k);
    const ck = _normLearnedAliasKey(v);
    if (ak.length >= 3 && ck.length >= 3 && ak !== ck) {
      _LEARNED_COMPANY_ALIASES.set(ak, ck);
    }
  }
}

export function registerLearnedCompanyAlias(aliasRaw?: string, canonicalRaw?: string) {
  const ak = _normLearnedAliasKey(aliasRaw);
  const ck = _normLearnedAliasKey(canonicalRaw);
  if (ak.length >= 3 && ck.length >= 3 && ak !== ck) {
    _LEARNED_COMPANY_ALIASES.set(ak, ck);
  }
}

export function getCompanyGroupInfo(name?: string): CompanyGroupInfo | null {
  const key = (name || "").trim().toLowerCase();
  if (!key) return null;
  if (_GROUP_INFO_CACHE.has(key)) return _GROUP_INFO_CACHE.get(key) ?? null;
  const tk = _normGroupToken(key);
  let res: CompanyGroupInfo | null = tk.length >= 3 ? _COMPANY_GROUP_BY_ALIAS.get(tk) ?? null : null;
  if (!res && tk.length >= 3) {
    const words = new Set(key.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").split(" "));
    for (let i = 0; i < _COMPANY_GROUP_ENTRIES.length; i++) {
      const [aliasTk, info] = _COMPANY_GROUP_ENTRIES[i];
      if ((aliasTk.length >= 8 && tk.includes(aliasTk)) || (aliasTk.length >= 4 && words.has(aliasTk))) {
        res = info;
        break;
      }
    }
  }
  if (_GROUP_INFO_CACHE.size < 4000) _GROUP_INFO_CACHE.set(key, res);
  return res;
}

export function extractDomain(url?: string): string {
  if (!url) return "";
  try {
    const u = new URL(url.startsWith("http") ? url : "https://" + url);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

const IGNORED_FAVICON_HOSTS = [
  "linkedin.com", "google.com", "forms.gle", "francetravail.fr", "pole-emploi.fr",
  "indeed.com", "indeed.fr", "free-work.com", "welcometothejungle.com", "wttj.co",
  "hellowork.com", "meteojob.com", "glassdoor.com", "glassdoor.fr", "malt.fr",
  "malt.com", "apec.fr", "cadremploi.fr", "monster.fr", "notion.site", "typeform.com",
  "tally.so", "bit.ly", "tinyurl.com",
];

function isIgnoredFaviconHost(d: string): boolean {
  if (!d) return true;
  const low = d.toLowerCase();
  return IGNORED_FAVICON_HOSTS.some((h) => low === h || low.endsWith("." + h));
}

export function getEntityDomain(item: { website?: string; company?: string; name?: string; linkedin?: string; linkedin_url?: string }): string {
  if (!item) return "";
  if (item.website) {
    const d = extractDomain(item.website);
    if (d && !isIgnoredFaviconHost(d)) return d;
  }
  const comp = ((item.company || "") + " " + (item.name || "")).toLowerCase();
  const li = (item.linkedin || item.linkedin_url || "").toLowerCase();
  const known = Object.entries(companyDomains as Record<string, string>);
  for (const [k, dom] of known) {
    const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wordRe = new RegExp(`(?<![a-zàâäéèêëïîôöùûüç0-9])${escaped}(?![a-zàâäéèêëïîôöùûüç0-9])`, "i");
    if (wordRe.test(comp) || li.includes(k)) return dom;
  }
  const domainMatch = comp.match(/\b([a-z0-9-]+\.(?:com|fr|io|ai|eu|net|org|co|tech|app|dev))\b/i);
  if (domainMatch && !isIgnoredFaviconHost(domainMatch[1])) {
    return domainMatch[1].toLowerCase();
  }
  return "";
}

const AVATAR_PALETTES = [
  { bg: "#eff6ff", text: "#1d4ed8", border: "#bfdbfe" },
  { bg: "#f0fdf4", text: "#15803d", border: "#bbf7d0" },
  { bg: "#fdf4ff", text: "#7e22ce", border: "#f5d0fe" },
  { bg: "#fff7ed", text: "#c2410c", border: "#fed7aa" },
  { bg: "#f0fdfa", text: "#0f766e", border: "#99f6e4" },
  { bg: "#fef2f2", text: "#b91c1c", border: "#fecaca" },
  { bg: "#f8fafc", text: "#334155", border: "#cbd5e1" },
];

export function getAvatarColors(name: string) {
  let hash = 0;
  for (let i = 0; i < (name || "").length; i++) {
    hash = (hash << 5) - hash + name.charCodeAt(i);
    hash |= 0;
  }
  return AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];
}

export function getInitials(nameStr: string): string {
  const words = nameStr.replace(/[^a-zA-Z0-9\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  if (words.length === 1 && words[0].length >= 2) return words[0].substring(0, 2).toUpperCase();
  if (words.length === 1) return words[0][0].toUpperCase();
  return "EN";
}


export function getScoreBadgeTone(score?: number): string {
  const s = Number(score) || 0;
  if (s >= 80) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (s >= 65) return "bg-blue-50 text-blue-700 border-blue-200";
  if (s >= 50) return "bg-amber-50 text-amber-700 border-amber-200";
  return "bg-slate-100 text-slate-600 border-slate-200";
}

export function getContractFit(item: Partial<Prospect>, isClient: boolean) {
  if (!isClient) {
    return {
      type: "freelance",
      label: "Freelance",
      hint: "ESN / Réseau : missions de sous-traitance régie/forfait",
    };
  }
  const naf = (item.naf || "").trim();
  const size = (item.size || "").toLowerCase().trim();
  const sector = (item.sector || "").toLowerCase().trim();
  const isAgency =
    naf.startsWith("73.11") ||
    naf.startsWith("74.10") ||
    naf.startsWith("70.21") ||
    sector.includes("agence") ||
    sector.includes("publicit") ||
    sector.includes("design");

  if (item.careers_url && isAgency) {
    return { type: "freelance", label: "Freelance & Poste", hint: "Agence ouverte aux missions freelance ET ayant un poste ouvert" };
  }
  if (isAgency) {
    return { type: "freelance", label: "Freelance", hint: "Agence / Studio : renfort de production sur projets clients" };
  }
  if (item.careers_url || size.includes("20 à") || size.includes("50+") || size.includes("50 à 99") || size.includes("100+") || size === "eti") {
    return { type: "cdi", label: "CDI", hint: "Entreprise / Scale-up : recrutement CDI & équipe interne" };
  }
  return { type: "freelance", label: "Freelance", hint: "TPE / Startup : mission ponctuelle, MVP ou renfort agile" };
}

export function getCareersAction(item: Partial<Prospect>) {
  if (!item) return null;
  const cur = (item.careers_url || "").trim();
  const activeUrl = item.active_offer?.url || "";
  if (cur && cur !== activeUrl && (cur.includes("/job/") || cur.includes("/jobs/"))) {
    return {
      url: cur,
      label: "Voir l'offre en cours",
      title: "Consulter l'offre active sur leur portail officiel",
      isLive: true,
    };
  }
  if (cur && cur !== activeUrl) {
    return {
      url: cur,
      label: "Espace Carrières",
      title: "Consulter la page carrières officielle",
      isLive: false,
    };
  }
  const rawName = formatCompanyName(item.name || "").replace(/\s*\(.*?\)\s*/g, "").trim();
  if (rawName) {
    return {
      url: `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(rawName)}`,
      label: "Rechercher offres (LinkedIn)",
      title: `Rechercher les offres ouvertes de ${rawName} sur LinkedIn`,
      isLive: false,
      isFallback: true,
    };
  }
  return null;
}

export function getLinkedInInfo(item: Partial<Prospect & NetworkContact>, isClient: boolean) {
  const direct = (item.linkedin || item.linkedin_url || "").trim();
  if (direct && (direct.includes("/in/") || direct.includes("/search/"))) {
    const href = direct.startsWith("http") ? direct : `https://${direct}`;
    return { url: href, isDirect: true, title: "Ouvrir le profil LinkedIn" };
  }
  if (direct && direct.includes("linkedin.com/company/")) {
    const match = direct.match(/^https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/company\/([a-zA-Z0-9_\-]+)/);
    if (match && match[1] && !["unavailable", "about"].includes(match[1])) {
      return { url: `https://www.linkedin.com/company/${match[1]}/`, isDirect: true, title: "Ouvrir la page LinkedIn officielle" };
    }
  }
  if (isClient) {
    const rawName = (item.name || "").replace(/\s*\(.*?\)\s*/g, "").trim();
    return {
      url: `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(rawName)}`,
      isDirect: false,
      title: `Rechercher ${rawName} sur LinkedIn`,
    };
  }
  const query = [item.name || "", item.company || ""].filter(Boolean).join(" ");
  return {
    url: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(query)}`,
    isDirect: false,
    title: `Rechercher ${item.name || ""} sur LinkedIn`,
  };
}

export function getPersonLinkedInUrl(personName: string, companyName: string): string {
  const cleanComp = cleanCompanyName(companyName);
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(personName + (cleanComp ? ` "${cleanComp}"` : ""))}`;
}

const INVALID_LINKEDIN_COMPANIES = new Set([
  "entreprise", "confidentiel", "non precise", "non communique", "anonyme", "nc", "na",
]);

function isValidLinkedInCompany(clean: string): boolean {
  if (!clean || clean.length < 2 || /^\d+$/.test(clean)) return false;
  const fold = clean.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  return !INVALID_LINKEDIN_COMPANIES.has(fold);
}

export function getDesignersLinkedInUrl(companyName: string): string {
  const clean = cleanCompanyName(companyName);
  if (!isValidLinkedInCompany(clean)) return "";
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(clean)}&titleFreeText=${encodeURIComponent('"product designer" OR "ux designer" OR "ui designer"')}&origin=FACETED_SEARCH`;
}

export function getRecruiterLinkedInUrl(companyName: string): string {
  const clean = cleanCompanyName(companyName);
  if (!isValidLinkedInCompany(clean)) return "";
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(clean)}&titleFreeText=${encodeURIComponent('recruteur OR "talent acquisition" OR "ressources humaines" OR recrutement OR RH OR HR')}&origin=FACETED_SEARCH`;
}


export function getOfferLogoUrl(o: Offer): string {
  if (o.logo_url && o.logo_url.startsWith("http")) return o.logo_url;
  const flags = parseOfferFlags(o) as { logo?: string };
  return typeof flags.logo === "string" && flags.logo.startsWith("http") ? flags.logo : "";
}

