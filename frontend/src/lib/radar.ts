import type { NetworkContact, Offer, Prospect, SearchAlert, UserProfile } from "@/types";
import reqRules from "../../../config/requirements_rules.json" with { type: "json" };
import companyGroups from "../../../config/company_groups.json" with { type: "json" };
import {
  ALL_COMPANY_TYPES,
  ALL_CONTRACTS,
  ALL_METIER_KEYS,
  ALL_MODES,
  COMPANY_TYPE_OPTIONS,
  CONTRACT_LABELS,
  CONTRACT_OPTIONS,
  JOB_TAXONOMY,
  MODE_OPTIONS,
} from "./taxonomy.ts";

export {
  ALL_COMPANY_TYPES,
  ALL_CONTRACTS,
  ALL_METIER_KEYS,
  ALL_MODES,
  COMPANY_TYPE_OPTIONS,
  CONTRACT_LABELS,
  CONTRACT_OPTIONS,
  JOB_TAXONOMY,
  MODE_OPTIONS,
};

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
const _LEARNED_COMPANY_ALIASES = new Map<string, string>();

const _normLearnedAliasKey = (raw?: string): string =>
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
    ["barrière", "groupebarriere.com"], ["barriere", "groupebarriere.com"], ["joa", "joa.fr"],
    ["metro", "metro.fr"], ["carrefour", "carrefour.fr"], ["auchan", "auchan.fr"],
    ["leclerc", "e.leclerc"], ["fnac", "fnac.com"], ["cultura", "cultura.com"],
    ["sephora", "sephora.fr"], ["boulanger", "boulanger.com"], ["lidl", "lidl.fr"],
    ["picard", "picard.fr"], ["accor", "accor.com"], ["sodexo", "sodexo.com"],
    ["elior", "elior.fr"], ["thales", "thalesgroup.com"], ["orange", "orange.com"],
    ["bouygues", "bouygues.com"], ["vinci", "vinci.com"], ["sncf", "sncf.com"],
    ["edf", "edf.fr"], ["engie", "engie.com"], ["veolia", "veolia.com"],
    ["air france", "airfrance.fr"], ["michelin", "michelin.com"], ["l'oréal", "loreal.com"],
    ["loreal", "loreal.com"], ["lvmh", "lvmh.com"], ["hermes", "hermes.com"],
    ["chanel", "chanel.com"], ["extracadabra", "extracadabra.com"],
    ["bluewater", "bluewateryachting.com"], ["aéroports de la côte d'azur", "nice.aeroport.fr"],
    ["mahola", "mahola-hotesses.fr"], ["charlestown", "charlestown.fr"], ["armonia", "armonia.fr"],
    ["galeries lafayette", "galerieslafayette.com"], ["intermarche", "intermarche.com"], ["intermarché", "intermarche.com"],
    ["mousquetaires", "mousquetaires.com"], ["netto", "netto.fr"], ["bricomarche", "bricomarche.com"],
    ["bricomarché", "bricomarche.com"], ["super u", "magasins-u.com"], ["systeme u", "magasins-u.com"],
    ["système u", "magasins-u.com"], ["cooperative u", "magasins-u.com"], ["grand frais", "grandfrais.com"],
    ["ikea", "ikea.com"], ["c&a", "c-and-a.com"], ["zara", "zara.com"], ["h&m", "hm.com"],
    ["primark", "primark.com"], ["kiabi", "kiabi.com"], ["unicil", "unicil.fr"], ["action logement", "actionlogement.fr"], ["action", "action.com"],
    ["brico depot", "bricodepot.fr"], ["brico dépôt", "bricodepot.fr"], ["weldom", "weldom.fr"],
    ["darty", "darty.com"], ["flunch", "flunch.fr"], ["courir", "courir.com"], ["intersport", "intersport.fr"],
    ["nike", "nike.com"], ["new balance", "newbalance.com"], ["salomon", "salomon.com"], ["sandro", "sandro-paris.com"], ["maje", "maje.com"],
    ["smcp", "smcp.com"], ["franck provost", "franckprovost.com"], ["jean louis david", "jeanlouisdavid.com"],
    ["provalliance", "provalliance.com"], ["mcdonald", "mcdonalds.fr"], ["burger king", "burgerking.fr"],
    ["kfc", "kfc.fr"], ["starbucks", "starbucks.fr"], ["au bureau", "aubureau.fr"], ["pokawa", "pokawa.com"],
    ["campanile", "campanile.com"], ["kyriad", "kyriad.com"], ["maison albar", "maisonalbar.com"],
    ["centaurus", "groupecentaurus.com"], ["ciffreo", "ciffreobona.fr"], ["balitrand", "balitrand.fr"],
    ["panorama", "panorama.group"], ["bocca", "boccamar.com"], ["multari", "multari.fr"],
    ["fitness park", "fitnesspark.fr"], ["aroma-zone", "aroma-zone.com"], ["bleu libellule", "bleulibellule.com"],
    ["naturalia", "naturalia.fr"], ["o2", "o2.fr"], ["aladom", "aladom.fr"], ["lagardere", "lagardere.com"],
    ["lagardère", "lagardere.com"], ["expleo", "expleo.com"], ["scalian", "scalian.com"], ["viveris", "viveris.fr"],
    ["astek", "astekgroup.fr"], ["spie", "spie.com"], ["naval group", "naval-group.com"], ["renault", "renault.fr"],
    ["ponant", "ponant.com"], ["kinepolis", "kinepolis.fr"], ["jott", "jott.com"], ["jules", "jules.com"],
    ["sunglass hut", "sunglasshut.com"], ["essilorluxottica", "essilorluxottica.com"], ["calzedonia", "calzedonia.com"],
    ["intimissimi", "intimissimi.com"], ["pandora", "pandora.net"], ["lapeyre", "lapeyre.fr"],
    ["sergent major", "sergent-major.com"], ["dpam", "dpam.com"], ["eram", "eram.fr"], ["éram", "eram.fr"],
    ["gemo", "gemo.fr"], ["gémo", "gemo.fr"], ["matsuri", "matsuri.fr"], ["socca du cours", "soccaducours.com"],
  ];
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

export function formatCity(city?: string): string {
  if (!city) return "France";
  const minor = new Set(["de", "des", "du", "la", "le", "les", "et", "en", "sur", "sous", "aux", "au", "d", "l"]);
  const words = city.trim().toLowerCase().split(/\s+/);
  return words
    .map((word, wIdx) => {
      if (word === "2a" || word === "2b") return word.toUpperCase();
      return word
        .split("-")
        .map((seg, sIdx) => {
          if (!seg) return "";
          if (/^(?:[dl])['’]/.test(seg)) {
            const p = seg.slice(0, 2);
            const r = seg.slice(2);
            return `${wIdx === 0 && sIdx === 0 ? p.toUpperCase() : p}${r ? r.charAt(0).toUpperCase() + r.slice(1) : ""}`;
          }
          if ((wIdx > 0 || sIdx > 0) && minor.has(seg)) return seg;
          return seg.charAt(0).toUpperCase() + seg.slice(1);
        })
        .join("-");
    })
    .join(" ");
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

export function formatOfferRate(raw?: string): string {
  const s0 = (raw || "").replace(/\u202f|\u00a0/g, " ").replace(/\s+/g, " ").trim();
  if (!s0) return "";
  if (/^(?:0(?:\s*k)?\s*(?:€|eur|euros?)|non\s+communiqu[eé]|selon\s+profil)$/i.test(s0)) return "";

  let s = s0
    .replace(/\b(?:euros?|eur)\b/gi, "€")
    .replace(/€uros?/gi, "€")
    .replace(/\s*€\s*/g, " € ")
    .replace(/\s+/g, " ")
    .trim();

  // Detect brut / net
  let bn = "";
  const bnM = s.match(/\b(brut|net)\b/i);
  if (bnM) {
    bn = bnM[1].toLowerCase();
    s = s.replace(/\b(?:brut|net)\b/gi, " ").replace(/\s+/g, " ").trim();
  }

  // Detect periodicity -> /an, /mois, /h, /jour
  let period = "";
  if (/(?:\/\s*an\b|\bpar\s+an\b|\bannuel(?:le)?s?\b|\bk\s*€\s*\/\s*an\b|\bsur\s+1[23](?:[.,]5)?\s+mois\b)/i.test(s)) {
    period = "/an";
  } else if (/(?:\/\s*mois\b|\bpar\s+mois\b|\bmensuel(?:le)?s?\b)/i.test(s)) {
    period = "/mois";
  } else if (/(?:\/\s*h(?:eure)?\b|\bpar\s+heure\b|\bde\s+l['’]?heure\b|\bhoraires?\b)/i.test(s)) {
    period = "/h";
  } else if (/(?:\/\s*j(?:our)?\b|\bpar\s+jour\b|\bjournalier(?:e|s|es)?\b|\btjm\b)/i.test(s)) {
    period = "/jour";
  }
  if (period === "/h" && !/\bk\s*€/i.test(s)) {
    const firstNumM = s.match(/(\d[\d\s.,]*)/);
    const numVal = firstNumM ? parseFloat(firstNumM[1].replace(/\s/g, "").replace(",", ".")) : 0;
    if (numVal >= 400) period = numVal >= 8000 ? "/an" : "/mois";
  }

  const hasTjm = /\btjm\b/i.test(s);
  const isFrom = /^(?:[àa]\s+partir\s+de|d[eè]s)\b/i.test(s);
  const cleanNum = (txt: string): string => {
    const n = parseFloat(txt.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) return "";
    if (Math.abs(n - Math.round(n)) < 0.005) {
      return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    }
    const [intPart, decPart] = n.toFixed(2).split(".");
    return `${intPart.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${decPart}`;
  };

  // Range with optional k: "de 2200.00 € à 2500.00 €" or "12,51 € à 12,51 €" or "35–42 k€"
  const rangeM = s.match(
    /(\d[\d\s.,]{0,10})\s*(k)?\s*(?:€)?\s*(?:[–\-]|à|a|et)\s*(\d[\d\s.,]{0,10})\s*(k)?\s*€/i
  );
  if (rangeM) {
    const isK = Boolean(rangeM[2] || rangeM[4]);
    const a = cleanNum(rangeM[1]);
    const b = cleanNum(rangeM[3]);
    if (!a && !b) return "";
    if (a && (!b || a === b)) {
      const unit = isK ? "k€" : "€";
      return `${hasTjm ? "TJM " : ""}${a} ${unit}${bn ? ` ${bn}` : ""}${period || ""}`.trim();
    }
    const unit = isK ? "k€" : "€";
    return `${hasTjm ? "TJM " : ""}${a}–${b} ${unit}${bn ? ` ${bn}` : ""}${period || ""}`.trim();
  }

  const singleM = s.match(/(\d[\d\s.,]{0,10})\s*(k)?\s*€/i);
  if (singleM) {
    const isK = Boolean(singleM[2]);
    const a = cleanNum(singleM[1]);
    if (!a) return "";
    const unit = isK ? "k€" : "€";
    const fromPrefix = isFrom && !hasTjm ? "À partir de " : "";
    return `${hasTjm ? "TJM " : ""}${fromPrefix}${a} ${unit}${bn ? ` ${bn}` : ""}${period || ""}`.trim();
  }

  return s0;
}

export function parseCompensation(rateStr?: string, weeklyHours?: number, titleHint?: string) {
  if (!rateStr) return null;
  const s = rateStr.toLowerCase().replace(/\s+/g, " ").replace(/\u202f|\u00a0/g, "");
  const effectiveAnnualHours = weeklyHours && weeklyHours >= 5 && weeklyHours <= 60 ? Math.round(weeklyHours * 52) : 1607;
  const tjmMatch =
    s.match(/(?:tjm\s*|de\s*)?(\d{2,4})\s*(?:[€e]|eur)?\s*(?:[–\-àa]\s*(\d{2,4}))?\s*(?:€|eur)?\s*(?:brut|net)?(?:\s*\/\s*|\s+par\s+|\s+)?(?:j|jour)\b/i) ||
    s.match(/tjm\s*(\d{2,4})(?:\s*[–\-]\s*(\d{2,4}))?/i);
  if (tjmMatch) {
    const val = parseInt(tjmMatch[1], 10);
    return { type: "tjm", tjm: val, hourly: Math.round(val / 7), annual: Math.round(val * 218) };
  }
  const hourMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:€|eur)\s*(?:brut|net)?(?:\s*\/\s*|\s+par\s+|\s+de\s+l['’]?|\s*)h(?:eure)?\b/i);
  if (hourMatch) {
    const val = parseFloat(hourMatch[1].replace(",", "."));
    return { type: "hourly", hourly: val, tjm: Math.round(val * 7), annual: Math.round(val * effectiveAnnualHours) };
  }
  const monthMatch = s.match(/(\d[\d\s]{2,6})\s*(?:€|eur)\s*(?:brut|net)?(?:\s*\/\s*|\s+par\s+|\s+)?mois\b/i);
  if (monthMatch) {
    const val = parseInt(monthMatch[1].replace(/\s/g, ""), 10);
    const isMedicalHigh = Boolean(titleHint && /m[eé]decin|chirurgien|dentiste|gyn[eé]cologue|dermatologue|p[eé]dodontiste|psychiatre|ophtalmo/i.test(titleHint));
    if (val >= 14000 && val <= 300000 && !isMedicalHigh) {
      return { type: "annual", annual: val, hourly: Number((val / effectiveAnnualHours).toFixed(2)), tjm: Math.round(val / 218) };
    }
    if (val >= 400 && val <= 25000) {
      return {
        type: "monthly",
        monthly: val,
        annual: val * 12,
        hourly: Number(((val * 12) / effectiveAnnualHours).toFixed(2)),
        tjm: Math.round(val / 21),
      };
    }
  }
  const kanMatch = s.match(/(\d{2,3})\s*(?:k\b)?\s*(?:[–\-àa]\s*(\d{2,3}))?\s*k(?:€|eur)?(?:\s*(?:brut|net))?(?:(?:\s*\/\s*|\s+par\s+|\s+)?an)?\b/i);
  if (kanMatch) {
    const val = parseInt(kanMatch[1], 10) * 1000;
    if (val >= 10000 && val <= 300000) {
      return { type: "annual", annual: val, hourly: Number((val / effectiveAnnualHours).toFixed(2)), tjm: Math.round(val / 218) };
    }
  }
  const anMatch = s.match(/(\d{4,6})\s*(?:€|eur)\s*(?:brut|net)?(?:\s*\/\s*|\s+par\s+|\s+)?an\b/i);
  if (anMatch) {
    const val = parseInt(anMatch[1], 10);
    if (val >= 10000 && val <= 300000) {
      return { type: "annual", annual: val, hourly: Number((val / effectiveAnnualHours).toFixed(2)), tjm: Math.round(val / 218) };
    }
  }
  const genericMatch = s.match(/(\d{2,6})\s*(?:€|eur)/i);
  if (genericMatch) {
    const val = parseInt(genericMatch[1], 10);
    if (val >= 10000 && val <= 300000) {
      return { type: "annual", annual: val, hourly: Number((val / effectiveAnnualHours).toFixed(2)), tjm: Math.round(val / 218) };
    }
    if (val >= 200 && val <= 1800) {
      return { type: "tjm", tjm: val, hourly: Number((val / 7).toFixed(2)), annual: Math.round(val * 218) };
    }
  }
  return null;
}

export function getOfferCompensation(o: Offer) {
  const schedHours = getOfferScheduleInfo(o).hours ?? getOfferWeeklyHours(o) ?? undefined;
  return (
    parseCompensation(o.rate, schedHours, o.title) ||
    parseCompensation(`${o.summary || ""} ${(o.details_snippet || "").slice(0, 4000)}`, schedHours, o.title)
  );
}

export function getOfferEffectiveHourlyRate(o: Offer): number {
  const comp = getOfferCompensation(o);
  return comp?.hourly || 0;
}

export function getOfferDisplayRate(o: Offer): string {
  const direct = formatOfferRate(o.rate);
  if (direct) return direct;
  const comp = getOfferCompensation(o);
  if (!comp) return "";
  if (comp.type === "hourly" && comp.hourly) return `${String(comp.hourly).replace(".", ",")} €/h`;
  if (comp.type === "monthly" && comp.monthly) return `${comp.monthly.toLocaleString("fr-FR")} €/mois`;
  if (comp.type === "tjm" && comp.tjm) return `${comp.tjm} €/j`;
  if (comp.type === "annual" && comp.annual) return `${Math.round(comp.annual / 1000)} k€/an`;
  return "";
}

export interface ParsedOfferFlags {
  rqth?: number;
  wt?: "parttime" | "fulltime";
  hrs?: number;
  slot?: string;
  shift?: "jour" | "soir" | "nuit" | "decale" | "coupure" | "continu";
  days?: "lun_sam" | "lun_ven";
  night?: number;
  wknd?: number;
  start?: string;
  exp?: number;
  lic?: string[];
  lang?: string[];
  cert?: string[];
  logo?: string;
}

const _flagsCache = new WeakMap<Offer, ParsedOfferFlags>();

export function parseOfferFlags(o: Offer): ParsedOfferFlags {
  const cached = _flagsCache.get(o);
  if (cached) return cached;
  let parsed: ParsedOfferFlags = {};
  if (o.offer_flags && o.offer_flags.startsWith("{")) {
    try {
      const obj = JSON.parse(o.offer_flags);
      if (obj && typeof obj === "object") parsed = obj as ParsedOfferFlags;
    } catch {
      parsed = {};
    }
  }
  _flagsCache.set(o, parsed);
  return parsed;
}

export function getOfferScheduleInfo(offer: Offer): {
  workTime?: "fulltime" | "parttime";
  hours?: number;
  slot?: string;
  shift?: "jour" | "soir" | "nuit" | "decale" | "coupure" | "continu";
  summaryLabel: string;
} {
  const flags = parseOfferFlags(offer);
  const text = `${offer.title || ""} ${offer.summary || ""} ${(offer.details_snippet || "").slice(0, 3500)}`;
  const low = text.toLowerCase();

  let hoursRange = "";
  let hours = typeof flags.hrs === "number" && flags.hrs >= 5 && flags.hrs <= 60 ? flags.hrs : undefined;
  const hrRangeM = low.match(/\b([1-9]|[12]\d|3[0-5])\s*h?\s*(?:à|a|-|–)\s*([1-9]|[12]\d|3[0-9]|4[0-2])\s*(?:h|heures?)(?:\s*(?:\/|\s*par\s*)?\s*sem(?:aine)?|\s*hebdo)?\b/);
  if (hrRangeM) {
    const h1 = parseInt(hrRangeM[1], 10);
    const h2 = parseInt(hrRangeM[2], 10);
    if (h1 < h2 && (h2 <= 20 || /sem|hebdo|h\s*(?:à|a|-|–)/.test(hrRangeM[0]))) {
      hours = Math.round((h1 + h2) / 2);
      hoursRange = `${h1}–${h2}h / sem.`;
    }
  }
  if (!hours) {
    const hm =
      low.match(/\b(\d{1,2})\s*(?:h|heures?)\s*(?:hebdo(?:madaire)?|(?:\/|\s*par\s*)?sem(?:aine)?)\b/) ||
      low.match(/\bbase\s*(\d{1,2})\s*(?:h|heures?)\b/) ||
      low.match(/(?:horaires?|dur[eé]e(?:\s+du\s+travail)?|temps\s+de\s+travail)\s*[:\-]?\s*(\d{1,2})\s*h\b/) ||
      low.match(/\btemps\s+partiel\s*\(?\s*(\d{1,2})(?:[.,]\d+)?\s*h\b/) ||
      low.match(/(?:^|[^\dàa\-–])\b(2\d|3[0-9]|4[0-2])\s*h(?:eures?)?\b(?!\s*\d|\s*(?:à|a|-|–|au)\s*\d)/);
    if (hm) {
      const h = parseInt(hm[1], 10);
      if (h >= 5 && h <= 60) hours = h;
    }
  }

  let workTime: "fulltime" | "parttime" | undefined = flags.wt;
  if (!workTime) {
    if (/\b(?:temps\s+partiel|mi[- ]temps|part[- ]?time)\b/i.test(low) || (hours && hours < 33)) {
      workTime = "parttime";
    } else if (/\b(?:temps\s+plein|temps\s+complet|full[- ]?time|forfait\s+jours?|forfait\s+cadre|21[468]\s+jours?)\b/i.test(low) || (hours && hours >= 34)) {
      workTime = "fulltime";
    }
  }

  let slot = flags.slot || "";
  if (!slot) {
    const sm = low.match(
      /(?:\bde\s+)?(?:([01]?\d|2[0-3])\s*h\s*([0-5]\d)?|(minuit(?:\s+et\s+demi)?|midi(?:\s+et\s+demi)?))\s*(?:à|a|-|–|au|jusqu['’]?[àa])\s*(?:([01]?\d|2[0-3])\s*h\s*([0-5]\d)?|(minuit(?:\s+et\s+demi)?|midi(?:\s+et\s+demi)?))\b/i
    );
    if (sm) {
      const parsePart = (hg?: string, mg?: string, wg?: string): [number, string] => {
        if (wg) {
          const wl = wg.toLowerCase();
          return [wl.includes("minuit") ? 0 : 12, wl.includes("demi") ? "30" : "00"];
        }
        return [parseInt(hg || "0", 10), mg || ""];
      };
      const [h1, m1] = parsePart(sm[1], sm[2], sm[3]);
      const [h2, m2] = parsePart(sm[4], sm[5], sm[6]);
      if (h1 !== h2 && (h2 === 0 || Math.abs(h2 - h1) >= 2)) {
        slot = `${h1}h${m1}–${h2 === 0 ? "00" : h2}h${m2}`;
      }
    }
  }

  let shift = flags.shift;
  if (!shift) {
    if (/\b(?:travail\s+de\s+nuit|poste\s+de\s+nuit|horaires?\s+de\s+nuit|nocturne|veilleur\s+de\s+nuit)\b/i.test(low)) {
      shift = "nuit";
    } else if (/\b(?:sans\s+coupure|journ[eé]e\s+continue|en\s+continu)\b/i.test(low)) {
      shift = "continu";
    } else if (/\b(?:avec\s+coupure|horaires?\s+(?:de|en)\s+coupure|service\s+midi\s+et\s+soir)\b/i.test(low)) {
      shift = "coupure";
    } else if (/\b(?:2x8|3x8|horaires?\s+d[eé]cal[eé]s|astreinte)\b/i.test(low)) {
      shift = "decale";
    } else if (/\b(?:en\s+soir[eé]e|travail\s+le\s+soir|horaires?\s+de\s+soir[eé]e)\b/i.test(low)) {
      shift = "soir";
    } else if (/\b(?:travail\s+de\s+jour|horaires?\s+de\s+journ[eé]e|en\s+journ[eé]e)\b/i.test(low)) {
      shift = "jour";
    }
  }

  let days = flags.days;
  if (!days) {
    if (/\b(?:du\s+lundi\s+au\s+samedi|lundi\s+(?:au|[-–])\s*samedi)\b/i.test(low)) days = "lun_sam";
    else if (/\b(?:du\s+lundi\s+au\s+vendredi|lundi\s+(?:au|[-–])\s*vendredi)\b/i.test(low)) days = "lun_ven";
  }

  const parts: string[] = [];
  if (workTime === "parttime") parts.push(hoursRange ? `Temps partiel · ${hoursRange}` : (hours ? `Temps partiel · ${hours}h` : "Temps partiel"));
  else if (workTime === "fulltime") parts.push(hoursRange ? `Temps plein · ${hoursRange}` : (hours ? `Temps plein · ${hours}h` : "Temps plein"));
  else if (hoursRange) parts.push(hoursRange);
  else if (hours) parts.push(`${hours}h / sem.`);
  if (slot) parts.push(slot);
  if (days === "lun_sam") parts.push("Lun–Sam");

  return { workTime, hours, slot: slot || undefined, shift, summaryLabel: parts.join(" · ") };
}

export function isNightOrShiftWork(offer: Offer): boolean {
  if (parseOfferFlags(offer).night) return true;
  const text = `${offer.title || ""} ${offer.summary || ""} ${offer.notes || ""}`.toLowerCase();
  return /travail de nuit|\bnuit\b|nocturne|nocturnes|horaires d[ée]cal[ée]s|soir[ée]e|astreinte|2x8|3x8|garde/i.test(text);
}

export function isWeekendOrHolidayWork(offer: Offer): boolean {
  const raw = `${offer.title || ""} ${offer.summary || ""} ${offer.notes || ""} ${(offer.details_snippet || "").slice(0, 4000)}`;
  const cleaned = raw
    .toLowerCase()
    .replace(/(?:pas\s+de\s+travail|jamais|sans|hors|repos(?:\s+hebdomadaire)?)\s+(?:le\s+|les\s+|en\s+)?(?:week[- ]?ends?|samedi(?:s)?(?:\s+et\s+dimanche(?:s)?)?|dimanche(?:s)?(?:\s+et\s+(?:jours?\s+)?f[eé]ri[eé]s?)?|jours?\s+f[eé]ri[eé]s?)/gi, " ")
    .replace(/(?:week[- ]?ends?|samedi\s+et\s+dimanche)\s+(?:de\s+repos|off|libres?)/gi, " ");
  if (/\b(?:week[- ]?ends?(?:\s+et\s+jours?\s+f[eé]ri[eé]s?)?|samedi\s+et\s+dimanche|du\s+lundi\s+au\s+samedi|lundi\s+(?:au|[-–])\s*samedi|dimanches?\s+et\s+(?:jours?\s+)?f[eé]ri[eé]s?|jours?\s+f[eé]ri[eé]s?|travail(?:ler|lez)?\s+(?:le\s+|les\s+)?(?:week[- ]?end|samedi|dimanche)|(?:\+\s*)?\d*\s*dimanches?\s*(?:par\s+mois|\/\s*mois)?|7\s*j\s*\/\s*7|6\s*j\s*\/\s*7)\b/i.test(cleaned)) {
    return true;
  }
  return !offer.details_snippet && Boolean(parseOfferFlags(offer).wknd);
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
  let rawLocInit = (offer.location || "")
    .trim()
    .replace(/^location\s*:\s*/i, "")
    .replace(/,\s*fr\s*,\s*(\d{4,5})\b/i, (_, cp) => `, ${cp.padStart(5, "0")}`)
    .replace(/^[hf]\s+(?=[a-zà-ÿ]{3,})/i, "");
  if (/ajouter\s+l['’]offre|voir\s+l['’]offre|suivi\s+de\s+candidature/i.test(rawLocInit)) {
    const hwCardLocM = rawLocInit.match(/(?:^|.*\s)([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'’\-]{1,30}(?:-[A-Za-zÀ-ÖØ-öø-ÿ'’]{1,20})*)\s*[-–]\s*(\d{2,3}|2[AB])\s+(?:CDI|CDD|Int[eé]rim|Alternance|Stage|Freelance)\b/i);
    if (hwCardLocM) {
      rawLocInit = `${hwCardLocM[1].trim()} - ${hwCardLocM[2].toUpperCase()}`;
    }
  }
  const loc = rawLocInit.trim();
  const city = (offer.city || "").trim();
  if ((loc.match(/\(\d{2,3}\)/g) || []).length >= 3 || loc.length > 130) {
    return city ? `${formatCity(city)} (multi-départements)` : "France entière";
  }

  const INSEE_TO_CP: Record<string, { cp: string; city: string }> = {
    "06088": { cp: "06000", city: "Nice" },
    "06029": { cp: "06400", city: "Cannes" },
    "06152": { cp: "06560", city: "Valbonne" },
    "06069": { cp: "06130", city: "Grasse" },
    "06004": { cp: "06600", city: "Antibes" },
    "06027": { cp: "06800", city: "Cagnes-sur-Mer" },
    "06123": { cp: "06700", city: "Saint-Laurent-du-Var" },
    "06083": { cp: "06500", city: "Menton" },
    "83137": { cp: "83000", city: "Toulon" },
    "17415": { cp: "17100", city: "Saintes" },
  };
  const inseeParenM = loc.match(/^([A-Za-zÀ-ÿ'’\-\s]{2,}?)\s*\((\d{5})\)\s*$/);
  if (inseeParenM) {
    const mapped = INSEE_TO_CP[inseeParenM[2]];
    if (mapped) return `${mapped.cp} ${mapped.city}`;
    return `${inseeParenM[2]} ${formatCity(inseeParenM[1])}`;
  }

  const full = `${loc} ${offer.summary || ""} ${offer.title || ""} ${offer.company || ""} ${(offer.details_snippet || "").slice(0, 1500)}`;

  if (/a[eé]roport(?:\s+nice)?(?:\s+c[oô]te d'azur)?/i.test(full) && !/cannes[- ]mandelieu|saint[- ]tropez|hy[eè]res|toulon/i.test(loc)) {
    if (/terminal\s*1/i.test(full)) return "Aéroport Nice Côte d'Azur - Terminal 1 (06200 Nice)";
    if (/terminal\s*2/i.test(full)) return "Aéroport Nice Côte d'Azur - Terminal 2 (06200 Nice)";
    return "Aéroport Nice Côte d'Azur (06200 Nice)";
  }
  if (/sophia[\s\-]?antipolis/i.test(full) && (!loc || /valbonne|biot|sophia|antibes|nice/i.test(loc))) {
    return "Sophia Antipolis (06560 Valbonne)";
  }
  if (/\bcap\s*3000\b/i.test(`${loc} ${offer.title || ""}`) && !/\b06[0-3]00\b/.test(loc) && !/saint[- ]?laurent|06700/i.test(loc)) {
    return "CAP 3000 (06700 Saint-Laurent-du-Var)";
  }
  const districtMatch = full.match(/\b(Ar[eé]nas|M[eé]ridia|Plaine du Var|Lingosti[eè]re|Riquier|Lib[eé]ration|Port de Nice|Promenade des Anglais|Cimiez|Pasteur|Saint-Roch|Carras|Nice Est|Nice Ouest|Nice Nord|Nice Centre|Vieux Nice|Garibaldi)\b/i);
  const district = districtMatch ? districtMatch[1] : null;
  const ADDRESS_NOISE_WORDS = new Set([
    "clients", "client", "collaborateurs", "collaborateur", "salaries", "salariés", "employes", "employés",
    "habitants", "personnes", "euros", "eur", "an", "ans", "km", "heures", "heure", "offres", "offre",
    "places", "place", "postes", "poste", "m2", "k", "ans", "mois", "jours",
  ]);
  const primaryGeo = `${loc} ${city} ${offer.title || ""}`;
  const snippetGeo = `${offer.summary || ""} ${(offer.details_snippet || "").slice(0, 1500)}`;
  const deptFromCity = (c: string): string => {
    const low = c.toLowerCase();
    const cpM = low.match(/\b(\d{2})\d{3}\b/);
    if (cpM) return cpM[1];
    if (/\b(?:nice|cannes|antibes|cagnes|grasse|menton|valbonne|biot|villeneuve|saint[- ]laurent|carros|monaco)\b/.test(low)) return "06";
    if (/\b(?:toulon|hy[eè]res|seyne|fr[eé]jus|draguignan|six[- ]fours)\b/.test(low)) return "83";
    if (/\b(?:saintes|pons|royan|rochefort|cognac|la\s+rochelle)\b/.test(low)) return "17";
    return "";
  };
  const expectedDept = deptFromCity(loc) || deptFromCity(city);
  const findPostalMatch = (src: string, strictMode = false) => {
    const rx = /\b((?:0[1-9]|[1-8]\d|9[0-8])\d{3})\b(?:\s+([A-Za-zÀ-ÿ\-]+))?/gi;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(src)) !== null) {
      if (strictMode) {
        const after = src.slice(m.index + m[1].length, m.index + m[1].length + 12).toLowerCase();
        if (/^\s*(?:€|eur|k€)/.test(after)) continue;
        if (expectedDept && m[1].slice(0, 2) !== expectedDept) continue;
      }
      const candidateCity = (m[2] || "").trim();
      const lowCity = candidateCity.toLowerCase();
      if (lowCity && ADDRESS_NOISE_WORDS.has(lowCity)) continue;
      if (lowCity === "€" || lowCity.startsWith("euro")) continue;
      return { cp: m[1], candidateCity };
    }
    return null;
  };
  const streetTypes = "rue|avenue|av\\.?|boulevard|bd\\.?|place|pl\\.?|all[eé]e|impasse|chemin|route|cours|quai|promenade|traverse|square|esplanade|mont[eé]e|faubourg|passage|galerie|centre\\s+commercial";
  const numberedStreetRe = new RegExp(`\\b\\d{1,4}(?:\\s*(?:bis|ter|quater))?\\s*,?\\s*(?:${streetTypes})\\s+[^.,\\n;()]{3,55}`, "i");
  const fieldStreetRe = new RegExp(`\\b(?:\\d{1,4}(?:\\s*(?:bis|ter|quater))?\\s*,?\\s*)?(?:${streetTypes})\\s+[^.,\\n;()]{3,55}`, "i");
  const extractStreetFrom = (src: string, requireNumber = false): string => {
    const cleaned = src.replace(/\s+/g, " ").replace(/\s*,\s*france$/i, "").trim();
    const m = cleaned.match(requireNumber ? numberedStreetRe : fieldStreetRe);
    if (!m) return "";
    let seg = m[0].trim();
    const cpCityCut = seg.match(/^(.+?\b\d{5}\s+[A-Za-zÀ-ÿ'’\-]+(?:\s+(?:sur|en|du|de|la|le|les|l['’]|saint|sainte|[A-Za-zÀ-ÿ'’\-]+)){0,2})(?=\s+(?:entre\s+\d|de\s+\d{1,2}h|conditions?\b|horaires?\b|travail\b|du\s+lundi|pour\b|avec\b|chez\b|dans\b|afin\b|&)|$)/i);
    if (cpCityCut) {
      seg = cpCityCut[1].trim();
    } else {
      seg = seg
        .replace(/\s+(?:entre\s+\d{1,2}h|conditions?\b|horaires?\b|salaire\b|r[eé]mun[eé]ration\b|profil\b|missions?\b|contrat\b|temps\s+(?:plein|partiel)|du\s+lundi).*$/i, "")
        .replace(/\s+[àa]\s+(?:nice|cannes|antibes|cagnes(?:-sur-mer)?|saint-laurent(?:-du-var)?|villeneuve-loubet|valbonne|grasse|menton|toulon|saintes|pons)\b.*$/i, "")
        .replace(/[\s&,\-–]+$/, "")
        .trim();
    }
    if (/^(?:en\s+centre|sur\s+place|en\s+place|mise\s+en\s+place|place\s+(?:de\s+la\s+salle|de\s+parking|disponible|pour)|cours\s+(?:de|d['’])|route\s+(?:vers|pour))/i.test(seg)) {
      return "";
    }
    if (requireNumber && expectedDept) {
      const ctx = cleaned.slice(m.index ?? 0, (m.index ?? 0) + seg.length + 45);
      const cpAfter = ctx.match(/\b(\d{2})\d{3}\b/);
      if (cpAfter && cpAfter[1] !== expectedDept) return "";
      if (expectedDept !== "69" && /\blyon\b/i.test(ctx)) return "";
      if (expectedDept !== "75" && /\bparis\b/i.test(ctx)) return "";
    }
    return seg;
  };
  const pmAddr = (offer.prospect_match?.address || "").trim();
  const pmCityNorm = (offer.prospect_match?.city || "").trim().toLowerCase();
  const locCityWord = loc.toLowerCase().replace(/^\d{5}\s+/, "").split(/[\s,(\-–]+/)[0] || "";
  const offerCityNorm = (locCityWord && !["france", "remote"].includes(locCityWord) ? locCityWord : city).trim().toLowerCase();
  const pmSameCity = Boolean(pmAddr && (!pmCityNorm || !offerCityNorm || offerCityNorm.includes(pmCityNorm) || pmCityNorm.includes(offerCityNorm)));
  const directStreet = extractStreetFrom(loc, false) || (pmSameCity ? extractStreetFrom(pmAddr, false) : "") || extractStreetFrom(snippetGeo, true);

  if (directStreet && /\b\d{5}\b/.test(directStreet)) {
    return formatFrenchAddress(directStreet);
  }
  const CITY_TO_CP: Record<string, string> = {
    "nice": "06000",
    "cannes": "06400",
    "valbonne": "06560",
    "grasse": "06130",
    "antibes": "06600",
    "cagnes-sur-mer": "06800",
    "saint-laurent-du-var": "06700",
    "menton": "06500",
    "villeneuve-loubet": "06270",
    "saint-jean-cap-ferrat": "06230",
    "villefranche-sur-mer": "06230",
    "beaulieu-sur-mer": "06310",
    "toulon": "83000",
    "saintes": "17100",
    "pons": "17800",
  };
  const cleanLocCityKey = loc.toLowerCase().replace(/\s*[-–(]\s*\d{2,5}\s*\)?\s*$/, "").trim();
  const explicitLocCp = CITY_TO_CP[cleanLocCityKey];
  const cpHit = findPostalMatch(loc) || (pmSameCity ? findPostalMatch(pmAddr) : null) || (!explicitLocCp ? (findPostalMatch(primaryGeo) || findPostalMatch(snippetGeo, true)) : null);
  if (explicitLocCp && !cpHit) {
    const fmtCity = formatCity(cleanLocCityKey);
    if (directStreet) {
      return formatFrenchAddress(`${directStreet}, ${explicitLocCp} ${fmtCity}`);
    }
    return `${explicitLocCp} ${fmtCity}`;
  }
  if (cpHit) {
    const inseeMapped = INSEE_TO_CP[cpHit.cp];
    const cp = inseeMapped ? inseeMapped.cp : cpHit.cp;
    const rawTown = cpHit.candidateCity && cpHit.candidateCity.length >= 2 ? cpHit.candidateCity : (inseeMapped?.city || city || loc || "Nice");
    const cityName = rawTown.split(/[\s·,;()]/)[0];
    const formattedTown = formatCity(cityName);
    if (directStreet) {
      return formatFrenchAddress(`${directStreet}, ${cp} ${formattedTown}`);
    }
    const showDistrict = district && !loc.toLowerCase().includes(district.toLowerCase()) && !formattedTown.toLowerCase().includes(district.toLowerCase());
    return showDistrict ? `${cp} ${formattedTown} (${district})` : `${cp} ${formattedTown}`;
  }
  if (directStreet) {
    const tailCity = locCityWord ? formatCity(locCityWord) : (city ? formatCity(city) : "Nice");
    return formatFrenchAddress(`${directStreet}, ${tailCity}`);
  }
  const cleanLoc = loc.replace(/\s+/g, " ").replace(/\s*,\s*france$/i, "").trim();
  const niceQuarterMatch = cleanLoc.match(
    /^Nice\s*[-–]\s*(Nice\s+(?:Ouest|Est|Nord|Centre)|Vieux[- ]Nice|Ar[eé]nas|M[eé]ridia|Riquier|Lib[eé]ration|Port\s+de\s+Nice|Promenade\s+des\s+Anglais|Cimiez|Pasteur|Saint[- ]Roch|Carras|Garibaldi|Lingosti[eè]re|Plaine\s+du\s+Var)$/i
  );
  if (niceQuarterMatch) {
    return `Quartier ${formatCity(niceQuarterMatch[1])}, Nice`;
  }
  const cityDeptMatch = cleanLoc.match(/^([A-Za-zÀ-ÿ'’\-\s]{2,}?)\s*[-–]\s*(\d{2}|2[AB])$/);
  if (cityDeptMatch) {
    return `${formatCity(cityDeptMatch[1].trim())} (${cityDeptMatch[2].toUpperCase()})`;
  }
  if (loc && !["france", "télétravail", "remote"].includes(loc.toLowerCase())) {
    return formatCity(cleanLoc);
  }
  return city ? (city.toLowerCase() === "nice" ? "06000 Nice" : formatCity(city)) : "06000 Nice";
}

export function formatFrenchAddress(raw?: string): string {
  const s = (raw || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  const lowerWords = new Set(["de", "du", "des", "la", "le", "les", "en", "au", "aux", "sur", "sous", "et", "à", "a", "bis", "ter", "quater"]);
  const titleFrench = (part: string) =>
    part
      .toLowerCase()
      .split(" ")
      .map((word, idx) => {
        if (!word) return "";
        if (/^(?:[dl]['’]|l['’])/.test(word)) {
          const prefix = word.slice(0, 2);
          const rest = word.slice(2);
          return `${idx === 0 ? prefix.toUpperCase() : prefix}${rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : ""}`;
        }
        if (idx > 0 && lowerWords.has(word)) return word;
        return word
          .split("-")
          .map((seg, sIdx) => (sIdx > 0 && lowerWords.has(seg) ? seg : seg.charAt(0).toUpperCase() + seg.slice(1)))
          .join("-");
      })
      .join(" ");

  // Ex: "NICE LA PLAINE 116 AVENUE SIMONE VEIL 06200 NICE" -> "116 Avenue Simone Veil, 06200 Nice (Nice La Plaine)"
  const fullM = s.match(
    /^(.*?)\b((?:\d{1,4}(?:\s*(?:bis|ter|quater))?\s+)?(?:rue|avenue|av\.?|boulevard|bd|all[eé]e|impasse|chemin|route|place|cours|quai|promenade|passage|square|traverse|lotissement|parc|zone)\s+.+?)\s*,?\s*\b((?:0[1-9]|[1-8]\d|9[0-8])\d{3})\s+([A-Za-zÀ-ÿ'’\-\s]{2,})$/i
  );
  if (fullM) {
    const prefix = fullM[1].replace(/[,\-–\s]+$/g, "").trim();
    const street = titleFrench(fullM[2].trim());
    const cp = fullM[3];
    const town = formatCity(fullM[4].trim());
    return prefix ? `${street}, ${cp} ${town} (${titleFrench(prefix)})` : `${street}, ${cp} ${town}`;
  }
  const withComma = s.replace(/\s+(?=(?:0[1-9]|[1-8]\d|9[0-8])\d{3}\b)/, ", ").replace(/,\s*,/g, ",");
  return withComma === withComma.toUpperCase() ? titleFrench(withComma) : withComma;
}

export function sanitizeAddressSegments(raw: string): string {
  const parts = String(raw || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return String(raw || "").trim();

  const foreignRe = /\b(?:royaume[- ]uni|united\s+kingdom|england|angleterre|londres|london|espagne|italie|allemagne|suisse|belgique)\b/i;
  const hasFrenchPart = parts.some((p) => !foreignRe.test(p) && (/\b\d{5}\b/.test(p) || /\bnice\b|\btoulon\b|\bsaintes\b|\bfrance\b/i.test(p)));
  const kept: string[] = [];
  for (const part of parts) {
    if (hasFrenchPart && foreignRe.test(part)) continue;
    const norm = part.toLowerCase().replace(/\s+/g, " ");
    const onlyCpCity = /^(?:0[1-9]|[1-8]\d|9[0-8])\d{3}\s+[a-zà-ÿ'’\-\s]+$/i.test(part);
    const cityOnly = part.replace(/^\d{5}\s+/, "").trim().toLowerCase();
    if (onlyCpCity && cityOnly && kept.some((k) => k.toLowerCase().includes(cityOnly))) {
      continue;
    }
    if (!kept.some((k) => k.toLowerCase().replace(/\s+/g, " ") === norm)) {
      kept.push(part);
    }
  }
  return (kept.length > 0 ? kept : parts).join(", ");
}

export function refineOfferAddress(offer: Offer, prospects: Array<{ name?: string; siren?: string; address?: string; city?: string; postal_code?: string; size?: string }> = []): { address: string; isSirene: boolean } {
  const baseAddress = sanitizeAddressSegments(getOfferAddress(offer));
  const hasExplicitStreet = /\b\d{1,4}(?:\s*(?:bis|ter|quater))?\s+(?:rue|avenue|av\.?|boulevard|bd|all[eé]e|impasse|chemin|route|place|cours|quai|promenade|passage|square|traverse|lotissement|parc|zone)\b/i.test(baseAddress);
  if (hasExplicitStreet) {
    return { address: baseAddress, isSirene: false };
  }

  const desc = `${offer.details_snippet || ""} ${offer.summary || ""}`;
  const offerCp = (baseAddress.match(/\b((?:0[1-9]|[1-8]\d|9[0-8])\d{3})\b/) || [])[1] || "";
  const offerDept = offerCp ? offerCp.slice(0, 2) : (/\bnice\b/i.test(baseAddress) ? "06" : /\btoulon\b/i.test(baseAddress) ? "83" : /\bsaintes\b/i.test(baseAddress) ? "17" : "");
  const streetM = desc.match(
    /\b(\d{1,4}(?:\s*(?:bis|ter))?\s+(?:rue|avenue|av\.?|boulevard|bd|all[eé]e|impasse|chemin|route|place|cours|quai|promenade|passage|square)\s+[^,\n.;]{3,55})/i
  );
  if (streetM) {
    const afterStreet = desc.slice((streetM.index ?? 0), (streetM.index ?? 0) + streetM[0].length + 45);
    const afterCp = afterStreet.match(/\b(\d{2})\d{3}\b/);
    const otherCityMismatch = Boolean(
      offerDept && (
        (afterCp && afterCp[1] !== offerDept) ||
        (offerDept !== "69" && /\blyon\b/i.test(afterStreet)) ||
        (offerDept !== "75" && /\bparis\b/i.test(afterStreet))
      )
    );
    if (!otherCityMismatch) {
      const cleanStreet = streetM[1]
        .replace(/\s+(?:ville|cp|code\s*postal|commune|d[eé]partement|secteur|t[eé]l(?:[eé]phone)?|e?-?mail|horaires?|contrat|salaire|r[eé]f(?:[eé]rence)?)\s*:[\s\S]*$/i, "")
        .replace(/\s+(?:entre\s+\d{1,2}\s*h(?:\d{2})?\s+et\s+\d{1,2}\s*h(?:\d{2})?|de\s+\d{1,2}\s*h(?:\d{2})?\s+[àa]\s+\d{1,2}\s*h(?:\d{2})?|du\s+lundi\s+au\s+\w+|sur\s+rendez[- ]vous)[\s\S]*$/i, "")
        .replace(/[\s,;:.-]+$/, "")
        .trim();
      const isForeignOrNoise = /\b(?:royaume[- ]uni|united\s+kingdom|england|angleterre|espagne|italie|allemagne|suisse|belgique)\b/i.test(cleanStreet);
      if (cleanStreet.length >= 6 && !isForeignOrNoise) {
        return { address: formatFrenchAddress(`${cleanStreet}${baseAddress ? `, ${baseAddress}` : ""}`), isSirene: false };
      }
    }
  }
  const termM = desc.match(/\b(terminal\s*[12](?:\s+de\s+l['’]a[eé]roport[^,\n.;]{0,30})?)/i);
  if (termM) {
    return { address: `${termM[1].trim()}${baseAddress ? `, ${baseAddress}` : ""}`, isSirene: false };
  }
  const mallM = `${offer.title || ""} ${desc}`.match(/\b(cap\s*3000|nice\s*[ée]toile|lingosti[eè]re|polygone\s*riviera|avenue\s*83|grand\s*var)\b/i);
  if (mallM) {
    return { address: `${mallM[1].trim()}${baseAddress ? `, ${baseAddress}` : ""}`, isSirene: false };
  }

  if (!prospects.length) return { address: baseAddress, isSirene: false };

  const compKey = normalizeForDedupe(offer.company || "").replace(/[^a-z0-9]/g, "");
  const siren = offer.prospect_match?.siren;
  const offerCity = normalizeForDedupe(offer.location || offer.city || "").split(/[^a-z]+/).filter((w) => w.length >= 3)[0] || "";
  const isMultiSiteBrand = /\b(?:carrefour|auchan|leclerc|monoprix|franprix|lidl|aldi|intermarche|systeme\s*u|super\s*u|mcdonald|burger\s*king|kfc|quick|starbucks|decathlon|sephora|fnac|boulanger|darty|castorama|leroy\s*merlin|kiabi|la\s*poste|sncf|edf|engie|orange|sfr|bouygues|bnp|societe\s*generale|credit\s*agricole|caisse\s*d['’]epargne|adecco|manpower|randstad|synergie|crit|proman|actual|sodexo|elior|accor|kangourou|kinougarde|o2)\b/i.test(
    normalizeForDedupe(offer.company || "")
  );

  const match = prospects.find((p) => {
    if (!p.address || !/\d/.test(p.address)) return false;
    const pCity = normalizeForDedupe(p.city || p.address || "");
    const pCp = (p.address.match(/\b((?:0[1-9]|[1-8]\d|9[0-8])\d{3})\b/) || [])[1] || "";
    if (offerDept && pCp && pCp.slice(0, 2) !== offerDept) return false;
    const isLarge = isMultiSiteBrand || /(?:500|1\s*000|2\s*000|5\s*000|10\s*000)\+/.test(p.size || "");
    if (isLarge && offerCp && pCp && offerCp !== pCp) return false;
    if (isLarge && !offerCp) return false;
    if (siren && p.siren === siren) {
      return !offerCity || pCity.includes(offerCity);
    }
    if (!compKey || compKey.length < 3) return false;
    const pKey = normalizeForDedupe(p.name || "").replace(/[^a-z0-9]/g, "");
    if (!pKey || (pKey !== compKey && !pKey.includes(compKey) && !compKey.includes(pKey))) return false;
    return !offerCity || pCity.includes(offerCity);
  });

  if (match?.address) {
    return { address: formatFrenchAddress(match.address), isSirene: true };
  }
  return { address: baseAddress, isSirene: false };
}

export interface OfferTagsInfo {
  metierTags: { key: string; label: string; category: string }[];
  primaryMetierTag: { key: string; label: string; category: string } | null;
  screenKey: "screen" | "noscreen";
  reqTags: { key: string; label: string }[];
  diplomaKey: string;
  educationLevel: number;
  requiredDiplomas: string[];
  certKeys: string[];
  langKey: string;
  langKeys: string[];
  requiredLangKeys: string[];
  optionalLangKeys: string[];
  licenseKey: string;
  licenseKeys: string[];
  isNight: boolean;
  isWeekendOrHoliday: boolean;
  isReplacement: boolean;
  multiHireCount: number;
}

export const DIPLOMA_OPTIONS = [
  { key: "compatible", label: "Compatible avec mon profil" },
  { key: "none", label: "Sans diplôme requis" },
  { key: "cap_bep", label: "CAP / BEP" },
  { key: "bac", label: "Bac" },
  { key: "bac_2", label: "Bac+2 (BTS / DUT)" },
  { key: "bac_3", label: "Bac+3 (BUT / Licence)" },
  { key: "bac_5", label: "Bac+5 (Master / Ingénieur)" },
  { key: "nobook", label: "Book / Portfolio" },
] as const;

export const CERT_OPTIONS = [
  { key: "compatible", label: "Compatible avec mon profil" },
  { key: "none", label: "Sans certification" },
  { key: "ccand", label: "CCAND" },
  { key: "acaced", label: "ACACED" },
  { key: "cqp_asa", label: "CQP ASA" },
  { key: "ssiap", label: "SSIAP" },
  { key: "sst", label: "SST / PSC1" },
  { key: "habil_elec", label: "Habilitation élec." },
  { key: "bafa", label: "BAFA / BNSSA" },
  { key: "carte_pro", label: "Carte pro" },
  { key: "stcw", label: "STCW / ENG1" },
  { key: "haccp", label: "HACCP" },
  { key: "aipr", label: "AIPR" },
  { key: "other", label: "Autre certification" },
] as const;

export const LANG_OPTIONS = [
  { key: "fr_only", label: "Français" },
  { key: "en", label: "Anglais" },
  { key: "es", label: "Espagnol" },
  { key: "it", label: "Italien" },
  { key: "de", label: "Allemand" },
  { key: "nl", label: "Néerlandais" },
  { key: "pt", label: "Portugais" },
  { key: "ar", label: "Arabe" },
  { key: "ru", label: "Russe" },
  { key: "zh", label: "Chinois" },
  { key: "ja", label: "Japonais" },
  { key: "vi", label: "Vietnamien" },
  { key: "ko", label: "Coréen" },
  { key: "pl", label: "Polonais" },
  { key: "tr", label: "Turc" },
] as const;

export const LICENSE_OPTIONS = [
  { key: "none", label: "Sans permis" },
  { key: "am", label: "Permis AM (BSR)" },
  { key: "b", label: "Permis B" },
  { key: "a", label: "Permis A" },
  { key: "be", label: "Permis BE" },
  { key: "c", label: "Permis C (PL)" },
  { key: "ce", label: "Permis CE (SPL)" },
  { key: "d", label: "Permis D" },
  { key: "de", label: "Permis DE" },
  { key: "caces", label: "CACES" },
  { key: "fimo", label: "FIMO / FCO" },
  { key: "other", label: "Véhiculé / Autre" },
] as const;

export function normalizeLangFilter(val: unknown): string[] {
  if (Array.isArray(val)) return val.filter((v): v is string => typeof v === "string" && v !== "all");
  if (val === "fr") return ["fr_only"];
  if (val === "en") return ["en"];
  return [];
}

export function normalizeLicenseFilter(val: unknown): string[] {
  if (Array.isArray(val)) return val.filter((v): v is string => typeof v === "string" && v !== "all");
  if (val === "no") return ["none"];
  if (val === "required") return ["b", "a", "be", "c", "ce", "d", "de", "caces", "fimo", "other"];
  return [];
}

export function matchesLangFilter(
  tagsInfo: Pick<OfferTagsInfo, "langKeys" | "requiredLangKeys">,
  selectedLangs: string[]
): boolean {
  if (!selectedLangs.length) return true;
  const spoken = new Set(selectedLangs);
  if (spoken.has("fr_only")) {
    return tagsInfo.requiredLangKeys.every((k) => spoken.has(k));
  }
  return tagsInfo.langKeys.length > 0 && tagsInfo.requiredLangKeys.every((k) => spoken.has(k));
}

export function matchesLicenseFilter(
  tagsInfo: Pick<OfferTagsInfo, "licenseKey" | "licenseKeys">,
  selectedLicenses: string[]
): boolean {
  if (!selectedLicenses.length) return true;
  return selectedLicenses.some((k) => (k === "none" ? tagsInfo.licenseKey === "no" : tagsInfo.licenseKeys.includes(k)));
}

function getUserEduRank(profile?: { education_level?: string; diplomas?: string[] }): number {
  const rankMap: Record<string, number> = { sans_diplome: 0, cap_bep: 1, bac: 2, bac_2: 3, bac_3: 4, bac_5: 5 };
  let rank = rankMap[profile?.education_level || ""] ?? 0;
  for (const d of profile?.diplomas || []) {
    const dl = d.toLowerCase();
    if (/\b(?:bac\s*\+\s*5|master|ing[eé]nieur)\b/.test(dl)) rank = Math.max(rank, 5);
    else if (/\b(?:bac\s*\+\s*[34]|but|licence|bachelor)\b/.test(dl)) rank = Math.max(rank, 4);
    else if (/\b(?:bac\s*\+\s*2|bts|dut|deust)\b/.test(dl)) rank = Math.max(rank, 3);
    else if (/\bbac\b/.test(dl)) rank = Math.max(rank, 2);
    else if (/\b(?:cap|bep|bp)\b/.test(dl)) rank = Math.max(rank, 1);
  }
  return rank;
}

export function normalizeDiplomaFilter(val: unknown): string[] {
  if (Array.isArray(val)) return val.filter((v): v is string => typeof v === "string" && v !== "all");
  if (typeof val === "string") {
    if (!val || val === "all" || val === "neutral") return [];
    if (val === "required") return ["cap_bep", "bac", "bac_2", "bac_3", "bac_5"];
    return val.split(",").map((s) => s.trim()).filter((s) => s && s !== "all");
  }
  return [];
}

export function matchesDiplomaFilter(
  tagsInfo: Pick<OfferTagsInfo, "diplomaKey" | "educationLevel" | "requiredDiplomas">,
  diplomaFilter: string | string[],
  profile?: { education_level?: string; diplomas?: string[] }
): boolean {
  const selected = Array.isArray(diplomaFilter) ? diplomaFilter : normalizeDiplomaFilter(diplomaFilter);
  if (!selected.length) return true;
  const userRank = getUserEduRank(profile);
  const eduKeyByLevel: Record<number, string> = { 1: "cap_bep", 2: "bac", 3: "bac_2", 4: "bac_3", 5: "bac_5" };
  return selected.some((k) => {
    if (k === "none") return tagsInfo.educationLevel === 0 && tagsInfo.diplomaKey !== "required";
    if (k === "nobook") return tagsInfo.diplomaKey === "nobook";
    if (k === "compatible") {
      if (tagsInfo.educationLevel === 0 && tagsInfo.diplomaKey !== "required") return true;
      if (tagsInfo.educationLevel > 0 && userRank < tagsInfo.educationLevel) return false;
      if (tagsInfo.educationLevel === 0 && tagsInfo.diplomaKey === "required" && userRank === 0 && (profile?.diplomas || []).length === 0) {
        return false;
      }
      if (tagsInfo.requiredDiplomas.length > 0) {
        const userDips = (profile?.diplomas || []).map((d) => d.toLowerCase());
        const specificMatch = userDips.length > 0 && tagsInfo.requiredDiplomas.some((req) =>
          userDips.some((ud) => ud.includes(req) || req.includes(ud))
        );
        if (specificMatch) return true;
        const hasSpecialReq = tagsInfo.requiredDiplomas.some((r) => !/^(?:bac|bts|dut|but|licence|master)$/i.test(r));
        if (hasSpecialReq) return false;
      }
      return userRank >= tagsInfo.educationLevel;
    }
    return eduKeyByLevel[tagsInfo.educationLevel] === k;
  });
}

export function matchesCertFilter(
  tagsInfo: Pick<OfferTagsInfo, "certKeys">,
  selectedCerts: string[],
  profile?: { certifications?: string[]; diplomas?: string[]; skills?: string[] }
): boolean {
  if (!selectedCerts.length) return true;
  const userCertText = [
    ...(profile?.certifications || []),
    ...(profile?.diplomas || []),
    ...(profile?.skills || []),
  ]
    .join(" ")
    .toLowerCase();
  return selectedCerts.some((k) => {
    if (k === "none") return tagsInfo.certKeys.length === 0;
    if (k === "compatible") {
      if (tagsInfo.certKeys.length === 0) return true;
      return tagsInfo.certKeys.every((ck) => {
        if (ck === "other") return false;
        const aliases: Record<string, string[]> = {
          cqp_asa: ["cqp asa", "cqp"],
          habil_elec: ["habilitation", "electrique", "électrique"],
          carte_pro: ["carte pro", "cnaps", "vtc"],
          sst: ["sst", "psc1", "secouriste"],
          bafa: ["bafa", "bnssa"],
          stcw: ["stcw", "eng1"],
        };
        return (aliases[ck] || [ck]).some((a) => userCertText.includes(a));
      });
    }
    return tagsInfo.certKeys.includes(k);
  });
}

export function expandLegacyMetierKeys(keys: string[]): string[] {
  const out = new Set(keys);
  if (out.has("btp") && !out.has("btp_etudes") && !out.has("btp_elec_cvc")) {
    out.add("btp_etudes");
    out.add("btp_elec_cvc");
  }
  if (out.has("rh") && !out.has("direction")) {
    out.add("direction");
  }
  if (out.has("event") && !out.has("accueil_billetterie") && !out.has("tourisme_voyage")) {
    out.add("accueil_billetterie");
    out.add("tourisme_voyage");
  }
  if (out.has("services") && !out.has("proprete")) {
    out.add("proprete");
  }
  if (out.has("cuisine")) {
    out.delete("cuisine");
    out.add("boulangerie");
  }
  if (out.has("social_edu")) {
    out.delete("social_edu");
    out.add("travail_social");
    out.add("petite_enfance");
    out.add("aide_domicile");
  }
  return Array.from(out);
}

export function formatSalaryMinLabel(minSalary: number): string {
  return minSalary > 0 ? `≥ ${Math.round(minSalary / 1000)}k € / an` : "Tous";
}

const _offerTagsCache = new WeakMap<Offer, OfferTagsInfo>();

const COMPILED_EDU_RULES = [...reqRules.education_levels]
  .sort((a, b) => b.level - a.level)
  .map((rule) => ({ level: rule.level, re: new RegExp(rule.pattern, "i") }));

const COMPILED_CERT_RULES = reqRules.certifications
  .filter((rule) => rule.key !== "caces")
  .map((rule) => ({ key: rule.key, re: new RegExp(rule.pattern, "i") }));

const SCREEN_METIER_KEYS = new Set([
  "uiux", "da", "video", "social", "comm", "copy",
  "dev", "nocode", "data", "it_support", "pm", "ecom",
  "admin", "compta", "banque", "juridique", "rh", "btp_etudes",
]);

const REQUIRED_DIPLOMA_PATTERNS: [RegExp, string][] = [
  [/\bbts\s+sio\b/i, "bts sio"],
  [/\bbut\s+mmi\b/i, "but mmi"],
  [/\bbts\s+[a-z0-9àâäéèêëïîôöùûüç]{2,20}\b/i, ""],
  [/\bcap\s+(?!3000\b|sud\b|nord\b|est\b|ouest\b|d['’]|ferrat\b|martin\b|vert\b|esterel\b|croisette\b|emploi\b|antibes\b|sur\b|de\b|du\b|des\b|et\b|en\b|pour\b|[àa]\b)[a-z0-9àâäéèêëïîôöùûüç]{2,20}\b/i, ""],
  [/\bbep\s+[a-z0-9àâäéèêëïîôöùûüç]{2,20}\b/i, ""],
  [/\bbaccalaur[eé]at\s+professionnel\s+[a-z0-9àâäéèêëïîôöùûüç]{2,20}\b/i, ""],
  [/\bdipl[oô]me\s+d['’][eé]tat\s+[a-z0-9àâäéèêëïîôöùûüç]{2,20}\b/i, ""],
  [/\b(?:bpjeps|dejeps|deavs|deaes|deas|deap|deamp|advf|cafad|aepe|assp|dees|deeje|deass|decesf|cesf|deme|caferuis|cafdes|cnc\s*mjpm|mjpm|dscg|dcg)\b/i, ""],
  [/\bdipl[oô]m[eé]\s+(?:du\s+)?dec\b/i, "dec (expertise comptable)"],
  [/\bdipl[oô]me\s+(?:d['’][eé]tat\s+)?(?:d['’]|de\s+|en\s+|dans\s+le\s+domaine\s+de\s+)(?:[a-zàâäéèêëïîôöùûüç()/-]+\s*){1,5}/i, ""],
  [/\b(?:titre\s+professionnel|brevet\s+(?:professionnel|d['’][eé]tat)|certificat\s+de\s+qualification\s+professionnelle)\s+(?:[a-zàâäéèêëïîôöùûüç0-9()/-]+\s*){1,5}/i, ""],
  [/\bdipl[oô]me\s+d['’](?:educat(?:eur|rice)(?:\(trice\))?\s+specialis[eé](?:\(e\))?|assistant(?:e)?\s+(?:de\s+service\s+)?social(?:e)?|moniteur[- ]educat(?:eur|rice)|puericult(?:rice|eur)|eje)\b/i, "diplome d'etat social / educatif"],
  [/\b(?:auxiliaire\s+de\s+puericulture|puericult(?:rice|eur))\b/i, "diplome d'etat auxiliaire de puericulture (deap)"],
  [/\b(?:accompagnant\s+educatif\s+et\s+social|assistant(?:e)?\s+de\s+vie\s+aux\s+familles|aide\s+medico[- ]psychologique)\b/i, "diplome aide a la personne"],
  [/\beducat(?:eur|rice)(?:\(trice\)|\/trice)?\s+(?:specialis[eé](?:\(e\)|\/e)?|de\s+jeunes\s+enfants)\b/i, "diplome d'etat educateur"],
  [/\b(?:infirmi(?:er|ere)|aides?[- ]soignante?s?)\b/i, "diplome d'etat infirmier / soignant"],
  [/\b(?:medecin|chirurgien|dentiste|pharmacien(?:ne)?|sage[- ]femme|kinesitherapeute|orthophoniste|osteopathe|psychologue|veterinaire)\b/i, "diplome d'etat sante"],
  [/\b(?:avocat|notaire|huissier|commissaire de justice|mandataire judiciaire(?:\s+a\s+la\s+protection\s+des\s+majeurs)?)\b/i, "diplome juridique reglemente"],
];

const LICENSE_RULES: [RegExp, string, string, string][] = [
  [/\bpermis\s*(?:ce|ec)\b|super\s*poids\s*lourd/i, "license_ce", "ce", "Permis CE requis"],
  [/\bpermis\s*c1?\b|\bpermis\s*(?:pl|poids\s*lourds?)\b/i, "license_c", "c", "Permis C requis"],
  [/\b[Pp]ermis\s+DE\b(?!\s+(?:construire|conduire|d[eé]molir|am[eé]nager|lotir|s[eé]jour|travail|chasse|p[eê]che)\b)|\bpermis\s+D\.E\.?\b/, "license_de", "de", "Permis DE requis"],
  [/\bpermis\s*d1?\b/i, "license_d", "d", "Permis D requis"],
  [/\bpermis\s*(?:be|eb)\b/i, "license_be", "be", "Permis BE requis"],
  [/\bpermis\s*am\b|\bbsr\b|\bbrevet\s+de\s+s[eé]curit[eé]\s+routi[eè]re\b/i, "license_am", "am", "Permis AM (BSR) requis"],
  [/\bpermis\s*a[12]?\b|\bpermis\s*moto\b/i, "license_a", "a", "Permis A requis"],
  [/\bpermis\s*b\b|permis\s+(?:de\s+conduire\s+)?(?:obligatoire|exig[eé]|requis|indispensable|valide|en\s+cours\s+de\s+validit[eé])|moyen\s+de\s+(?:locomotion|transport)\s+(?:personnel|individuel)?\s*(?:est\s+)?(?:obligatoire|exig[eé]|requis|indispensable|n[eé]cessaire)|v[eé]hicule\s+(?:personnel|individuel)\s*(?:est\s+)?(?:obligatoire|exig[eé]|requis|indispensable|n[eé]cessaire)|v[eé]hicule\s+(?:indispensable|exig[eé]|requis)|(?:titulaire|disposer|avoir)\s+(?:du|le)\s+permis|[eê]tre\s+v[eé]hicul[eé]|v[eé]hicule\s+(?:de\s+(?:fonction|service|soci[eé]t[eé])|fourni)|avantages\s*:[^\n]*\bv[eé]hicule\b/i, "license_b", "b", "Permis B requis"],
  [/\bcaces\b/i, "license_caces", "caces", "CACES requis"],
  [/\bfimo\b|\bfco\b/i, "license_fimo", "fimo", "FIMO / FCO"],
];

const SHIFT_LABELS: Record<string, string> = {
  nuit: "Nuit",
  soir: "Soirée",
  decale: "2×8 / Décalé",
  coupure: "Avec coupure",
  continu: "Sans coupure",
  jour: "Journée",
};

const _wordBoundaryCache = new Map<string, RegExp>();
function getWordBoundaryRe(word: string): RegExp {
  let re = _wordBoundaryCache.get(word);
  if (!re) {
    re = new RegExp(`\\b${word}\\b`, "g");
    _wordBoundaryCache.set(word, re);
  }
  return re;
}

export function getOfferTags(o: Offer): OfferTagsInfo {
  const cached = _offerTagsCache.get(o);
  if (cached) return cached;
  const title = o.title || "";
  const summary = o.summary || "";
  const metier = o.metier || "";
  const skills = o.skills_req || "";
  const source = (o.source || "").toLowerCase();
  const contract = (o.contract || o.offer_type || "").toLowerCase();
  const stripAccents = (s: string) =>
    s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const cleanInclusive = (s: string) =>
    stripAccents(s)
      .replace(/[\u2018\u2019\u201B\u02BC]/g, "'")
      .replace(/_/g, " ")
      .replace(/([a-z]{3,})\(-?(?:e\.?s?|s|fe|se|te|ne|ve|ere|trice|rice)\)(?:s)?/gi, "$1")
      .replace(/\b([a-z]{3,})\s*\/\s*(?:e\.?s?|se|euse|ere|trice|rice)\b/gi, "$1")
      .replace(/\b([a-z]{4,})([a-z]*)\s*[\/\-]\s*\1([a-z]*)\b/g, (_, p1: string, p2: string, p3: string) =>
        p2.length <= p3.length ? `${p1}${p2}` : `${p1}${p3}`
      )
      .replace(/([a-z])[·.\u2022](?:e\.?s?|sse|fe|trice|rice|se|te|ne|ve|ere)\b/gi, "$1")
      .replace(/\b(charg[eé]|employ[eé]|conseiller|assistant|agent|adjoint|directeur|responsable|chef)[-·.\u2022](?:e|fe|ere|trice)\b/gi, "$1");
  const onlyTitleText = cleanInclusive(title);
  const titleText = cleanInclusive(`${title} ${metier}`);
  const descFallback = summary.trim().length >= 40 ? summary : `${summary} ${(o.details_snippet || "").slice(0, 1200)}`;
  const text = cleanInclusive(`${title} ${descFallback} ${metier} ${skills} ${contract} ${o.remote || ""}`);
  const snippetLow = stripAccents(o.details_snippet || "");

  const matchedSubs: { key: string; label: string; category: string }[] = [];
  const companyLow = stripAccents(o.company || "");
  if (/(?:armee de l['’]air|armee de terre|marine nationale|cirfa|ministere des armees|legion etrangere|gendarmerie)/i.test(companyLow)) {
    matchedSubs.push({ key: "defense", label: "Armée & Défense", category: "admin_rh" });
  }
  for (const passText of [onlyTitleText, titleText, text]) {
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
  if (
    matchedSubs.some((m) => m.key === "animalier") &&
    !matchedSubs.some((m) => m.category === "vente") &&
    /\b(?:vente|vendre|vendeur|vendeuse|conseil(?:ler)?\s+(?:de\s+)?client|caisse|encaissement|mise\s+en\s+rayon|rayon|magasin|boutique)\b/i.test(text)
  ) {
    matchedSubs.push({ key: "boutique", label: "Vente en boutique, Magasin & Luxe", category: "vente" });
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

  const primaryKey = matchedSubs[0]?.key || "autre";
  const isFullRemoteWork =
    o.remote === "full" ||
    /\b(?:100\s*%?\s*(?:t[eé]l[eé]travail|remote)|full\s*remote|t[eé]l[eé]travail\s*(?:total|complet)|(?:travail|poste|emploi|cours|enseignement|professeur|formation)\s+[àa]\s+distance|cours\s+en\s+ligne|e-?learning)\b/i.test(text);
  const isRemoteWork = isFullRemoteWork || o.remote === "partial";
  const isPhysicalTitle = /\b(?:terrain|prospection\s*terrain|itin[eé]rant|chantier|atelier|usine|entrep[oô]t|magasin|boutique|showroom|point\s*de\s*vente|rayon|caisse|pr[eé]parat(?:eur|rice)\s*de\s*commandes?|cariste|manutentionnaire|magasini(?:er|[eè]re)|livreu(?:r|se)|chauffeu(?:r|se)|conduct(?:eur|rice)|serveu(?:r|se)|barman|barmaid|barista|plongeu(?:r|se)|cuisini(?:er|[eè]re)|boulang(?:er|[eè]re)|p[aâ]tissi(?:er|[eè]re)|coiffeu(?:r|se)|esth[eé]ticien(?:ne)?|ma[çc]on|plombier|[eé]lectricien(?:ne)?|m[eé]canicien(?:ne)?|infirmi(?:er|[eè]re)|aide[- ]soignant(?:e)?|m[eé]decin|agent\s*d['’]entretien|femme\s*de\s*chambre|valet\s*de\s*chambre|agent\s*de\s*s[eé]curit[eé]|jardini(?:er|[eè]re)|paysagiste|toiletteu(?:r|se)|vendeu(?:r|se)|caissi(?:er|[eè]re)|h[oô]te(?:sse)?\s*(?:d['’]accueil|de\s*caisse)|agent\s*d['’]accueil|r[eé]ceptionniste|concierge|[eé]quipi(?:er|[eè]re)|aide\s*[àa]\s*domicile|auxiliaire\s*de\s*vie|fibre\s*optique|\bftth\b|raccordement|installateur|couvreur|zingueur|charpentier|menuisier|soudeur|chaudronnier|peintre|carrossier|technicien\s+de\s+maintenance|agent\s+d['’]exploitation|pharmacien(?:ne)?|dentiste|chirurgien[- ]dentiste|kinesitherapeute|osteopathe|auxiliaire\s+de\s+puericulture|educat(?:eur|rice)\s+(?:specialis|de\s+jeunes|sportif)|animateur\s+(?:periscolaire|commercial|socio|sportif)|boucher|charcutier|poissonnier|fromager|chocolatier|fleuriste|ambulancier|demenageur|voiturier|gouvernante|employe\s+libre\s+service)\b/i.test(titleText);
  const isPurePhoneScreenTitle =
    !isPhysicalTitle &&
    /\b(?:standardiste|op[eé]rat(?:eur|rice)\s*(?:de\s+)?standard|op[eé]rat(?:eur|rice)\s+t[eé]l[eé]phonique|centre\s+d['’]appels|call\s+center)\b/i.test(titleText);
  const isScreenTitle = isPurePhoneScreenTitle || /(?<!pas\s+de\s+|sans\s+)\b(?:t[eé]l[eé]travail|remote)\b|\b(?:dessinateur|projeteur|dao|cao|bim|autocad|revit|t[eé]l[eé]surveillance|vid[eé]osurveillance|op[eé]rateur\s+vid[eé]o|t[eé]l[eé]conseil\w*|t[eé]l[eé]op[eé]rateur|t[eé]l[eé]prospect\w*|t[eé]l[eé]vendeur|t[eé]l[eé]commercial\w*|hotline|helpdesk|support\s*(?:client|n[123]|informatique)|community\s*manager|graphiste|motion\s*design\w*|ui[\/\s]?ux|ux[\/\s]?ui|webmaster|d[eé]veloppeur|programmeur|data\s*(?:analyst|scientist|engineer)|comptable|contr[oô]leur\s*de\s*gestion|juriste|secr[eé]taire|assistant(?:e)?\s*(?:administrati\w*|de\s*direction|de\s*gestion|rh|commercial\w*(?!\s*(?:terrain|magasin|boutique))|marketing|communication|juridique|comptable)|commercial\w*\s*s[eé]dentaire|business\s*developer|account\s*manager|talent\s+acquisition|recruteur|inside\s*sales|sdr|bdr|concepteur\s*p[eé]dagogique|conseiller\w*\s*(?:client[eè]le|bancaire|financier|assurance|en\s*ligne|voyage)|charg[eé]\w*\s*(?:de\s*client[eè]le|de\s*recrutement|d['’]affaires|de\s*projet|de\s*communication|marketing|rh|administratif|de\s*gestion|d['’][eé]tudes|seo|sea)|gestionnaire\s*(?:de\s*paie|administratif|de\s*sinistres|locatif|de\s*copropri[eé]t[eé]|client[eè]le|back[- ]?office)|employ[eé]\w*\s*administratif|back[- ]?office|planificateur|dispatcher|acheteur(?!\s*\/\s*vendeur)|approvisionneur|d[eé]clarant\s*en\s*douane|traducteur|r[eé]dacteur|consultant\w*\s*(?:it|si|erp|sap|crm|bi|data|digital|rh|recrutement)|analyste|auditeur|chef\s*de\s*projet)\b/i.test(titleText);
  const isScreenWork = /ui[\/\s]?ux|ux[\/\s]?ui|\bux\b|\bui\b|product\s*(?:design|manager|owner)|designer?|figma|maquette|wireframe|\bweb\b|digital|social\s*media|community|content|ugc|vid[eé]o|motion|graphi|direction artistique|\bda\b|copywrit|r[eé]dac|seo|e-?commerce|shopify|no-?code|\bdev\b|d[eé]velopp|logiciel|saas|front-?end|back-?end|informatique|comptab|juridique|administratif|outil\s*informatique|poste\s*informatique|pack\s*office|bureautique|travail\s*sur\s*[eé]cran|sur\s*ordinateur|saisie\s*(?:de\s*donn[eé]es|informatique)|\bcrm\b|\berp\b|\bsap\b|back[- ]?office|visio(?:conf[eé]rence)?/i.test(text);

  let screenKey: "screen" | "noscreen";
  if (isFullRemoteWork || isScreenTitle) {
    screenKey = "screen";
  } else if (isPhysicalTitle) {
    screenKey = "noscreen";
  } else if (isRemoteWork || SCREEN_METIER_KEYS.has(primaryKey)) {
    screenKey = "screen";
  } else if (isScreenWork) {
    screenKey = "screen";
  } else {
    screenKey = "noscreen";
  }

  const reqTags: { key: string; label: string }[] = [];
  const eduTextRaw = `${o.education || ""} ${text} ${snippetLow}`;
  const eduText = eduTextRaw.replace(/\b(?:sans|aucun|pas\s+de|avec\s+ou\s+sans|plus\s+que\s+(?:le|votre|un)|au[- ]del[àa]\s+du|quel\s+que\s+soit\s+(?:le|votre))\s+dipl[oô]mes?\b|\bdipl[oô]mes?\s+(?:non\s+(?:exig[eé]|requis|obligatoire)|facultatif|souhait[eé])\b|[^\n.,;]{0,90}\(\s*(?:optionnel(?:le)?|facultatif)\s*\)/gi, " ");
  let educationLevel = 0;
  for (const rule of COMPILED_EDU_RULES) {
    if (rule.re.test(eduText)) {
      educationLevel = rule.level;
      break;
    }
  }
  const requiredDiplomas: string[] = [];
  for (const [dRe, dName] of REQUIRED_DIPLOMA_PATTERNS) {
    const dm = eduText.match(dRe);
    if (dm) requiredDiplomas.push((dName || dm[0]).toLowerCase());
  }

  let diplomaKey = "neutral";
  if (educationLevel > 0 || requiredDiplomas.length > 0 || /bac\s*\+\s*[2345]|master|licence|dipl[oô]me|(?:dipl[oô]me|formation|[eé]cole)\s+d['’]ing[eé]nieur|[eé]cole de (commerce|design|web)|formation sup[eé]rieure/i.test(eduText)) {
    diplomaKey = "required";
    reqTags.push({ key: "diploma_req", label: "Diplôme requis" });
  } else if (/portfolio|book/i.test(text)) {
    diplomaKey = "nobook";
    reqTags.push({ key: "diploma_book", label: "Book requis" });
  }

  const cleanStoredCerts = (o.certifications || "").replace(/\b(?:haccp|sst)\b/gi, " ");
  const certRawText = `${cleanStoredCerts} ${text} ${snippetLow}`;
  const certText = certRawText
    .replace(/\b(?:sans|aucun|pas\s+de)\s+(?:haccp|caces|bafa|bnssa|ssiap|sst|carte\s+pro\w*|habilitation\s+[eé]lectrique)\b/gi, " ")
    .replace(/\b(?:haccp|caces|bafa|bnssa|ssiap|sst)\s+non\s+(?:exig[eé]e?|requise?|obligatoire)\b/gi, " ");
  const certKeys: string[] = [];
  for (const rule of COMPILED_CERT_RULES) {
    if (rule.re.test(certText)) certKeys.push(rule.key);
  }
  if (
    !certKeys.includes("other") &&
    /\b(?:certificat(?:ion)?|habilitation|agr[eé]ment|accr[eé]ditation|carte|attestation)\s+[a-z0-9àâäéèêëïîôöùûüç'’ -]{2,35}\s+(?:obligatoire|exig[eé]e?|requise?|indispensable)/i.test(certText)
  ) {
    certKeys.push("other");
  }
  const offerFlags = parseOfferFlags(o);
  if (Array.isArray(offerFlags.cert)) {
    for (const fc of offerFlags.cert) {
      if (typeof fc === "string" && !certKeys.includes(fc)) {
        certKeys.push(fc);
      }
    }
  }
  const langText = `${text} . ${snippetLow}`.replace(
    /\b(?:restaurant|cuisine|gastronomie|sp[eé]cialit[eé]s?|plats?|menus?|recettes?|buffets?|soins?|massages?|savoir[- ]faire|m[eé]thodes?|style|origine|enseigne|groupe|marque)\s+(?:d['’]inspiration\s+)?(?:japonais|italien|espagnol|chinois|vietnamien|cor[eé]en|russe|turc|portugais|arabe|allemand|polonais|n[eé]erlandais|anglais)(?:e|es|s)?\b/gi,
    " "
  );
  const langKeys: string[] = [];
  const requiredLangKeys: string[] = [];
  const optionalLangKeys: string[] = [];
  const langRules: [RegExp, string, string][] = [
    [/\b(?:anglais|english|fluent|toeic|toefl)\b/i, "en", "Anglais requis"],
    [/\b(?:espagnol|spanish|castillan)\b/i, "es", "Espagnol requis"],
    [/\b(?:italien|italian)\b/i, "it", "Italien requis"],
    [/\b(?:allemand|german)\b/i, "de", "Allemand requis"],
    [/\b(?:neerlandais|dutch|flamand)\b/i, "nl", "Néerlandais requis"],
    [/\b(?:portugais|portuguese)\b/i, "pt", "Portugais requis"],
    [/\b(?:arabe|arabic)\b/i, "ar", "Arabe requis"],
    [/\b(?:russe|russian)\b/i, "ru", "Russe requis"],
    [/\b(?:chinois|mandarin|chinese)\b/i, "zh", "Chinois / Mandarin requis"],
    [/\b(?:japonais|japanese)\b/i, "ja", "Japonais requis"],
    [/\b(?:vietnamien(?:ne)?|viet|vietnamese)\b/i, "vi", "Vietnamien requis"],
    [/\b(?:coreen(?:ne)?|korean)\b/i, "ko", "Coréen requis"],
    [/\b(?:polonais|polish)\b/i, "pl", "Polonais requis"],
    [/\b(?:turc|turkish)\b/i, "tr", "Turc requis"],
  ];
  const OPTIONAL_LANG_RE = /\b(?:un\s+plus|serait\s+un\s+plus|atout|appreci[eé]|souhait[eé]|souhaitable|optionnel|bonus|idealement|notions?)\b/i;
  const STRONG_MANDATORY_LANG_RE = /\b(?:obligatoire|exig[eé]e?|indispensable|imperatif|requis)\b/i;
  for (const [reLang, lKey, lLabel] of langRules) {
    const m = langText.match(reLang);
    if (m) {
      langKeys.push(lKey);
      const idx = m.index ?? 0;
      const winStart = Math.max(0, idx - 50);
      const winEnd = Math.min(langText.length, idx + m[0].length + 60);
      const sepBefore = langText.slice(winStart, idx).search(/[.;\n•][^.;\n•]*$/);
      const clauseStart = sepBefore >= 0 ? winStart + sepBefore + 1 : winStart;
      const sepAfterRel = langText.slice(idx + m[0].length, winEnd).search(/[.;\n•]/);
      const clauseEnd = sepAfterRel >= 0 ? idx + m[0].length + sepAfterRel : winEnd;
      const ctx = langText
        .slice(clauseStart, clauseEnd)
        .replace(/\b(?:permis(?:\s+de\s+conduire)?(?:\s+[a-z0-9]{1,3})?|v[eé]hicul[eé](?:\(e\)|e)?s?)\s+[^.;\n•]{0,40}/gi, " ");
      const beforeCtx = langText.slice(Math.max(clauseStart, idx - 35), idx);
      const afterCtx = langText.slice(idx + m[0].length, Math.min(clauseEnd, idx + m[0].length + 55));
      const lvlMatch =
        afterCtx.match(/^\s*[:\-–(]?\s*(notions?|scolaire|interm[eé]diaire|courant|bilingue|tr[eè]s\s+bon|bon\s+niveau|ma[iî]tris[eé]|lu\s+et\s+[eé]crit|[abc][12])\b/i) ||
        beforeCtx.match(/\b(notions?|scolaire|interm[eé]diaire|courant|bilingue|tr[eè]s\s+bon|bon\s+niveau|ma[iî]trise)\s+(?:de\s+l['’]?|d['’]?|en\s+)?$/i);
      const lvlStr = lvlMatch ? ` (${lvlMatch[1].replace(/\b\w/g, (ch) => ch.toUpperCase())})` : "";
      const isOptional = OPTIONAL_LANG_RE.test(ctx) && !STRONG_MANDATORY_LANG_RE.test(ctx);
      if (isOptional) {
        optionalLangKeys.push(lKey);
        reqTags.push({ key: `lang_${lKey}`, label: `${lLabel.replace(" requis", "")}${lvlStr} apprécié` });
      } else {
        requiredLangKeys.push(lKey);
        reqTags.push({ key: `lang_${lKey}`, label: `${lLabel.replace(" requis", "")}${lvlStr} requis` });
      }
    }
  }
  if (Array.isArray(offerFlags.lang)) {
    for (const fl of offerFlags.lang) {
      if (typeof fl === "string" && !langKeys.includes(fl)) {
        langKeys.push(fl);
        requiredLangKeys.push(fl);
      }
    }
  }
  const optFlags = (offerFlags as { lang_opt?: string[] }).lang_opt;
  if (Array.isArray(optFlags)) {
    for (const fl of optFlags) {
      if (typeof fl === "string" && !langKeys.includes(fl)) {
        langKeys.push(fl);
        optionalLangKeys.push(fl);
      }
    }
  }
  const langKey = langKeys.includes("en") ? "en" : (langKeys[0] || "fr");

  let licenseKey = "no";
  const licenseKeys: string[] = [];
  const rawLicenseBody = `${text} ${snippetLow}`;
  const optionalQualRe = "(?:tr[eè]s\\s+|vivement\\s+|fortement\\s+)?(?:appr[eé]ci[eé]e?s?|souhait[eé]e?s?|souhaitable|recommand[eé]e?s?|facultatife?s?|facultative?s?|optionnel(?:le)?s?|pr[eé]f[eé]rables?|bienvenue?s?|un\\s+(?:\\+|plus|atout|avantage))";
  const negLicenseRe = /\b(?:sans|pas\s+de|aucun)\s+(?:permis|caces)\b|\b(?:permis(?:\s+de\s+conduire)?(?:\s+(?:am|a[12]?|be?|eb|c1?|ce|ec|d1?|de|pl|spl|moto))?|caces(?:\s+[a-z0-9,+/ -]{1,12})?)(?:\s*[:\-–]\s*|\s+(?:est|serait|sont|seraient)\s+|\s*\(\s*|\s+)non\s+(?:exig[eé]e?|requis(?:e)?|obligatoire)(?:\s*\))?/gi;
  const optLicensePhraseRe = new RegExp(
    `\\b(?:titulaire\\s+du\\s+)?permis(?:\\s+de\\s+conduire)?(?:\\s+(?:am|a[12]?|be?|eb|c1?|ce|ec|d1?|de|pl|spl|moto))?(?:\\s*[:\\-–]\\s*|\\s+(?:est|serait|sont|seraient)\\s+|\\s*\\(\\s*|\\s+)${optionalQualRe}(?:\\s*\\))?|\\bcaces(?:\\s+(?:r\\s*\\d{1,4}|\\d{1,2})(?:\\s*[,/&+\\-]\\s*(?:r\\s*\\d{1,4}|\\d{1,2}))*)?(?:\\s*[:\\-–]\\s*|\\s+(?:est|serait|sont|seraient)\\s+|\\s*\\(\\s*|\\s+)${optionalQualRe}(?:\\s*\\))?|\\b(?:[eê]tre\\s+)?v[eé]hicul[eé](?:\\(e\\)|e)?s?(?:\\s*[:\\-–]\\s*|\\s+(?:est|serait)\\s+|\\s*\\(\\s*|\\s+)${optionalQualRe}(?:\\s*\\))?`,
    "gi"
  );
  const optLicenseText = (rawLicenseBody.match(optLicensePhraseRe) || []).join(" ");
  const cleanedLicenseBody = rawLicenseBody
    .replace(/\bpermis\s+de\s+(?:construire|d[eé]molir|am[eé]nager|lotir|s[eé]jour|travail|chasse|p[eê]che)\b/gi, " ")
    .replace(negLicenseRe, " ")
    .replace(optLicensePhraseRe, " ");
  let certLicenseStr = String(o.certifications || "");
  if (optLicenseText && !/\bpermis\s*b\b|permis\s*(?:de\s+conduire\s*)?(?:obligatoire|exig[eé]|requis)/i.test(cleanedLicenseBody)) {
    certLicenseStr = certLicenseStr.replace(/\bpermis\s*b\b/gi, " ");
  }
  if (optLicenseText && /\bcaces\b/i.test(optLicenseText) && !/\bcaces\b/i.test(cleanedLicenseBody)) {
    certLicenseStr = certLicenseStr.replace(/\bcaces\b(?:\s*[a-z0-9,+/\- ]{1,12})?/gi, " ");
  }
  const licenseText = `${certLicenseStr} ${cleanedLicenseBody}`;
  const licenseMatches: { key: string; shortKey: string; label: string }[] = [];
  for (const [reRule, key, shortKey, label] of LICENSE_RULES) {
    if (reRule.test(licenseText)) {
      licenseMatches.push({ key, shortKey, label });
      licenseKeys.push(shortKey);
    }
  }
  if (licenseMatches.length > 0) {
    licenseKey = "required";
    for (const m of licenseMatches.slice(0, 3)) {
      reqTags.push({ key: m.key, label: m.label });
    }
  } else if (/permis\s*(?:de\s+conduire\s*)?(?:obligatoire|exig[eé]|requis)|v[eé]hicul[eé]|v[eé]hicule\s+(?:de\s+(?:fonction|service|soci[eé]t[eé])|fourni)|\bitin[eé]rant(?:e|s)?\b|d[eé]placements?\s+(?:fr[eé]quents?|r[eé]guliers?|quotidiens?)/i.test(licenseText)) {
    licenseKey = "required";
    licenseKeys.push("other");
    reqTags.push({ key: "license_req", label: "Permis requis" });
  }
  if (optLicenseText) {
    for (const [reRule, , shortKey] of LICENSE_RULES) {
      if (reRule.test(optLicenseText) && !licenseKeys.includes(shortKey)) {
        licenseKeys.push(shortKey);
      }
    }
  }
  if (Array.isArray(offerFlags.lic)) {
    for (const fl of offerFlags.lic) {
      if (typeof fl === "string" && !licenseKeys.includes(fl)) {
        licenseKeys.push(fl);
        licenseKey = "required";
      }
    }
  }
  const sched = getOfferScheduleInfo(o);
  if (sched.summaryLabel) {
    reqTags.push({ key: "schedule", label: sched.summaryLabel });
  }
  const isNight = isNightOrShiftWork(o);
  if (sched.shift && SHIFT_LABELS[sched.shift]) {
    reqTags.push({ key: `shift_${sched.shift}`, label: SHIFT_LABELS[sched.shift] });
  } else if (isNight) {
    reqTags.push({ key: "night", label: "Nuit / Décalé" });
  }
  const isWeekendOrHoliday = isWeekendOrHolidayWork(o);
  if (isWeekendOrHoliday) reqTags.push({ key: "weekend", label: "Week-end / Fériés" });

  const fullTagText = `${text} ${snippetLow}`;
  const isReplacement =
    Boolean((offerFlags as { repl?: number }).repl) ||
    /\b(?:dans\s+le\s+cadre\s+d['’]un\s+remplacement|remplacement\s+(?:de\s+(?:cong[eé]|maternit[eé]|parental|maladie|arr[eê]t|absence|salari[eé]|collaborateur|coll[eè]gue|poste)|temporaire|d['’]un\s+cong[eé]|d['’]une\s+personne)|pour\s+pallier\s+une\s+absence)\b/i.test(fullTagText);
  if (isReplacement) reqTags.push({ key: "replacement", label: "Remplacement temporaire" });

  let multiHireCount = Number((offerFlags as { multi?: number }).multi || 0);
  if (!multiHireCount) {
    const mm = fullTagText.match(
      /\b([2-9]|[1-9]\d)\s+postes?\s*(?:[àa]\s+pourvoir|disponibles?|ouverts?|recherch[eé]s?)\b|\bnombre\s+de\s+postes?\s*[:\-]?\s*([2-9]|[1-9]\d)\b|\brecrut(?:e|ons)\s+([2-9]|[1-9]\d)\s+(?:personnes?|candidats?|vendeurs?|employ[eé]s?|collaborateurs?|conseillers?)\b/i
    );
    if (mm) {
      multiHireCount = parseInt(mm[1] || mm[2] || mm[3] || "2", 10);
    } else if (
      /\b(?:recherch(?:e|ons)|recrut(?:e|ons)|embauch(?:e|ons))\s+plusieurs\b|\bplusieurs\s+(?:postes?\s*(?:[àa]\s+pourvoir)?|candidats?|personnes?|recrutements?|profils?|employ[eé](?:\(?e\)?s?)?|vendeur(?:\(?se\)?s?)?|conseill(?:er|ère)(?:\(?s\)?)?|serveu(?:r|se)s?|cuisinier(?:\(?e\)?s?)?|[eé]quipi(?:er|ère)(?:\(?s\)?)?|collaborat(?:eur|rice)(?:\(?s\)?)?|h[oô]te(?:sse)?s?|agents?|op[eé]rateurs?)\b|\bmultiple\s+(?:positions?|openings?)\b/i.test(
        fullTagText
      )
    ) {
      multiHireCount = 2;
    }
  }
  if (multiHireCount >= 2) {
    reqTags.push({
      key: "multi_hire",
      label: multiHireCount > 2 ? `${multiHireCount} postes` : "Plusieurs postes",
    });
  }

  const result = {
    metierTags: matchedSubs,
    primaryMetierTag: matchedSubs[0] || null,
    screenKey,
    reqTags,
    diplomaKey,
    educationLevel,
    requiredDiplomas,
    certKeys,
    langKey,
    langKeys,
    requiredLangKeys,
    optionalLangKeys,
    licenseKey,
    licenseKeys,
    isNight,
    isWeekendOrHoliday,
    isReplacement,
    multiHireCount,
  };
  _offerTagsCache.set(o, result);
  return result;
}

export function getOfferExperience(o: Offer): "senior" | "junior" | "mid" | "all" {
  const text = `${o.experience_req || ""} ${o.title || ""} ${o.summary || ""}`
    .toLowerCase()
    .replace(/(?:depuis(?:\s+plus\s+de)?|fond[eé]e?\s+(?:il\s+y\s+a|depuis)|il\s+y\s+a)\s+\d{1,3}\s*ans?\b|\b\d{1,3}\s*ans?\s+d['’](?:existence|histoire|savoir[- ]faire)\b/gi, " ");
  if (/\b(?:senior|s[eé]nior|lead|head of|directeur|directrice|expert|principal)\b|5\s*ans?\s*(?:d'exp|minimum)|\b5\+?\s*ans\b|\b[6-9]\s*ans\b|\b10\s*ans\b/i.test(text)) return "senior";
  if (/\b(?:junior|d[eé]butant|apprentissage|sortie\s+d'[eé]cole)\b|premi[eè]re\s+exp[eé]rience|0[\s–\-]+2\s*ans|1\+?\s*an\s*d'exp|sans\s+exp[eé]rience/i.test(text)) return "junior";
  if (/\b(?:confirm[eé]e?|interm[eé]diaire|exp[eé]riment[eé]e?)\b|2[\s–\-]+5\s*ans|[234]\+?\s*ans\s*d'exp/i.test(text)) return "mid";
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
  const wordNums: Record<string, string> = {
    un: "1", une: "1", deux: "2", trois: "3", quatre: "4",
    cinq: "5", six: "6", sept: "7", huit: "8", neuf: "9", dix: "10",
  };
  const normExpText = (raw: string) =>
    raw
      .toLowerCase()
      .replace(/(?:depuis(?:\s+plus\s+de)?|fond[eé]e?\s+(?:il\s+y\s+a|depuis)|il\s+y\s+a)\s+\d{1,3}\s*ans?\b|\b\d{1,3}\s*ans?\s+d['’](?:existence|histoire|savoir[- ]faire|anciennet[eé])\b|\b(?:avoir(?:\s+au\s+moins)?|[aâ]g[eé](?:e)?\s+de|minimum)\s*(?:1[6-9]|2[01])\s*ans\b/gi, " ")
      .replace(/\b(?:d['’]\s*)?(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+(?=ans?\b|ann[eé]es?\b)/gi, (_, w: string) => `${wordNums[w.toLowerCase()] || w} `);

  const bodyText = normExpText(`${o.title || ""} ${o.summary || ""} ${o.details_snippet || ""}`);
  const text = `${req} ${bodyText}`;

  let reqVal: number | null = null;
  const reqDirectM = req.match(
    /(?:^|\b)(>|plus\s+de|sup[eé]rieur(?:e)?\s+[àa]|>=|≥|au\s+moins|minimum|exp[eé]rience\s+(?:exig[eé]e|demand[eé]e|requise)\s+de)?\s*(\d{1,2})\s*\+?\s*an(?:\(s\)|s)?(?=\s|$|[.,;:/-])/i
  );
  if (reqDirectM) {
    const val = parseInt(reqDirectM[2], 10);
    reqVal = reqDirectM[1] && /^(?:>|plus\s+de|sup[eé]rieur)/i.test(reqDirectM[1]) ? val + 1 : val;
  }

  let bodyVal: number | null = null;
  const rangeM = bodyText.match(/(\d{1,2})\s*(?:à|a|–|-|\/)\s*(\d{1,2})\s*an(?:\(s\)|s)?(?=\s|$|[.,;:/-])/i);
  if (rangeM) {
    bodyVal = parseInt(rangeM[1], 10);
  }
  const gtM = bodyText.match(/(?:>|plus\s+de|sup[eé]rieur(?:e)?\s+[àa])\s*(\d{1,2})\s*an(?:\(s\)|s)?\s*(?:d['’]exp)?/i);
  if (gtM) {
    const v = parseInt(gtM[1], 10) + 1;
    bodyVal = bodyVal === null ? v : Math.max(bodyVal, v);
  }
  const singleM = bodyText.match(/(?:exp[eé]rience[^.\n]{0,30}?|minimum\s+|au\s+moins\s+|>=|≥\s*)(\d{1,2})\s*\+?\s*an(?:\(s\)|s)?|\b(\d{1,2})\s*\+?\s*an(?:\(s\)|s)?\s*(?:et\s+plus|minimum|mini|d['’]exp|\(?\s*(?:requis[e]?|exig[eé]e?|souhait[eé]e?|obligatoire|indispensable|appr[eé]ci[eé]e?)\s*\)?)/i);
  if (singleM) {
    const v = parseInt(singleM[1] || singleM[2], 10);
    bodyVal = bodyVal === null ? v : Math.max(bodyVal, v);
  }
  if (reqVal !== null || bodyVal !== null) {
    return reqVal !== null && bodyVal !== null ? Math.max(reqVal, bodyVal) : (reqVal ?? bodyVal);
  }
  const reqMonthM = req.match(/\b(\d{1,2})\s*mois\b/i);
  if (reqMonthM) {
    const mos = parseInt(reqMonthM[1], 10);
    if (mos >= 1) return mos < 12 ? Math.round((mos / 12) * 10) / 10 : Math.round(mos / 12);
  }
  const expMonthsText = text.replace(
    /\b(?:cdd|contrat|mission|stage|alternance|int[eé]rim|dur[eé]e|pendant|renouvelable|sur)\s*(?:de\s+|d['’]|:\s*)?\d{1,2}\s*mois\b/gi,
    " "
  );
  const monthM = expMonthsText.match(
    /(?:exp[eé]rience[^.\n]{0,30}?|minimum\s+|au\s+moins\s+|>=|≥\s*)(\d{1,2})\s*mois\b|\b(\d{1,2})\s*mois\s*(?:d['’]exp[eé]rience|minimum|mini|d['’]exp|\(?\s*(?:requis[e]?|exig[eé]e?|souhait[eé]e?|obligatoire|indispensable|appr[eé]ci[eé]e?)\s*\)?)/i
  );
  if (monthM) {
    const mos = parseInt(monthM[1] || monthM[2], 10);
    if (mos >= 1 && mos <= 36) return mos < 12 ? Math.round((mos / 12) * 10) / 10 : Math.round(mos / 12);
  }
  if (/(?:d[eé]butant\s+accept[eé]|ouvert\s+aux\s+d[eé]butants|sans\s+exp[eé]rience|aucune\s+exp[eé]rience|\b(?:stage|alternance)\b)(?!\s+non\s+accept[eé])/i.test(text)) {
    return 0;
  }
  if (/(?:\bjunior\b|premi[eè]re\s+exp[eé]rience|1[eè]re\s+exp[eé]rience|0\s*[àa–\-]\s*2\s*ans?)(?!\s+non\s+accept[eé])/i.test(text)) {
    return 1;
  }
  if (/\b(?:senior|s[eé]nior|lead|expert|principal)\b/i.test(text)) return 5;
  if (/\bexp[eé]riment[eé](?:e|s)?\b/i.test(text)) return 3;
  if (/\b(?:confirm[eé]e?|interm[eé]diaire)\b/i.test(text)) return 2;
  if (/justifiez\s+d['’]une\s+exp[eé]rience|exp[eé]rience\s+(?:r[eé]ussie|significative|solide|confirm[eé]e|exig[eé]e|demand[eé]e|requise|similaire)/i.test(text)) return 1;
  const flagExp = parseOfferFlags(o).exp;
  return typeof flagExp === "number" ? flagExp : null;
}

export function formatOfferExperience(o: Offer): string {
  const raw = typeof o.experience_req === "string" ? o.experience_req.trim() : "";
  if (raw && raw !== "[object Object]") return raw;
  const exp = getOfferMinExperienceYears(o);
  if (exp === null) return "";
  if (exp === 0) return "Débutant accepté";
  return exp === 1 ? "1 an ou +" : `${exp} ans ou +`;
}

export function getOfferWorkTime(o: Offer): "parttime" | "fulltime" {
  const titleLow = (o.title || "").toLowerCase();
  const partTimeRe = /temps partiel|mi-temps|mi temps|part-?time|\b(?:[1-9]|[12]\d|3[0-2])\s*h(?:eures?)?(?:\s*(?:\/|\s*par\s*)?sem(?:aine)?|\s*hebdo)\b|\b(?:1[5-9]|2\d|3[0-2])\s*h(?:eures?)?(?:\s*[-–|,]|\s*$)/i;
  if (partTimeRe.test(titleLow)) return "parttime";
  if (/\b(?:temps plein|full-?time|35\s*h|37\s*h|38\s*h|39\s*h)\b/i.test(titleLow)) return "fulltime";
  const text = `${titleLow} ${o.summary || ""} ${(o.details_snippet || "").slice(0, 3000)}`.toLowerCase();
  if (partTimeRe.test(text)) return "parttime";
  if (!o.details_snippet) {
    const flagWt = parseOfferFlags(o).wt;
    if (flagWt === "parttime" || flagWt === "fulltime") return flagWt;
  }
  return "fulltime";
}

export function isRqthReserved(o: Offer): boolean {
  if (parseOfferFlags(o).rqth) return true;
  const text = `${o.title || ""} ${o.company || ""} ${o.summary || ""} ${(o.details_snippet || "").slice(0, 3500)}`
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return (
    /\bentreprises?\s+adaptees?\b|\besat\b|\bafpjr\b/.test(text) ||
    /reconnues?\s+travailleurs?\s+handicapes?/.test(text) ||
    /(?:poste|offre|emploi)\s+(?:reserve|dedie)[e]?\s+[^.\n]{0,40}(?:rqth|handicap)/.test(text) ||
    /\b(?:rqth|boeth)\s*(?:obligatoire|exigee?|requise?|indispensable)\b/.test(text)
  );
}

export function getOfferStartDate(o: Offer): string | null {
  const raw = decodeAndStripHtml(`${o.summary || ""}\n${(o.details_snippet || "").slice(0, 5000)}`);
  const rx =
    /(?:prise\s+de\s+poste(?:\s+pr[eé]vue)?|date\s+de\s+d[eé]but(?:\s+pr[eé]vue)?|d[eé]but\s+du\s+contrat|[àa]\s+pourvoir|[àa]\s+compter\s+du)\s*:?\s*([^\n.;|]{3,42})/i;
  const m = raw.match(rx);
  if (!m) return null;
  let val = m[1].trim().replace(/\s+/g, " ");
  // Éviter les heures de prise de poste (ex: "au plus tôt à 3H45") ou phrases trop vagues
  if (/\b\d{1,2}\s*h\s*\d{0,2}\b/i.test(val)) return null;
  if (/^(?:pour\s+le|d[eè]s\s+que\s+possible|imm[eé]diat(?:e|ement)?|rapide|rapidement|d[eè]s\s+[àa]\s+pr[eé]sent|au\s+plus\s+t[oô]t|le\s+\d|d[eè]s\s+|en\s+|fin\s+|d[eé]but\s+|\d|1er|janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre|[àa]\s+partir)/i.test(val)) {
    val = val.replace(/^pour\s+le\s+/i, "").replace(/^le\s+(?=\d|1er)/i, "").trim();
    if (!val) return null;
    return val.charAt(0).toUpperCase() + val.slice(1);
  }
  return null;
}

const FR_MONTHS: Record<string, string> = {
  janvier: "01", janv: "01",
  fevrier: "02", "février": "02", fevr: "02", "févr": "02",
  mars: "03",
  avril: "04", avr: "04",
  mai: "05",
  juin: "06",
  juillet: "07", juil: "07",
  aout: "08", "août": "08",
  septembre: "09", sept: "09",
  octobre: "10", oct: "10",
  novembre: "11", nov: "11",
  decembre: "12", "décembre": "12", dec: "12", "déc": "12",
};

export function parseStartDateIso(o: Offer): string | null {
  const s = getOfferStartDate(o);
  if (!s) {
    return !o.details_snippet ? (parseOfferFlags(o).start || null) : null;
  }
  const low = s.toLowerCase();
  if (/d[eè]s\s+que\s+possible|imm[eé]diat|rapide|d[eè]s\s+[àa]\s+pr[eé]sent|au\s+plus\s+t[oô]t/i.test(low)) {
    return new Date().toISOString().slice(0, 10);
  }
  const isoM = low.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (isoM) return `${isoM[1]}-${isoM[2]}-${isoM[3]}`;
  const dmyM = low.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  if (dmyM) {
    return `${dmyM[3]}-${dmyM[2].padStart(2, "0")}-${dmyM[1].padStart(2, "0")}`;
  }
  const frM = low.match(/\b(?:(\d{1,2})(?:er)?\s+)?([a-zéûîôà]+)\.?\s+(20\d{2})\b/i);
  if (frM) {
    const m = FR_MONTHS[frM[2].toLowerCase()];
    if (m) {
      const d = (frM[1] || "01").padStart(2, "0");
      return `${frM[3]}-${m}-${d}`;
    }
  }
  return null;
}

export function offerMatchesStartDate(o: Offer, minDateIso: string): boolean {
  if (!minDateIso) return true;
  const iso = parseStartDateIso(o);
  if (!iso) return true;
  return iso >= minDateIso;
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
  const raw = `${o.title || ""} ${o.summary || ""} ${(o.details_snippet || "").slice(0, 6000)}`.toLowerCase();
  const text = raw
    .replace(/\d+(?:[.,]\d+)?\s*(?:€|euros?|eur)\s*(?:\/\s*|par\s+|de\s+l['’]?)\s*h(?:eures?)?\b/gi, " ")
    .replace(/(?:^|\s)(?:[àa]|de|entre|jusqu['’]?[àa]|d[eè]s)\s+\d{1,2}\s*h(?:\s*\d{2})?\b/gi, " ")
    .replace(/\b\d{1,2}\s*h(?:\s*\d{2})?\s*(?:[-–àa]|au)\s*\d{1,2}\s*h(?:\s*\d{2})?\b/gi, " ");
  const explicitMatch =
    text.match(/\b(\d{1,2})(?:[.,]\d{1,2}|h\d{2})?\s*(?:h|heures?)\s*(?:hebdo(?:madaires?)?|(?:\/|\s*par\s*)?sem(?:aine)?)\b/i) ||
    text.match(/(?:dur[eé]e\s+hebdomadaire|temps\s+de\s+travail|horaires?)\s*:?\s*(\d{1,2})(?:[.,]\d{1,2}|h\d{2})?\s*h(?:eures?)?\b/i) ||
    text.match(/\bbase\s*(\d{1,2})\s*(?:h|heures?)\b/i) ||
    text.match(/\b(\d{1,2})(?:h\d{2}|\s*h(?:eures?)?)\b/i);
  if (explicitMatch) {
    const h = parseInt(explicitMatch[1], 10);
    if (h >= 5 && h <= 60) return h;
  }
  const monthlyM = text.match(/\b(1[0-9]{2}(?:[.,]\d{1,2})?)\s*h(?:eures?)?\s*(?:\/|\s*par\s*)?mois\b|\b151[.,]67\s*h\b/i);
  if (monthlyM) {
    if (!monthlyM[1]) return 35;
    const mh = parseFloat(monthlyM[1].replace(",", "."));
    if (mh >= 60 && mh <= 200) return Math.round((mh * 12) / 52);
  }
  if (/temps plein|full[- ]?time/i.test(text)) return 35;
  if (/mi-temps|mi temps/i.test(text)) return 18;
  const flagHrs = !o.details_snippet ? parseOfferFlags(o).hrs : undefined;
  return typeof flagHrs === "number" ? flagHrs : null;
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

export const SEARCH_SYNONYMS: Record<string, string[]> = {
  rh: ["ressources humaines"],
  compta: ["comptable", "comptabilite"],
  dev: ["developpeur", "developpeuse", "developpement"],
  b2b: ["btob"],
  btob: ["b2b"],
  b2c: ["btoc"],
  btoc: ["b2c"],
  uiux: ["ui ux", "ux ui"],
  btp: ["batiment"],
};

function normalizeSearchStr(s: string): string {
  return (s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function compactSearchStr(s: string): string {
  return normalizeSearchStr(s).replace(/[^a-z0-9]+/g, "");
}

function tokenMatchesHay(hayNorm: string, hayCompact: string, token: string): boolean {
  const tNorm = normalizeSearchStr(token).replace(/[^a-z0-9]+/g, " ").trim();
  const tCompact = tNorm.replace(/\s+/g, "");
  if (!tCompact) return true;
  if (tCompact.length <= 3) {
    const wordRe = new RegExp(`(?:^|[^a-z0-9])${tNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z0-9])`);
    if (wordRe.test(hayNorm)) return true;
  } else {
    if (hayCompact.includes(tCompact) || hayNorm.includes(tNorm)) return true;
  }
  if (tCompact.length >= 4 && tCompact.endsWith("s")) {
    const singular = tCompact.slice(0, -1);
    if (hayCompact.includes(singular)) return true;
  }
  const syns = SEARCH_SYNONYMS[tCompact];
  if (syns) {
    return syns.some((syn) => {
      const synCompact = syn.replace(/[^a-z0-9]+/g, "");
      return hayNorm.includes(syn) || (synCompact ? hayCompact.includes(synCompact) : false);
    });
  }
  return false;
}

export function matchesSmartSearch(haystack: string, query: string): boolean {
  const raw = (query || "").trim();
  if (!raw) return true;
  const hayNorm = normalizeSearchStr(haystack);
  const hayCompact = compactSearchStr(haystack);

  const orBranches = raw
    .split(/[,;\n]+|\s+\bOU\b\s+/i)
    .map((b) => b.trim())
    .filter(Boolean);
  if (!orBranches.length) return true;

  return orBranches.some((branch) => {
    const normBranch = normalizeSearchStr(branch);
    if (normBranch) {
      if (normBranch.length <= 4 && !normBranch.includes(" ")) {
        if (new RegExp(`\\b${normBranch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(hayNorm)) return true;
      } else if (hayNorm.includes(normBranch)) {
        return true;
      }
    }

    const romeMatch = branch.match(/^(.*?)\s*\(([A-Z]\d{4})\)\s*$/);
    if (romeMatch) {
      const romeCode = normalizeSearchStr(romeMatch[2]);
      if (romeCode && hayNorm.includes(romeCode)) return true;
    }
    const cleanedBranch = (romeMatch ? romeMatch[1] : branch)
      .replace(/\b([A-Za-zÀ-ÿ]{4,})\s+\/\s+([A-Za-zÀ-ÿ]{4,})\b/g, (_, a: string, b: string) =>
        normalizeSearchStr(b).startsWith(normalizeSearchStr(a).slice(0, 3)) ? a : `${a} ${b}`
      )
      .trim();

    const tokens = cleanedBranch.split(/\s+/).filter(Boolean);
    const positives: string[] = [];
    const negatives: string[] = [];
    for (const tok of tokens) {
      if (tok.startsWith("-") && tok.length >= 2) {
        negatives.push(tok.slice(1));
      } else {
        positives.push(tok);
      }
    }
    if (negatives.some((neg) => tokenMatchesHay(hayNorm, hayCompact, neg))) {
      return false;
    }
    const meaningfulPositives =
      positives.length > 2
        ? positives.filter((p) => !/^(?:en|de|du|des|la|le|les|d|l|au|aux|a)$/i.test(p))
        : positives;
    const checkPositives = meaningfulPositives.length ? meaningfulPositives : positives;
    if (!checkPositives.length) return true;
    if (checkPositives.every((pos) => tokenMatchesHay(hayNorm, hayCompact, pos))) {
      return true;
    }
    if (checkPositives.length > 1) {
      const joinedCompact = compactSearchStr(checkPositives.join(""));
      if (joinedCompact && hayCompact.includes(joinedCompact)) return true;
    }
    return false;
  });
}

export const BENEFIT_LABELS: Set<string> = new Set(
  ((reqRules as { benefits?: { label: string; pattern: string }[] }).benefits || []).map((b) => b.label.toLowerCase())
);

export function extractOfferBenefits(o: Offer): string[] {
  const text = `${o.title || ""} ${o.summary || ""} ${o.details_snippet || ""} ${o.skills_req || ""}`;
  const out: string[] = [];
  for (const b of (reqRules as { benefits?: { label: string; pattern: string }[] }).benefits || []) {
    if (new RegExp(b.pattern, "i").test(text) && !out.includes(b.label)) {
      out.push(b.label);
    }
  }
  return out;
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

export const MAX_OFFER_AGE_DAYS = 45;

export function isOfferDeadlinePassed(o: Offer): boolean {
  const txt = `${o.summary || ""} ${(o.details_snippet || "").slice(0, 2500)}`.toLowerCase().replace(/\s+/g, " ");
  if (!txt.trim()) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const parseFrDate = (raw: string): Date | null => {
    const s = raw.trim().replace(/[.,;)]+$/, "");
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) {
      const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
      return isNaN(d.getTime()) ? null : d;
    }
    const num = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/);
    if (num) {
      let y = Number(num[3]);
      if (y < 100) y += 2000;
      const d = new Date(y, Number(num[2]) - 1, Number(num[1]));
      return isNaN(d.getTime()) ? null : d;
    }
    const word = s.match(/^(\d{1,2})(?:er)?\s+([a-zàâäéèêëïîôöùûüç]+)\.?\s+(\d{4})$/);
    if (word && FR_MONTHS[word[2]]) {
      const d = new Date(Number(word[3]), Number(FR_MONTHS[word[2]]) - 1, Number(word[1]));
      return isNaN(d.getTime()) ? null : d;
    }
    return null;
  };
  const dTok = "(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.\\-]\\d{1,2}[/.\\-]\\d{2,4}|\\d{1,2}(?:er)?\\s+[a-zàâäéèêëïîôöùûüç]+\\.?\\s+\\d{4})";
  const pats = [
    new RegExp(`(?:date\\s+limite(?:\\s+de\\s+candidature)?|offre\\s+valable\\s+jusqu['’]au|valable\\s+jusqu['’]au|cl[oô]ture(?:\\s+des\\s+candidatures)?\\s*:?\\s*(?:le\\s+)?|postuler\\s+avant\\s+le|candidatures?\\s+(?:jusqu['’]au|avant\\s+le)|fin\\s+de\\s+(?:mission|contrat|validit[eé]|publication)\\s*:?\\s*(?:le\\s+)?)\\s*:?\\s*${dTok}`, "gi"),
    new RegExp(`\\bdu\\s+${dTok}\\s+au\\s+${dTok}\\b`, "gi"),
  ];
  for (const re of pats) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(txt)) !== null) {
      const dt = parseFrDate(m[m.length - 1] || "");
      if (dt && dt < today) return true;
    }
  }
  return false;
}

export function isOfferExpired(o: Offer): boolean {
  const status = (o.status || "nouveau").toLowerCase();
  if (status === "expiré") return true;
  if (isOfferDeadlinePassed(o)) return true;
  const ageDays = getOfferAgeDays(o);
  return ageDays !== null && ageDays > MAX_OFFER_AGE_DAYS;
}

export function isOfferHiddenFromActive(o: Offer): boolean {
  const status = (o.status || "nouveau").toLowerCase();
  if (status === "rejeté" || status === "refusé" || status === "archivé" || isOfferExpired(o)) return true;
  return /\b(?:example\s+(?:ag|gmbh|inc|corp|ltd|sas)|initiativbewerbung|lorem\s+ipsum|acme\s+(?:corp|inc)|test\s+company|demo\s+company)\b/i.test(
    `${o.title || ""} ${o.company || ""}`
  );
}

const URL_SOURCE_MAP: readonly [RegExp, string][] = [
  [/francetravail\.fr|pole-emploi\.fr/i, "France Travail"],
  [/hellowork\.com/i, "HelloWork"],
  [/meteojob\.com/i, "Meteojob"],
  [/indeed\./i, "Indeed"],
  [/linkedin\.com\/posts|linkedin\.com\/feed\/update/i, "LinkedIn (Post)"],
  [/linkedin\.com/i, "LinkedIn"],
  [/welcometothejungle\.com/i, "Welcome to the Jungle"],
  [/talent\.com/i, "Talent.com"],
  [/glassdoor\./i, "Glassdoor"],
  [/instagram\.com/i, "Instagram"],
  [/tiktok\.com/i, "TikTok"],
  [/x\.com|twitter\.com/i, "X (Twitter)"],
];

export const APPLICATION_STATUS_OPTIONS: readonly {
  key: "à_postuler" | "postulé" | "relancé" | "entretien" | "offre" | "refusé";
  label: string;
  badgeClass: string;
}[] = [
  { key: "à_postuler", label: "À postuler", badgeClass: "border-sky-200 bg-sky-50 text-sky-700" },
  { key: "postulé", label: "Postulé", badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  { key: "relancé", label: "Relancé", badgeClass: "border-amber-200 bg-amber-50 text-amber-700" },
  { key: "entretien", label: "Entretien", badgeClass: "border-violet-200 bg-violet-50 text-violet-700" },
  { key: "offre", label: "Offre reçue", badgeClass: "border-teal-200 bg-teal-50 text-teal-700" },
  { key: "refusé", label: "Refusé", badgeClass: "border-rose-200 bg-rose-50 text-rose-700" },
];

export function isApplicationStatus(status?: string): boolean {
  const s = (status || "").trim().toLowerCase();
  return APPLICATION_STATUS_OPTIONS.some((opt) => opt.key === s);
}

export function getApplicationStatusInfo(status?: string) {
  const s = (status || "").trim().toLowerCase();
  return APPLICATION_STATUS_OPTIONS.find((opt) => opt.key === s) ?? null;
}

export function getOfferLogoUrl(o: Offer): string {
  if (o.logo_url && o.logo_url.startsWith("http")) return o.logo_url;
  const flags = parseOfferFlags(o) as { logo?: string };
  return typeof flags.logo === "string" && flags.logo.startsWith("http") ? flags.logo : "";
}

export function getOfferDisplaySource(o: Pick<Offer, "url" | "source">): string {
  const u = o.url || "";
  for (const [rx, label] of URL_SOURCE_MAP) {
    if (rx.test(u)) return label;
  }
  return o.source || "Annonce";
}

export function getContractBadgeInfo(o: Offer): { key: string; label: string; className: string } {
  const raw = (o.contract || o.offer_type || "").trim().toLowerCase();
  const titleLower = (o.title || "").toLowerCase();
  const full = `${titleLower} ${o.summary || ""} ${raw}`.toLowerCase();

  if (raw.includes("service_civique") || raw.includes("service civique") || /\b(?:service\s+civique|volontariat\s+(?:en\s+)?service\s+civique)\b/i.test(full)) {
    return { key: "service_civique", label: "Service civique", className: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  }
  if (raw.includes("benevolat") || raw.includes("bénévolat") || /\b(?:b[eé]n[eé]volat|b[eé]n[eé]vole|mission\s+b[eé]n[eé]vole)\b/i.test(full)) {
    return { key: "benevolat", label: "Bénévolat", className: "bg-teal-50 text-teal-700 border-teal-200" };
  }
  // 1. Respecter strictement le type de contrat s'il est déjà défini
  if (raw.includes("interim") || raw.includes("intérim")) {
    return { key: "interim", label: "Intérim", className: "bg-amber-50 text-amber-700 border-amber-200" };
  }
  if (raw.includes("franchise") || raw.includes("franchisé")) {
    return { key: "franchise", label: "Franchise", className: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200" };
  }
  if (raw.includes("associe") || raw.includes("associé")) {
    return { key: "associe", label: "Associé", className: "bg-indigo-50 text-indigo-700 border-indigo-200" };
  }
  if (raw.includes("fonctionnaire") || raw.includes("fonction publique")) {
    return { key: "fonctionnaire", label: "Fonctionnaire", className: "bg-teal-50 text-teal-700 border-teal-200" };
  }
  if (raw.includes("independant") || raw.includes("indépendant") || raw.includes("profession libérale") || raw.includes("profession liberale") || raw.includes("non salarié") || raw.includes("non salarie") || /\b(?:onestaff|brigad|staffme|badakan)\b/i.test(o.company || "") || /\b(?:auto[- ]?entrepreneur|micro[- ]?entreprise|statut\s+ind[eé]pendant)\b/i.test(full)) {
    return { key: "independant", label: "Indépendant", className: "bg-violet-50 text-violet-700 border-violet-200" };
  }
  if (raw.includes("freelance")) {
    return { key: "freelance", label: "Freelance", className: "bg-violet-50 text-violet-700 border-violet-200" };
  }
  if (raw.includes("alternan") || raw.includes("apprenti")) {
    return { key: "alternance", label: "Alternance", className: "bg-purple-50 text-purple-700 border-purple-200" };
  }
  if (raw === "stage_lycee" || raw.includes("stage de lycée") || raw.includes("stage lycee")) {
    return { key: "stage_lycee", label: "Stage de lycée", className: "bg-yellow-50 text-yellow-700 border-yellow-200" };
  }
  if (raw.includes("stage") || raw.includes("stagiaire") || raw.includes("intern")) {
    return { key: "stage", label: "Stage", className: "bg-yellow-50 text-yellow-700 border-yellow-200" };
  }
  if (raw.includes("cdd") || raw.includes("temporaire")) {
    return { key: "cdd", label: "CDD", className: "bg-sky-50 text-sky-700 border-sky-200" };
  }
  if (raw.includes("cdi") || raw.includes("permanent")) {
    const snippetStageRe = /\b(?:poste\s*[·:\-–]\s*(?:un\s+poste,\s*)?(?:id[eé]alement\s+)?en\s+stage|type\s+de\s+contrat\s*[:\-–]\s*stage|contrat\s*[:\-–]\s*stage|convention\s+de\s+stage|offre\s+de\s+stage)\b/i;
    if (!/\bcdi\b/i.test(titleLower) && snippetStageRe.test(`${o.summary || ""} ${(o.details_snippet || "").slice(0, 1500)}`)) {
      return { key: "stage", label: "Stage", className: "bg-yellow-50 text-yellow-700 border-yellow-200" };
    }
    return { key: "cdi", label: "CDI", className: "bg-blue-50 text-blue-700 border-blue-200" };
  }

  // 2. Fallback si aucun contrat connu n'est défini
  if (/\bint[ée]rim(?:aire)?\b/i.test(titleLower)) {
    return { key: "interim", label: "Intérim", className: "bg-amber-50 text-amber-700 border-amber-200" };
  }
  if (/\b(?:franchis[eé]s?|franchise|devenir\s+franchis[eé])\b/i.test(titleLower)) {
    return { key: "franchise", label: "Franchise", className: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200" };
  }
  if (/\bassoci[eé](?:e|\(e\))?\b(?!\s*(?:au|à\s+la|aux)\s+)/i.test(titleLower)) {
    return { key: "associe", label: "Associé", className: "bg-indigo-50 text-indigo-700 border-indigo-200" };
  }
  if (/\bfonctionnaire\b|(?:titulaire|agent|attach[eé])\s+(?:de\s+la\s+)?fonction\s+publique\b/i.test(titleLower)) {
    return { key: "fonctionnaire", label: "Fonctionnaire", className: "bg-teal-50 text-teal-700 border-teal-200" };
  }
  if (/\bfreelance\b/i.test(titleLower)) {
    return { key: "freelance", label: "Freelance", className: "bg-violet-50 text-violet-700 border-violet-200" };
  }
  if (
    /\b(?:ind[eé]pendante?s?|auto[- ]?entrepreneurs?|micro[- ]?entreprises?|mandataire\s+(?:immobilier|ind[eé]pendant)|agent\s*commercial(?:\s+(?:immobilier|automobile|ind[eé]pendant))?|vdi|apporteur\s*d['’]affaires|devenez\s*votre\s*propre\s*patron)\b/i.test(
      titleLower
    ) ||
    /\b(?:profession\s+lib[eé]rale|emploi\s+non\s+salari[eé]|(?:statut|collaborat(?:eur|rice)|remplacement|exercice)\s+lib[eé]ral(?:e)?)\b/i.test(
      full
    )
  ) {
    return { key: "independant", label: "Indépendant", className: "bg-violet-50 text-violet-700 border-violet-200" };
  }
  if (/\b(?:alternance|alternant|apprentissage|apprenti)\b/i.test(full)) {
    return { key: "alternance", label: "Alternance", className: "bg-purple-50 text-purple-700 border-purple-200" };
  }
  if (/\b(?:stage\s+(?:de\s+)?lyc[eé]e|stage\s+d['’]observation)\b/i.test(full)) {
    return { key: "stage_lycee", label: "Stage de lycée", className: "bg-yellow-50 text-yellow-700 border-yellow-200" };
  }
  if (/\b(?:stages?|stagiaires?|internship)\b/i.test(full)) {
    return { key: "stage", label: "Stage", className: "bg-yellow-50 text-yellow-700 border-yellow-200" };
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
  const rawAddr = (o.prospect_match?.address || "").trim();
  const isGenericLoc =
    !rawLoc ||
    /^(france|remote|t[eé]l[eé]travail|full remote|paca|provence[- ]alpes[- ]c[oô]te d'azur|alpes[- ]maritimes|c[oô]te d'azur|auvergne[- ]rh[oô]ne[- ]alpes.*)$/i.test(
      rawLoc
    );
  if (radiusSelect === "exact" && isGenericLoc && !rawAddr) {
    return false;
  }

  const primaryLoc = (isGenericLoc ? (rawAddr || o.city || rawLoc) : rawLoc).toLowerCase();
  const fullGeoText = `${primaryLoc} ${rawAddr} ${o.title || ""}`.toLowerCase();
  const geoTarget = radiusSelect === "exact" && primaryLoc ? primaryLoc : fullGeoText;

  if (cityInput === "nice" || cityInput === "06000") {
    if (radiusSelect === "exact") {
      const addrZips = rawAddr.match(/\b\d{5}\b/g);
      if (addrZips && addrZips.length > 0 && !addrZips.some((z) => /^06[0-3]00$/.test(z))) {
        return false;
      }
      const otherCitiesRe = /\b(cannes|antibes|valbonne|sophia[- ]antipolis|cagnes(?:-sur-mer)?|saint[- ]laurent(?:-du-var)?|monaco|monte[- ]carlo|menton|grasse|carros|villefranche(?:-sur-mer)?|beaulieu(?:-sur-mer)?|saint[- ]?jean[- ]?cap[- ]?ferrat|cap[- ]?ferrat|cap[- ]?d['’]ail|falicon|saint[- ]?andr[eé](?:[- ]?de[- ]?la[- ]?roche)?|contes|drap|colomars|gatti[eè]res|aspremont|castagniers|tourrette[- ]?levens|eze|la trinit[eé]|vence|vallauris|golfe[- ]juan|biot|mougins|mandelieu|villeneuve[- ]loubet|sainte[- ]maxime|fr[eé]jus|saint[- ]rapha[eë]l|hy[eè]res|draguignan|toulon|cassis|aix[- ]en[- ]provence|marseille|paris|lyon)\b/i;
      if (/\b(?:06[4-9]\d{2}|(?:0[1-57-9]|[1-9]\d)\d{3})\b/.test(rawLoc)) {
        return false;
      }
      const locDeptM = rawLoc.match(/[-–(]\s*(\d{2})\s*\)?\s*$/);
      if (locDeptM && locDeptM[1] !== "06") {
        return false;
      }
      if (rawAddr && otherCitiesRe.test(rawAddr) && !/\bnice\b|06[0-3]00/i.test(rawAddr)) {
        return false;
      }
      if (otherCitiesRe.test(rawLoc) && !/^\s*nice\b|06[0-3]00/i.test(rawLoc)) {
        return false;
      }
      if (/^\s*nice(?:\s*-\s*06)?\s*$/i.test(rawLoc) && (otherCitiesRe.test(o.title || "") || /\bcap\s*3000\b/i.test(o.title || ""))) {
        return false;
      }
      if (/\bcap\s*3000\b/i.test(`${rawLoc} ${o.title || ""}`) && !/\b06[0-3]00\b/.test(rawLoc)) {
        return false;
      }
    }
    const patterns: Record<string, RegExp> = {
      exact: /\bnice\b|06000|06100|06200|06300|a[eé]roport\s*nice/i,
      "10": /\bnice\b|saint[- ]laurent|cap\s*3000|cagnes|villefranche|beaulieu|\beze\b|carros|trinit[eé]|06000|06100|06200|06300/i,
      "25": /\bnice\b|cannes|antibes|grasse|monaco|menton|cagnes|saint[- ]laurent|cap\s*3000|valbonne|sophia|biot|mougins|villeneuve|vence|vallauris|06\d{3}/i,
      "50": /\bnice\b|cannes|antibes|grasse|monaco|menton|mandelieu|cagnes|cap\s*3000|valbonne|sophia|06\d{3}/i,
      "100": /\bnice\b|cannes|antibes|monaco|toulon|fr[eé]jus|draguignan|hy[eè]res|cap\s*3000|06\d{3}|83\d{3}/i,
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
    const ponsStandaloneRe =
      /(?<![a-zàâäéèêëïîôöùûüç-])(?<!\b(?:saint|sainte|st|ste|villars[- ]en|en|sur|sous|de|du|des|le|la|les|l[eè]s)\s+)pons(?![a-zàâäéèêëïîôöùûüç]|-(?![0-9]{2}\b))/i;
    if (radiusSelect === "exact") {
      const addrZips = rawAddr.match(/\b\d{5}\b/g);
      if (addrZips && addrZips.length > 0 && !addrZips.some((z) => z === "17800")) {
        return false;
      }
      if (/\b(?!17800\b)\d{5}\b/.test(rawLoc)) {
        return false;
      }
      const locDeptM = rawLoc.match(/[-–(]\s*(\d{2})\s*\)?\s*$/);
      if (locDeptM && locDeptM[1] !== "17") {
        return false;
      }
      if (/villars[- ]en[- ]pons|\b(?:saint|sainte|st|ste)[- ]+pons\b/i.test(geoTarget)) {
        return false;
      }
      return ponsStandaloneRe.test(geoTarget) || /\b17800\b/.test(geoTarget);
    }
    const radiusPatterns: Record<string, RegExp> = {
      "10": /17800|villars[- ]en[- ]pons|jazennes|bougneau|biron|marignac|mosnac|saint[- ]l[eé]ger|fl[eé]ac/i,
      "25": /17800|villars[- ]en[- ]pons|saintes|17100|cognac|16100|jonzac|17500|g[eé]mozac|17260|p[eé]rignac|archiac|ch[aâ]teaubernard/i,
      "50": /saintes|cognac|jonzac|royan|angoul[eê]me|rochefort|barbezieux|saujon|17\d{3}|16\d{3}/i,
      "100": /saintes|cognac|jonzac|royan|angoul[eê]me|rochefort|la rochelle|niort|bordeaux|17\d{3}|16\d{3}|33\d{3}|79\d{3}|charente/i,
    };
    const rPat = radiusPatterns[radiusSelect];
    return rPat ? (ponsStandaloneRe.test(geoTarget) || rPat.test(geoTarget)) : ponsStandaloneRe.test(geoTarget);
  }

  if (geoTarget.includes(cityInput)) return true;
  if (radiusSelect === "50" || radiusSelect === "100") {
    const deptMatch = cityInput.match(/^(\d{2})/);
    return Boolean(deptMatch && geoTarget.includes(deptMatch[1]));
  }
  return false;
}

export function filterOffersByAlert(
  offers: Offer[],
  alert: SearchAlert,
  profile?: { education_level?: string; diplomas?: string[]; certifications?: string[]; skills?: string[]; experience_years?: number; home_lat?: number | null; home_lng?: number | null } | null,
  options?: { includeHidden?: boolean }
): Offer[] {
  const seenUrls = new Set<string>();
  const seenFingerprints = new Set<string>();

  const queryTerms = (alert.query || "")
    .split(/[,;\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const cityInput = (alert.city || "").trim().toLowerCase();
  const radius = alert.radius || "25";
  const minScore = alert.min_score || 0;
  const contractsList = alert.contracts || [];
  const modesList = alert.modes || [];
  const companyTypesList = alert.company_types || [];
  const filterContracts = contractsList.length > 0 && contractsList.length < ALL_CONTRACTS.length;
  const filterModes = modesList.length > 0 && modesList.length < 3;
  const expandedMetierSet =
    alert.metiers?.length && alert.metiers.length < ALL_METIER_KEYS.length
      ? new Set(expandLegacyMetierKeys(alert.metiers))
      : null;
  const minExpAlert = alert.min_exp_years ?? 0;
  const maxExpAlert = alert.max_exp_years ?? 10;
  const checkExp = minExpAlert > 0 || maxExpAlert < 10 || Boolean(alert.match_profile_exp);
  const filterCompanyTypes = companyTypesList.length > 0 && companyTypesList.length < 4;
  const needComp = Boolean((alert.min_tjm && alert.min_tjm > 0) || (alert.min_salary && alert.min_salary > 0));
  const diplomaFilter = normalizeDiplomaFilter(alert.diploma);
  const langFilter = normalizeLangFilter(alert.lang);
  const licenseFilter = normalizeLicenseFilter(alert.license);
  const certFilter = Array.isArray(alert.certifications) ? alert.certifications : [];
  const checkWeeklyHours = Boolean(alert.weekly_hours && alert.weekly_hours !== "all");
  const [minH, maxH] = checkWeeklyHours ? parseWeeklyHoursRange(alert.weekly_hours) : [WEEKLY_HOURS_MIN, WEEKLY_HOURS_MAX];
  const needHoursCheck = checkWeeklyHours && (minH > WEEKLY_HOURS_MIN || maxH < WEEKLY_HOURS_MAX);

  const includeHidden = Boolean(options?.includeHidden);
  const out: Offer[] = [];
  for (const o of offers) {
    if (!o.url || seenUrls.has(o.url)) continue;
    seenUrls.add(o.url);

    if (!includeHidden && isOfferHiddenFromActive(o)) continue;
    if ((o.score || 0) < minScore) continue;
    if (!offerMatchesLocation(o, cityInput, radius)) continue;
    if (filterContracts && !contractsList.includes(getContractBadgeInfo(o).key)) continue;
    if (filterModes && !modesList.includes(getOfferMode(o))) continue;

    if (queryTerms.length > 0) {
      const hay = `${o.title || ""} ${o.company || ""} ${o.prospect_match?.name || ""} ${o.summary || ""} ${o.metier || ""} ${o.details_snippet || ""} ${o.skills_req || ""} ${o.education || ""} ${o.experience_req || ""} ${o.certifications || ""} ${o.notes || ""}`;
      if (!matchesSmartSearch(hay, alert.query || "")) continue;
    }

    const tags = getOfferTags(o);
    if (expandedMetierSet && !tags.metierTags.some((m) => expandedMetierSet.has(m.key))) continue;
    if (alert.screen_type && alert.screen_type !== "all" && tags.screenKey !== alert.screen_type) continue;
    if (alert.shift_type === "day" && tags.isNight) continue;
    if (alert.shift_type === "night" && !tags.isNight) continue;
    if (alert.weekend_work === "no_weekend" && tags.isWeekendOrHoliday) continue;
    if (alert.weekend_work === "weekend_only" && !tags.isWeekendOrHoliday) continue;

    if (checkExp) {
      const minYrs = getOfferMinExperienceYears(o);
      if (minYrs !== null) {
        if (minYrs < minExpAlert || (maxExpAlert < 10 && minYrs > maxExpAlert)) continue;
        if (alert.match_profile_exp && typeof profile?.experience_years === "number" && minYrs > profile.experience_years) {
          continue;
        }
      }
    }

    if (filterCompanyTypes && !companyTypesList.includes(getOfferCompanyType(o))) continue;

    if (needComp) {
      const comp = getOfferCompensation(o);
      if (alert.min_tjm && alert.min_tjm > 0 && (!comp?.tjm || comp.tjm < alert.min_tjm)) continue;
      if (alert.min_salary && alert.min_salary > 0 && (!comp || !comp.annual || comp.annual < alert.min_salary)) continue;
    }

    if (alert.start_date_min && !offerMatchesStartDate(o, alert.start_date_min)) continue;
    if (alert.max_transit_min && alert.max_transit_min > 0 && !offerMatchesTransit(o, profile, alert.max_transit_min)) {
      continue;
    }
    if (!matchesDiplomaFilter(tags, diplomaFilter, profile ?? undefined)) continue;
    if (!matchesLangFilter(tags, langFilter)) continue;
    if (!matchesLicenseFilter(tags, licenseFilter)) continue;
    if (!matchesCertFilter(tags, certFilter, profile ?? undefined)) continue;
    if (alert.work_time && alert.work_time !== "all" && getOfferWorkTime(o) !== alert.work_time) continue;
    if (alert.rqth === "exclude" && isRqthReserved(o)) continue;
    if (alert.rqth === "only" && !isRqthReserved(o)) continue;

    if (needHoursCheck) {
      const hrs = getOfferWeeklyHours(o);
      if (hrs === null || hrs < minH || (maxH < WEEKLY_HOURS_MAX && hrs > maxH)) continue;
    }
    if (alert.duration && alert.duration !== "all" && !offerMatchesDuration(o, alert.duration)) continue;
    if (!offerPassesExcludedJobs(o, alert.excluded_jobs)) continue;

    const fingerprint = getOfferFingerprint(o);
    if (fingerprint.length > 5 && seenFingerprints.has(fingerprint)) continue;
    if (fingerprint.length > 5) seenFingerprints.add(fingerprint);
    out.push(o);
  }
  return out;
}

export function countAlertMatches(
  offers: Offer[],
  alert: SearchAlert,
  profile?: { education_level?: string; diplomas?: string[]; certifications?: string[]; skills?: string[]; experience_years?: number; home_lat?: number | null; home_lng?: number | null } | null
): number {
  return filterOffersByAlert(offers, alert, profile).length;
}

const DEDUPE_COMPANY_NOISE = new Set([
  "sas", "sasu", "sarl", "sa", "eurl", "group", "groupe", "holding", "france", "europe", "azur",
  "paris", "nice", "sophia", "lyon", "sud", "est", "ouest", "nord", "cote", "d", "de", "des", "du", "et", "la", "le", "les", "l", "the",
  "hotel", "hotels", "hotellerie", "restaurant", "magasin", "supermarche", "hypermarche",
]);

const DEDUPE_INSTITUTION_PREFIXES = new Set([
  "centre", "hospitalier", "departement", "mairie", "universite", "institut", "association", "fondation",
]);

const DEDUPE_JOBBOARD_COMPANIES = new Set([
  "hellowork", "indeed", "glassdoor", "meteojob", "francetravail", "poleemploi", "linkedin",
  "welcometothejungle", "wttj", "apec", "cadremploi", "regionsjob", "regionjob", "monster",
  "keljob", "talent", "jooble", "adzuna", "optioncarriere", "directemploi", "ideuzo",
]);

function normalizeForDedupe(s: string): string {
  return (s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isOpaqueDedupeCompany(company?: string): boolean {
  const compLow = normalizeForDedupe(company || "");
  if (!compLow.trim() || /(?:confidentiel|non communique|entreprise anonyme)/.test(compLow)) {
    return true;
  }
  const compact = compLow.replace(/[^a-z0-9]/g, "");
  return !compact || DEDUPE_JOBBOARD_COMPANIES.has(compact);
}

function extractDedupeParts(o: Pick<Offer, "title" | "company" | "location" | "city">) {
  const locWords = (normalizeForDedupe(o.location || o.city || "").match(/[a-z]+/g) || []).filter(
    (w) => w !== "france" && w !== "cedex"
  );
  const locKey = locWords[0] || "";
  const cityKey = normalizeForDedupe(o.city || "").match(/[a-z]{4,}/)?.[0] || (locWords.length > 1 ? locWords[locWords.length - 1] : "");
  let rawTitle = normalizeForDedupe(o.title || "");
  if (locKey && locKey.length >= 4) {
    rawTitle = rawTitle.replace(getWordBoundaryRe(locKey), " ");
  }
  if (cityKey && cityKey.length >= 4 && cityKey !== locKey) {
    rawTitle = rawTitle.replace(getWordBoundaryRe(cityKey), " ");
  }
  let inferredComp = (o.company || "").trim();
  const isOpaque = isOpaqueDedupeCompany(inferredComp);
  if (isOpaque) {
    const titleBrandM = rawTitle.match(/\b(mc\s*donald['’]?s?|burger\s*king|kfc|quick|starbucks|carrefour|auchan|leclerc|intermarche|monoprix|franprix|lidl|aldi|decathlon|ikea|sephora|galeries?\s*lafayette|lacoste|maison\s+albar|centaurus)\b/i);
    if (titleBrandM) inferredComp = titleBrandM[1];
  }
  if (!isOpaque || inferredComp) {
    rawTitle = rawTitle.replace(/\bmc\s*donald['’]?s?\b/gi, " ");
    const compTokens = (normalizeForDedupe(inferredComp).match(/[a-z0-9]{4,}/g) || []).filter(
      (w) => !DEDUPE_COMPANY_NOISE.has(w)
    );
    for (const ct of compTokens) {
      rawTitle = rawTitle.replace(getWordBoundaryRe(ct), " ");
    }
  }
  const titleKey = rawTitle
    .replace(/^(?:[a-z]{2}\s*[-–/]\s*){1,3}/i, "")
    .replace(/\(\s*(?:h\/f\/nb|f\/h\/nb|h\/f\/x|f\/h\/x|h-f-x|f-h-x|m\/f\/x|f\/m\/x|h\/f|f\/h|h-f|f-h|m\/f|f\/m)\s*\)|\b(?:h\/f\/nb|f\/h\/nb|h\/f\/x|f\/h\/x|h-f-x|f-h-x|m\/f\/x|f\/m\/x|h\/f|f\/h|h-f|f-h|m\/f|f\/m)\b/g, " ")
    .replace(/\((?:e|es|s|se|te|le|ere|rice|ne|ve)\)|[·.](?:e\.?s?|rice|se|te|ne|ve)\b/g, "")
    .replace(/\b([a-z]{4,})([a-z]*)(?:\s*[\/,\-]\s*|\s+)\1([a-z]*)\b/g, (_, p1: string, p2: string, p3: string) =>
      p2.length <= p3.length ? `${p1}${p2}` : `${p1}${p3}`
    )
    .replace(/\b(?:cdi|cdd|interim|freelance|stage|alternance|urgent|nouveau)\b/g, " ")
    .replace(/\b\d+[a-z]\s*[-–]\s*\d+\b/g, " ")
    .replace(/\b(?:en|de|du|des|la|le|les|l|d|a|au|aux)\b/g, " ")
    .replace(/\b([a-z]{3,})s\b/g, "$1")
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 60);
  let compWord = "";
  const compSource = !isOpaqueDedupeCompany(o.company) ? o.company || "" : inferredComp;
  if (compSource) {
    const grp = getCompanyGroupInfo(compSource);
    if (grp) {
      compWord = grp.id === "louvre_hotels" ? "campanile" : grp.id.replace(/_/g, "");
    } else {
      const normComp = normalizeForDedupe(compSource);
      if (/\bdecathlon\b/.test(normComp)) {
        compWord = "decathlon";
      } else if (/\bsodexo\b/.test(normComp)) {
        compWord = "sodexo";
      } else if (/\belior\b/.test(normComp)) {
        compWord = "elior";
      } else if (/\bcarrefour\b/.test(normComp)) {
        compWord = "carrefour";
      } else {
        const cleanParts = normComp.split(/\s*[\/|]\s*/).filter((p) => p && !/^(?:h|f|nb|x)$/i.test(p.trim()));
        const targetPart = cleanParts.length > 1 ? cleanParts[cleanParts.length - 1] : normComp;
        let words = (targetPart.match(/[a-z0-9]+/g) || []).filter(
          (w) => !DEDUPE_COMPANY_NOISE.has(w) && !/^\d{2,3}$/.test(w)
        );
        if (words.length >= 2 && words[0].length === 1 && words[1].length >= 3) words = words.slice(1);
        if (words.length >= 3 && DEDUPE_INSTITUTION_PREFIXES.has(words[0])) {
          compWord = `${words[0]}${words[1]}${words[2]}`;
        } else if (words.length >= 2) {
          compWord = `${words[0]}${words[1]}`;
        } else {
          compWord = (words[0] || "").replace(/^accorhotels?$/, "accor");
        }
      }
    }
  }
  const learnedFullKey = _normLearnedAliasKey(compSource);
  const learnedCanonical =
    (learnedFullKey && _LEARNED_COMPANY_ALIASES.get(learnedFullKey)) ||
    (compWord && _LEARNED_COMPANY_ALIASES.get(compWord));
  if (learnedCanonical) {
    compWord = learnedCanonical;
  }
  return { titleKey, compWord, locKey, cityKey: cityKey || locKey };
}

export function offerDedupeKey(o: Pick<Offer, "title" | "company" | "location" | "city">): string {
  const { titleKey, compWord, locKey } = extractDedupeParts(o);
  if (!titleKey) return "";
  return compWord ? `${titleKey}::${compWord}` : `${titleKey}::loc:${locKey}`;
}

export function deduplicateOffers(offers: Offer[]): Offer[] {
  const seenUrls = new Set<string>();
  const byKey = new Map<string, number[]>();
  const byTitleLoc = new Map<string, number[]>();
  const out: Offer[] = [];
  const outCities: string[] = [];

  const explicitContract = (o: Offer): string => {
    const c = (o.contract || o.offer_type || "").trim().toLowerCase();
    if (c) return c;
    const m = normalizeForDedupe(o.title || "").match(/\b(cdi|cdd|interim|freelance|stage|alternance)\b/);
    return m ? m[1] : "";
  };

  const contractsConflict = (a: Offer, b: Offer): boolean => {
    const ca = explicitContract(a);
    const cb = explicitContract(b);
    return Boolean(ca && cb && ca !== cb);
  };

  const citiesConflict = (cityA: string, cityB: string): boolean =>
    Boolean(cityA && cityB && cityA.length >= 4 && cityB.length >= 4 && cityA !== cityB);

  const sourceOriginBonus = (src?: string): number => {
    const s = (src || "").toLowerCase();
    if (s.includes("site carrière") || s.startsWith("carrière") || s.includes("france travail") || s.includes("welcome to the jungle")) return 600;
    if (s.includes("hellowork") || s.includes("meteojob") || s.includes("apec") || s.includes("linkedin")) return 250;
    return 0;
  };

  const richness = (o: Offer) =>
    (o.status && o.status !== "nouveau" ? 10000 : 0) +
    sourceOriginBonus(o.source) +
    (!isOpaqueDedupeCompany(o.company) ? 500 : 0) +
    (o.details_snippet ? o.details_snippet.length : 0) +
    (o.summary ? o.summary.length : 0) +
    (o.rate ? 50 : 0) +
    (o.score || 0);

  const collectAltSources = (a: Offer, b: Offer): { source: string; url: string }[] => {
    const list: { source: string; url: string }[] = [];
    const seen = new Set<string>();
    const add = (src?: string, url?: string) => {
      const u = (url || "").trim();
      const s = (src || "Annonce").trim();
      if (!u || seen.has(u)) return;
      seen.add(u);
      list.push({ source: s, url: u });
    };
    add(a.source, a.url);
    for (const alt of a.alt_sources || []) add(alt.source, alt.url);
    add(b.source, b.url);
    for (const alt of b.alt_sources || []) add(alt.source, alt.url);
    return list;
  };

  const addressPrecision = (raw?: string): number => {
    const s = (raw || "").trim();
    if (!s) return 0;
    let score = 1;
    if (/\b\d{5}\b/.test(s)) score += 2;
    if (/\b(?:rue|avenue|av\.?|boulevard|bd\.?|place|all[eé]e|impasse|chemin|route|cours|quai|promenade|traverse|square|esplanade)\b/i.test(s)) {
      score += 3;
      if (/\b\d{1,4}\b/.test(s)) score += 2;
    }
    if (s.length >= 16) score += 1;
    return score;
  };

  const mergeOffers = (winner: Offer, loser: Offer): Offer => {
    const wLocPrec = addressPrecision(winner.location);
    const lLocPrec = addressPrecision(loser.location);
    const preferLoserLoc = lLocPrec > wLocPrec;
    const hasWinnerCoords = typeof winner.latitude === "number" && typeof winner.longitude === "number";
    const hasLoserCoords = typeof loser.latitude === "number" && typeof loser.longitude === "number";
    const useLoserCoords = hasLoserCoords && (!hasWinnerCoords || preferLoserLoc);
    return {
      ...winner,
      alt_sources: collectAltSources(winner, loser),
      company:
        !isOpaqueDedupeCompany(winner.company) || isOpaqueDedupeCompany(loser.company)
          ? winner.company
          : loser.company,
      location: preferLoserLoc ? loser.location : (winner.location || loser.location),
      latitude: useLoserCoords ? loser.latitude : winner.latitude,
      longitude: useLoserCoords ? loser.longitude : winner.longitude,
      rate: winner.rate || loser.rate,
      remote: winner.remote || loser.remote,
      published: winner.published || loser.published,
      education: winner.education || loser.education,
      certifications: winner.certifications || loser.certifications,
      experience_req: winner.experience_req || loser.experience_req,
      skills_req: winner.skills_req || loser.skills_req,
      summary: (loser.summary || "").length > (winner.summary || "").length ? loser.summary : winner.summary,
      details_snippet:
        (loser.details_snippet || "").length > (winner.details_snippet || "").length
          ? loser.details_snippet
          : winner.details_snippet,
      prospect_match: winner.prospect_match || loser.prospect_match,
      score: Math.max(winner.score || 0, loser.score || 0),
      first_seen_at:
        winner.first_seen_at && loser.first_seen_at
          ? winner.first_seen_at < loser.first_seen_at
            ? winner.first_seen_at
            : loser.first_seen_at
          : winner.first_seen_at || loser.first_seen_at,
    };
  };

  const significantWords = (o: Offer): Set<string> => {
    const raw = normalizeForDedupe(`${o.summary || ""} ${(o.details_snippet || "").slice(0, 1200)}`);
    const tokens = raw.match(/[a-z]{5,}/g) || [];
    return new Set(tokens.slice(0, 80));
  };

  const isSameCompanyOrText = (a: Offer, compA: string, b: Offer, compB: string, titleKeyLen = 0): boolean => {
    if (compA && compB && compA.length >= 4 && compB.length >= 4) {
      if (compA.startsWith(compB) || compB.startsWith(compA)) return true;
    }
    if (titleKeyLen >= 42) return true;
    const wa = significantWords(a);
    const wb = significantWords(b);
    if (wa.size < 6 || wb.size < 6) return false;
    let inter = 0;
    for (const w of wa) {
      if (wb.has(w)) inter++;
    }
    const union = wa.size + wb.size - inter;
    return union > 0 && inter / union >= 0.6;
  };

  for (const o of offers) {
    const url = (o.url || "").trim();
    if (url && seenUrls.has(url)) continue;
    const { titleKey, compWord, locKey, cityKey } = extractDedupeParts(o);
    const dk = titleKey ? (compWord ? `${titleKey}::${compWord}` : `${titleKey}::loc:${locKey}`) : "";
    const titleLocKey = titleKey ? `${titleKey}::loc:${locKey}` : "";

    let prevIdx: number | undefined;
    if (dk && byKey.has(dk)) {
      for (const candidateIdx of byKey.get(dk)!) {
        if (!contractsConflict(o, out[candidateIdx]) && !citiesConflict(cityKey, outCities[candidateIdx])) {
          prevIdx = candidateIdx;
          break;
        }
      }
    }
    if (prevIdx === undefined && titleLocKey && byTitleLoc.has(titleLocKey)) {
      for (const candidateIdx of byTitleLoc.get(titleLocKey)!) {
        const candidate = out[candidateIdx];
        if (contractsConflict(o, candidate)) continue;
        const candComp = extractDedupeParts(candidate).compWord;
        if (!compWord || isOpaqueDedupeCompany(candidate.company) || (locKey && isSameCompanyOrText(o, compWord, candidate, candComp, titleKey.length))) {
          prevIdx = candidateIdx;
          break;
        }
      }
    }

    if (prevIdx !== undefined) {
      const existing = out[prevIdx];
      out[prevIdx] = richness(o) > richness(existing) ? mergeOffers(o, existing) : mergeOffers(existing, o);
      if (!outCities[prevIdx] && cityKey) outCities[prevIdx] = cityKey;
      if (url) seenUrls.add(url);
      continue;
    }

    const idx = out.length;
    if (url) seenUrls.add(url);
    if (dk) byKey.set(dk, [...(byKey.get(dk) || []), idx]);
    if (titleLocKey) byTitleLoc.set(titleLocKey, [...(byTitleLoc.get(titleLocKey) || []), idx]);
    out.push(o);
    outCities.push(cityKey);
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

/** Ajuste le score des offres selon l'affinité avec les annonces consultées, sauvegardées ou postulées, et pénalise les dates de début déjà passées. */
export function applyConsultationScoring(offers: Offer[], viewedUrls: Set<string>): Offer[] {
  if (!offers.length) return offers;
  const profile = buildConsultationProfile(offers, viewedUrls);
  const todayIso = new Date().toISOString().slice(0, 10);
  return offers.map((o) => {
    const scored = profile ? scoreOfferWithConsultation(o, profile) : o;
    const sd = getOfferStartDate(scored);
    if (sd && /^\d{4}-\d{2}-\d{2}$/.test(sd) && sd < todayIso) {
      const base = typeof scored.base_score === "number" ? scored.base_score : scored.score || 0;
      const nextScore = Math.max(0, (scored.score || 0) - 15);
      if (nextScore !== scored.score) {
        return { ...scored, base_score: base, score: nextScore };
      }
    }
    return scored;
  });
}

export function getOfferDurationMonths(o: Offer): { minMonths: number; maxMonths: number } | null {
  const rawText = `${o.title || ""} ${o.contract || ""} ${o.summary || ""} ${o.details_snippet || ""}`;
  if (!rawText.trim()) return null;
  const text = rawText
    .replace(/\b(?:sur|en|pay[eé]e?s?|vers[eé]e?s?|r[eé]mun[eé]r[eé]e?s?|salaire|brut|net|€|k€|euros?)\s*(?:sur\s*)?(?:12|13|13[.,]5|14)\s*mois\b/gi, " ")
    .replace(/\b(?:12|13|14)\s*mois\s*(?:de\s*salaire|brut|net)\b/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*mois\s+d['’]exp[eé]rience\b|\b(?:p[eé]riode\s+d['’]essai|pr[eé]avis)\s*(?:de\s*)?\d+(?:[.,]\d+)?\s*mois\b/gi, " ");

  const parseNum = (s: string) => parseFloat(s.replace(",", "."));

  // 1. Mois (ex: "3 à 6 mois", "Durée minimum : 1 mois ... Durée maximum : 6 mois", "6 mois")
  const mMinMax = text.match(
    /dur[eé]e\s+min(?:imum|i)?\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*mois[\s\S]{0,80}?dur[eé]e\s+max(?:imum|i)?\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*mois/i
  );
  if (mMinMax) {
    const a = parseNum(mMinMax[1]);
    const b = parseNum(mMinMax[2]);
    if (a > 0 && b >= a && b <= 60) return { minMonths: a, maxMonths: b };
  }
  const mRange = text.match(/\b(\d+(?:[.,]\d+)?)\s*(?:[àa]|-|–)\s*(\d+(?:[.,]\d+)?)\s*mois\b/i);
  if (mRange) {
    const a = parseNum(mRange[1]);
    const b = parseNum(mRange[2]);
    if (a > 0 && b >= a && b <= 60) return { minMonths: a, maxMonths: b };
  }
  const mSingle = text.match(/(?:dur[eé]e|contrat|mission|cdd|int[eé]rim|stage|alternance|remplacement|pendant|pour)?\s*(?:de\s*|d['’]\s*|:\s*)?\b(\d+(?:[.,]\d+)?)\s*mois\b/i);
  if (mSingle) {
    const v = parseNum(mSingle[1]);
    if (v > 0 && v <= 60) return { minMonths: v, maxMonths: v };
  }

  // 2. Semaines (ex: "2 semaines", "1 à 4 semaines")
  const wRange = text.match(/\b(\d+)\s*(?:[àa]|-|–)\s*(\d+)\s*semaines?\b/i);
  if (wRange) {
    const a = Number(wRange[1]) / 4.33;
    const b = Number(wRange[2]) / 4.33;
    if (a > 0 && b >= a && b <= 60) return { minMonths: a, maxMonths: b };
  }
  const wSingle = text.match(/\b(\d+)\s*semaines?\b/i);
  if (wSingle) {
    const v = Number(wSingle[1]) / 4.33;
    if (v > 0 && v <= 60) return { minMonths: v, maxMonths: v };
  }

  // 3. Jours en contexte de mission/contrat
  const dRange = text.match(/(?:dur[eé]e|mission|contrat|cdd|int[eé]rim|stage|remplacement|pendant|pour)\s*(?:de\s*|d['’]\s*|:\s*)?(\d+)\s*(?:[àa]|-|–)\s*(\d+)\s*jours?\b/i);
  if (dRange) {
    const a = Number(dRange[1]) / 30;
    const b = Number(dRange[2]) / 30;
    if (a > 0 && b >= a && b <= 60) return { minMonths: a, maxMonths: b };
  }
  const dSingle = text.match(/(?:dur[eé]e|mission|contrat|cdd|int[eé]rim|stage|remplacement|pendant|pour)\s*(?:de\s*|d['’]\s*|:\s*)?(\d+)\s*jours?\b/i);
  if (dSingle) {
    const v = Number(dSingle[1]) / 30;
    if (v > 0 && v <= 60) return { minMonths: v, maxMonths: v };
  }

  // 3b. Plages de dates en français (ex: "DU 19 NOVEMBRE AU 24 DECEMBRE", "du 01/12 au 15/12")
  const frMonths: Record<string, number> = {
    janvier: 0, janv: 0, fevrier: 1, fev: 1, mars: 2, avril: 3, avr: 3, mai: 4, juin: 5,
    juillet: 6, juil: 6, aout: 7, septembre: 8, sept: 8, octobre: 9, oct: 9, novembre: 10, nov: 10, decembre: 11, dec: 11,
  };
  const normDateTxt = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const drWordM = normDateTxt.match(/\bdu\s+(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?\s+au\s+(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?\b/);
  if (drWordM && drWordM[2] in frMonths && drWordM[5] in frMonths) {
    const nowY = new Date().getFullYear();
    const y1 = drWordM[3] ? parseInt(drWordM[3], 10) : nowY;
    const m1 = frMonths[drWordM[2]];
    const d1 = parseInt(drWordM[1], 10);
    const m2 = frMonths[drWordM[5]];
    const y2 = drWordM[6] ? parseInt(drWordM[6], 10) : (m2 < m1 ? y1 + 1 : y1);
    const d2 = parseInt(drWordM[4], 10);
    const t1 = Date.UTC(y1, m1, d1);
    const t2 = Date.UTC(y2, m2, d2);
    const days = Math.round((t2 - t1) / 86400000) + 1;
    if (days >= 1 && days <= 1825) return { minMonths: days / 30, maxMonths: days / 30 };
  }

  // 4. Années en contexte de contrat/durée
  const ySingle = text.match(/(?:dur[eé]e|contrat|cdd|alternance|apprentissage|mission|pendant|pour)\s*(?:de\s*|d['’]\s*|:\s*)?(\d+(?:[.,]\d+)?)\s*ans?\b|\b(\d+(?:[.,]\d+)?)\s*ans?\s*(?:d['’]alternance|d['’]apprentissage|de\s*cdd|de\s*contrat)/i);
  if (ySingle) {
    const v = parseNum(ySingle[1] || ySingle[2]) * 12;
    if (v > 0 && v <= 60) return { minMonths: v, maxMonths: v };
  }

  return null;
}

export function getOfferDurationLabel(o: Offer): string | null {
  const text = `${o.title || ""} ${o.summary || ""} ${o.details_snippet || ""}`;
  if (!text.trim()) return null;

  const frMonths: Record<string, number> = {
    janvier: 0, janv: 0, fevrier: 1, fev: 1, mars: 2, avril: 3, avr: 3, mai: 4, juin: 5,
    juillet: 6, juil: 6, aout: 7, septembre: 8, sept: 8, octobre: 9, oct: 9, novembre: 10, nov: 10, decembre: 11, dec: 11,
  };
  const monthNames = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const normDateTxt = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const drWordM = normDateTxt.match(/\bdu\s+(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?\s+au\s+(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?\b/);
  if (drWordM && drWordM[2] in frMonths && drWordM[5] in frMonths) {
    const nowY = new Date().getFullYear();
    const y1 = drWordM[3] ? parseInt(drWordM[3], 10) : nowY;
    const m1 = frMonths[drWordM[2]];
    const d1 = parseInt(drWordM[1], 10);
    const m2 = frMonths[drWordM[5]];
    const y2 = drWordM[6] ? parseInt(drWordM[6], 10) : (m2 < m1 ? y1 + 1 : y1);
    const d2 = parseInt(drWordM[4], 10);
    const days = Math.round((Date.UTC(y2, m2, d2) - Date.UTC(y1, m1, d1)) / 86400000) + 1;
    if (days >= 1 && days <= 1825) {
      return `Du ${d1} ${monthNames[m1]} au ${d2} ${monthNames[m2]} (${days} j)`;
    }
  }

  const dateListM = normDateTxt.match(
    /(?:\bdates?\s*:\s*|\bles?\s+)((?:\d{1,2}\s*(?:,|et|&)\s*){1,30}\d{1,2})\s+(janvier|janv|fevrier|mars|avril|avr|mai|juin|juillet|juil|aout|septembre|sept|octobre|oct|novembre|nov|decembre)\b/
  );
  if (dateListM) {
    const daysSet = new Set(
      (dateListM[1].match(/\d{1,2}/g) || [])
        .map((n) => parseInt(n, 10))
        .filter((d) => d >= 1 && d <= 31)
    );
    if (daysSet.size >= 2) {
      return `${daysSet.size} jours`;
    }
  }

  const d = getOfferDurationMonths(o);
  if (!d) return null;
  const fmt = (m: number) => (m < 1 ? `${Math.max(1, Math.round(m * 30))} j` : `${Number.isInteger(m) ? m : m.toFixed(1).replace(".", ",")} mois`);
  return Math.abs(d.minMonths - d.maxMonths) < 0.05 ? fmt(d.minMonths) : `${fmt(d.minMonths)} – ${fmt(d.maxMonths)}`;
}

export const DURATION_MIN = 0;
export const DURATION_MAX = 25;

export function parseDurationRange(val?: string): [number, number] {
  if (!val || val === "all") return [DURATION_MIN, DURATION_MAX];
  const legacy: Record<string, [number, number]> = {
    lt1w: [0, 0],
    "1_4w": [0, 1],
    "1m": [1, 1],
    "2m": [2, 2],
    "3m": [3, 3],
    "4_5m": [4, 5],
    "6m": [6, 6],
    "7_11m": [7, 11],
    "12m": [12, 12],
    "18m": [13, 18],
    "24m": [19, 24],
    gt24m: [25, 25],
    lt1: [0, 0],
    "1_3": [1, 3],
    "3_6": [3, 6],
    "6_12": [6, 12],
    gt12: [12, 25],
  };
  if (legacy[val]) return legacy[val];
  const m = val.match(/^(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const a = Math.max(DURATION_MIN, Math.min(DURATION_MAX, parseInt(m[1], 10)));
    const b = Math.max(DURATION_MIN, Math.min(DURATION_MAX, parseInt(m[2], 10)));
    return [Math.min(a, b), Math.max(a, b)];
  }
  return [DURATION_MIN, DURATION_MAX];
}

export function serializeDurationRange(minM: number, maxM: number): string {
  if (minM <= DURATION_MIN && maxM >= DURATION_MAX) return "all";
  return `${Math.max(DURATION_MIN, minM)}-${Math.min(DURATION_MAX, maxM)}`;
}

export function formatDurationLabel(minM: number, maxM: number): string {
  if (minM <= DURATION_MIN && maxM >= DURATION_MAX) return "Toutes";
  if (minM <= DURATION_MIN && maxM <= DURATION_MIN) return "< 1 mois";
  if (minM === maxM) return maxM >= DURATION_MAX ? "> 24 mois" : `${minM} mois`;
  if (minM > DURATION_MIN && maxM >= DURATION_MAX) return `≥ ${minM} mois`;
  if (minM <= DURATION_MIN) return `≤ ${maxM} mois`;
  return `${minM} – ${maxM} mois`;
}

export const DURATION_OPTIONS: { value: string; label: string }[] = [
  { value: "all", label: "Toutes durées" },
  { value: "lt1w", label: "≤ 7 jours (quelques jours)" },
  { value: "1_4w", label: "1 à 4 semaines" },
  { value: "1m", label: "1 mois" },
  { value: "2m", label: "2 mois" },
  { value: "3m", label: "3 mois" },
  { value: "4_5m", label: "4 à 5 mois" },
  { value: "6m", label: "6 mois" },
  { value: "7_11m", label: "7 à 11 mois" },
  { value: "12m", label: "12 mois (1 an)" },
  { value: "18m", label: "13 à 18 mois" },
  { value: "24m", label: "19 à 24 mois (2 ans)" },
  { value: "gt24m", label: "Plus de 24 mois (> 2 ans)" },
];

export function offerMatchesDuration(o: Offer, durationKey: string): boolean {
  if (!durationKey || durationKey === "all") return true;
  const [minM, maxM] = parseDurationRange(durationKey);
  if (minM <= DURATION_MIN && maxM >= DURATION_MAX) return true;
  const d = getOfferDurationMonths(o);
  if (!d) return false;
  if (minM > DURATION_MIN && d.maxMonths < minM - 0.15) return false;
  if (maxM <= DURATION_MIN && d.minMonths >= 0.9) return false;
  if (maxM > DURATION_MIN && maxM < DURATION_MAX && d.minMonths > maxM + 0.15) return false;
  return true;
}

function getMatchedExclusionTerms(o: Offer, normalizedTerms: string[]): string[] {
  if (!normalizedTerms.length) return [];
  const hay = normalizeForDedupe(
    `${o.company || ""} ${o.prospect_match?.name || ""} ${o.prospect_match?.sector || ""} ${o.title || ""} ${o.summary || ""} ${o.details_snippet || ""}`
  );
  return normalizedTerms.filter((term) => hay.includes(term));
}

export function extractExcludedJobSuggestions(offers: Pick<Offer, "title" | "metier">[]): string[] {
  const romeCounts = new Map<string, { label: string; count: number }>();
  const titleCounts = new Map<string, { label: string; count: number }>();
  for (const o of offers) {
    const metier = (o.metier || "").trim();
    if (/\([A-Z]\d{4}\)$/.test(metier)) {
      const prev = romeCounts.get(metier);
      if (prev) prev.count += 1;
      else romeCounts.set(metier, { label: metier, count: 1 });
    }
    const cleaned = (o.title || "")
      .replace(/\(\s*(?:h\/f\/x|f\/h\/x|h\/f|f\/h|h-f|f-h|m\/f|f\/m)\s*\)|\b(?:h\/f\/x|f\/h\/x|h\/f|f\/h|h-f|f-h|m\/f|f\/m)\b/gi, " ")
      .replace(/\s*[-–|]\s*(?:nice|toulon|cannes|antibes|saintes|cdi|cdd|int[eé]rim|temps\s+plein|temps\s+partiel).*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned.length < 4 || cleaned.length > 42) continue;
    const key = cleaned.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const prev = titleCounts.get(key);
    if (prev) prev.count += 1;
    else titleCounts.set(key, { label: cleaned.toLowerCase(), count: 1 });
  }
  const topRome = Array.from(romeCounts.values()).sort((a, b) => b.count - a.count).slice(0, 80).map((x) => x.label);
  const topTitles = Array.from(titleCounts.values()).sort((a, b) => b.count - a.count).slice(0, 80).map((x) => x.label);
  return Array.from(new Set([...topRome, ...topTitles]));
}

export function offerPassesExcludedJobs(o: Pick<Offer, "title" | "metier" | "education">, excludedJobs?: string[]): boolean {
  if (!excludedJobs || excludedJobs.length === 0) return true;
  const hay = normalizeForDedupe(`${o.title || ""} ${o.metier || ""} ${o.education || ""}`);
  if (!hay) return true;
  return !excludedJobs.some((term) => {
    const rawNoRome = term.replace(/\([A-Z]\d{4}\)/gi, " ").trim();
    const variants = rawNoRome.split(/\s*\/\s*/).map((v) => v.trim()).filter(Boolean);
    const candidates = [term, rawNoRome, ...variants];
    return candidates.some((cand) => {
      const clean = normalizeForDedupe(cand).trim();
      if (!clean || clean.length < 3) return false;
      const stem = clean.length >= 5 && clean.endsWith("s") ? clean.slice(0, -1) : clean;
      return hay.includes(clean) || (stem.length >= 4 && hay.includes(stem));
    });
  });
}

export function findExcludedOfferMatches(
  offers: Offer[],
  excludedTerms: string[]
): { offer: Offer; matchedTerms: string[] }[] {
  const normalized = excludedTerms
    .map((t) => normalizeForDedupe(t).trim())
    .filter(Boolean);
  if (!offers.length || !normalized.length) return [];
  const matches: { offer: Offer; matchedTerms: string[] }[] = [];
  for (const o of offers) {
    const matchedTerms = getMatchedExclusionTerms(o, normalized);
    if (matchedTerms.length > 0) {
      matches.push({ offer: o, matchedTerms });
    }
  }
  return matches;
}

const PROFILE_LANG_CODES: Record<string, string> = {
  francais: "fr", french: "fr", fr: "fr",
  anglais: "en", english: "en", en: "en",
  espagnol: "es", spanish: "es", es: "es",
  italien: "it", italian: "it", it: "it",
  allemand: "de", german: "de", de: "de",
  neerlandais: "nl", dutch: "nl", flamand: "nl", nl: "nl",
  portugais: "pt", portuguese: "pt", pt: "pt",
  arabe: "ar", arabic: "ar", ar: "ar",
  russe: "ru", russian: "ru", ru: "ru",
  chinois: "zh", mandarin: "zh", chinese: "zh", zh: "zh",
  japonais: "ja", japanese: "ja", ja: "ja",
  vietnamien: "vi", viet: "vi", vietnamese: "vi", vi: "vi",
  coreen: "ko", korean: "ko", ko: "ko",
  polonais: "pl", polish: "pl", pl: "pl",
  turc: "tr", turkish: "tr", tr: "tr",
};

export function applyProfileExclusions(offers: Offer[], profile?: UserProfile | null): Offer[] {
  if (!offers.length || !profile) return offers;
  const excluded = (profile.excluded_companies || [])
    .map((t) => normalizeForDedupe(t).trim())
    .filter(Boolean);
  const hideCompletely = Boolean(profile.exclude_companies_completely);
  const hasExpLimit = typeof profile.experience_years === "number" && Number.isFinite(profile.experience_years);
  const userLangs = new Set(
    (profile.languages || [])
      .map((l) => PROFILE_LANG_CODES[normalizeForDedupe(l).trim()] || "")
      .filter(Boolean)
  );
  const checkLangs = userLangs.size > 0;

  const filtered = offers.filter((o) => {
    if (hideCompletely && excluded.length && getMatchedExclusionTerms(o, excluded).length > 0) {
      return false;
    }
    if (checkLangs) {
      const { requiredLangKeys } = getOfferTags(o);
      if (requiredLangKeys.some((lk) => !userLangs.has(lk))) {
        return false;
      }
    }
    return true;
  });

  return filtered.map((o) => {
    let penalty = 0;
    if (!hideCompletely && excluded.length && getMatchedExclusionTerms(o, excluded).length > 0) {
      penalty += 50;
    }
    if (hasExpLimit) {
      const minYrs = getOfferMinExperienceYears(o);
      if (minYrs !== null && minYrs > (profile.experience_years as number) + 1) {
        const gap = minYrs - (profile.experience_years as number);
        penalty += gap >= 3 ? 35 : 20;
      }
    }
    if (checkLangs) {
      const { optionalLangKeys } = getOfferTags(o);
      if (optionalLangKeys.some((lk) => !userLangs.has(lk))) {
        penalty += 15;
      }
    }
    if (penalty === 0) return o;
    const base = typeof o.base_score === "number" ? o.base_score : o.score || 0;
    const nextScore = Math.max(0, base - penalty);
    if (nextScore === o.score && o.base_score === base) return o;
    return { ...o, base_score: base, score: nextScore };
  });
}

const EXACT_STREET_RE =
  /(?:^\s*\d+\s+[a-zàâäéèêëïîôöùûüç]|\b(?:rue|avenue|av\.?|boulevard|bd\b|place|chemin|all[eé]e|impasse|cours|promenade|quai|route|voie|square|traverse|mont[eé]e|corniche|esplanade|zone\s+(?:industrielle|artisanale|activit[eé])|zi\b|za\b|zac\b|parc\s+d['’]activit[eé]|technopole)\b)/i;

export function hasExactOfferAddress(o: Offer): boolean {
  if (
    o.latitude == null ||
    o.longitude == null ||
    !Number.isFinite(Number(o.latitude)) ||
    !Number.isFinite(Number(o.longitude))
  ) {
    return false;
  }
  const loc = (o.location || "").trim();
  const prospectAddr = (o.prospect_match?.address || "").trim();
  return EXACT_STREET_RE.test(loc) || EXACT_STREET_RE.test(prospectAddr);
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateTransitRoundTripMinutes(
  o: Offer,
  profile?: { home_lat?: number | null; home_lng?: number | null } | null
): number | null {
  if (
    !profile ||
    profile.home_lat == null ||
    profile.home_lng == null ||
    !Number.isFinite(Number(profile.home_lat)) ||
    !Number.isFinite(Number(profile.home_lng))
  ) {
    return null;
  }
  if (!hasExactOfferAddress(o)) return null;
  const km = haversineKm(
    Number(profile.home_lat),
    Number(profile.home_lng),
    Number(o.latitude),
    Number(o.longitude)
  );
  // Estimation transports en commun urbains : ~10 min accès/attente + ~20 km/h (détour x1.3) par trajet
  const oneWay = Math.round(10 + km * 1.3 * 3);
  return oneWay * 2;
}

export function offerMatchesTransit(
  o: Offer,
  profile: { home_lat?: number | null; home_lng?: number | null } | null | undefined,
  maxDailyMinutes: number
): boolean {
  if (!maxDailyMinutes || maxDailyMinutes <= 0) return true;
  if (getOfferMode(o) === "remote") return true;
  const est = estimateTransitRoundTripMinutes(o, profile);
  if (est === null) return true; // Adresse exacte inconnue -> ne pas filtrer
  return est <= maxDailyMinutes;
}
