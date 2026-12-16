import type { Offer, SearchAlert, UserProfile } from "@/types";
import { ALL_CONTRACTS, ALL_METIER_KEYS } from "../taxonomy.ts";
import { _LEARNED_COMPANY_ALIASES, _normLearnedAliasKey, cleanCompanyName, getCompanyGroupInfo, inferCompanyFromOffer } from "./company.ts";
import { normalizeForDedupe } from "./text.ts";
import { getOfferMode, parseOfferFlags } from "./flags.ts";
import {
  WEEKLY_HOURS_MAX,
  WEEKLY_HOURS_MIN,
  getOfferCompensation,
  getOfferWeeklyHours,
  offerMatchesDuration,
  parseWeeklyHoursRange,
} from "./compensation.ts";
import { offerMatchesLocation, offerMatchesTransit } from "./address.ts";
import {
  expandLegacyMetierKeys,
  getContractBadgeInfo,
  getOfferCompanyType,
  getOfferFingerprint,
  getOfferMinExperienceYears,
  getOfferStartDate,
  getOfferTags,
  getOfferWorkTime,
  getWordBoundaryRe,
  isOfferHiddenFromActive,
  isRqthReserved,
  matchesCertFilter,
  matchesDiplomaFilter,
  matchesLangFilter,
  matchesLicenseFilter,
  normalizeDiplomaFilter,
  normalizeLangFilter,
  normalizeLicenseFilter,
  offerMatchesStartDate,
} from "./tags.ts";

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
      const hay = `${o.title || ""} ${o.company || ""} ${cleanCompanyName(o.company)} ${inferCompanyFromOffer(o)} ${o.prospect_match?.name || ""} ${o.summary || ""} ${o.metier || ""} ${o.details_snippet || ""} ${o.skills_req || ""} ${o.education || ""} ${o.experience_req || ""} ${o.certifications || ""} ${o.notes || ""}`;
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
    const mergedFlags = { ...parseOfferFlags(loser), ...parseOfferFlags(winner) };
    return {
      ...winner,
      offer_flags: Object.keys(mergedFlags).length ? JSON.stringify(mergedFlags) : winner.offer_flags,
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
      if (compA.length >= 6 && compB.length >= 6 && (compA.includes(compB) || compB.includes(compA))) return true;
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

