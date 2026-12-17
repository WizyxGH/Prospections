import type { Offer } from "@/types";
import reqRules from "../../../../config/requirements_rules.json" with { type: "json" };
import { JOB_TAXONOMY } from "../taxonomy.ts";
import { cleanCompanyName } from "./company.ts";
import { decodeAndStripHtml } from "./text.ts";
import { getOfferScheduleInfo, isNightOrShiftWork, isWeekendOrHolidayWork, parseOfferFlags } from "./flags.ts";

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
export function getWordBoundaryRe(word: string): RegExp {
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
      .replace(/(?:depuis(?:\s+plus\s+de)?|fond[eé]e?\s+(?:il\s+y\s+a|depuis)|il\s+y\s+a)\s+\d{1,3}\s*ans?\b|\b\d{1,3}\s*ans?\s+d['’](?:existence|histoire|savoir[- ]faire|anciennet[eé])\b|(?:avec\s+(?:plus\s+de\s+)?|fort\s+de\s+)\d{1,3}\s*ans?\s+d['’]exp[eé]rience|\b[aâ]g[eé](?:e|s|es)?\s+de\s+\d{1,2}(?:\s*(?:[àa]|–|-)\s*\d{1,2})?\s*ans?\b|\bavoir(?:\s+au\s+moins)?\s*(?:1[6-9]|2[01])\s*ans\b/gi, " ")
      .replace(/\b(?:d['’]\s*)?(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+(?=ans?\b|ann[eé]es?\b)/gi, (_, w: string) => `${wordNums[w.toLowerCase()] || w} `);

  const bodyText = normExpText(`${o.title || ""} ${o.summary || ""} ${o.details_snippet || ""}`);
  const text = `${req} ${bodyText}`;

  let reqVal: number | null = null;
  const reqDirectM = req.match(
    /(?:^|\b)(>|plus\s+de|sup[eé]rieur(?:e)?\s+[àa]|>=|≥|au\s+moins|minimum|exp[eé]rience\s+(?:exig[eé]e|demand[eé]e|requise)\s+de)?\s*(\d{1,2})\s*\+?\s*an(?:\(s\)|s)?(?=\s|$|[.,;:/-])/i
  );
  if (reqDirectM) {
    const val = parseInt(reqDirectM[2], 10);
    if (val <= 15) {
      reqVal = reqDirectM[1] && /^(?:>|plus\s+de|sup[eé]rieur)/i.test(reqDirectM[1]) ? val + 1 : val;
    }
  }

  let bodyVal: number | null = null;
  const rangeM = bodyText.match(/(\d{1,2})\s*(?:à|a|–|-|\/|to)\s*(\d{1,2})\s*(?:an(?:\(s\)|s)?|years?|yrs?)(?=\s|$|[.,;:/-])/i);
  if (rangeM) {
    const v1 = parseInt(rangeM[1], 10);
    const v2 = parseInt(rangeM[2], 10);
    if (v1 <= 15 && v2 <= 20) bodyVal = v1;
  }
  const gtM = bodyText.match(/(?:>|plus\s+de|sup[eé]rieur(?:e)?\s+[àa]|more\s+than|over)\s*(\d{1,2})\s*(?:an(?:\(s\)|s)?|years?|yrs?)\s*(?:d['’]exp|[^.\n]{0,25}?\bexperience)?/i);
  if (gtM) {
    const v = parseInt(gtM[1], 10) + 1;
    if (v <= 15) bodyVal = bodyVal === null ? v : Math.max(bodyVal, v);
  }
  const singleM = bodyText.match(/(?:(?:exp[eé]rience|minimum\s+(?:of\s+)?|at\s+least\s+)[^.\n]{0,30}?|minimum\s+|au\s+moins\s+|>=|≥\s*)(\d{1,2})\s*\+?\s*(?:an(?:\(s\)|s)?|years?|yrs?)\b|\b(\d{1,2})\s*\+?\s*(?:an(?:\(s\)|s)?|years?|yrs?)\s*(?:et\s+plus|minimum|mini|d['’]exp|[^.\n]{0,35}?\bexperience\b|\(?\s*(?:requis[e]?|exig[eé]e?|souhait[eé]e?|obligatoire|indispensable|appr[eé]ci[eé]e?|required)\s*\)?)/i);
  if (singleM) {
    const v = parseInt(singleM[1] || singleM[2], 10);
    if (v <= 15) bodyVal = bodyVal === null ? v : Math.max(bodyVal, v);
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
  return typeof flagExp === "number" && flagExp <= 15 ? flagExp : null;
}

export function formatOfferExperience(o: Offer): string {
  const raw = typeof o.experience_req === "string" ? o.experience_req.trim() : "";
  const rawNumM = raw.match(/(\d+)/);
  const rawTooHigh = rawNumM ? parseInt(rawNumM[1], 10) > 15 : false;
  if (raw && raw !== "[object Object]" && !rawTooHigh) return raw;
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

export function getOfferApplicationDeadline(o: Offer): string | null {
  const raw = decodeAndStripHtml(`${o.summary || ""}\n${(o.details_snippet || "").slice(0, 6000)}`);
  const rx =
    /(?:au\s+plus\s+tard\s+le|date\s+limite(?:\s+de\s+candidature)?|cl[oô]ture(?:\s+des\s+candidatures)?|postul(?:er|ez)\s+avant\s+le|candidatures?\s+avant\s+le|apply\s+by|closing\s+date|application\s+deadline)\s*[:\-]?\s*(\d{1,2}[./\-]\d{1,2}[./\-]\d{2,4}|\d{1,2}\s+(?:janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre|jan\.?|feb\.?|mar\.?|apr\.?|may|jun\.?|jul\.?|aug\.?|sep\.?|oct\.?|nov\.?|dec\.?)(?:\s+\d{4})?)/i;
  const m = raw.match(rx);
  if (!m) return null;
  const token = m[1].trim();
  const numM = token.match(/^(\d{1,2})[./\-](\d{1,2})[./\-](\d{2,4})$/);
  if (numM) {
    const d = parseInt(numM[1], 10);
    const mo = parseInt(numM[2], 10);
    const y = numM[3].length === 2 ? 2000 + parseInt(numM[3], 10) : parseInt(numM[3], 10);
    const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `${d} ${months[mo - 1]} ${y}`;
    }
  }
  return token;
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
  [/jobleads\./i, "JobLeads"],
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

