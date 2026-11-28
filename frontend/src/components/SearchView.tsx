import { useEffect, useMemo, useState } from "react";
import {
  BellPlus,
  Briefcase,
  ChevronDown,
  Filter,
  MapPin,
  RotateCcw,
  Search,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsList, TabsTrigger } from "@/components/animate-ui/components/animate/tabs";
import {
  Collapsible,
  CollapsibleContent,
} from "@/components/animate-ui/primitives/radix/collapsible";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import { SlidingNumber } from "@/components/animate-ui/primitives/texts/sliding-number";
import { CrmCard, type CrmItem } from "@/components/CrmCard";
import { OfferCard } from "@/components/OfferCard";
import {
  ALL_METIER_KEYS,
  CRM_STATUS_LIST,
  getContractBadgeInfo,
  getContractFit,
  getOfferAgeDays,
  getOfferCompanyType,
  getOfferExperience,
  getOfferMode,
  getOfferTags,
  getOfferWeeklyHours,
  getOfferWorkTime,
  JOB_TAXONOMY,
  parseCompensation,
} from "@/lib/radar";
import { cn } from "@/lib/utils";
import { fetchUserSettings, saveSearchAlertsApi } from "@/lib/api";
import type {
  CrmSortBy,
  CrmTargetType,
  MarketSortBy,
  NetworkContact,
  Offer,
  Prospect,
  SearchAlert,
  SearchScope,
} from "@/types";

interface SearchViewProps {
  scope: SearchScope;
  onScopeChange: (s: SearchScope) => void;
  searchQ: string;
  onSearchQChange: (v: string) => void;
  searchLocation: string;
  onSearchLocationChange: (v: string) => void;
  searchRadius: string;
  onSearchRadiusChange: (v: string) => void;
  onTriggerSearch: () => void;

  // CRM Data & Filters
  prospects: Prospect[];
  network: NetworkContact[];
  crmStatus: string;
  onCrmStatusChange: (v: string) => void;
  crmSize: string;
  onCrmSizeChange: (v: string) => void;
  crmMinScore: number;
  onCrmMinScoreChange: (v: number) => void;
  crmHasEmail: boolean;
  onCrmHasEmailChange: (v: boolean) => void;
  crmTargetType: CrmTargetType;
  onCrmTargetTypeChange: (v: CrmTargetType) => void;
  crmSortBy: CrmSortBy;
  onCrmSortByChange: (v: CrmSortBy) => void;
  isStarred: (item: CrmItem) => boolean;
  onToggleStar: (item: CrmItem) => void;
  onCrmStatusUpdate: (item: CrmItem, st: string) => Promise<void>;
  onCrmSaveNotes: (item: CrmItem, notes: string) => Promise<void>;
  onCrmMarkSent: (item: CrmItem) => Promise<void>;

  // Market Data & Actions
  offers: Offer[];
  totalOffersCount: number;
  marketSortBy: MarketSortBy;
  onMarketSortByChange: (v: MarketSortBy) => void;
  appliedAlert?: SearchAlert | null;
  onDismissOffer: (offer: Offer) => void;
  onToggleOfferStatus: (offer: Offer, targetStatus: "sauvegardé" | "postulé") => void;
}

const ALL_CONTRACTS = ["freelance", "cdi", "cdd", "interim", "alternance", "stage"];
const CONTRACT_LABELS: Record<string, string> = {
  freelance: "Freelance",
  cdi: "CDI",
  cdd: "CDD",
  interim: "Intérim",
  alternance: "Alternance",
  stage: "Stage",
};
const ALL_MODES = ["remote", "hybrid", "onsite"];
const ALL_EXPERIENCES = ["junior", "mid", "senior"];
const ALL_COMPANY_TYPES = ["startup", "agence", "grand_groupe", "pme"];

export function SearchView(props: SearchViewProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 767px)").matches : false
  );
  const [cityDropdownOpen, setCityDropdownOpen] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const [crmLimit, setCrmLimit] = useState(40);
  const [marketLimit, setMarketLimit] = useState(40);

  // CRM local filters
  const [crmSelectedContracts, setCrmSelectedContracts] = useState<string[]>(["freelance", "cdi", "cdd"]);

  // Market local filters
  const [marketContracts, setMarketContracts] = useState<string[]>(ALL_CONTRACTS);
  const [marketModes, setMarketModes] = useState<string[]>(ALL_MODES);
  const [marketMetiers, setMarketMetiers] = useState<string[]>(ALL_METIER_KEYS);
  const [marketExperiences, setMarketExperiences] = useState<string[]>(ALL_EXPERIENCES);
  const [marketCompanyTypes, setMarketCompanyTypes] = useState<string[]>(ALL_COMPANY_TYPES);
  const [marketScoreMin, setMarketScoreMin] = useState(0);
  const [marketTjmMin, setMarketTjmMin] = useState(0);
  const [marketScreenType, setMarketScreenType] = useState("all");
  const [marketSalaryMin, setMarketSalaryMin] = useState(0);
  const [marketShiftType, setMarketShiftType] = useState("all");
  const [marketDiploma, setMarketDiploma] = useState("all");
  const [marketLang, setMarketLang] = useState("all");
  const [marketLicense, setMarketLicense] = useState("all");
  const [marketSource, setMarketSource] = useState("all");
  const [marketStatus, setMarketStatus] = useState("all");
  const [marketDatePosted, setMarketDatePosted] = useState("all");
  const [marketWorkTime, setMarketWorkTime] = useState("all");
  const [marketWeeklyHours, setMarketWeeklyHours] = useState("all");

  useEffect(() => {
    const al = props.appliedAlert;
    if (!al) return;
    if (al.contracts?.length) setMarketContracts(al.contracts);
    if (al.modes?.length) setMarketModes(al.modes);
    setMarketScreenType(al.screen_type || "all");
    setMarketWorkTime(al.work_time || "all");
    setMarketWeeklyHours(al.weekly_hours || "all");
    setMarketShiftType(al.shift_type || "all");
    setMarketLang(al.lang || "all");
    setMarketLicense(al.license || "all");
    setMarketSalaryMin(al.min_salary ?? 0);
    setMarketScoreMin(al.min_score ?? 0);
  }, [props.appliedAlert]);

  const handleSaveCurrentAlert = async () => {
    const q = props.searchQ.trim();
    const city = props.searchLocation.trim();
    const name = `${q || "Toutes offres"} · ${city || "Partout"}`;
    const newAlert: SearchAlert = {
      id: `alert_${Date.now()}`,
      name,
      query: q,
      city,
      radius: props.searchRadius,
      contracts: marketContracts,
      modes: marketModes,
      screen_type: marketScreenType as SearchAlert["screen_type"],
      work_time: marketWorkTime as SearchAlert["work_time"],
      weekly_hours: marketWeeklyHours,
      shift_type: marketShiftType as SearchAlert["shift_type"],
      lang: marketLang as SearchAlert["lang"],
      license: marketLicense as SearchAlert["license"],
      min_salary: marketSalaryMin,
      min_score: marketScoreMin,
      frequency: "daily",
      enabled: true,
      created_at: new Date().toISOString(),
    };
    try {
      const settings = await fetchUserSettings();
      const next = [newAlert, ...(settings?.alerts || [])];
      const res = await saveSearchAlertsApi(next);
      if (res?.ok) toast.success(`Alerte « ${name} » enregistrée !`);
      else toast.error("Erreur lors de la sauvegarde de l'alerte");
    } catch {
      toast.error("Erreur lors de l'enregistrement de l'alerte");
    }
  };

  const toggleArrayItem = (arr: string[], item: string, setter: (next: string[]) => void) => {
    setter(arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item]);
  };

  // CRM Filtering & Sorting
  const crmResults = useMemo(() => {
    const matchingProspects = props.prospects.filter((item) => {
      if (crmSelectedContracts.length === 0 || crmSelectedContracts.length === 3) return true;
      const fit = getContractFit(item, true);
      if (fit.label.includes("Poste")) {
        return crmSelectedContracts.includes("freelance") || crmSelectedContracts.includes("cdi");
      }
      return crmSelectedContracts.includes(fit.type);
    });

    const matchingNetwork = props.network.filter(() => {
      if (crmSelectedContracts.length === 0 || crmSelectedContracts.length === 3) return true;
      return crmSelectedContracts.includes("freelance");
    });

    const seen = new Set<string>();
    const dedupedAll: CrmItem[] = [];
    for (const p of matchingProspects) {
      const k = (p.siren || p.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (k) seen.add(k);
      dedupedAll.push({ ...p, _kind: "client" });
    }
    for (const n of matchingNetwork) {
      const k = (n.company || n.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!seen.has(k)) {
        if (k) seen.add(k);
        dedupedAll.push({ ...n, _kind: "esn" });
      }
    }

    let list: CrmItem[] =
      props.crmTargetType === "clients"
        ? matchingProspects.map((p) => ({ ...p, _kind: "client" }))
        : props.crmTargetType === "esn"
          ? matchingNetwork.map((n) => ({ ...n, _kind: "esn" }))
          : dedupedAll;

    const selectedSt = props.crmStatus.toLowerCase();
    const isExplicitArchive =
      selectedSt.includes("blacklist") || selectedSt.includes("archiv") || selectedSt.includes("refus");
    const activeCount = dedupedAll.filter((it) => {
      const s = (it.status || "").toLowerCase();
      return isExplicitArchive || (!s.includes("blacklist") && !s.includes("archiv") && !s.includes("refus"));
    }).length;

    if (props.crmSortBy === "recent") {
      list = [...list].sort((a, b) =>
        (b.updated_at || "1970").localeCompare(a.updated_at || "1970")
      );
    } else if (props.crmSortBy === "name") {
      list = [...list].sort((a, b) => {
        const na = a._kind === "client" ? a.name : a.company || a.name;
        const nb = b._kind === "client" ? b.name : b.company || b.name;
        return (na || "").localeCompare(nb || "", "fr", { sensitivity: "base" });
      });
    } else {
      list = [...list].sort((a, b) => (b.score || 0) - (a.score || 0));
    }

    return { list, activeCount };
  }, [
    props.prospects,
    props.network,
    crmSelectedContracts,
    props.crmTargetType,
    props.crmStatus,
    props.crmSortBy,
  ]);

  // Unique sources from offers
  const availableSources = useMemo(() => {
    const s = new Set<string>();
    props.offers.forEach((o) => {
      if (o.source) s.add(o.source);
    });
    return Array.from(s).sort();
  }, [props.offers]);

  // Cities with active offers for autocomplete (strictly real cities/addresses)
  const availableCities = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    const ignored = new Set([
      "france", "remote", "télétravail", "teletravail", "full remote", "non précisé",
      "partout", "emea", "apac", "worldwide", "europe", "maroc", "tunisie", "brésil", "indonésie", "ukraine",
    ]);
    const junkRe = /\b(designer|product|ux|ui|manager|senior|junior|level|ajouter|favoris|candidature|recruteur|cdi|cdd|freelance|t[eé]l[eé]travail|remote|mission|worldwide|emea|apac|offre|suivi|paywalls|growth|brand|visual|connect)\b|[€%@]|[\u{1F300}-\u{1FAFF}]/iu;
    const validCityRe = /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’\-\s]{1,30}$/;

    const toTitleCity = (s: string) =>
      s
        .toLowerCase()
        .replace(/(^|[\s\-'])([a-zà-ÿ])/g, (_, sep, ch) => sep + ch.toUpperCase())
        .replace(/\b(Sur|Du|De|Des|La|Le|Les|En)\b/g, (w) => w.toLowerCase());

    for (const o of props.offers) {
      if (o.status === "rejeté" || o.status === "expiré") continue;
      const raw = (o.location || o.city || "").trim();
      if (!raw || raw.length > 60 || junkRe.test(raw)) continue;

      let clean = raw
        .replace(/,\s*france$/i, "")
        .replace(/\([^)]*\)/g, "")
        .replace(/\b\d{5}\b/g, "")
        .split(/[,·/]|\s+[–-]\s+/)[0]
        .replace(/\s+/g, " ")
        .trim();

      if (!clean || !validCityRe.test(clean) || ignored.has(clean.toLowerCase()) || junkRe.test(clean)) {
        const fallbackCity = (o.city || "").trim();
        if (!fallbackCity || !validCityRe.test(fallbackCity) || ignored.has(fallbackCity.toLowerCase())) continue;
        clean = fallbackCity;
      }

      const key = clean.toLowerCase();
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, { label: toTitleCity(clean), count: 1 });
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [props.offers]);

  const citySuggestions = useMemo(() => {
    const term = props.searchLocation.trim().toLowerCase();
    if (!term) return availableCities.slice(0, 12);
    return availableCities
      .filter((c) => c.label.toLowerCase().includes(term))
      .slice(0, 12);
  }, [availableCities, props.searchLocation]);

  // Market Filtering & Sorting
  const filteredOffers = useMemo(() => {
    const q = props.searchQ.toLowerCase().trim();
    const cityInput = props.searchLocation.toLowerCase().trim();
    const radiusSelect = props.searchRadius;

    const seenUrls = new Set<string>();
    const seenFp = new Set<string>();
    const unique: Offer[] = [];

    for (const o of props.offers) {
      if (seenUrls.has(o.url)) continue;
      seenUrls.add(o.url);
      const fp = `${(o.title || "").toLowerCase().replace(/[^a-z0-9]/g, "")}|${(o.company || "").toLowerCase().replace(/[^a-z0-9]/g, "")}`;
      if (fp.length > 5 && seenFp.has(fp)) continue;
      if (fp.length > 5) seenFp.add(fp);
      unique.push(o);
    }

    const filtered = unique.filter((o) => {
      const status = (o.status || "nouveau").toLowerCase();
      const isExp = status === "expiré" || status === "archivé";
      const ageDays = getOfferAgeDays(o);
      const isAgeExp = ageDays !== null && ageDays > 45;

      if (marketStatus === "expiré") {
        if (!isExp && !isAgeExp) return false;
      } else {
        if (isExp || isAgeExp) return false;
        if (marketStatus !== "all" && status !== marketStatus) return false;
      }

      const mode = getOfferMode(o);
      const rawLoc = (o.location || "").trim();
      const isGenericLoc = !rawLoc || ["france", "remote", "télétravail", "full remote"].includes(rawLoc.toLowerCase());
      const primaryLoc = (isGenericLoc ? (o.city || rawLoc) : rawLoc).toLowerCase();
      const fullGeoText = `${primaryLoc} ${o.title || ""}`.toLowerCase();

      if (cityInput && radiusSelect !== "all") {
        if (cityInput === "nice" || cityInput === "06000") {
          const patterns: Record<string, RegExp> = {
            exact: /\bnice\b|06000|06100|06200|06300|a[eé]roport\s*nice/i,
            "10": /\bnice\b|saint[- ]laurent|cagnes|villefranche|beaulieu|\beze\b|carros|trinit[eé]|06000|06100|06200|06300/i,
            "25": /\bnice\b|cannes|antibes|grasse|monaco|menton|cagnes|saint[- ]laurent|valbonne|sophia|biot|mougins|villeneuve|vence|vallauris|06\d{3}/i,
            "50": /\bnice\b|cannes|antibes|grasse|monaco|menton|mandelieu|cagnes|valbonne|sophia|06\d{3}/i,
            "100": /\bnice\b|cannes|antibes|monaco|toulon|fr[eé]jus|draguignan|hy[eè]res|06\d{3}|83\d{3}/i,
          };
          if (!(patterns[radiusSelect] || patterns.exact).test(fullGeoText)) return false;
        } else if (cityInput === "pons" || cityInput === "17800") {
          if (radiusSelect === "exact" && /villars[- ]en[- ]pons/i.test(fullGeoText)) return false;
          const patterns: Record<string, RegExp> = {
            exact: /\bpons\b|17800/i,
            "10": /\bpons\b|17800|villars[- ]en[- ]pons|jazennes|bougneau|biron|marignac|mosnac|saint[- ]l[eé]ger|fl[eé]ac/i,
            "25": /\bpons\b|17800|villars[- ]en[- ]pons|saintes|17100|cognac|16100|jonzac|17500|g[eé]mozac|17260|p[eé]rignac|archiac|ch[aâ]teaubernard/i,
            "50": /\bpons\b|saintes|cognac|jonzac|royan|angoul[eê]me|rochefort|barbezieux|saujon|17\d{3}|16\d{3}/i,
            "100": /\bpons\b|saintes|cognac|jonzac|royan|angoul[eê]me|rochefort|la rochelle|niort|bordeaux|17\d{3}|16\d{3}|33\d{3}|79\d{3}|charente/i,
          };
          if (!(patterns[radiusSelect] || patterns.exact).test(fullGeoText)) return false;
        } else {
          // Toute autre ville saisie : filtrage réel par nom de ville (et département si rayon >= 50)
          const matchesCity = fullGeoText.includes(cityInput);
          if (!matchesCity) {
            if (radiusSelect === "50" || radiusSelect === "100") {
              const deptMatch = cityInput.match(/^(\d{2})/);
              if (!deptMatch || !fullGeoText.includes(deptMatch[1])) return false;
            } else {
              return false;
            }
          }
        }
      }

      if ((o.score || 0) < marketScoreMin) return false;

      const cInfo = getContractBadgeInfo(o);
      if (marketContracts.length > 0 && marketContracts.length < ALL_CONTRACTS.length) {
        if (!marketContracts.includes(cInfo.key)) return false;
      }

      if (marketModes.length > 0 && marketModes.length < ALL_MODES.length) {
        if (!marketModes.includes(mode)) return false;
      }

      const tagsInfo = getOfferTags(o);
      if (marketMetiers.length > 0 && marketMetiers.length < ALL_METIER_KEYS.length) {
        if (!tagsInfo.metierTags.some((m) => marketMetiers.includes(m.key))) return false;
      }

      if (marketExperiences.length > 0 && marketExperiences.length < ALL_EXPERIENCES.length) {
        const exp = getOfferExperience(o);
        if (exp !== "all" && !marketExperiences.includes(exp)) return false;
      }

      if (marketCompanyTypes.length > 0 && marketCompanyTypes.length < ALL_COMPANY_TYPES.length) {
        if (!marketCompanyTypes.includes(getOfferCompanyType(o))) return false;
      }

      if (marketScreenType !== "all" && tagsInfo.screenKey !== marketScreenType) return false;

      const comp = parseCompensation(o.rate);
      if (marketTjmMin > 0) {
        if (!comp || (comp.tjm && comp.tjm < marketTjmMin)) return false;
      }
      if (marketSalaryMin > 0) {
        if (!comp || !comp.annual || comp.annual < marketSalaryMin) return false;
      }

      if (marketShiftType === "day" && tagsInfo.isNight) return false;
      if (marketShiftType === "night" && !tagsInfo.isNight) return false;
      if (marketDiploma !== "all" && tagsInfo.diplomaKey !== marketDiploma) return false;
      if (marketLang !== "all" && tagsInfo.langKey !== marketLang) return false;
      if (marketLicense !== "all" && tagsInfo.licenseKey !== marketLicense) return false;
      if (marketSource !== "all" && !(o.source || "").toLowerCase().includes(marketSource)) return false;

      if (marketDatePosted !== "all") {
        const maxDays = parseInt(marketDatePosted, 10);
        if (ageDays !== null && ageDays > maxDays) return false;
      }
      if (marketWorkTime !== "all" && getOfferWorkTime(o) !== marketWorkTime) return false;
      if (marketWeeklyHours !== "all") {
        const hrs = getOfferWeeklyHours(o);
        if (hrs === null) return false;
        if (marketWeeklyHours === "lte20" && hrs > 20) return false;
        if (marketWeeklyHours === "21_30" && (hrs < 21 || hrs > 30)) return false;
        if (marketWeeklyHours === "35" && (hrs < 31 || hrs > 38)) return false;
        if (marketWeeklyHours === "gte39" && hrs < 39) return false;
      }

      if (q) {
        const hay = `${o.title || ""} ${o.company || ""} ${o.prospect_match?.name || ""} ${o.summary || ""} ${o.metier || ""}`.toLowerCase();
        if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
      }

      return true;
    });

    if (props.marketSortBy === "recent") {
      filtered.sort((a, b) =>
        (b.first_seen_at || b.published || "").localeCompare(a.first_seen_at || a.published || "")
      );
    } else if (props.marketSortBy === "rate") {
      filtered.sort((a, b) => {
        const ca = parseCompensation(a.rate);
        const cb = parseCompensation(b.rate);
        const va = ca ? ca.annual || (ca.hourly ? ca.hourly * 1820 : 0) : 0;
        const vb = cb ? cb.annual || (cb.hourly ? cb.hourly * 1820 : 0) : 0;
        return vb - va;
      });
    } else if (props.marketSortBy === "name") {
      filtered.sort((a, b) => (a.company || "").localeCompare(b.company || "", "fr", { sensitivity: "base" }));
    } else {
      filtered.sort((a, b) => (b.score || 0) - (a.score || 0));
    }

    return filtered;
  }, [
    props.offers,
    props.searchQ,
    props.searchLocation,
    props.searchRadius,
    props.marketSortBy,
    marketStatus,
    marketScoreMin,
    marketContracts,
    marketModes,
    marketMetiers,
    marketExperiences,
    marketCompanyTypes,
    marketScreenType,
    marketTjmMin,
    marketSalaryMin,
    marketShiftType,
    marketDiploma,
    marketLang,
    marketLicense,
    marketSource,
    marketDatePosted,
    marketWorkTime,
    marketWeeklyHours,
  ]);

  // Active filter count for the active scope
  const crmFilterCount = useMemo(() => {
    let c = 0;
    if (props.crmStatus && props.crmStatus !== "actifs") c++;
    if (props.crmSize) c++;
    if (props.crmMinScore > 0) c++;
    if (props.crmHasEmail) c++;
    if (props.crmTargetType !== "all") c++;
    if (crmSelectedContracts.length > 0 && crmSelectedContracts.length < 3) c++;
    return c;
  }, [props.crmStatus, props.crmSize, props.crmMinScore, props.crmHasEmail, props.crmTargetType, crmSelectedContracts]);

  const marketFilterCount = useMemo(() => {
    let c = 0;
    if (marketContracts.length > 0 && marketContracts.length < ALL_CONTRACTS.length) c++;
    if (marketModes.length > 0 && marketModes.length < ALL_MODES.length) c++;
    if (marketMetiers.length > 0 && marketMetiers.length < ALL_METIER_KEYS.length) c++;
    if (marketExperiences.length > 0 && marketExperiences.length < ALL_EXPERIENCES.length) c++;
    if (marketCompanyTypes.length > 0 && marketCompanyTypes.length < ALL_COMPANY_TYPES.length) c++;
    if (marketScoreMin > 0) c++;
    if (marketTjmMin > 0) c++;
    if (marketScreenType !== "all") c++;
    if (marketSalaryMin > 0) c++;
    if (marketShiftType !== "all") c++;
    if (marketDiploma !== "all") c++;
    if (marketLang !== "all") c++;
    if (marketLicense !== "all") c++;
    if (marketSource !== "all") c++;
    if (marketStatus !== "all") c++;
    if (marketDatePosted !== "all") c++;
    if (marketWorkTime !== "all") c++;
    if (marketWeeklyHours !== "all") c++;
    return c;
  }, [
    marketContracts,
    marketModes,
    marketMetiers,
    marketExperiences,
    marketCompanyTypes,
    marketScoreMin,
    marketTjmMin,
    marketScreenType,
    marketSalaryMin,
    marketShiftType,
    marketDiploma,
    marketLang,
    marketLicense,
    marketSource,
    marketStatus,
    marketDatePosted,
    marketWorkTime,
    marketWeeklyHours,
  ]);

  const activeFilterCount = props.scope === "crm" ? crmFilterCount : marketFilterCount;

  const resetActiveFilters = () => {
    if (props.scope === "crm") {
      props.onCrmStatusChange("");
      props.onCrmSizeChange("");
      props.onCrmMinScoreChange(0);
      props.onCrmHasEmailChange(false);
      props.onCrmTargetTypeChange("all");
      props.onCrmSortByChange("score");
      setCrmSelectedContracts(["freelance", "cdi", "cdd"]);
    } else {
      setMarketContracts(ALL_CONTRACTS);
      setMarketModes(ALL_MODES);
      setMarketMetiers(ALL_METIER_KEYS);
      setMarketExperiences(ALL_EXPERIENCES);
      setMarketCompanyTypes(ALL_COMPANY_TYPES);
      setMarketScoreMin(0);
      setMarketTjmMin(0);
      setMarketScreenType("all");
      setMarketSalaryMin(0);
      setMarketShiftType("all");
      setMarketDiploma("all");
      setMarketLang("all");
      setMarketLicense("all");
      setMarketSource("all");
      setMarketStatus("all");
      setMarketDatePosted("all");
      setMarketWorkTime("all");
      setMarketWeeklyHours("all");
      props.onMarketSortByChange("score");
    }
  };

  return (
    <div className="space-y-5">
      {/* Unified Hero Search Card */}
      <Card className="gap-4 p-4 sm:p-5">
        <div className="grid gap-2.5 md:grid-cols-[1.5fr_1.15fr_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={props.searchQ}
              onChange={(e) => props.onSearchQChange(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && props.onTriggerSearch()}
              placeholder="Rechercher une entreprise, métier, compétence, secteur..."
              className="h-10 pl-9 text-sm"
            />
          </div>

          <div className="relative">
            <div className="flex h-10 items-center rounded-md border border-input bg-background shadow-2xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
              <MapPin className="ml-3 h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                type="search"
                value={props.searchLocation}
                onFocus={() => setCityDropdownOpen(true)}
                onBlur={() => setTimeout(() => setCityDropdownOpen(false), 150)}
                onChange={(e) => {
                  props.onSearchLocationChange(e.target.value);
                  setCityDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    setCityDropdownOpen(false);
                    props.onTriggerSearch();
                  } else if (e.key === "Escape") {
                    setCityDropdownOpen(false);
                  }
                }}
                placeholder="Ville ou région"
                className="min-w-0 flex-1 bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground"
                autoComplete="off"
              />
              <span className="h-5 w-px shrink-0 bg-border" />
              <select
                value={props.searchRadius}
                onChange={(e) => props.onSearchRadiusChange(e.target.value)}
                title="Rayon de recherche"
                aria-label="Rayon de recherche"
                className="h-full shrink-0 cursor-pointer rounded-r-md bg-transparent px-2.5 text-xs font-medium text-muted-foreground outline-none hover:text-foreground"
              >
                <option value="exact">Ville exacte</option>
                <option value="10">+ 10 km</option>
                <option value="25">+ 25 km</option>
                <option value="50">+ 50 km</option>
                <option value="100">+ 100 km</option>
                <option value="all">Toute la France</option>
              </select>
            </div>
            {cityDropdownOpen && citySuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-lg border bg-popover p-1 shadow-lg">
                {citySuggestions.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      props.onSearchLocationChange(c.label);
                      setCityDropdownOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground"
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                      {c.label}
                    </span>
                    <Badge variant="secondary" className="h-4 px-1.5 text-[10px] tabular-nums">
                      {c.count}
                    </Badge>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <RippleButton type="button" onClick={props.onTriggerSearch} className="h-10 flex-1 px-5 text-sm font-medium">
              Rechercher
              <RippleButtonRipples />
            </RippleButton>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={handleSaveCurrentAlert}
              title="Enregistrer cette recherche comme alerte"
              aria-label="Enregistrer cette recherche comme alerte"
              className="h-10 w-10 shrink-0"
            >
              <BellPlus className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Full-Container 50/50 Tabs (Entreprises & Annonces) */}
        <Tabs value={props.scope} onValueChange={(v) => props.onScopeChange(v as SearchScope)}>
          <TabsList className="grid h-11 w-full grid-cols-2 p-1">
            <TabsTrigger value="crm" className="gap-2 text-sm font-medium">
              <Users className="h-4 w-4" />
              <span>Entreprises</span>
              <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
                <SlidingNumber number={crmResults.activeCount} />
              </Badge>
            </TabsTrigger>
            <TabsTrigger value="market" className="gap-2 text-sm font-medium">
              <Briefcase className="h-4 w-4" />
              <span>Annonces</span>
              <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
                <SlidingNumber number={filteredOffers.length || props.totalOffersCount} />
              </Badge>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Harmonized Scope Toolbar (Filters + Reset + Sort) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={drawerOpen ? "secondary" : "outline"}
              size="sm"
              className="h-8 gap-2 text-xs"
              onClick={() => setDrawerOpen((o) => !o)}
            >
              <Filter className="h-3.5 w-3.5" />
              <span>Filtres</span>
              {activeFilterCount > 0 && (
                <Badge className="h-4 min-w-4 px-1 text-[10px]">{activeFilterCount}</Badge>
              )}
              <ChevronDown
                className={cn("h-3.5 w-3.5 transition-transform", drawerOpen && "rotate-180")}
              />
            </Button>

            {activeFilterCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                onClick={resetActiveFilters}
              >
                <RotateCcw className="h-3 w-3" />
                Effacer filtres
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs">
            {props.scope === "crm" ? (
              <select
                value={props.crmSortBy}
                onChange={(e) => props.onCrmSortByChange(e.target.value as CrmSortBy)}
                className="h-8 rounded-md border bg-background px-2.5 text-xs font-medium outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="score">Pertinence</option>
                <option value="recent">Dernière action</option>
                <option value="name">Nom (A-Z)</option>
              </select>
            ) : (
              <select
                value={props.marketSortBy}
                onChange={(e) => props.onMarketSortByChange(e.target.value as MarketSortBy)}
                className="h-8 rounded-md border bg-background px-2.5 text-xs font-medium outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="score">Pertinence</option>
                <option value="recent">Plus récentes</option>
                <option value="rate">Rémunération / TJM</option>
                <option value="name">Entreprise (A-Z)</option>
              </select>
            )}
          </div>
        </div>

        {/* Filter Drawer (Desktop Collapsible / Mobile Bottom Sheet) */}
        {isMobile ? (
          drawerOpen && (
            <div
              className="fixed inset-0 z-50 flex flex-col justify-end bg-black/45 backdrop-blur-xs"
              onClick={() => setDrawerOpen(false)}
            >
              <div
                className="flex max-h-[85vh] flex-col rounded-t-2xl border-t bg-background shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex flex-col items-center border-b px-4 pb-3 pt-2.5">
                  <span className="mb-2 h-1 w-10 rounded-full bg-muted-foreground/30" />
                  <div className="flex w-full items-center justify-between">
                    <span className="text-sm font-semibold">Filtres</span>
                    <div className="flex items-center gap-2">
                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={resetActiveFilters}
                          className="text-xs font-medium text-muted-foreground hover:text-foreground"
                        >
                          Réinitialiser
                        </button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setDrawerOpen(false)}
                        aria-label="Fermer les filtres"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
                <div className="overflow-y-auto px-4 py-3">
                  {props.scope === "crm" ? (
              <div className="grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-2.5 rounded-lg border bg-muted/30 p-3 text-xs">
                  <div className="font-semibold text-foreground">Statut & Contact</div>
                  <select
                    value={props.crmStatus}
                    onChange={(e) => props.onCrmStatusChange(e.target.value)}
                    className="h-8 w-full rounded-md border bg-background px-2.5 text-xs"
                  >
                    <option value="">Tous les statuts</option>
                    <option value="actifs">✨ Cibles actives</option>
                    {CRM_STATUS_LIST.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <label className="flex cursor-pointer items-center gap-2 pt-1">
                    <Checkbox
                      checked={props.crmHasEmail}
                      onCheckedChange={(v) => props.onCrmHasEmailChange(Boolean(v))}
                    />
                    <span>Contact direct email disponible</span>
                  </label>
                </div>

                <div className="space-y-2.5 rounded-lg border bg-muted/30 p-3 text-xs">
                  <div className="font-semibold text-foreground">Profil & Type de cible</div>
                  <select
                    value={props.crmSize}
                    onChange={(e) => props.onCrmSizeChange(e.target.value)}
                    className="h-8 w-full rounded-md border bg-background px-2.5 text-xs"
                  >
                    <option value="">Toutes les tailles</option>
                    <option value="micro">1 à 9 sal. (Micro / Studios)</option>
                    <option value="pme">10 à 49 sal. (PME / Startups)</option>
                    <option value="eti">50+ sal. (Scale-ups / ETI)</option>
                  </select>
                  <select
                    value={props.crmTargetType}
                    onChange={(e) => props.onCrmTargetTypeChange(e.target.value as CrmTargetType)}
                    className="h-8 w-full rounded-md border bg-background px-2.5 text-xs"
                  >
                    <option value="all">Toutes les cibles</option>
                    <option value="clients">Entreprises directes</option>
                    <option value="esn">ESN & Réseau</option>
                  </select>
                </div>

                <div className="space-y-2.5 rounded-lg border bg-muted/30 p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold text-foreground">
                    <span>Score minimum</span>
                    <Badge variant="secondary">{props.crmMinScore}+</Badge>
                  </div>
                  <Slider
                    min={0}
                    max={95}
                    step={5}
                    value={[props.crmMinScore]}
                    onValueChange={(v) => props.onCrmMinScoreChange(v[0] ?? 0)}
                  />
                  <div className="flex flex-wrap gap-2 pt-2">
                    {["freelance", "cdi", "cdd"].map((ct) => (
                      <label key={ct} className="flex cursor-pointer items-center gap-1.5">
                        <Checkbox
                          checked={crmSelectedContracts.includes(ct)}
                          onCheckedChange={() =>
                            toggleArrayItem(crmSelectedContracts, ct, setCrmSelectedContracts)
                          }
                        />
                        <span>{CONTRACT_LABELS[ct] ?? ct}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-xs">
                  <div className="font-semibold text-foreground">Contrats & Présence</div>
                  <div className="flex flex-wrap gap-2">
                    {ALL_CONTRACTS.map((ct) => (
                      <label key={ct} className="flex cursor-pointer items-center gap-1.5">
                        <Checkbox
                          checked={marketContracts.includes(ct)}
                          onCheckedChange={() =>
                            toggleArrayItem(marketContracts, ct, setMarketContracts)
                          }
                        />
                        <span>{CONTRACT_LABELS[ct] ?? ct}</span>
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2 border-t pt-2">
                    {[
                      { k: "remote", l: "Full Remote" },
                      { k: "hybrid", l: "Hybride" },
                      { k: "onsite", l: "Sur site" },
                    ].map((m) => (
                      <label key={m.k} className="flex cursor-pointer items-center gap-1.5">
                        <Checkbox
                          checked={marketModes.includes(m.k)}
                          onCheckedChange={() =>
                            toggleArrayItem(marketModes, m.k, setMarketModes)
                          }
                        />
                        <span>{m.l}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-xs">
                  <div className="font-semibold text-foreground">Métiers & Catégories</div>
                  <div className="max-h-36 space-y-2 overflow-y-auto pr-1">
                    {JOB_TAXONOMY.map((cat) => (
                      <div key={cat.category} className="space-y-1">
                        <div className="text-[11px] font-semibold text-muted-foreground">
                          {cat.categoryLabel}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {cat.subs.map((sub) => (
                            <label key={sub.key} className="flex cursor-pointer items-center gap-1.5">
                              <Checkbox
                                checked={marketMetiers.includes(sub.key)}
                                onCheckedChange={() =>
                                  toggleArrayItem(marketMetiers, sub.key, setMarketMetiers)
                                }
                              />
                              <span>{sub.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 rounded-lg border bg-muted/30 p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold text-foreground">
                    <span>Score min : {marketScoreMin}+</span>
                    <span>TJM min : {marketTjmMin > 0 ? `${marketTjmMin}€` : "Tous"}</span>
                  </div>
                  <Slider
                    min={0}
                    max={95}
                    step={5}
                    value={[marketScoreMin]}
                    onValueChange={(v) => setMarketScoreMin(v[0] ?? 0)}
                  />
                  <Slider
                    min={0}
                    max={900}
                    step={50}
                    value={[marketTjmMin]}
                    onValueChange={(v) => setMarketTjmMin(v[0] ?? 0)}
                  />
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <select
                      value={marketStatus}
                      onChange={(e) => setMarketStatus(e.target.value)}
                      className="h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="all">Tous statuts</option>
                      <option value="nouveau">Nouveau</option>
                      <option value="sauvegardé">Favoris</option>
                      <option value="postulé">Postulé</option>
                      <option value="expiré">Expirées</option>
                    </select>
                    <select
                      value={marketSource}
                      onChange={(e) => setMarketSource(e.target.value)}
                      className="h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="all">Toutes sources</option>
                      {availableSources.map((src) => (
                        <option key={src} value={src.toLowerCase()}>
                          {src}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={marketScreenType}
                      onChange={(e) => setMarketScreenType(e.target.value)}
                      className="h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="all">Écran : Tous</option>
                      <option value="screen">Avec écran</option>
                      <option value="noscreen">Sans écran</option>
                    </select>
                    <select
                      value={marketDatePosted}
                      onChange={(e) => setMarketDatePosted(e.target.value)}
                      className="h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="all">Toute date</option>
                      <option value="1">24 dernières heures</option>
                      <option value="7">7 derniers jours</option>
                      <option value="30">30 derniers jours</option>
                    </select>
                    <select
                      value={marketWorkTime}
                      onChange={(e) => setMarketWorkTime(e.target.value)}
                      className="h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="all">Temps : Tous</option>
                      <option value="fulltime">Temps plein</option>
                      <option value="parttime">Temps partiel</option>
                    </select>
                    <select
                      value={marketWeeklyHours}
                      onChange={(e) => setMarketWeeklyHours(e.target.value)}
                      className="h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="all">Heures/sem : Toutes</option>
                      <option value="lte20">≤ 20h / sem</option>
                      <option value="21_30">21h – 30h / sem</option>
                      <option value="35">35h / sem</option>
                      <option value="gte39">≥ 39h / sem</option>
                    </select>
                    <select
                      value={marketSalaryMin}
                      onChange={(e) => setMarketSalaryMin(Number(e.target.value))}
                      className="h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value={0}>Salaire : Tous</option>
                      <option value={30000}>≥ 30k € / an</option>
                      <option value={40000}>≥ 40k € / an</option>
                      <option value={50000}>≥ 50k € / an</option>
                      <option value={60000}>≥ 60k € / an</option>
                    </select>
                    <select
                      value={marketShiftType}
                      onChange={(e) => setMarketShiftType(e.target.value)}
                      className="h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="all">Horaires : Tous</option>
                      <option value="day">Journée</option>
                      <option value="night">Nuit / Décalés</option>
                    </select>
                    <select
                      value={marketDiploma}
                      onChange={(e) => setMarketDiploma(e.target.value)}
                      className="h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="all">Diplôme : Tous</option>
                      <option value="required">Diplôme requis</option>
                      <option value="nobook">Book / Portfolio</option>
                      <option value="neutral">Non précisé</option>
                    </select>
                    <select
                      value={marketLang}
                      onChange={(e) => setMarketLang(e.target.value)}
                      className="h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="all">Langue : Toutes</option>
                      <option value="fr">Français</option>
                      <option value="en">Anglais requis</option>
                    </select>
                    <select
                      value={marketLicense}
                      onChange={(e) => setMarketLicense(e.target.value)}
                      className="col-span-2 h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="all">Permis B : Indifférent</option>
                      <option value="required">Permis B requis</option>
                      <option value="no">Sans permis exigé</option>
                    </select>
                  </div>
                </div>
              </div>
            )}
                </div>
                <div className="border-t bg-background p-3">
                  <Button type="button" className="w-full" onClick={() => setDrawerOpen(false)}>
                    Voir les {props.scope === "crm" ? crmResults.list.length : filteredOffers.length} résultats
                  </Button>
                </div>
              </div>
            </div>
          )
        ) : (
          <Collapsible open={drawerOpen} onOpenChange={setDrawerOpen}>
            <CollapsibleContent className="pt-3">
              {props.scope === "crm" ? (
                <div className="grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Type de cible</label>
                    <select
                      value={props.crmTargetType}
                      onChange={(e) => props.onCrmTargetTypeChange(e.target.value as CrmTargetType)}
                      className="h-9 w-full rounded-md border bg-background px-2.5 text-xs"
                    >
                      <option value="all">Tout afficher (Clients + ESN)</option>
                      <option value="clients">Clients directs uniquement</option>
                      <option value="esn">ESN &amp; Cabinets (Réseau)</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Statut de suivi</label>
                    <select
                      value={props.crmStatus}
                      onChange={(e) => props.onCrmStatusChange(e.target.value)}
                      className="h-9 w-full rounded-md border bg-background px-2.5 text-xs"
                    >
                      <option value="">Actifs (hors refusés / archivés)</option>
                      {CRM_STATUS_LIST.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Taille d&apos;entreprise</label>
                    <select
                      value={props.crmSize}
                      onChange={(e) => props.onCrmSizeChange(e.target.value)}
                      className="h-9 w-full rounded-md border bg-background px-2.5 text-xs"
                    >
                      <option value="">Toutes tailles</option>
                      <option value="PME">PME / Start-up (10-249)</option>
                      <option value="ETI">ETI (250-4999)</option>
                      <option value="GE">Grand Groupe (5000+)</option>
                      <option value="TPE">TPE / Studio (&lt;10)</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span className="text-muted-foreground">Score min : {props.crmMinScore}+</span>
                      <label className="flex cursor-pointer items-center gap-1.5">
                        <Checkbox
                          checked={props.crmHasEmail}
                          onCheckedChange={(v) => props.onCrmHasEmailChange(Boolean(v))}
                        />
                        <span>E-mail requis</span>
                      </label>
                    </div>
                    <Slider
                      min={0}
                      max={95}
                      step={5}
                      value={[props.crmMinScore]}
                      onValueChange={(v) => props.onCrmMinScoreChange(v[0] ?? 0)}
                    />
                    <div className="flex flex-wrap gap-2 pt-2">
                      {["freelance", "cdi", "cdd"].map((ct) => (
                        <label key={ct} className="flex cursor-pointer items-center gap-1.5">
                          <Checkbox
                            checked={crmSelectedContracts.includes(ct)}
                            onCheckedChange={() =>
                              toggleArrayItem(crmSelectedContracts, ct, setCrmSelectedContracts)
                            }
                          />
                          <span>{CONTRACT_LABELS[ct] ?? ct}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-xs">
                    <div className="font-semibold text-foreground">Contrats &amp; Présence</div>
                    <div className="flex flex-wrap gap-2">
                      {ALL_CONTRACTS.map((ct) => (
                        <label key={ct} className="flex cursor-pointer items-center gap-1.5">
                          <Checkbox
                            checked={marketContracts.includes(ct)}
                            onCheckedChange={() =>
                              toggleArrayItem(marketContracts, ct, setMarketContracts)
                            }
                          />
                          <span>{CONTRACT_LABELS[ct] ?? ct}</span>
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2 border-t pt-2">
                      {[
                        { k: "remote", l: "Full Remote" },
                        { k: "hybrid", l: "Hybride" },
                        { k: "onsite", l: "Sur site" },
                      ].map((m) => (
                        <label key={m.k} className="flex cursor-pointer items-center gap-1.5">
                          <Checkbox
                            checked={marketModes.includes(m.k)}
                            onCheckedChange={() => toggleArrayItem(marketModes, m.k, setMarketModes)}
                          />
                          <span>{m.l}</span>
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2 border-t pt-2">
                      {[
                        { k: "junior", l: "Junior" },
                        { k: "mid", l: "Confirmé" },
                        { k: "senior", l: "Senior" },
                      ].map((ex) => (
                        <label key={ex.k} className="flex cursor-pointer items-center gap-1.5">
                          <Checkbox
                            checked={marketExperiences.includes(ex.k)}
                            onCheckedChange={() =>
                              toggleArrayItem(marketExperiences, ex.k, setMarketExperiences)
                            }
                          />
                          <span>{ex.l}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border bg-muted/30 p-3 text-xs">
                    <div className="font-semibold text-foreground">Métiers &amp; Catégories</div>
                    {JOB_TAXONOMY.map((cat) => (
                      <div key={cat.category} className="space-y-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {cat.categoryLabel}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {cat.subs.map((sub) => (
                            <label key={sub.key} className="flex cursor-pointer items-center gap-1.5">
                              <Checkbox
                                checked={marketMetiers.includes(sub.key)}
                                onCheckedChange={() =>
                                  toggleArrayItem(marketMetiers, sub.key, setMarketMetiers)
                                }
                              />
                              <span>{sub.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-2.5 rounded-lg border bg-muted/30 p-3 text-xs">
                    <div className="flex items-center justify-between font-semibold text-foreground">
                      <span>Score min : {marketScoreMin}+</span>
                      <span>TJM min : {marketTjmMin > 0 ? `${marketTjmMin}€` : "Tous"}</span>
                    </div>
                    <Slider min={0} max={95} step={5} value={[marketScoreMin]} onValueChange={(v) => setMarketScoreMin(v[0] ?? 0)} />
                    <Slider min={0} max={900} step={50} value={[marketTjmMin]} onValueChange={(v) => setMarketTjmMin(v[0] ?? 0)} />
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <select value={marketStatus} onChange={(e) => setMarketStatus(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Tous statuts</option>
                        <option value="nouveau">Nouveau</option>
                        <option value="sauvegardé">Favoris</option>
                        <option value="postulé">Postulé</option>
                        <option value="expiré">Expirées</option>
                      </select>
                      <select value={marketSource} onChange={(e) => setMarketSource(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Toutes sources</option>
                        {availableSources.map((src) => (
                          <option key={src} value={src.toLowerCase()}>{src}</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select value={marketScreenType} onChange={(e) => setMarketScreenType(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Écran : Tous</option>
                        <option value="screen">Avec écran</option>
                        <option value="noscreen">Sans écran</option>
                      </select>
                      <select value={marketDatePosted} onChange={(e) => setMarketDatePosted(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Toute date</option>
                        <option value="1">24 dernières heures</option>
                        <option value="7">7 derniers jours</option>
                        <option value="30">30 derniers jours</option>
                      </select>
                      <select value={marketWorkTime} onChange={(e) => setMarketWorkTime(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Temps : Tous</option>
                        <option value="fulltime">Temps plein</option>
                        <option value="parttime">Temps partiel</option>
                      </select>
                      <select value={marketWeeklyHours} onChange={(e) => setMarketWeeklyHours(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Heures/sem : Toutes</option>
                        <option value="lte20">≤ 20h / sem</option>
                        <option value="21_30">21h – 30h / sem</option>
                        <option value="35">35h / sem</option>
                        <option value="gte39">≥ 39h / sem</option>
                      </select>
                      <select value={marketSalaryMin} onChange={(e) => setMarketSalaryMin(Number(e.target.value))} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value={0}>Salaire : Tous</option>
                        <option value={30000}>≥ 30k € / an</option>
                        <option value={40000}>≥ 40k € / an</option>
                        <option value={50000}>≥ 50k € / an</option>
                        <option value={60000}>≥ 60k € / an</option>
                      </select>
                      <select value={marketShiftType} onChange={(e) => setMarketShiftType(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Horaires : Tous</option>
                        <option value="day">Journée</option>
                        <option value="night">Nuit / Décalés</option>
                      </select>
                      <select value={marketDiploma} onChange={(e) => setMarketDiploma(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Diplôme : Tous</option>
                        <option value="required">Diplôme requis</option>
                        <option value="nobook">Book / Portfolio</option>
                        <option value="neutral">Non précisé</option>
                      </select>
                      <select value={marketLang} onChange={(e) => setMarketLang(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Langue : Toutes</option>
                        <option value="fr">Français</option>
                        <option value="en">Anglais requis</option>
                      </select>
                      <select value={marketLicense} onChange={(e) => setMarketLicense(e.target.value)} className="col-span-2 h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Permis B : Indifférent</option>
                        <option value="required">Permis B requis</option>
                        <option value="no">Sans permis exigé</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>
        )}
      </Card>

      {/* Results List */}
      <div className="space-y-3">
        {props.scope === "crm" ? (
          crmResults.list.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              Aucune entreprise ne correspond à ces critères.
            </Card>
          ) : (
            <>
              {crmResults.list.slice(0, crmLimit).map((item) => {
                const key =
                  item._kind === "client"
                    ? `client-${item.siren}`
                    : `esn-${item.linkedin_url || item.name}`;
                return (
                  <CrmCard
                    key={key}
                    item={item}
                    isStarred={props.isStarred(item)}
                    onToggleStar={props.onToggleStar}
                    onStatusChange={props.onCrmStatusUpdate}
                    onSaveNotes={props.onCrmSaveNotes}
                    onMarkSent={props.onCrmMarkSent}
                  />
                );
              })}
              {crmResults.list.length > crmLimit && (
                <div className="flex justify-center pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCrmLimit((n) => n + 40)}
                  >
                    Afficher plus ({crmResults.list.length - crmLimit} restantes)
                  </Button>
                </div>
              )}
            </>
          )
        ) : filteredOffers.length === 0 ? (
          <Card className="flex flex-col items-center gap-3 p-10 text-center">
            <p className="text-sm font-semibold">Aucune offre ne correspond à ces critères.</p>
            <p className="text-xs text-muted-foreground">
              Conseil : élargissez le rayon géographique, réinitialisez les filtres ou assouplissez le
              score min.
            </p>
            <Button type="button" size="sm" onClick={resetActiveFilters}>
              Réinitialiser les critères
            </Button>
          </Card>
        ) : (
          <>
            {filteredOffers.slice(0, marketLimit).map((offer) => (
              <OfferCard
                key={offer.url}
                offer={offer}
                onDismiss={props.onDismissOffer}
                onToggleStatus={props.onToggleOfferStatus}
              />
            ))}
            {filteredOffers.length > marketLimit && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setMarketLimit((n) => n + 40)}
                >
                  Afficher plus ({filteredOffers.length - marketLimit} restantes)
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
