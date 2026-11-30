import type { NetworkContact, Offer, Prospect, SearchAlert } from "@/types";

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

export function formatCompanyName(raw?: string): string {
  if (!raw) return "Entreprise";
  const clean = raw.replace(/(\([^)]*\))(\s*\1)+/g, "$1").trim();
  const naturalCase = (str: string) =>
    str
      .split(/(\s+|[-/])/)
      .map((w) => {
        if (/^(sas|sarl|sa|sasu|eurl|sci)$/i.test(w)) return w.toUpperCase();
        if (w.includes(".")) return w.toLowerCase();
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
  s = s.replace(/\b(SAS|SASU|SARL|EURL|SA|SNC|GIE|INC|LTD|CORP|GROUP|GROUPE)\b/gi, "").trim();
  return s.replace(/\s+/g, " ");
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
  const known: [string, string][] = [
    ["inetum", "inetum.com"], ["nyou", "nyou.tech"], ["symbiose", "symbiose-emploi.com"],
    ["castorama", "castorama.fr"], ["leroy", "leroymerlin.fr"], ["lacoste", "lacoste.com"],
    ["cabaia", "cabaia.com"], ["manpower", "manpower.fr"], ["adecco", "adecco.fr"],
    ["randstad", "randstad.fr"], ["decathlon", "decathlon.fr"], ["monoprix", "monoprix.fr"],
    ["shakebiz", "shakebiz.fr"], ["tendances", "tendances.group"], ["nice-matin", "nicematin.com"],
    ["nice matin", "nicematin.com"], ["amadeus", "amadeus.com"], ["alten", "alten.com"],
    ["capgemini", "capgemini.com"], ["sopra", "soprasteria.com"], ["davidson", "davidson.fr"],
    ["extia", "extia.fr"], ["avisto", "avisto.com"], ["exalt", "exalt-company.com"],
    ["smile", "smile.eu"], ["klanik", "klanik.com"], ["squad", "squad.fr"],
    ["softeam", "softeam.fr"], ["youstock", "youstock.fr"], ["bodyguard", "bodyguard.ai"],
    ["trainsweateat", "trainsweateat.com"], ["epicnpoc", "epicnpoc.com"], ["harissa", "harissastudio.com"],
    ["artich", "artich.io"], ["basta", "app-basta.com"], ["onpush", "onpush.fr"],
  ];
  for (const [k, dom] of known) {
    if (comp.includes(k) || li.includes(k)) return dom;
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

export function formatCity(city?: string): string {
  if (!city) return "France";
  return city.toLowerCase().replace(/(^|[\s\-])([a-zà-ÿ])/g, (_, sep, ch) => sep + ch.toUpperCase());
}

export function formatDetailedAddress(raw?: string, defaultCity = "Nice"): string {
  if (!raw && !defaultCity) return "";
  const text = (raw || "").trim();
  if (!text) return formatCity(defaultCity);
  const minorWords = new Set(["de", "des", "du", "la", "le", "les", "et", "en", "sur", "sous", "aux", "au", "d'", "l'"]);
  return text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w, i) => {
      if (/^\d{5}$/.test(w)) return w;
      if (i > 0 && minorWords.has(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ");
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

export function formatTimeAgo(isoString?: string): string {
  if (!isoString) return "";
  try {
    const d = new Date(isoString.replace(" ", "T"));
    if (isNaN(d.getTime())) return "";
    const diffDays = Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays <= 0) return "aujourd'hui";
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

export function cleanOfferSummary(
  text?: string,
  dedupe?: { company?: string; location?: string; city?: string; rate?: string; metier?: string }
): string {
  if (!text) return "";
  let formatted = text.replace(/publi[ée]e?\s*le\s*(\d{4})-(\d{2})-(\d{2})/gi, (_, y, m, d) => {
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

export function parseCompensation(rateStr?: string) {
  if (!rateStr) return null;
  const s = rateStr.toLowerCase().replace(/\s+/g, " ").replace(/\u202f|\u00a0/g, "");
  const tjmMatch =
    s.match(/(?:tjm\s*|de\s*)?(\d{2,4})\s*(?:[€e]|eur)?\s*(?:[–\-àa]\s*(\d{2,4}))?\s*(?:€|eur)?\s*(?:\/|\s*par\s*)?(?:j|jour)/i) ||
    s.match(/tjm\s*(\d{2,4})(?:\s*[–\-]\s*(\d{2,4}))?/i);
  if (tjmMatch) {
    const val = parseInt(tjmMatch[1], 10);
    return { type: "tjm", tjm: val, hourly: Math.round(val / 7), annual: Math.round(val * 218) };
  }
  const hourMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:€|eur)?\s*(?:\/|\s*par\s*)?h(?:eure)?/i);
  if (hourMatch) {
    const val = parseFloat(hourMatch[1].replace(",", "."));
    return { type: "hourly", hourly: val, tjm: Math.round(val * 7), annual: Math.round(val * 1607) };
  }
  const monthMatch = s.match(/(\d[\d\s]*)\s*(?:€|eur)?\s*(?:\/|\s*par\s*)?mois/i);
  if (monthMatch) {
    const val = parseInt(monthMatch[1].replace(/\s/g, ""), 10);
    return { type: "monthly", monthly: val, annual: val * 12, hourly: Math.round(val / 151.67), tjm: Math.round(val / 21) };
  }
  const kanMatch = s.match(/(\d{2,3})\s*(?:[–\-]\s*(\d{2,3}))?\s*k(?:€|eur)?(?:\/|\s*par\s*)?an/i);
  if (kanMatch) {
    const val = parseInt(kanMatch[1], 10) * 1000;
    return { type: "annual", annual: val, hourly: Math.round(val / 1607), tjm: Math.round(val / 218) };
  }
  const anMatch = s.match(/(\d{4,6})\s*(?:€|eur)?\s*(?:\/|\s*par\s*)?an/i);
  if (anMatch) {
    const val = parseInt(anMatch[1], 10);
    return { type: "annual", annual: val, hourly: Math.round(val / 1607), tjm: Math.round(val / 218) };
  }
  const genericMatch = s.match(/(\d{2,4})\s*(?:€|eur)/i);
  if (genericMatch) {
    const val = parseInt(genericMatch[1], 10);
    if (val >= 200 && val <= 1800) {
      return { type: "tjm", tjm: val, hourly: Math.round(val / 7), annual: Math.round(val * 218) };
    }
  }
  return null;
}

export function isNightOrShiftWork(offer: Offer): boolean {
  const text = `${offer.title || ""} ${offer.summary || ""} ${offer.notes || ""}`.toLowerCase();
  return /travail de nuit|\bnuit\b|nocturne|nocturnes|horaires d[ée]cal[ée]s|soir[ée]e|astreinte|2x8|3x8|garde/i.test(text);
}

export function getOfferMode(offer: Offer): "remote" | "hybrid" | "onsite" {
  const remote = (offer.remote || "").toLowerCase();
  const text = `${offer.title || ""} ${offer.summary || ""} ${offer.location || ""}`.toLowerCase();
  if (remote === "full" || /full remote|100%\s*remote|t[ée]l[ée]travail total|100%\s*t[ée]l[ée]travail/i.test(text)) {
    return "remote";
  }
  if (remote === "partial" || /hybride|hybrid|mixte|t[ée]l[ée]travail partiel|[1-4]\s*jours? de t[ée]l[ée]travail|remote partiel/i.test(text)) {
    return "hybrid";
  }
  return "onsite";
}

export function getOfferAddress(offer: Offer): string {
  const loc = (offer.location || "").trim();
  const city = (offer.city || "").trim();
  const full = `${loc} ${offer.summary || ""} ${offer.title || ""} ${offer.company || ""} ${(offer.details_snippet || "").slice(0, 1500)}`;

  if (/a[eé]roport(?:\s+nice)?(?:\s+c[oô]te d'azur)?/i.test(full)) {
    if (/terminal\s*1/i.test(full)) return "Aéroport Nice Côte d'Azur - Terminal 1 (06200 Nice)";
    if (/terminal\s*2/i.test(full)) return "Aéroport Nice Côte d'Azur - Terminal 2 (06200 Nice)";
    return "Aéroport Nice Côte d'Azur (06200 Nice)";
  }
  if (/sophia[\s\-]?antipolis/i.test(full)) {
    return "Sophia Antipolis (06560 Valbonne)";
  }
  const districtMatch = full.match(/\b(Ar[eé]nas|M[eé]ridia|Plaine du Var|Lingosti[eè]re|Riquier|Lib[eé]ration|Port de Nice|Promenade des Anglais|Cimiez|Pasteur|Saint-Roch|Carras|Nice Est|Nice Ouest|Nice Nord|Nice Centre|Vieux Nice|Garibaldi)\b/i);
  const district = districtMatch ? districtMatch[1] : null;
  const cpMatch = full.match(/\b((?:0[1-9]|[1-8]\d|9[0-8])\d{3})\b(?:\s+([A-Za-zÀ-ÿ\- ]+))?/i);
  if (cpMatch) {
    const cp = cpMatch[1];
    let cityName = cpMatch[2] ? cpMatch[2].trim() : city || loc || "Nice";
    cityName = cityName.split(/[\s·,;()]/)[0];
    const formattedTown = formatCity(cityName);
    return district ? `${cp} ${formattedTown} (${district})` : `${cp} ${formattedTown}`;
  }
  if (loc && !["france", "télétravail", "remote"].includes(loc.toLowerCase())) {
    return formatCity(loc.replace(/\s+/g, " ").replace(/\s*,\s*france$/i, "").trim());
  }
  return city ? (city.toLowerCase() === "nice" ? "06000 Nice" : formatCity(city)) : "06000 Nice";
}

export function refineOfferAddress(offer: Offer, prospects: Array<{ name?: string; siren?: string; address?: string; city?: string; postal_code?: string }> = []): { address: string; isSirene: boolean } {
  const baseAddress = getOfferAddress(offer);
  if (!prospects.length) return { address: baseAddress, isSirene: false };

  const compKey = normalizeForDedupe(offer.company || "").replace(/[^a-z0-9]/g, "");
  const siren = offer.prospect_match?.siren;
  const offerCity = normalizeForDedupe(offer.location || offer.city || "").split(/[^a-z]+/).filter((w) => w.length >= 3)[0] || "";

  const match = prospects.find((p) => {
    if (!p.address || !/\d/.test(p.address)) return false;
    if (siren && p.siren === siren) {
      const pCity = normalizeForDedupe(p.city || p.address || "");
      return !offerCity || pCity.includes(offerCity);
    }
    if (!compKey || compKey.length < 3) return false;
    const pKey = normalizeForDedupe(p.name || "").replace(/[^a-z0-9]/g, "");
    if (!pKey || (pKey !== compKey && !pKey.includes(compKey) && !compKey.includes(pKey))) return false;
    const pCity = normalizeForDedupe(p.city || p.address || "");
    return !offerCity || pCity.includes(offerCity);
  });

  if (match?.address) {
    return { address: match.address.trim(), isSirene: true };
  }
  return { address: baseAddress, isSirene: false };
}

export const JOB_TAXONOMY = [
  {
    category: "design",
    categoryLabel: "Design & Produit",
    subs: [
      { key: "uiux", label: "UI/UX & Product Design", test: (t: string) => /ui[\/\s]?ux|ux[\/\s]?ui|\bux\b|\bui\b|product design|service.*designer|business designer|designer produit|design system|figma|wireframe|ergonom|maquett/i.test(t) },
      { key: "da", label: "Direction Artistique & Graphisme", test: (t: string) => /direction artistique|directeur artistique|directrice artistique|\bda\b|graphi|brand design|identit[eé] visuelle|\b3d\b|infograph|illustrat|webdesign|\bdesigner\b/i.test(t) },
      { key: "video", label: "Vidéo, Montage & Motion", test: (t: string) => /monteur\s*(?:vid[eé]o|audiovisuel|cin[eé]ma|trucage)|monteur-?cadreur|montage vid[eé]o|motion design|audiovisuel|cadreur|vid[eé]aste|after effects|premiere pro|photographe/i.test(t) },
    ],
  },
  {
    category: "product",
    categoryLabel: "Produit & Gestion de projet",
    subs: [
      { key: "pm", label: "Product Manager / Owner & Chef de projet", test: (t: string) => /product manager|product owner|chef de produit|\bpo\b|\bpmo\b|project management officer|chef(?:\s*-\s*cheffe|\(fe\)|\.?fe|e)?\s+(?:de\s+)?projets?|directeur(?:\(rice\)|rice)?\s+de\s+projets?|scrum master|agile|coordinateur(?:\(trice\)|trice)?\s+(?:de\s+)?(?:programme|centre)|project manager|\bmoa\b|\bmoe\b|\bamo\b|ma[iî]trise d['’]ouvrage|charg[eé](?:\(e\)|\/e|e)?\s+(?:de\s+)?(?:mission|projet|coordination|planification)|operations? coordinator|planificateur|demand planner/i.test(t) },
    ],
  },
  {
    category: "marketing",
    categoryLabel: "Marketing & Communication",
    subs: [
      { key: "social", label: "Social Media & Influence", test: (t: string) => /social m[eé]dia|community manag|influence|tiktok|instagram|r[eé]seaux sociaux|\bugc\b|content creator|cr[eé]at(eur|rice) de contenu/i.test(t) },
      { key: "comm", label: "Marketing, Communication & SEO", test: (t: string) => /marketing|charg[eé](?:\(e\)|e)? de comm|communication|relations presse|media relations|presse|promotion|brand manager|digital manager|\bseo\b|\bsea\b|trafic manager/i.test(t) },
      { key: "copy", label: "Copywriting & Rédaction", test: (t: string) => /copywrit|ux writ|r[eé]dact|concepteur.r[eé]dacteur|storytelling|content manager|content design|journaliste|[eé]ditorial/i.test(t) },
      { key: "ecom", label: "E-Commerce & Acquisition", test: (t: string) => /shopify|e-commerce|ecommerce|\bconversion\b|\bcro\b|\bgrowth\b|acquisition|meta ads|google ads|marketplace|merchandising/i.test(t) },
    ],
  },
  {
    category: "tech",
    categoryLabel: "Tech, IT & Data",
    subs: [
      { key: "nocode", label: "No-Code & Automatisation", test: (t: string) => /no-?code|\bwebflow\b|\bframer\b|\bbubble\.io\b|\bmake\.com\b|\bzapier\b|\bairtable\b|\bn8n\b/i.test(t) },
      { key: "dev", label: "Développement & Ingénierie Logicielle", test: (t: string) => /d[eé]veloppe(ur|use)|\bdeveloper\b|software.*engineer|d[eé]veloppement logiciel|architecte?\s+(?:logiciel|applicatif|technique|cloud|solutions?|web|mobile|front|back|fullstack)|front-?end|back-?end|fullstack|tech lead|\bangular\b|\bvba\b|\breact(?:\.?js)?\b|\bvue(?:\.?js)?\b|\bnode(?:\.?js)?\b|\bpython\b|\bjavascript\b|\btypescript\b|\bflutter\b|\bios\b|\bandroid\b|\bjava\b|c\+\+|\bphp\b|\.net\b|\bdevops\b|\bdevsecops\b|\bkubernetes\b|\bcloud\b|\bfpga\b|embarqu[eé]|testeur logiciel|\btlo\b/i.test(t) },
      { key: "it_support", label: "IT, Systèmes, Réseaux & Cybersécurité", test: (t: string) => /administrateur (?:syst[eè]me|moodle|plm)|architecte?\s+(?:r[eé]seau|syst[eè]mes?|s[eé]curit[eé]|cybers[eé]curit[eé]|infra(?:structure)?|\bsi\b|\bit\b)|syst[eè]mes? et r[eé]seaux|syst[eè]mes? d['’]information|infrastructure informatique|middleware|\bplm\b|\bsi\b|\bsic\b|(?:ing[eé]nieur|administrateur|technicien)\s+r[eé]seau|technicien informatique|correspondant informatique|consultant fonctionnel|analyste fonctionnel|qa fonctionnel|support fonctionnel|mainframe|support (?:it|informatique|applicatif)|int[eé]grateur siem|consultant grc|helpdesk|cybers[eé]curit[eé]|\bcsirt\b|\bsoc\b|t[eé]l[eé]com|\bftth\b|gsm\s*-\s*radio|\berp\b|\bsap\b|dsi\b|responsable d['’]application|\btma\b/i.test(t) },
      { key: "data", label: "Data, IA & BI", test: (t: string) => /data analyst|data scientist|data engineer|architecte?\s+(?:data|ia|donn[eé]es|bi)|business analyst|product definition analyst|business intelligence|\bbi\b|machine learning|deep learning|computer vision|intelligence artificielle|\bia\b|power bi|tableau/i.test(t) },
    ],
  },
  {
    category: "vente",
    categoryLabel: "Commerce & Vente",
    subs: [
      { key: "boutique", label: "Vente en boutique, Magasin & Luxe", test: (t: string) => /conseill(er|ère)\s+(?:de\s+)?(?:vente|mode)|vendeu(r|se)|boutique|showroom|magasin|point de vente|department manager|store manager|directeur(?:\.?trice)?\s+(?:de\s+)?magasin|responsable\s+(?:de\s+)?magasin|agent de comptoir|pop-up|pr[eê]t[- ]?[aà][- ]?porter/i.test(t) },
      { key: "commercial", label: "Commercial B2B, Account & Terrain", test: (t: string) => /commercial|\bsales\b|business develop|business manager|account manager|account executive|customer success|relation(?:s)? (?:client(?:s)?|partenaires|investisseurs|entreprises)|service(?:s)? client(?:s)?|accueil client|t[eé]l[eé]conseill|\bsav\b|\badv\b|partenariat|territory manager|chef de secteur|comptes? cl[eé]s?|directeur de comptes?|apporteur d['’]affaires|responsable de secteur|responsable de r[eé]gion|directeur r[eé]gional|responsable r[eé]gional|itin[eé]rant|n[eé]gociat(eur|rice)|\bvrp\b|prospection|prospecteur|charg[eé](?:\(e\)|e)?\s*(?:de\s+)?client[eè]le|conseiller\s+(?:de\s+)?client(?:[eè]le)?|charg[eé](?:\(e\)|e)? d['’]affaires|ing[eé]nieur d['’]affaires|chef des ventes|\bventes?\b|conqu[eê]te\s*&\s*fid[eé]lisation|portefeuille|(?:responsable|directeur(?:\(trice\)|\.?trice)?)\s+(?:d['’]\s*)?agence|charg[eé] de d[eé]veloppement|charg[eé](?:\(e\)|e)? d['’]enqu[eê]te/i.test(t) },
      { key: "distribution", label: "Caisse & Grande Distribution", test: (t: string) => /h[oô]te(?:sse)?\s*(?:d['’]accueil|de\s*caisse|services clients)|employ[eé](?:\(e\)|e)?\s*(?:commercial|de\s+libre[- ]service|libre[- ]service|r[oô]tisserie|fruits)|supermarch[eé]|manager commerce|manageur bazar|responsable de d[eé]partement|responsable literie|[eé]picerie|primeurs?|fruits et l[eé]gumes|pr[eé]parateur fra[iî]che|merchandis(?:er|eur)|marchandiseur|inventoriste|rayon|eldph|caisse|mise en rayon|grande distribution|drive/i.test(t) },
    ],
  },
  {
    category: "bouche",
    categoryLabel: "Restauration & Métiers de bouche",
    subs: [
      { key: "boulangerie", label: "Boulangerie, Pâtisserie & Métiers de bouche", test: (t: string) => /boulang[eè]r(?:ie)?|p[aâ]tissier|p[aâ]tisserie|tourier|bouch[eè]r|charcutier|traiteur|fromager|poissonn?ier|poissonnerie|tonnelier/i.test(t) },
      { key: "restauration", label: "Restauration, Service & Hôtellerie", test: (t: string) => /restauration|restaurant|cantine|buvetier|\brunner\b|serveu(r|se)|barman|barista|chef de rang|chef de partie|chef g[eé]rant|responsable de salle|responsable de plonge|sushi(?:man|woman)?|pr[eé]parations froides|cuisine|cuisini(?:er|ère)|commis|plongeur|h[oô]tel|r[eé]ceptionniste|(?:chef(?:\(fe\)|e)?|responsable|premier)\s+de\s+r[eé]ception|gour?vernante?|femme de chambre|valet de chambre|[eé]quipier|pizza[iï]olo|sommelier/i.test(t) },
    ],
  },
  {
    category: "aeroport",
    categoryLabel: "Aéroport, Transport & Logistique",
    subs: [
      { key: "aeroport", label: "Aéroport (Escale & Piste)", test: (t: string) => /a[eé]roport|agent d'escale|agent de piste|bagagiste|aviapartner|alyzia|swissport|handling|a[eé]ronautique/i.test(t) },
      { key: "surete", label: "Sûreté, Sécurité & Défense", test: (t: string) => /s[uû]ret[eé]|cqp\s*asa|filtrage|agent(?:\s*\/\s*agente?)?\s+de\s+s[eé]curit[eé]|agent de surveillance|t[eé]l[eé]surveillance|rondier|ma[iî]tre[- ]?chien|cynophile|garde du corps|chef de poste|s[eé]curit[eé] incendie|s[eé]curit[eé] priv[eé]e|responsable s[eé]curit[eé]|coordinateur s[eé]curit[eé]|agent de pr[eé]vention|protection incendie|\bssiap\b|\bssi\b|\bhse\b|vigile|minist[eè]re des arm[eé]es|arm[eé]e|d[eé]fense|naval|gendarmerie|r[eé]serviste|pompier/i.test(t) },
      { key: "transport", label: "Transport & Conduite (Chauffeur, Livreur)", test: (t: string) => /chauffeur|conduct(?:eur|rice)(?!\s+de\s+travaux)|\bpl\b|\bspl\b|livreu(r|se)|transporteur|convoyeur de v[eé]hicules|coursier|\bvtc\b|taxi|matelot|exploitant transport|pilotage transport|superviseur transport|coordinateur\s+transport|agent\s+de\s+courrier|facteur|location de v[eé]hicules/i.test(t) },
      { key: "logistique", label: "Logistique, Entrepôt & Supply Chain", test: (t: string) => /cariste|carsite|logistique|logisticien(?:ne)?|magasinier|pr[eé]parat(eur|rice) de commandes?|manutention|caces|supply chain|affr[eé]teur|entrep[oô]t|agent de quai|chef de quai|agent de tri|agent de trafic|transit maritime|(?:responsable|adjoint|agent|charg[eé])\s+d['’]exploitation|coordinateur\s+de\s+flux|douane|(?:agent|responsable)\s+(?:gestion\s+des\s+|de\s+)stocks?/i.test(t) },
    ],
  },
  {
    category: "sante_services",
    categoryLabel: "Santé, Social & Services",
    subs: [
      { key: "medical", label: "Médical, Pharma & Soins", test: (t: string) => /infirmi(er|ère)|m[eé]decin|chirurgien|dentiste|stomatologue|implantologue|dosim[eé]triste|chef de bloc|(?<![a-zàâäéèêëïîôöùûüç])orl(?![a-zàâäéèêëïîôöùûüç])|(?:ortho|p[eé]do|endo|paro)dontiste|(?:cardio|pneumo|ophtalmo|gyn[eé]co|dermato|neuro|rhumato|endocrino|radio|uro|n[eé]phro|gastro|h[eé]mato|onco|podo|ost[eé]o|angi)logue|oftalmologo|p[eé]diatre|psychiatre|g[eé]riatre|anesth[eé]siste|sage-femme|ergoth[eé]rapeute|psychomotricien|di[eé]t[eé]ticien|opticien|optom[eé]triste|(?:audio|ortho|podo-?ortho|oculo)?proth[eé]siste|[eé]pith[eé]siste|orthop[eé]d(?:iste|ie|ique)|orth[eé](?:siste|se)|orthoptiste|ost[eé]opathe|chiropracteur|aide-soignant|aide m[eé]dico-psychologique|aide aux personnes [aâ]g[eé]e?s?|agents? de soins|soins?\s+[aà]\s+domicile|soignant|\bide\b|\bibode\b|\bidec\b|\baes\b|\basd\b|\basg\b|\bamp\b|ehpad|clinique|h[oô]pital|hospitalier|addictologie|(?<![a-zàâäéèêëïîôöùûüç])dentaire(?![a-zàâäéèêëïîôöùûüç])|pharmaci|pr[eé]parateur en pharmacie|(?<![a-zàâäéèêëïîôöùûüç])kin[eé](?:sith[eé]rapeute)?(?![a-zàâäéèêëïîôöùûüç])|orthophon|psychologue|radiologie|manipulateur\s+(?:en\s+radiologie|radio|irm)|ambulanci(er|ère)|brancardier|m[eé]dical|m[eé]dico[- ]?socia|m[eé]dic(?:o|aux)[-\s]*techniques?|(?<![a-zàâäéèêëïîôöùûüç])sant[eé](?![a-zàâäéèêëïîôöùûüç])|patient activation/i.test(t) },
      { key: "animalier", label: "Animalier, Vétérinaire & Toilettage", test: (t: string) => /v[eé]t[eé]rinaire|\basv\b|auxiliaire sp[eé]cialis[eé] v[eé]t[eé]rinaire|toiletteu(?:r|se)|animalier|animalerie|soigneur animalier|pension canine|[eé]leveur|palefrenier/i.test(t) },
      { key: "social_edu", label: "Social, Éducation & Petite Enfance", test: (t: string) => /travailleu(?:r|se)\s+sociale?|assistant(?:e)?\s+(?:de\s+service\s+)?sociale?|(?:m[eé]diat(?:eur|rice)|r[eé]f[eé]rent|intervenant|coordinateur)\s+sociale?|\bcesf\b|[eé]conomie sociale et familiale|[eé]ducat(eur|rice)|services?\s+[eé]ducatifs?|personnel [eé]ducatif|p[eé]dagogique|protection des majeurs|majeurs prot[eé]g[eé]s|\bmjpm\b|planning familial|espace de rencontre|pension de famille|m[eé]diat(?:eur|rice) scientifique|moniteur|aide [aà] domicile|aide de vie|intervenant [aà] domicile|agent de portage|assistance [aà] la mobilit[eé]|garde (?:de\s+\d+\s+)?d?'?enfants?|nounou|nanny|baby-?sitter|babysit|childcare|petite enfance|cr[eè]che|au?xil?i?aire de vie|ma[iî]tre(?:sse|\.?sse)? de maison|samu social|\beje\b|\baesh\b|accompagnant|accompagnateur de personne|enseignant|professeur|\bprof\b|donner des cours|soutien scolaire|formateur|responsable formation|centre de formation|surveillant.*(?:examens?|internat)|visiteur de nuit|vie [eé]tudiante|centre carri[eè]re|animateur|animation|atsem|scolaire|p[eé]riscolaire|service civique/i.test(t) },
      { key: "esthetique", label: "Artisanat, Beauté & Coiffure", test: (t: string) => /fleuriste|coiff(eur|euse)|coiffure|esth[eé]ti(cien|cienne)|institut de beaut[eé]|beaut[eé]|parfumerie|parfum|make[- ]?up|maquillage|ambassadrice?.*(?:beaut[eé]|parfum|soin)|animatrice.*(?:make[- ]?up|parfum|soin|beaut[eé])|cosm[eé]tique|\bspa\b|masseuse|masseur|onglerie|couturier/i.test(t) },
      { key: "sport", label: "Sport, Fitness & Coaching", test: (t: string) => /coach sportif|[eé]ducateur sportif|animateur sportif|moniteur sportif|ma[iî]tre[- ]?nageur|\bsport(if|ive|s)?\b|fitness|pilates|yoga|padel|tennis|natation|gymnast/i.test(t) },
      { key: "agri", label: "Agriculture, Vigne, Forêt & Espaces verts", test: (t: string) => /jardinier|paysagiste|espaces verts|[eé]lagueur|elagueur|arboriste|arboricole|ouvrier agricole|tractoriste|tailleur de vigne|vigne|viticul|service bois|forestier/i.test(t) },
      { key: "services", label: "Propreté, Entretien & Services généraux", test: (t: string) => /nettoyage|nettoiement|collecte de d[eé]chets|tri des d[eé]chets|agent d['’]entretien|agent de services?|agent multiservices|facility manager|agent technique(?: et entretien)?|ouvrier d['’]entretien|employ[eé] de maison|ling[eè]re|linger\b|lingerie|factotum|agent d['’]accueil d[eé]chetterie|porteur(?:\s*-\s*porteuse)? fun[eé]raire|propret[eé]|m[eé]nage|m[eé]nag[eè]re|laveur|gardien|services g[eé]n[eé]raux|polyvalent|aide [aà] domicile|auxiliaire/i.test(t) },
    ],
  },
  {
    category: "admin_rh",
    categoryLabel: "Admin, Finance, Juridique & RH",
    subs: [
      { key: "juridique", label: "Juridique, Notariat & Conformité", test: (t: string) => /juriste|juridique|notaire|avocat|clerc|formaliste|paralegal|\bdpo\b|conformit[eé]|compliance|huissier|commissaire de justice|droit\s+(?:des\s+affaires|social|immobilier|public|fiscal)/i.test(t) },
      { key: "admin", label: "Administration, Gestion, Achats & Compta", test: (t: string) => /assistant(e)?|secr[eé]taire|comptable|comptabilit[eé]|contr[oô]leu(?:r|se)(?:\s*\/\s*contr[oô]leuse)?\s+(?:de\s+gestion|interne)|gestion administrative|gestion financi[eè]re|ing[eé]nierie financi[eè]re|conseiller de gestion|gestion d['’]entreprises?|recouvrement|facturation|paie|gestionnaire|contract manager|achats|acheteur|approvisionneur|administratif|chef de mission|directeur de mission|directeur d['’][eé]tablissement|pr[eé]visionniste|price analyst|chief financial officer|\bcfo\b|\braf\b|\bdaf\b|fond[eé] de pouvoir|responsable de dossiers|documentaliste|[eé]conomiste|montage financ/i.test(t) },
      { key: "service_public", label: "Service Public, Collectivités & Mairie", test: (t: string) => /mairie|collectivit[eé]|cni passeport|france services|agence postale|service public|administrateur ad'hoc/i.test(t) },
      { key: "rh", label: "RH, Recrutement & Direction", test: (t: string) => /ressources humaines|\brh\b|recrutement|recruteur|talent acquisition|gestionnaire paie|directeur(?:\(trice\)|trice)?\s+(?:g[eé]n[eé]ral|adjoint|d'agence|de site|d[eé]l[eé]gu[eé])|responsable de site|chef de site|responsable de bureau|chef d'entreprise|franchis[eé]|office manager|consultant emploi|insertion/i.test(t) },
    ],
  },
  {
    category: "immo_banque",
    categoryLabel: "Immobilier, Banque & Assurance",
    subs: [
      { key: "immo", label: "Immobilier, Syndic & Copropriété", test: (t: string) => /immobilier|immo(?:bili[eè]re)?\b|gestion locative|copropri[eé]t[eé]|syndic|mandataire|diagnostics? immobiliers?|agent(?:\(e\))?\s+de\s+visites?|transaction habitation|responsable de r[eé]sidence|responsable de programmes|r[eé]sidence [eé]tudiante|agent[·.]?e de proximit[eé]|responsable de proximit[eé]/i.test(t) },
      { key: "banque", label: "Banque, Assurance & Finance", test: (t: string) => /conseiller(?:\(ère\)|ère)?\s*(?:-\s*ere\s*)?(?:client[eè]le|bancaire|accueil|patrimonial|mutualiste)|banqu(?:e|ier)|assurance|gestion de patrimoine|courtier|charg[eé](?:\(e\)|e)?\s+de\s+client[eè]le|charg[eé]\s+d'indemnisation|souscription iard|expert dommage|centre d'affaires|financements?\s+structur[eé]s|fp&a|sinistres|audit|financier|portfolio manager/i.test(t) },
    ],
  },
  {
    category: "btp_industrie",
    categoryLabel: "BTP, Ingénierie & Industrie",
    subs: [
      { key: "btp", label: "BTP, Architecture, Études & Travaux", test: (t: string) => /\bbtp\b|\bvrd\b|\btp\b|ma[çc]on|coffreur|tailleur de pierre|man(?:oe|œ|o)uvre|terrassier|pelleteur|cylindreur|calorifugeur|marbrier|agenceur|solier|ferrailleur|grutier|cordiste|(?:aide\s+|chef\s+)?sondeur|dallagiste|staffeur|[eé]chafaudeur|scaphandrier|ouvrier des fondations|charpente m[eé]tallique|ascenseurs?|\birve\b|rechercheur de fuites|plombier|plomberie|[eé]lectrici(?:en|t[eé])|menuisier|menuiser|m[eé]tallier|t[oô]lier|c[aâ]bleur|peintre|chantier|conducteur de travaux|charpentier|projeteur|dessinateur|architecture(?!\s+(?:logicielle|syst[eè]me|si|cloud|data|ia|r[eé]seau|applicative))|architecte(?!\s+(?:ia|data|donn[eé]es|bi|cloud|logiciel|applicatif|technique|solutions?|web|mobile|r[eé]seau|syst[eè]mes?|s[eé]curit[eé]|cybers[eé]curit[eé]|infra(?:structure)?|\bsi\b|\bit\b))|g[eé]om[eè]tre|m[eé]treur|\bcvc|\bcvcd|\bcfa\b|\bcfo\b|g[eé]nie [eé]lectrique|[eé]clairage public|tuyauterie|batteur tuyau|cuisiniste|eau potable|centraliste|travaux|bureau (?:d['’])?[eé]tudes|charg[eé] d['’][eé]tudes|[eé]tudes? de prix|coordonnateur sps|construction|couvreur|couverture|fa[çc]adier|r[eé]gleur d['’]enrob[eé]|poseur|frigoriste|chauffagiste|ventilation|g[eé]nie climatique|climati(?:cien|sation)|[eé]tanch(?:eur|euse)|bardeur|plaquiste|zingu?eur|canalisateur|tuyauteur|carrel(?:eur|age)|serrurier|r[eé]novation|b[aâ]timent|fibre optique|hydraulique|r[eé]alisation\b/i.test(t) },
      { key: "industrie", label: "Industrie, Ingénierie & Maintenance", test: (t: string) => /technicien|maintenance|ing[eé]nieur|ing[eé]nierie|op[eé]rateur|usinage|usineur|fraiseur|programmeur cnc|perceur|soudeur|soudage|[eé]lectrom[eé]canicien|qualit[eé]|\bqse\b|hygi[eè]ne et s[eé]curit[eé]|radioprotection|chaudronnier|m[eé]canicien|m[eé]canique|carrossier|pneumatique|automobile|centre auto|v[eé]hicules? d['’]occasion|r[eé]ceptionnaire v[eé]hicules?|pi[eè]ces de rechange|atelier|production|industriel|industrialisation|automatis|process|charg[eé] d['’]essais|mesures physiques|laboratoire|m[eé]trolog(?:ie|ue)|automaticien|[eé]lectronicien|hydraulicien|atomicien|chalumiste|nacelliste|[eé]lingueur|monteur|tourneur|stratifieur|r[eé]gleur|cisailleur|plieur|t[oô]lerie|imprimeur|massicotier|ouvrier de chai|agent de chai|agente? de conditionnement|mouleuse|salaison|haloir|examens non destructifs|supervision linky|fabrication|ligne cms|con?duct(?:eur|rice) de ligne|contr[oô]leur (?:tridimensionnel|dimensionnel)|\bivvq\b|metteur au point|multitechniques?|coordinateur technique|relev[eé]\s+compteurs|installateur|concepteur (?:outillage|[eé]lectrique|machines|carte|sch[eé]mas)|hardware|propulsion|rtl designer|responsable technique|sous[- ]syst[eè]me/i.test(t) },
    ],
  },
  {
    category: "tourisme",
    categoryLabel: "Tourisme, Voyage & Culture",
    subs: [
      { key: "event", label: "Tourisme, Voyage, Événementiel, Culture & Loisirs", test: (t: string) => /touris|voyage|forfaitiste|croisi[eè]re|tour[- ]op[eé]rateur|agence de voyage|camping|agent de r[eé]servation|[eé]v[eéè]nementiel|billetterie|mus[eé]e|exposition|charg[eé] d['’]accueil|concierge(?:rie)?|h[oô]tesse d['’]accueil|croupier|casino|figurant|m[eé]diat(?:eur|rice)\s+culturel|culturel(?:le)?|biblioth[eè]que|biblioth[eé]caire|m[eé]diath[eè]que|th[eé][aâ]tre|spectacle|r[eé]gisseur|backliner|conservatoire|galerie d['’]art|archiviste|sc[eé]nographe|patrimoine\s+(?:culturel|historique)|monuments?\s+historiques?/i.test(t) },
    ],
  },
  {
    category: "autre",
    categoryLabel: "Autres secteurs",
    subs: [
      { key: "autre", label: "Autres métiers", test: () => false },
    ],
  },
];

export const ALL_METIER_KEYS = JOB_TAXONOMY.flatMap((c) => c.subs.map((s) => s.key));

const _offerTagsCache = new WeakMap<
  Offer,
  {
    metierTags: { key: string; label: string; category: string }[];
    primaryMetierTag: { key: string; label: string; category: string } | null;
    screenKey: "screen" | "noscreen";
    reqTags: { key: string; label: string }[];
    diplomaKey: string;
    langKey: string;
    licenseKey: string;
    isNight: boolean;
  }
>();

export function getOfferTags(o: Offer) {
  const cached = _offerTagsCache.get(o);
  if (cached) return cached;
  const title = o.title || "";
  const summary = o.summary || "";
  const metier = o.metier || "";
  const skills = o.skills_req || "";
  const source = (o.source || "").toLowerCase();
  const contract = (o.contract || o.offer_type || "").toLowerCase();
  const titleText = `${title} ${metier}`.toLowerCase();
  const text = `${title} ${summary} ${metier} ${skills} ${contract} ${o.remote || ""}`.toLowerCase();

  const matchedSubs: { key: string; label: string; category: string }[] = [];
  for (const passText of [titleText, text]) {
    if (matchedSubs.length > 0) break;
    for (const cat of JOB_TAXONOMY) {
      for (const sub of cat.subs) {
        if (sub.key === "autre") continue;
        if (sub.test(passText)) {
          matchedSubs.push({ key: sub.key, label: sub.label, category: cat.category });
        }
      }
    }
  }
  if (matchedSubs.length === 0) {
    if (source.includes("product jobs")) {
      matchedSubs.push({ key: "uiux", label: "UI/UX & Product Design", category: "design" });
    } else if (source.includes("codeur") || source.includes("404works") || source.includes("free-work")) {
      matchedSubs.push({ key: "dev", label: "Développement Web & Mobile", category: "tech" });
    } else {
      matchedSubs.push({ key: "autre", label: metier && metier !== "Emploi Local" ? metier : "Autres métiers", category: "autre" });
    }
  }

  const isScreenWork = /ui[\/\s]?ux|ux[\/\s]?ui|\bux\b|\bui\b|product|designer?|figma|maquette|wireframe|web|digital|social|commun|m[eé]dia|content|cr[eé]at|ugc|video|vid[eé]o|motion|graphi|direction artistique|\bda\b|copy|r[eé]dac|seo|e-?commerce|shopify|no-?code|dev|app\b|logiciel|saas|front-?end|informatique/i.test(text);
  const isPhysicalWork = /\b(?:terrain|prospection terrain|magasin|boutique|showroom|point de vente|animateur\s*(?:commercial|des\s*ventes)|h[oô]te(?:sse)?\s*(?:d'accueil|de\s*caisse)|rayon|caisse|logistique|livreur|chauffeur|manutention|serveur|barman|restauration|boulangerie|m[ée]dical|soignant)\b/i.test(text);

  let screenKey: "screen" | "noscreen" = "screen";
  if (isPhysicalWork && !isScreenWork) screenKey = "noscreen";
  else if (isPhysicalWork && isScreenWork) {
    screenKey = /design|cr[eé]ati|graphi|motion|web|social|video|vid[eé]o|content|ugc|ui|ux|copy|r[eé]dac/i.test(title) ? "screen" : "noscreen";
  }

  const reqTags: { key: string; label: string }[] = [];
  let diplomaKey = "neutral";
  if (/bac\s*\+\s*[345]|master|licence|dipl[oô]me|ing[eé]nieur|[eé]cole de (commerce|design|web)|formation sup[eé]rieure/i.test(text)) {
    diplomaKey = "required";
    reqTags.push({ key: "diploma_req", label: "Diplôme requis" });
  } else if (/portfolio|book/i.test(text)) {
    diplomaKey = "nobook";
    reqTags.push({ key: "diploma_book", label: "Book requis" });
  }
  let langKey = "fr";
  if (/anglais|english|fluent|bilingue|international|toeic|toefl|\bus\b|\buk\b|qu[eé]bec/i.test(text)) {
    langKey = "en";
    reqTags.push({ key: "lang_en", label: "Anglais requis" });
  }
  let licenseKey = "no";
  const licenseText = `${o.certifications || ""} ${text}`;
  const licenseMatches: { key: string; label: string }[] = [];
  const licenseRules: [RegExp, string, string][] = [
    [/\bpermis\s*(?:ce|ec)\b|super\s*poids\s*lourd/i, "license_ce", "Permis CE requis"],
    [/\bpermis\s*c1?\b|\bpermis\s*(?:pl|poids\s*lourds?)\b/i, "license_c", "Permis C requis"],
    [/\bpermis\s*de\b/i, "license_de", "Permis DE requis"],
    [/\bpermis\s*d1?\b/i, "license_d", "Permis D requis"],
    [/\bpermis\s*(?:be|eb)\b/i, "license_be", "Permis BE requis"],
    [/\bpermis\s*a[12]?\b|\bpermis\s*moto\b/i, "license_a", "Permis A requis"],
    [/\bpermis\s*b\b/i, "license_b", "Permis B requis"],
    [/\bfimo\b|\bfco\b/i, "license_fimo", "FIMO / FCO"],
  ];
  for (const [reRule, key, label] of licenseRules) {
    if (reRule.test(licenseText)) {
      licenseMatches.push({ key, label });
    }
  }
  if (licenseMatches.length > 0) {
    licenseKey = "required";
    for (const m of licenseMatches.slice(0, 3)) {
      reqTags.push({ key: m.key, label: m.label });
    }
  } else if (/permis\s*(?:de\s+conduire\s*)?(?:obligatoire|exig[eé]|requis)|v[eé]hicul[eé]|d[eé]placements?\s+(?:fr[eé]quents?|r[eé]guliers?|quotidiens?)/i.test(licenseText)) {
    licenseKey = "required";
    reqTags.push({ key: "license_req", label: "Permis requis" });
  }
  const isNight = isNightOrShiftWork(o);
  if (isNight) reqTags.push({ key: "night", label: "Nuit / Décalé" });

  const result = {
    metierTags: matchedSubs,
    primaryMetierTag: matchedSubs[0] || null,
    screenKey,
    reqTags,
    diplomaKey,
    langKey,
    licenseKey,
    isNight,
  };
  _offerTagsCache.set(o, result);
  return result;
}

export function getOfferExperience(o: Offer): "senior" | "junior" | "mid" | "all" {
  const text = `${o.title || ""} ${o.summary || ""}`.toLowerCase();
  if (/senior|lead|head of|directeur|directrice|expert|manager|principal|5\s*ans?\s*(?:d'exp|minimum)|\b5\+?\s*ans\b|\b[6-9]\s*ans\b|10\s*ans/i.test(text)) return "senior";
  if (/junior|d[ée]butant|premi[eè]re exp[ée]rience|0[\s–\-]+2\s*ans|1\s*an\s*d'exp|sans exp[ée]rience|stage|alternance|apprentissage|sortie d'[ée]cole/i.test(text)) return "junior";
  if (/confirm[ée]|interm[ée]diaire|2[\s–\-]+5\s*ans|[234]\s*ans\s*d'exp/i.test(text)) return "mid";
  return "all";
}

export function formatExpRangeLabel(minExp: number, maxExp: number): string {
  if (minExp <= 0 && maxExp >= 10) return "Toutes";
  if (minExp === 0 && maxExp === 0) return "Débutant (0 an)";
  if (minExp === maxExp) return `${minExp} an${minExp > 1 ? "s" : ""}`;
  if (minExp > 0 && maxExp >= 10) return `≥ ${minExp} an${minExp > 1 ? "s" : ""}`;
  if (minExp <= 0) return `≤ ${maxExp} an${maxExp > 1 ? "s" : ""}`;
  return `${minExp} – ${maxExp} ans`;
}

export function getOfferMinExperienceYears(o: Offer): number | null {
  const req = (o.experience_req || "").toLowerCase();
  const text = `${req} ${o.title || ""} ${o.summary || ""} ${o.details_snippet || ""}`.toLowerCase();
  if (/d[eé]butant|sans\s+exp[eé]rience|aucune\s+exp[eé]rience|0\s*[àa–\-]\s*2\s*ans?|\bjunior\b|stage|alternance/i.test(text)) {
    return 0;
  }
  const rangeM = text.match(/(\d{1,2})\s*(?:à|a|–|-)\s*(\d{1,2})\s*ans?/i);
  if (rangeM) {
    return parseInt(rangeM[1], 10);
  }
  const singleM = text.match(/(?:exp[eé]rience[^.\n]{0,30}?|minimum\s+)(\d{1,2})\s*\+?\s*an|\b(\d{1,2})\s*\+?\s*ans?\s*(?:d'exp|minimum)/i);
  if (singleM) {
    return parseInt(singleM[1] || singleM[2], 10);
  }
  const titleLow = (o.title || "").toLowerCase();
  if (
    /\b(?:direct(?:eur|rice)(?:\(trice\)|\/trice|\.trice)?\s+g[eé]n[eé]rale?|dg|head of|vp|vice[- ]?pr[eé]sident|chief\s+\w+\s+officer|c[eifmot]o|drh|daf|dsi)\b/i.test(titleLow) &&
    !/adjoint/i.test(titleLow)
  ) {
    return 7;
  }
  if (/\bdirect(?:eur|rice)(?:\(trice\)|\/trice|\.trice)?\s+(?:adjoint|de\s+(?:magasin|restaurant|supermarch[eé]|boutique|camping|centre))\b|\bdirect(?:eur|rice)\s+adjoint\b/i.test(titleLow)) {
    return 3;
  }
  if (/senior|s[eé]nior|lead|expert|principal|\b(?:direct(?:eur|rice)(?:\(trice\)|\/trice|\.trice)?|director)\b/i.test(text)) return 5;
  if (/confirm[eé]|interm[eé]diaire/i.test(text)) return 2;
  return null;
}

export function getOfferWorkTime(o: Offer): "parttime" | "fulltime" {
  const text = `${o.title || ""} ${o.summary || ""}`.toLowerCase();
  return /temps partiel|mi-temps|part-?time|partiel|\b17h|\b20h|\b24h|\b28h|mi temps/i.test(text) ? "parttime" : "fulltime";
}

export const WEEKLY_HOURS_MIN = 0;
export const WEEKLY_HOURS_MAX = 60;

export function parseWeeklyHoursRange(val?: string): [number, number] {
  if (!val || val === "all") return [WEEKLY_HOURS_MIN, WEEKLY_HOURS_MAX];
  if (val === "lte20") return [0, 20];
  if (val === "21_30") return [21, 30];
  if (val === "35") return [35, 35];
  if (val === "gte39") return [39, WEEKLY_HOURS_MAX];
  const m = val.match(/^(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const a = Math.max(WEEKLY_HOURS_MIN, Math.min(WEEKLY_HOURS_MAX, parseInt(m[1], 10)));
    const b = Math.max(WEEKLY_HOURS_MIN, Math.min(WEEKLY_HOURS_MAX, parseInt(m[2], 10)));
    return [Math.min(a, b), Math.max(a, b)];
  }
  return [WEEKLY_HOURS_MIN, WEEKLY_HOURS_MAX];
}

export function serializeWeeklyHoursRange(minH: number, maxH: number): string {
  if (minH <= WEEKLY_HOURS_MIN && maxH >= WEEKLY_HOURS_MAX) return "all";
  return `${minH}-${maxH}`;
}

export function formatWeeklyHoursLabel(minH: number, maxH: number): string {
  if (minH <= WEEKLY_HOURS_MIN && maxH >= WEEKLY_HOURS_MAX) return "Toutes";
  if (minH === maxH) return `${minH}h / sem`;
  if (minH > WEEKLY_HOURS_MIN && maxH >= WEEKLY_HOURS_MAX) return `≥ ${minH}h / sem`;
  if (minH <= WEEKLY_HOURS_MIN) return `≤ ${maxH}h / sem`;
  return `${minH}h – ${maxH}h / sem`;
}

export function getOfferWeeklyHours(o: Offer): number | null {
  const text = `${o.title || ""} ${o.summary || ""} ${o.rate || ""}`.toLowerCase();
  const explicitMatch = text.match(/\b(\d{1,2})\s*(?:h|heures?)(?:\s*(?:\/|\s*par\s*)\s*sem(?:aine)?|\b)/i);
  if (explicitMatch) {
    const h = parseInt(explicitMatch[1], 10);
    if (h >= 5 && h <= 60) return h;
  }
  if (/temps plein|full[- ]?time/i.test(text)) return 35;
  if (/mi-temps|mi temps/i.test(text)) return 18;
  return null;
}

const _NAF_CODE_LABELS: Record<string, string> = {
  "10.71C": "Boulangerie & pâtisserie",
  "35.11Z": "Production d'électricité",
  "47.71Z": "Commerce d'habillement",
  "55.10Z": "Hôtels & hébergement",
  "56.10A": "Restauration traditionnelle",
  "56.10C": "Restauration rapide",
  "58.29C": "Éditeur de logiciels",
  "62.01Z": "Programmation informatique",
  "62.02A": "Conseil informatique",
  "63.12Z": "Portail internet",
  "64.19Z": "Banque & services financiers",
  "68.20B": "Immobilier d'entreprise",
  "70.22Z": "Conseil en gestion & affaires",
  "71.12B": "Ingénierie & études techniques",
  "73.11Z": "Agence de publicité",
  "74.10Z": "Design spécialisé",
  "78.20Z": "Agence d'intérim & travail temporaire",
  "88.10A": "Aide à domicile & services",
};

const _NAF_DIV_LABELS: [number, number, string][] = [
  [1, 3, "Agriculture & sylviculture"],
  [10, 12, "Agroalimentaire & métiers de bouche"],
  [13, 33, "Industrie & fabrication"],
  [35, 39, "Énergie & environnement"],
  [41, 43, "Construction & BTP"],
  [45, 47, "Commerce & distribution"],
  [49, 53, "Transport & logistique"],
  [55, 56, "Hôtellerie & restauration"],
  [58, 63, "Tech, médias & télécoms"],
  [64, 66, "Banque, finance & assurance"],
  [68, 68, "Immobilier"],
  [69, 75, "Conseil, design & ingénierie"],
  [77, 82, "Services aux entreprises & RH"],
  [84, 84, "Administration publique"],
  [85, 85, "Enseignement & formation"],
  [86, 88, "Santé & action sociale"],
  [90, 93, "Culture, tourisme & loisirs"],
  [94, 96, "Services & associations"],
];

export function formatSectorLabel(sector?: string, naf?: string): string {
  const s = (sector || "").trim();
  const n = (naf || "").trim().toUpperCase();
  const isRawCode = (v: string) => /^\d{2}\.\d{2}[A-Z]?$/i.test(v);
  if (s && !isRawCode(s)) return s;
  const code = (isRawCode(s) ? s.toUpperCase() : n);
  if (code) {
    if (_NAF_CODE_LABELS[code]) return _NAF_CODE_LABELS[code];
    const div = parseInt(code.slice(0, 2), 10);
    if (!Number.isNaN(div)) {
      const hit = _NAF_DIV_LABELS.find(([lo, hi]) => div >= lo && div <= hi);
      if (hit) return `${hit[2]} (${code})`;
    }
    return `Code NAF ${code}`;
  }
  return "Secteur non renseigné";
}

export function getOfferCompanyType(o: Offer): "startup" | "agence" | "grand_groupe" | "pme" {
  const text = `${o.company || ""} ${o.title || ""} ${o.summary || ""} ${o.source || ""}`.toLowerCase();
  if (/startup|start-up|scale-up|scaleup|wttj|welcome to the jungle|station f/i.test(text)) return "startup";
  if (/agence|studio|conseil|agency|communication|digitale|consulting|cabinet/i.test(text)) return "agence";
  if (/grand groupe|groupe|multinationale|esn|ssii|cac\s*40|amadeus|thales|inetum|capgemini|alten|sopra|orange/i.test(text)) return "grand_groupe";
  return "pme";
}

export function getOfferAgeDays(o: Offer): number | null {
  const dateStr = o.published || o.first_seen_at || o.created_at;
  if (!dateStr) return null;
  try {
    const d = new Date(dateStr.replace(" ", "T"));
    if (isNaN(d.getTime())) return null;
    return (Date.now() - d.getTime()) / (1000 * 60 * 60 * 24);
  } catch {
    return null;
  }
}

export function getContractBadgeInfo(o: Offer): { key: string; label: string; className: string } {
  const raw = (o.contract || o.offer_type || "").toLowerCase();
  const full = `${o.title || ""} ${o.summary || ""} ${raw}`.toLowerCase();
  if (raw.includes("interim") || raw.includes("intérim") || /int[ée]rim/i.test(full)) {
    return { key: "interim", label: "Intérim", className: "bg-amber-50 text-amber-700 border-amber-200" };
  }
  if (raw.includes("freelance") || /\b(?:freelance|ind[eé]pendante?|auto[- ]?entrepreneur|micro[- ]?entreprise)\b/i.test(full)) {
    return { key: "freelance", label: "Freelance", className: "bg-violet-50 text-violet-700 border-violet-200" };
  }
  if (raw.includes("alternan") || raw.includes("apprenti") || /\b(?:alternance|alternant|apprentissage|apprenti)\b/i.test(full)) {
    return { key: "alternance", label: "Alternance", className: "bg-purple-50 text-purple-700 border-purple-200" };
  }
  if (raw.includes("stage") || raw.includes("stagiaire") || raw.includes("intern") || /\b(?:stages?|stagiaires?|internship)\b/i.test(full)) {
    return { key: "stage", label: "Stage", className: "bg-yellow-50 text-yellow-700 border-yellow-200" };
  }
  if (raw.includes("cdd") || raw.includes("temporaire")) {
    return { key: "cdd", label: "CDD", className: "bg-sky-50 text-sky-700 border-sky-200" };
  }
  return { key: "cdi", label: "CDI", className: "bg-blue-50 text-blue-700 border-blue-200" };
}

export function getOfferFingerprint(o: Offer): string {
  const norm = (s: string) =>
    (s || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const title = norm(o.title || "")
    .replace(/\b[hfmf]\s*\/\s*[hfmf]\b/g, " ")
    .replace(/[^a-z0-9]/g, "");
  const compRaw = cleanCompanyName(o.company || "") || o.prospect_match?.name || o.company || "";
  const comp = norm(compRaw)
    .replace(/\b(sas|sasu|sarl|sa|eurl|sci|groupe?|france)\b/g, " ")
    .replace(/[^a-z0-9]/g, "");
  return title && comp ? `${title}|${comp}` : "";
}

export function offerMatchesLocation(o: Offer, cityInput: string, radiusSelect: string): boolean {
  if (!cityInput || radiusSelect === "all") return true;

  const rawLoc = (o.location || "").trim();
  const isGenericLoc = !rawLoc || ["france", "remote", "télétravail", "full remote"].includes(rawLoc.toLowerCase());
  const primaryLoc = (isGenericLoc ? (o.city || rawLoc) : rawLoc).toLowerCase();
  const fullGeoText = `${primaryLoc} ${o.title || ""}`.toLowerCase();
  const geoTarget = radiusSelect === "exact" && primaryLoc && !isGenericLoc ? primaryLoc : fullGeoText;

  if (cityInput === "nice" || cityInput === "06000") {
    const patterns: Record<string, RegExp> = {
      exact: /\bnice\b|06000|06100|06200|06300|a[eé]roport\s*nice/i,
      "10": /\bnice\b|saint[- ]laurent|cagnes|villefranche|beaulieu|\beze\b|carros|trinit[eé]|06000|06100|06200|06300/i,
      "25": /\bnice\b|cannes|antibes|grasse|monaco|menton|cagnes|saint[- ]laurent|valbonne|sophia|biot|mougins|villeneuve|vence|vallauris|06\d{3}/i,
      "50": /\bnice\b|cannes|antibes|grasse|monaco|menton|mandelieu|cagnes|valbonne|sophia|06\d{3}/i,
      "100": /\bnice\b|cannes|antibes|monaco|toulon|fr[eé]jus|draguignan|hy[eè]res|06\d{3}|83\d{3}/i,
    };
    return (patterns[radiusSelect] || patterns.exact).test(geoTarget);
  }
  if (cityInput === "toulon" || cityInput === "83000") {
    const patterns: Record<string, RegExp> = {
      exact: /\btoulon\b|83000|83100|83200/i,
      "10": /\btoulon\b|la seyne|valette|la garde|ollioules|six[- ]fours|pradet|revest|83000|83100|83200|83500|83130|83160/i,
      "25": /\btoulon\b|la seyne|valette|la garde|ollioules|six[- ]fours|pradet|hy[eè]res|sanary|bandol|la crau|solli[eè]s|cuers|carqueiranne|farl[eè]de|83\d{3}/i,
      "50": /\btoulon\b|hy[eè]res|la seyne|six[- ]fours|bandol|sanary|brignoles|saint[- ]cyr|la ciotat|aubagne|83\d{3}/i,
      "100": /\btoulon\b|hy[eè]res|fr[eé]jus|draguignan|marseille|aix|nice|83\d{3}|13\d{3}/i,
    };
    return (patterns[radiusSelect] || patterns.exact).test(geoTarget);
  }
  if (cityInput === "pons" || cityInput === "17800") {
    if (radiusSelect === "exact" && /villars[- ]en[- ]pons/i.test(geoTarget)) return false;
    const patterns: Record<string, RegExp> = {
      exact: /\bpons\b|17800/i,
      "10": /\bpons\b|17800|villars[- ]en[- ]pons|jazennes|bougneau|biron|marignac|mosnac|saint[- ]l[eé]ger|fl[eé]ac/i,
      "25": /\bpons\b|17800|villars[- ]en[- ]pons|saintes|17100|cognac|16100|jonzac|17500|g[eé]mozac|17260|p[eé]rignac|archiac|ch[aâ]teaubernard/i,
      "50": /\bpons\b|saintes|cognac|jonzac|royan|angoul[eê]me|rochefort|barbezieux|saujon|17\d{3}|16\d{3}/i,
      "100": /\bpons\b|saintes|cognac|jonzac|royan|angoul[eê]me|rochefort|la rochelle|niort|bordeaux|17\d{3}|16\d{3}|33\d{3}|79\d{3}|charente/i,
    };
    return (patterns[radiusSelect] || patterns.exact).test(geoTarget);
  }

  if (geoTarget.includes(cityInput)) return true;
  if (radiusSelect === "50" || radiusSelect === "100") {
    const deptMatch = cityInput.match(/^(\d{2})/);
    return Boolean(deptMatch && geoTarget.includes(deptMatch[1]));
  }
  return false;
}

export function filterOffersByAlert(offers: Offer[], alert: SearchAlert): Offer[] {
  const seenUrls = new Set<string>();
  const seenFingerprints = new Set<string>();
  const unique: Offer[] = [];
  for (const offer of offers) {
    if (!offer.url || seenUrls.has(offer.url)) continue;
    seenUrls.add(offer.url);
    const fingerprint = getOfferFingerprint(offer);
    if (fingerprint.length > 5 && seenFingerprints.has(fingerprint)) continue;
    if (fingerprint.length > 5) seenFingerprints.add(fingerprint);
    unique.push(offer);
  }

  const queryTerms = (alert.query || "")
    .split(/[,;\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const cityInput = (alert.city || "").trim().toLowerCase();
  const radius = alert.radius || "25";

  return unique.filter((o) => {
    const status = (o.status || "nouveau").toLowerCase();
    const ageDays = getOfferAgeDays(o);
    if (status === "expiré" || status === "archivé" || (ageDays !== null && ageDays > 45)) return false;

    if ((o.score || 0) < (alert.min_score || 0)) return false;

    if (!offerMatchesLocation(o, cityInput, radius)) return false;

    if (queryTerms.length > 0) {
      const hay = `${o.title || ""} ${o.company || ""} ${o.prospect_match?.name || ""} ${o.summary || ""} ${o.metier || ""} ${o.details_snippet || ""} ${o.skills_req || ""} ${o.education || ""} ${o.experience_req || ""} ${o.certifications || ""} ${o.notes || ""}`.toLowerCase();
      if (!queryTerms.some((term) => hay.includes(term))) return false;
    }

    const cInfo = getContractBadgeInfo(o);
    if (alert.contracts?.length && alert.contracts.length < 6 && !alert.contracts.includes(cInfo.key)) return false;

    const mode = getOfferMode(o);
    if (alert.modes?.length && alert.modes.length < 3 && !alert.modes.includes(mode)) return false;

    const tags = getOfferTags(o);
    if (alert.metiers?.length && alert.metiers.length < ALL_METIER_KEYS.length) {
      if (!tags.metierTags.some((m) => alert.metiers!.includes(m.key))) return false;
    }

    const minExpAlert = alert.min_exp_years ?? 0;
    const maxExpAlert = alert.max_exp_years ?? 10;
    if (minExpAlert > 0 || maxExpAlert < 10) {
      const minYrs = getOfferMinExperienceYears(o);
      if (minYrs !== null && (minYrs < minExpAlert || (maxExpAlert < 10 && minYrs > maxExpAlert))) return false;
    }

    if (alert.company_types?.length && alert.company_types.length < 4) {
      if (!alert.company_types.includes(getOfferCompanyType(o))) return false;
    }

    if (alert.screen_type && alert.screen_type !== "all" && tags.screenKey !== alert.screen_type) return false;

    const comp = parseCompensation(o.rate);
    if (alert.min_tjm && alert.min_tjm > 0) {
      if (!comp?.tjm || comp.tjm < alert.min_tjm) return false;
    }
    if (alert.min_salary && alert.min_salary > 0) {
      if (!comp || !comp.annual || comp.annual < alert.min_salary) return false;
    }

    if (alert.shift_type === "day" && tags.isNight) return false;
    if (alert.shift_type === "night" && !tags.isNight) return false;
    if (alert.diploma && alert.diploma !== "all" && tags.diplomaKey !== alert.diploma) return false;
    if (alert.lang && alert.lang !== "all" && tags.langKey !== alert.lang) return false;
    if (alert.license && alert.license !== "all" && tags.licenseKey !== alert.license) return false;
    if (alert.work_time && alert.work_time !== "all" && getOfferWorkTime(o) !== alert.work_time) return false;

    if (alert.weekly_hours && alert.weekly_hours !== "all") {
      const [minH, maxH] = parseWeeklyHoursRange(alert.weekly_hours);
      if (minH > WEEKLY_HOURS_MIN || maxH < WEEKLY_HOURS_MAX) {
        const hrs = getOfferWeeklyHours(o);
        if (hrs === null) return false;
        if (hrs < minH || (maxH < WEEKLY_HOURS_MAX && hrs > maxH)) return false;
      }
    }

    return true;
  });
}

export function countAlertMatches(offers: Offer[], alert: SearchAlert): number {
  return filterOffersByAlert(offers, alert).length;
}

const DEDUPE_COMPANY_NOISE = new Set([
  "sas", "sasu", "sarl", "sa", "eurl", "group", "groupe", "holding", "france", "europe", "azur",
  "paris", "nice", "sophia", "lyon", "sud", "est", "ouest", "nord", "cote", "d", "de", "la", "le", "les", "l", "the",
]);

function normalizeForDedupe(s: string): string {
  return (s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function offerDedupeKey(o: Pick<Offer, "title" | "company" | "location" | "city">): string {
  const titleKey = normalizeForDedupe(o.title || "")
    .replace(/\(\s*(?:h\/f|f\/h|h-f|f-h|m\/f|f\/m|h\/f\/x|f\/h\/x)\s*\)|\b(?:h\/f|f\/h|h-f|f-h|m\/f|f\/m|h\/f\/x|f\/h\/x)\b/g, " ")
    .replace(/\((?:e|es|s|se|te|le|ere|rice|ne|ve)\)|[·.](?:e\.?s?|rice|se|te|ne|ve)\b/g, "")
    .replace(/\b(?:cdi|cdd|interim|freelance|stage|alternance|urgent|nouveau)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 60);
  if (!titleKey) return "";

  const compLow = normalizeForDedupe(o.company || "");
  if (!/(?:confidentiel|non communique|entreprise anonyme)/.test(compLow)) {
    let words = (compLow.match(/[a-z0-9]+/g) || []).filter((w) => !DEDUPE_COMPANY_NOISE.has(w));
    if (words.length >= 2 && words[0].length === 1) words = words.slice(1);
    if (words[0]) return `${titleKey}::${words[0]}`;
  }

  const locWords = (normalizeForDedupe(o.location || o.city || "").match(/[a-z]+/g) || []).filter(
    (w) => w !== "france" && w !== "cedex"
  );
  return `${titleKey}::${locWords[0] || ""}`;
}

export function deduplicateOffers(offers: Offer[]): Offer[] {
  const seenUrls = new Set<string>();
  const byKey = new Map<string, number>();
  const out: Offer[] = [];

  const richness = (o: Offer) =>
    (o.status && o.status !== "nouveau" ? 10000 : 0) +
    (o.details_snippet ? o.details_snippet.length : 0) +
    (o.summary ? o.summary.length : 0) +
    (o.rate ? 50 : 0) +
    (o.score || 0);

  for (const o of offers) {
    const url = (o.url || "").trim();
    if (url && seenUrls.has(url)) continue;
    const dk = offerDedupeKey(o);
    if (dk && byKey.has(dk)) {
      const idx = byKey.get(dk)!;
      if (richness(o) > richness(out[idx])) {
        out[idx] = o;
      }
      if (url) seenUrls.add(url);
      continue;
    }
    if (url) seenUrls.add(url);
    if (dk) byKey.set(dk, out.length);
    out.push(o);
  }
  return out;
}

const CONSULT_STOPWORDS = new Set([
  "pour", "avec", "dans", "chez", "sur", "sous", "entre", "vers", "offre", "poste", "emploi",
  "mission", "cdi", "cdd", "interim", "stage", "alternance", "freelance", "temps", "plein",
  "partiel", "nice", "toulon", "pons", "saintes", "france", "paris", "lyon", "remote",
  "charge", "responsable", "assistant", "assistante", "agent", "technicien", "manager",
]);

function extractTitleTokens(title: string): string[] {
  return normalizeForDedupe(title)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !CONSULT_STOPWORDS.has(w));
}

interface ConsultationProfile {
  metierCounts: Map<string, number>;
  companyCounts: Map<string, number>;
  contractCounts: Map<string, number>;
  tokenCounts: Map<string, number>;
  maxMetier: number;
  maxContract: number;
  consultedCount: number;
}

function normalizeCompanyKey(company?: string): string {
  return normalizeForDedupe(company || "").replace(/[^a-z0-9]/g, "");
}

function buildConsultationProfile(offers: Offer[], viewedUrls: Set<string>): ConsultationProfile | null {
  const consulted = offers.filter(
    (o) =>
      o.status !== "rejeté" &&
      o.status !== "expiré" &&
      ((o.url && viewedUrls.has(o.url)) || o.status === "sauvegardé" || o.status === "postulé")
  );
  if (consulted.length === 0) return null;

  const metierCounts = new Map<string, number>();
  const companyCounts = new Map<string, number>();
  const contractCounts = new Map<string, number>();
  const tokenCounts = new Map<string, number>();

  for (const o of consulted) {
    const weight = o.status === "postulé" ? 2 : o.status === "sauvegardé" ? 1.5 : 1;
    const metierKey = getOfferTags(o).primaryMetierTag?.key;
    if (metierKey && metierKey !== "autre") {
      metierCounts.set(metierKey, (metierCounts.get(metierKey) || 0) + weight);
    }
    const compKey = normalizeCompanyKey(o.company);
    if (compKey.length >= 3) {
      companyCounts.set(compKey, (companyCounts.get(compKey) || 0) + weight);
    }
    const cKey = getContractBadgeInfo(o).key;
    contractCounts.set(cKey, (contractCounts.get(cKey) || 0) + weight);
    for (const tok of extractTitleTokens(o.title || "")) {
      tokenCounts.set(tok, (tokenCounts.get(tok) || 0) + 1);
    }
  }

  return {
    metierCounts,
    companyCounts,
    contractCounts,
    tokenCounts,
    maxMetier: Math.max(1, ...metierCounts.values()),
    maxContract: Math.max(1, ...contractCounts.values()),
    consultedCount: consulted.length,
  };
}

function scoreOfferWithConsultation(o: Offer, profile: ConsultationProfile): Offer {
  if (o.status === "expiré" || o.status === "rejeté") return o;
  const base = typeof o.base_score === "number" ? o.base_score : o.score || 0;
  let bonus = 0;

  const metierKey = getOfferTags(o).primaryMetierTag?.key;
  if (metierKey && profile.metierCounts.has(metierKey)) {
    const ratio = (profile.metierCounts.get(metierKey) || 0) / profile.maxMetier;
    bonus += Math.round(4 + ratio * 4);
  }
  const compKey = normalizeCompanyKey(o.company);
  if (compKey && profile.companyCounts.has(compKey)) bonus += 4;

  const cKey = getContractBadgeInfo(o).key;
  if (profile.consultedCount >= 2 && profile.contractCounts.has(cKey)) {
    if ((profile.contractCounts.get(cKey) || 0) / profile.maxContract >= 0.4) bonus += 2;
  }

  const tokHits = extractTitleTokens(o.title || "").filter((t) => (profile.tokenCounts.get(t) || 0) >= 1).length;
  if (tokHits > 0) bonus += Math.min(tokHits * 2, 4);

  const nextScore = Math.min(100, base + Math.min(bonus, 15));
  if (nextScore === o.score && o.base_score === base) return o;
  return { ...o, base_score: base, score: nextScore };
}

/** Ajuste le score des offres selon l'affinité avec les annonces consultées, sauvegardées ou postulées. */
export function applyConsultationScoring(offers: Offer[], viewedUrls: Set<string>): Offer[] {
  if (!offers.length) return offers;
  const profile = buildConsultationProfile(offers, viewedUrls);
  if (!profile) return offers;
  return offers.map((o) => scoreOfferWithConsultation(o, profile));
}
