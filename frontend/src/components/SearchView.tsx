import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BellPlus,
  Briefcase,
  Building2,
  ChevronDown,
  Filter,
  List,
  Map as MapIcon,
  RotateCcw,
  X,
} from "lucide-react";
import type { MapMarkerItem } from "@/components/MapView";
import { resolveCrmCoordinates, resolveOfferCoordinates } from "@/lib/geo";
import { syncUrlSearchParams } from "@/lib/url-params";

const MapView = lazy(() => import("@/components/MapView").then((m) => ({ default: m.MapView })));
import { toast } from "sonner";
import { CityAutocompleteInput, extractAvailableCities } from "@/components/CityAutocompleteInput";
import { PaginationBar } from "@/components/PaginationBar";
import {
  SearchAutocompleteInput,
  extractSearchSuggestions,
} from "@/components/SearchAutocompleteInput";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
  ALL_COMPANY_TYPES,
  ALL_CONTRACTS,
  ALL_METIER_KEYS,
  ALL_MODES,
  CERT_OPTIONS,
  CONTRACT_LABELS,
  cleanCompanyName,
  CRM_STATUS_LIST,
  DIPLOMA_OPTIONS,
  expandLegacyMetierKeys,
  getContractBadgeInfo,
  getContractFit,
  formatExpRangeLabel,
  formatSalaryMinLabel,
  formatWeeklyHoursLabel,
  getOfferAgeDays,
  getOfferCompanyType,
  getOfferFingerprint,
  getOfferMinExperienceYears,
  getOfferMode,
  getOfferTags,
  getOfferCompensation,
  offerMatchesStartDate,
  offerMatchesTransit,
  getOfferWeeklyHours,
  LANG_OPTIONS,
  LICENSE_OPTIONS,
  matchesCertFilter,
  matchesDiplomaFilter,
  matchesLangFilter,
  matchesLicenseFilter,
  normalizeDiplomaFilter,
  normalizeLangFilter,
  normalizeLicenseFilter,
  getOfferWorkTime,
  filterOffersByAlert,
  offerMatchesDuration,
  offerMatchesLocation,
  parseWeeklyHoursRange,
  serializeWeeklyHoursRange,
  WEEKLY_HOURS_MAX,
  WEEKLY_HOURS_MIN,
  JOB_TAXONOMY,
  isOfferExpired,
  isOfferHiddenFromActive,
  matchesSmartSearch,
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
  UserProfile,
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
  userProfile?: UserProfile;
  totalOffersCount: number;
  marketSortBy: MarketSortBy;
  onMarketSortByChange: (v: MarketSortBy) => void;
  appliedAlert?: SearchAlert | null;
  isActiveSearchView?: boolean;
  isOfferViewed?: (url: string) => boolean;
  onSelectOffer?: (offer: Offer) => void;
  onDismissOffer: (offer: Offer) => void;
  onToggleOfferStatus: (offer: Offer, targetStatus: "sauvegardé" | "postulé") => void;
  onLoadExpiredOffers?: () => void;
}

const SEARCH_FILTERS_KEY = "p_search_filters";

function readSavedSearchFilters(): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(SEARCH_FILTERS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function SearchView(props: SearchViewProps) {
  const savedFilters = useMemo(() => readSavedSearchFilters(), []);
  const urlParams = useMemo(() => {
    const sp = new URLSearchParams(window.location.search);
    return Array.from(sp.keys()).length > 0 ? sp : null;
  }, []);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inputQ, setInputQ] = useState(props.searchQ);
  const lastEmittedQRef = useRef(props.searchQ);
  const { onSearchQChange } = props;

  useEffect(() => {
    if (props.searchQ === lastEmittedQRef.current) return;
    lastEmittedQRef.current = props.searchQ;
    setInputQ(props.searchQ);
  }, [props.searchQ]);

  useEffect(() => {
    if (inputQ === props.searchQ) return;
    const t = setTimeout(() => {
      lastEmittedQRef.current = inputQ;
      onSearchQChange(inputQ);
    }, 180);
    return () => clearTimeout(t);
  }, [inputQ, props.searchQ, onSearchQChange]);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 767px)").matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "map">(() => {
    const u = urlParams?.get("vue");
    if (u === "carte") return "map";
    if (u === "liste") return "list";
    return savedFilters.viewMode === "map" ? "map" : "list";
  });
  const [crmPage, setCrmPage] = useState(1);
  const [marketPage, setMarketPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(() =>
    typeof savedFilters.pageSize === "number" && savedFilters.pageSize !== 40 ? savedFilters.pageSize : 50
  );

  // CRM local filters
  const [crmSelectedContracts, setCrmSelectedContracts] = useState<string[]>(() =>
    Array.isArray(savedFilters.crmSelectedContracts)
      ? (savedFilters.crmSelectedContracts as string[])
      : ["freelance", "cdi", "cdd"]
  );
  const [crmRecruitingOnly, setCrmRecruitingOnly] = useState<boolean>(() =>
    typeof savedFilters.crmRecruitingOnly === "boolean" ? savedFilters.crmRecruitingOnly : false
  );

  // Market local filters (URL params > localStorage > defaults)
  const [marketContracts, setMarketContracts] = useState<string[]>(() => {
    const u = urlParams?.get("contrats");
    if (u) return u.split(",").filter(Boolean);
    return Array.isArray(savedFilters.marketContracts) ? (savedFilters.marketContracts as string[]) : ALL_CONTRACTS;
  });
  const [marketModes, setMarketModes] = useState<string[]>(() => {
    const u = urlParams?.get("modes");
    if (u) return u.split(",").filter(Boolean);
    return Array.isArray(savedFilters.marketModes) ? (savedFilters.marketModes as string[]) : ALL_MODES;
  });
  const [marketMetiers, setMarketMetiers] = useState<string[]>(() => {
    const u = urlParams?.get("metiers");
    if (u) return expandLegacyMetierKeys(u.split(",").filter(Boolean));
    return Array.isArray(savedFilters.marketMetiers)
      ? expandLegacyMetierKeys(savedFilters.marketMetiers as string[])
      : ALL_METIER_KEYS;
  });
  const [marketMinExpYears, setMarketMinExpYears] = useState<number>(() => {
    const u = urlParams?.get("exp");
    if (u && u.includes("-")) return Number(u.split("-")[0]) || 0;
    return typeof savedFilters.marketMinExpYears === "number" ? savedFilters.marketMinExpYears : 0;
  });
  const [marketMaxExpYears, setMarketMaxExpYears] = useState<number>(() => {
    const u = urlParams?.get("exp");
    if (u && u.includes("-")) {
      const hi = Number(u.split("-")[1]);
      return Number.isFinite(hi) ? hi : 10;
    }
    return typeof savedFilters.marketMaxExpYears === "number" ? savedFilters.marketMaxExpYears : 10;
  });
  const [marketMatchProfileExp, setMarketMatchProfileExp] = useState<boolean>(
    () => Boolean(savedFilters.marketMatchProfileExp)
  );
  const [marketCompanyTypes, setMarketCompanyTypes] = useState<string[]>(() => {
    const u = urlParams?.get("entreprises");
    if (u) return u.split(",").filter(Boolean);
    return Array.isArray(savedFilters.marketCompanyTypes)
      ? (savedFilters.marketCompanyTypes as string[])
      : ALL_COMPANY_TYPES;
  });
  const [marketScoreMin, setMarketScoreMin] = useState<number>(() => {
    const u = urlParams?.get("score");
    if (u !== null) return Number(u) || 0;
    return typeof savedFilters.marketScoreMin === "number" ? savedFilters.marketScoreMin : 0;
  });
  const [marketTjmMin, setMarketTjmMin] = useState<number>(() => {
    const u = urlParams?.get("tjm");
    if (u !== null) return Number(u) || 0;
    return typeof savedFilters.marketTjmMin === "number" ? savedFilters.marketTjmMin : 0;
  });
  const [marketScreenType, setMarketScreenType] = useState<string>(
    () => urlParams?.get("ecran") ?? (typeof savedFilters.marketScreenType === "string" ? savedFilters.marketScreenType : "all")
  );
  const [marketSalaryMin, setMarketSalaryMin] = useState<number>(() => {
    const u = urlParams?.get("salaire");
    if (u !== null) return Number(u) || 0;
    return typeof savedFilters.marketSalaryMin === "number" ? savedFilters.marketSalaryMin : 0;
  });
  const [marketShiftType, setMarketShiftType] = useState<string>(
    () => urlParams?.get("horaires") ?? (typeof savedFilters.marketShiftType === "string" ? savedFilters.marketShiftType : "all")
  );
  const [marketMaxTransit, setMarketMaxTransit] = useState<string>(
    () => urlParams?.get("trajet") ?? (typeof savedFilters.marketMaxTransit === "string" ? savedFilters.marketMaxTransit : "all")
  );
  const [marketWeekendWork, setMarketWeekendWork] = useState<string>(
    () => urlParams?.get("weekend") ?? (typeof savedFilters.marketWeekendWork === "string" ? savedFilters.marketWeekendWork : "all")
  );
  const [marketStartDateMin, setMarketStartDateMin] = useState<string>(
    () => urlParams?.get("debut") ?? (typeof savedFilters.marketStartDateMin === "string" ? savedFilters.marketStartDateMin : "")
  );
  const [marketDiploma, setMarketDiploma] = useState<string[]>(() => {
    const u = urlParams?.get("diplome");
    if (u) return normalizeDiplomaFilter(u);
    return normalizeDiplomaFilter(savedFilters.marketDiploma);
  });
  const [marketLangs, setMarketLangs] = useState<string[]>(() => {
    const u = urlParams?.get("langues");
    if (u) return u.split(",").filter(Boolean);
    return normalizeLangFilter(savedFilters.marketLangs ?? savedFilters.marketLang);
  });
  const [marketLicenses, setMarketLicenses] = useState<string[]>(() => {
    const u = urlParams?.get("permis");
    if (u) return u.split(",").filter(Boolean);
    return normalizeLicenseFilter(savedFilters.marketLicenses ?? savedFilters.marketLicense);
  });
  const [marketCerts, setMarketCerts] = useState<string[]>(() => {
    const u = urlParams?.get("certifs");
    if (u) return u.split(",").filter(Boolean);
    return Array.isArray(savedFilters.marketCerts) ? (savedFilters.marketCerts as string[]) : [];
  });
  const [marketSource, setMarketSource] = useState<string>(
    () => urlParams?.get("source") ?? (typeof savedFilters.marketSource === "string" ? savedFilters.marketSource : "all")
  );
  const [marketStatus, setMarketStatus] = useState<string>(
    () => urlParams?.get("statut_offre") ?? (typeof savedFilters.marketStatus === "string" ? savedFilters.marketStatus : "all")
  );
  useEffect(() => {
    if (marketStatus === "expiré") {
      props.onLoadExpiredOffers?.();
    }
  }, [marketStatus, props.onLoadExpiredOffers]);
  const [marketDatePosted, setMarketDatePosted] = useState<string>(
    () => urlParams?.get("date") ?? (typeof savedFilters.marketDatePosted === "string" ? savedFilters.marketDatePosted : "all")
  );
  const [marketWorkTime, setMarketWorkTime] = useState<string>(
    () => urlParams?.get("temps") ?? (typeof savedFilters.marketWorkTime === "string" ? savedFilters.marketWorkTime : "all")
  );
  const [marketWeeklyHours, setMarketWeeklyHours] = useState<string>(
    () => urlParams?.get("heures") ?? (typeof savedFilters.marketWeeklyHours === "string" ? savedFilters.marketWeeklyHours : "all")
  );
  const [marketDuration, setMarketDuration] = useState<string>(
    () => urlParams?.get("duree") ?? (typeof savedFilters.marketDuration === "string" ? savedFilters.marketDuration : "all")
  );
  const showDurationFilter =
    marketContracts.length > 0 &&
    marketContracts.length < ALL_CONTRACTS.length &&
    marketContracts.some((c) => c !== "cdi");

  useEffect(() => {
    try {
      localStorage.setItem(
        SEARCH_FILTERS_KEY,
        JSON.stringify({
          viewMode,
          pageSize,
          crmSelectedContracts,
          crmRecruitingOnly,
          marketContracts,
          marketModes,
          marketMetiers,
          marketMinExpYears,
          marketMaxExpYears,
          marketMatchProfileExp,
          marketCompanyTypes,
          marketScoreMin,
          marketTjmMin,
          marketScreenType,
          marketSalaryMin,
          marketShiftType,
          marketMaxTransit,
          marketWeekendWork,
          marketStartDateMin,
          marketDiploma,
          marketLangs,
          marketLicenses,
          marketSource,
          marketStatus,
          marketDatePosted,
          marketWorkTime,
          marketWeeklyHours,
          marketDuration,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [
    viewMode,
    pageSize,
    crmSelectedContracts,
    crmRecruitingOnly,
    marketContracts,
    marketModes,
    marketMetiers,
    marketMinExpYears,
    marketMaxExpYears,
    marketCompanyTypes,
    marketScoreMin,
    marketTjmMin,
    marketScreenType,
    marketSalaryMin,
    marketShiftType,
    marketMaxTransit,
    marketWeekendWork,
    marketStartDateMin,
    marketDiploma,
    marketLangs,
    marketLicenses,
    marketSource,
    marketStatus,
    marketDatePosted,
    marketWorkTime,
    marketWeeklyHours,
    marketDuration,
  ]);

  useEffect(() => {
    if (props.isActiveSearchView === false) return;
    const marketFilterKeys = [
      "contrats", "modes", "metiers", "exp", "entreprises", "score", "tjm", "salaire",
      "ecran", "horaires", "diplome", "langues", "permis", "certifs", "source", "statut_offre", "date", "temps", "heures", "duree",
    ];
    syncUrlSearchParams(
      window.location.pathname,
      [
        { key: "vue", value: viewMode === "map" ? "carte" : "", isDefault: viewMode !== "map" },
        ...(props.scope === "market"
          ? [
              { key: "contrats", value: marketContracts.join(","), isDefault: marketContracts.length === ALL_CONTRACTS.length },
              { key: "modes", value: marketModes.join(","), isDefault: marketModes.length === ALL_MODES.length },
              { key: "metiers", value: marketMetiers.join(","), isDefault: marketMetiers.length === ALL_METIER_KEYS.length },
              { key: "exp", value: `${marketMinExpYears}-${marketMaxExpYears}`, isDefault: marketMinExpYears === 0 && marketMaxExpYears === 10 },
              { key: "entreprises", value: marketCompanyTypes.join(","), isDefault: marketCompanyTypes.length === ALL_COMPANY_TYPES.length },
              { key: "score", value: String(marketScoreMin), isDefault: marketScoreMin <= 0 },
              { key: "tjm", value: String(marketTjmMin), isDefault: marketTjmMin <= 0 },
              { key: "salaire", value: String(marketSalaryMin), isDefault: marketSalaryMin <= 0 },
              { key: "ecran", value: marketScreenType, isDefault: marketScreenType === "all" },
              { key: "horaires", value: marketShiftType, isDefault: marketShiftType === "all" },
              { key: "diplome", value: marketDiploma.join(","), isDefault: marketDiploma.length === 0 },
              { key: "langues", value: marketLangs.join(","), isDefault: marketLangs.length === 0 },
              { key: "permis", value: marketLicenses.join(","), isDefault: marketLicenses.length === 0 },
              { key: "certifs", value: marketCerts.join(","), isDefault: marketCerts.length === 0 },
              { key: "source", value: marketSource, isDefault: marketSource === "all" },
              { key: "statut_offre", value: marketStatus, isDefault: marketStatus === "all" },
              { key: "date", value: marketDatePosted, isDefault: marketDatePosted === "all" },
              { key: "temps", value: marketWorkTime, isDefault: marketWorkTime === "all" },
              { key: "heures", value: marketWeeklyHours, isDefault: marketWeeklyHours === "all" },
              { key: "duree", value: marketDuration, isDefault: marketDuration === "all" || !showDurationFilter },
            ]
          : []),
      ],
      props.scope === "market" ? [] : marketFilterKeys
    );
  }, [
    props.isActiveSearchView,
    props.scope,
    viewMode,
    marketContracts,
    marketModes,
    marketMetiers,
    marketMinExpYears,
    marketMaxExpYears,
    marketCompanyTypes,
    marketScoreMin,
    marketTjmMin,
    marketScreenType,
    marketSalaryMin,
    marketShiftType,
    marketMaxTransit,
    marketWeekendWork,
    marketStartDateMin,
    marketDiploma,
    marketLangs,
    marketLicenses,
    marketSource,
    marketStatus,
    marketDatePosted,
    marketWorkTime,
    marketWeeklyHours,
    marketDuration,
    showDurationFilter,
  ]);

  useEffect(() => {
    const al = props.appliedAlert;
    if (!al) return;
    setMarketContracts(al.contracts?.length ? al.contracts : ALL_CONTRACTS);
    setMarketModes(al.modes?.length ? al.modes : ALL_MODES);
    setMarketMetiers(al.metiers?.length ? expandLegacyMetierKeys(al.metiers) : ALL_METIER_KEYS);
    setMarketCompanyTypes(al.company_types?.length ? al.company_types : ALL_COMPANY_TYPES);
    setMarketMinExpYears(al.min_exp_years ?? 0);
    setMarketMaxExpYears(al.max_exp_years ?? 10);
    setMarketMatchProfileExp(Boolean(al.match_profile_exp));
    setMarketStatus("all");
    setMarketSource("all");
    setMarketDatePosted("all");
    setMarketTjmMin(al.min_tjm ?? 0);
    setMarketDiploma(normalizeDiplomaFilter(al.diploma));
    setMarketScreenType(al.screen_type || "all");
    setMarketWorkTime(al.work_time || "all");
    setMarketWeeklyHours(al.weekly_hours || "all");
    setMarketShiftType(al.shift_type || "all");
    setMarketMaxTransit(al.max_transit_min && al.max_transit_min > 0 ? String(al.max_transit_min) : "all");
    setMarketWeekendWork(al.weekend_work || "all");
    setMarketStartDateMin(al.start_date_min || "");
    setMarketLangs(normalizeLangFilter(al.lang));
    setMarketLicenses(normalizeLicenseFilter(al.license));
    setMarketCerts(Array.isArray(al.certifications) ? al.certifications : []);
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
      metiers: marketMetiers,
      company_types: marketCompanyTypes,
      min_exp_years: marketMinExpYears,
      max_exp_years: marketMaxExpYears,
      match_profile_exp: marketMatchProfileExp || undefined,
      min_tjm: marketTjmMin,
      diploma: (marketDiploma.length ? marketDiploma.join(",") : "all") as SearchAlert["diploma"],
      screen_type: marketScreenType as SearchAlert["screen_type"],
      work_time: marketWorkTime as SearchAlert["work_time"],
      weekly_hours: marketWeeklyHours,
      shift_type: marketShiftType as SearchAlert["shift_type"],
      max_transit_min: marketMaxTransit !== "all" ? Number(marketMaxTransit) : 0,
      weekend_work: marketWeekendWork as SearchAlert["weekend_work"],
      start_date_min: marketStartDateMin || undefined,
      lang: marketLangs.length ? marketLangs : "all",
      license: marketLicenses.length ? marketLicenses : "all",
      certifications: marketCerts.length ? marketCerts : "all",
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

  const companyOfferCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of props.offers) {
      if (o.status === "refusé" || o.status === "expiré") continue;
      const key = (o.company || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }, [props.offers]);

  const getCrmOfferCount = useCallback(
    (it: CrmItem) => {
      const name = it._kind === "client" ? it.name : it.company || it.name;
      const key = (name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      return key ? companyOfferCounts.get(key) || 0 : 0;
    },
    [companyOfferCounts]
  );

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

    if (crmRecruitingOnly) {
      list = list.filter((it) => getCrmOfferCount(it) > 0);
    }

    const selectedSt = props.crmStatus.toLowerCase();
    const isExplicitArchive =
      selectedSt.includes("blacklist") || selectedSt.includes("archiv") || selectedSt.includes("refus");
    const activeCount = dedupedAll.filter((it) => {
      const s = (it.status || "").toLowerCase();
      return isExplicitArchive || (!s.includes("blacklist") && !s.includes("archiv") && !s.includes("refus"));
    }).length;

    if (props.crmSortBy === "recruiting") {
      list = [...list].sort((a, b) => {
        const diff = getCrmOfferCount(b) - getCrmOfferCount(a);
        return diff !== 0 ? diff : (b.score || 0) - (a.score || 0);
      });
    } else if (props.crmSortBy === "recent") {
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
    crmRecruitingOnly,
    getCrmOfferCount,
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
  const availableCities = useMemo(() => extractAvailableCities(props.offers), [props.offers]);
  const searchSuggestions = useMemo(
    () => extractSearchSuggestions(props.offers, props.prospects),
    [props.offers, props.prospects]
  );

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
      const fp = getOfferFingerprint(o);
      if (fp.length > 5 && seenFp.has(fp)) continue;
      if (fp.length > 5) seenFp.add(fp);
      unique.push(o);
    }

    const alertFilters: SearchAlert | null = props.appliedAlert
      ? {
          ...props.appliedAlert,
          query: props.searchQ,
          city: props.searchLocation,
          radius: props.searchRadius,
          contracts: marketContracts,
          modes: marketModes,
          metiers: marketMetiers,
          company_types: marketCompanyTypes,
          min_exp_years: marketMinExpYears,
          max_exp_years: marketMaxExpYears,
          match_profile_exp: marketMatchProfileExp || undefined,
          min_tjm: marketTjmMin,
          diploma: (marketDiploma.length ? marketDiploma.join(",") : "all") as SearchAlert["diploma"],
          screen_type: marketScreenType as SearchAlert["screen_type"],
          work_time: marketWorkTime as SearchAlert["work_time"],
          weekly_hours: marketWeeklyHours,
          shift_type: marketShiftType as SearchAlert["shift_type"],
          max_transit_min: marketMaxTransit !== "all" ? Number(marketMaxTransit) : 0,
          weekend_work: marketWeekendWork as SearchAlert["weekend_work"],
          start_date_min: marketStartDateMin || undefined,
          lang: marketLangs.length ? marketLangs : "all",
          license: marketLicenses.length ? marketLicenses : "all",
          certifications: marketCerts.length ? marketCerts : "all",
          min_salary: marketSalaryMin,
          min_score: marketScoreMin,
        }
      : null;
    const filtered = alertFilters
      ? filterOffersByAlert(unique, alertFilters, props.userProfile).filter((o) => {
          const status = (o.status || "nouveau").toLowerCase();
          const ageDays = getOfferAgeDays(o);
          if (marketSource !== "all" && !(o.source || "").toLowerCase().includes(marketSource)) return false;
          if (marketDatePosted !== "all") {
            const maxDays = parseInt(marketDatePosted, 10);
            if (ageDays === null || ageDays > maxDays) return false;
          }
          if (marketStatus !== "all" && status !== marketStatus) return false;
          if (showDurationFilter && marketDuration !== "all" && !offerMatchesDuration(o, marketDuration)) return false;
          return true;
        })
      : unique.filter((o) => {
      const status = (o.status || "nouveau").toLowerCase();

      if (marketStatus === "expiré") {
        if (!isOfferExpired(o)) return false;
      } else {
        if (isOfferHiddenFromActive(o)) return false;
        if (marketStatus !== "all" && status !== marketStatus) return false;
      }

      const mode = getOfferMode(o);

      if (!offerMatchesLocation(o, cityInput, radiusSelect)) return false;

      if ((o.score || 0) < marketScoreMin) return false;

      const cInfo = getContractBadgeInfo(o);
      if (marketContracts.length > 0 && marketContracts.length < ALL_CONTRACTS.length) {
        if (!marketContracts.includes(cInfo.key)) return false;
      }
      if (showDurationFilter && marketDuration !== "all" && !offerMatchesDuration(o, marketDuration)) {
        return false;
      }

      if (marketModes.length > 0 && marketModes.length < ALL_MODES.length) {
        if (!marketModes.includes(mode)) return false;
      }

      const tagsInfo = getOfferTags(o);
      if (marketMetiers.length > 0 && marketMetiers.length < ALL_METIER_KEYS.length) {
        if (!tagsInfo.metierTags.some((m) => marketMetiers.includes(m.key))) return false;
      }

      if (marketMinExpYears > 0 || marketMaxExpYears < 10 || marketMatchProfileExp) {
        const minYrs = getOfferMinExperienceYears(o);
        if (minYrs !== null) {
          if (minYrs < marketMinExpYears || (marketMaxExpYears < 10 && minYrs > marketMaxExpYears)) return false;
          if (marketMatchProfileExp && typeof props.userProfile?.experience_years === "number" && minYrs > props.userProfile.experience_years) {
            return false;
          }
        }
      }

      if (marketCompanyTypes.length > 0 && marketCompanyTypes.length < ALL_COMPANY_TYPES.length) {
        if (!marketCompanyTypes.includes(getOfferCompanyType(o))) return false;
      }

      if (marketScreenType !== "all" && tagsInfo.screenKey !== marketScreenType) return false;

      const comp = getOfferCompensation(o);
      if (marketTjmMin > 0) {
        if (!comp || (comp.tjm && comp.tjm < marketTjmMin)) return false;
      }
      if (marketSalaryMin > 0) {
        if (!comp || !comp.annual || comp.annual < marketSalaryMin) return false;
      }

      if (marketShiftType === "day" && tagsInfo.isNight) return false;
      if (marketShiftType === "night" && !tagsInfo.isNight) return false;
      if (marketMaxTransit !== "all" && !offerMatchesTransit(o, props.userProfile, Number(marketMaxTransit))) {
        return false;
      }
      if (marketWeekendWork === "no_weekend" && tagsInfo.isWeekendOrHoliday) return false;
      if (marketWeekendWork === "weekend_only" && !tagsInfo.isWeekendOrHoliday) return false;
      if (marketStartDateMin && !offerMatchesStartDate(o, marketStartDateMin)) return false;
      if (!matchesDiplomaFilter(tagsInfo, marketDiploma, props.userProfile)) return false;
      if (!matchesLangFilter(tagsInfo, marketLangs)) return false;
      if (!matchesLicenseFilter(tagsInfo, marketLicenses)) return false;
      if (!matchesCertFilter(tagsInfo, marketCerts, props.userProfile)) return false;
      if (marketSource !== "all" && !(o.source || "").toLowerCase().includes(marketSource)) return false;

      if (marketDatePosted !== "all") {
        const ageDays = getOfferAgeDays(o);
        const maxDays = parseInt(marketDatePosted, 10);
        if (ageDays === null || ageDays > maxDays) return false;
      }
      if (marketWorkTime !== "all" && getOfferWorkTime(o) !== marketWorkTime) return false;
      if (marketWeeklyHours !== "all") {
        const [minH, maxH] = parseWeeklyHoursRange(marketWeeklyHours);
        if (minH > WEEKLY_HOURS_MIN || maxH < WEEKLY_HOURS_MAX) {
          const hrs = getOfferWeeklyHours(o);
          if (hrs === null) return false;
          if (hrs < minH || (maxH < WEEKLY_HOURS_MAX && hrs > maxH)) return false;
        }
      }

      if (q) {
        const hay = `${o.title || ""} ${o.company || ""} ${o.prospect_match?.name || ""} ${o.summary || ""} ${o.metier || ""} ${o.details_snippet || ""} ${o.skills_req || ""} ${o.education || ""} ${o.experience_req || ""} ${o.certifications || ""} ${o.notes || ""}`;
        if (!matchesSmartSearch(hay, q)) return false;
      }

      return true;
    });

    if (props.marketSortBy === "recent") {
      filtered.sort((a, b) =>
        (b.first_seen_at || b.published || "").localeCompare(a.first_seen_at || a.published || "")
      );
    } else if (props.marketSortBy === "rate") {
      filtered.sort((a, b) => {
        const ca = getOfferCompensation(a);
        const cb = getOfferCompensation(b);
        const va = ca ? ca.annual || (ca.hourly ? ca.hourly * 1820 : 0) : 0;
        const vb = cb ? cb.annual || (cb.hourly ? cb.hourly * 1820 : 0) : 0;
        return vb - va;
      });
    } else if (props.marketSortBy === "name") {
      filtered.sort((a, b) => (a.company || "").localeCompare(b.company || "", "fr", { sensitivity: "base" }));
    } else if (q) {
      const tokens = q.split(/[\s,;]+/).filter(Boolean);
      const titleMatchRank = (o: Offer) => {
        const titleLow = (o.title || "").toLowerCase();
        if (titleLow.includes(q)) return 4;
        if (tokens.length > 0 && tokens.every((t) => titleLow.includes(t))) return 3;
        if (tokens.some((t) => titleLow.includes(t))) return 2;
        const metaLow = `${o.company || ""} ${o.metier || ""}`.toLowerCase();
        if (tokens.some((t) => metaLow.includes(t))) return 1;
        return 0;
      };
      filtered.sort((a, b) => {
        const ra = titleMatchRank(a);
        const rb = titleMatchRank(b);
        if (rb !== ra) return rb - ra;
        return (b.score || 0) - (a.score || 0);
      });
    } else {
      filtered.sort((a, b) => (b.score || 0) - (a.score || 0));
    }

    return filtered;
  }, [
    props.offers,
    props.searchQ,
    props.searchLocation,
    props.searchRadius,
    props.appliedAlert,
    props.marketSortBy,
    marketStatus,
    marketScoreMin,
    marketContracts,
    marketModes,
    marketMetiers,
    marketMinExpYears,
    marketMaxExpYears,
    marketMatchProfileExp,
    marketCompanyTypes,
    marketScreenType,
    marketTjmMin,
    marketSalaryMin,
    marketShiftType,
    marketMaxTransit,
    marketWeekendWork,
    marketStartDateMin,
    marketDiploma,
    marketLangs,
    marketLicenses,
    marketCerts,
    props.userProfile,
    marketSource,
    marketDatePosted,
    marketWorkTime,
    marketWeeklyHours,
    marketDuration,
  ]);

  const crmMapData = useMemo(() => {
    if (viewMode !== "map" || props.scope !== "crm") {
      return { items: [] as MapMarkerItem<CrmItem>[], unlocatedCount: 0 };
    }
    const items: MapMarkerItem<CrmItem>[] = [];
    let unlocatedCount = 0;
    for (const item of crmResults.list) {
      const coords = resolveCrmCoordinates(item);
      if (!coords) {
        unlocatedCount++;
        continue;
      }
      const id = item._kind === "client" ? `client-${item.siren}` : `esn-${item.linkedin_url || item.name}`;
      items.push({
        id,
        title: item.name,
        subtitle:
          [item.city, item._kind === "client" ? item.address : undefined].filter(Boolean).join(" · ") ||
          "France",
        score: item.score || 0,
        latitude: coords[0],
        longitude: coords[1],
        badge: item.status || undefined,
        data: item,
      });
    }
    return { items, unlocatedCount };
  }, [viewMode, props.scope, crmResults.list]);

  const offerMapData = useMemo(() => {
    if (viewMode !== "map" || props.scope === "crm") {
      return { items: [] as MapMarkerItem<Offer>[], unlocatedCount: 0 };
    }
    const items: MapMarkerItem<Offer>[] = [];
    let unlocatedCount = 0;
    for (const offer of filteredOffers) {
      const coords = resolveOfferCoordinates(offer);
      if (!coords) {
        unlocatedCount++;
        continue;
      }
      items.push({
        id: offer.url,
        title: offer.title,
        subtitle: [cleanCompanyName(offer.company || "") || offer.company, offer.location || offer.city, offer.rate].filter(Boolean).join(" · "),
        score: offer.score || 0,
        latitude: coords[0],
        longitude: coords[1],
        badge: getContractBadgeInfo(offer).label,
        data: offer,
      });
    }
    return { items, unlocatedCount };
  }, [viewMode, props.scope, filteredOffers]);

  useEffect(() => {
    if (props.isActiveSearchView === false) return;
    const marketFilterKeys = [
      "contrats", "modes", "metiers", "exp", "entreprises", "score", "tjm", "salaire",
      "ecran", "horaires", "diplome", "langues", "permis", "certifs", "source", "statut_offre", "date", "temps", "heures", "duree",
    ];
    syncUrlSearchParams(
      window.location.pathname,
      [
        { key: "vue", value: viewMode === "map" ? "carte" : "", isDefault: viewMode !== "map" },
        ...(props.scope === "market"
          ? [
              { key: "contrats", value: marketContracts.join(","), isDefault: marketContracts.length === ALL_CONTRACTS.length },
              { key: "modes", value: marketModes.join(","), isDefault: marketModes.length === ALL_MODES.length },
              { key: "metiers", value: marketMetiers.join(","), isDefault: marketMetiers.length === ALL_METIER_KEYS.length },
              { key: "exp", value: `${marketMinExpYears}-${marketMaxExpYears}`, isDefault: marketMinExpYears === 0 && marketMaxExpYears === 10 },
              { key: "entreprises", value: marketCompanyTypes.join(","), isDefault: marketCompanyTypes.length === ALL_COMPANY_TYPES.length },
              { key: "score", value: String(marketScoreMin), isDefault: marketScoreMin <= 0 },
              { key: "tjm", value: String(marketTjmMin), isDefault: marketTjmMin <= 0 },
              { key: "salaire", value: String(marketSalaryMin), isDefault: marketSalaryMin <= 0 },
              { key: "ecran", value: marketScreenType, isDefault: marketScreenType === "all" },
              { key: "horaires", value: marketShiftType, isDefault: marketShiftType === "all" },
              { key: "diplome", value: marketDiploma.join(","), isDefault: marketDiploma.length === 0 },
              { key: "langues", value: marketLangs.join(","), isDefault: marketLangs.length === 0 },
              { key: "permis", value: marketLicenses.join(","), isDefault: marketLicenses.length === 0 },
              { key: "certifs", value: marketCerts.join(","), isDefault: marketCerts.length === 0 },
              { key: "source", value: marketSource, isDefault: marketSource === "all" },
              { key: "statut_offre", value: marketStatus, isDefault: marketStatus === "all" },
              { key: "date", value: marketDatePosted, isDefault: marketDatePosted === "all" },
              { key: "temps", value: marketWorkTime, isDefault: marketWorkTime === "all" },
              { key: "heures", value: marketWeeklyHours, isDefault: marketWeeklyHours === "all" },
              { key: "duree", value: marketDuration, isDefault: marketDuration === "all" || !showDurationFilter },
            ]
          : []),
      ],
      props.scope === "market" ? [] : marketFilterKeys
    );
  }, [
    props.isActiveSearchView,
    props.scope,
    viewMode,
    marketContracts,
    marketModes,
    marketMetiers,
    marketMinExpYears,
    marketMaxExpYears,
    marketCompanyTypes,
    marketScoreMin,
    marketTjmMin,
    marketScreenType,
    marketSalaryMin,
    marketShiftType,
    marketMaxTransit,
    marketWeekendWork,
    marketStartDateMin,
    marketDiploma,
    marketLangs,
    marketLicenses,
    marketSource,
    marketStatus,
    marketDatePosted,
    marketWorkTime,
    marketWeeklyHours,
    marketDuration,
    showDurationFilter,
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
    if (marketMinExpYears > 0 || marketMaxExpYears < 10 || marketMatchProfileExp) c++;
    if (marketCompanyTypes.length > 0 && marketCompanyTypes.length < ALL_COMPANY_TYPES.length) c++;
    if (marketScoreMin > 0) c++;
    if (marketTjmMin > 0) c++;
    if (marketScreenType !== "all") c++;
    if (marketSalaryMin > 0) c++;
    if (marketShiftType !== "all") c++;
    if (marketMaxTransit !== "all") c++;
    if (marketWeekendWork !== "all") c++;
    if (marketStartDateMin) c++;
    if (marketDiploma.length > 0) c++;
    if (marketLangs.length > 0) c++;
    if (marketLicenses.length > 0) c++;
    if (marketCerts.length > 0) c++;
    if (marketSource !== "all") c++;
    if (marketStatus !== "all") c++;
    if (marketDatePosted !== "all") c++;
    if (marketWorkTime !== "all") c++;
    if (marketWeeklyHours !== "all") c++;
    if (showDurationFilter && marketDuration !== "all") c++;
    return c;
  }, [
    marketContracts,
    marketModes,
    marketMetiers,
    marketMinExpYears,
    marketMaxExpYears,
    marketCompanyTypes,
    marketScoreMin,
    marketTjmMin,
    marketScreenType,
    marketSalaryMin,
    marketShiftType,
    marketMaxTransit,
    marketWeekendWork,
    marketStartDateMin,
    marketDiploma,
    marketLangs,
    marketLicenses,
    marketSource,
    marketStatus,
    marketDatePosted,
    marketWorkTime,
    marketWeeklyHours,
    marketDuration,
  ]);

  useEffect(() => {
    if (props.isActiveSearchView === false) return;
    const marketFilterKeys = [
      "contrats", "modes", "metiers", "exp", "entreprises", "score", "tjm", "salaire",
      "ecran", "horaires", "diplome", "langues", "permis", "certifs", "source", "statut_offre", "date", "temps", "heures", "duree",
    ];
    syncUrlSearchParams(
      window.location.pathname,
      [
        { key: "vue", value: viewMode === "map" ? "carte" : "", isDefault: viewMode !== "map" },
        ...(props.scope === "market"
          ? [
              { key: "contrats", value: marketContracts.join(","), isDefault: marketContracts.length === ALL_CONTRACTS.length },
              { key: "modes", value: marketModes.join(","), isDefault: marketModes.length === ALL_MODES.length },
              { key: "metiers", value: marketMetiers.join(","), isDefault: marketMetiers.length === ALL_METIER_KEYS.length },
              { key: "exp", value: `${marketMinExpYears}-${marketMaxExpYears}`, isDefault: marketMinExpYears === 0 && marketMaxExpYears === 10 },
              { key: "entreprises", value: marketCompanyTypes.join(","), isDefault: marketCompanyTypes.length === ALL_COMPANY_TYPES.length },
              { key: "score", value: String(marketScoreMin), isDefault: marketScoreMin <= 0 },
              { key: "tjm", value: String(marketTjmMin), isDefault: marketTjmMin <= 0 },
              { key: "salaire", value: String(marketSalaryMin), isDefault: marketSalaryMin <= 0 },
              { key: "ecran", value: marketScreenType, isDefault: marketScreenType === "all" },
              { key: "horaires", value: marketShiftType, isDefault: marketShiftType === "all" },
              { key: "diplome", value: marketDiploma.join(","), isDefault: marketDiploma.length === 0 },
              { key: "langues", value: marketLangs.join(","), isDefault: marketLangs.length === 0 },
              { key: "permis", value: marketLicenses.join(","), isDefault: marketLicenses.length === 0 },
              { key: "certifs", value: marketCerts.join(","), isDefault: marketCerts.length === 0 },
              { key: "source", value: marketSource, isDefault: marketSource === "all" },
              { key: "statut_offre", value: marketStatus, isDefault: marketStatus === "all" },
              { key: "date", value: marketDatePosted, isDefault: marketDatePosted === "all" },
              { key: "temps", value: marketWorkTime, isDefault: marketWorkTime === "all" },
              { key: "heures", value: marketWeeklyHours, isDefault: marketWeeklyHours === "all" },
              { key: "duree", value: marketDuration, isDefault: marketDuration === "all" || !showDurationFilter },
            ]
          : []),
      ],
      props.scope === "market" ? [] : marketFilterKeys
    );
  }, [
    props.isActiveSearchView,
    props.scope,
    viewMode,
    marketContracts,
    marketModes,
    marketMetiers,
    marketMinExpYears,
    marketMaxExpYears,
    marketCompanyTypes,
    marketScoreMin,
    marketTjmMin,
    marketScreenType,
    marketSalaryMin,
    marketShiftType,
    marketMaxTransit,
    marketWeekendWork,
    marketStartDateMin,
    marketDiploma,
    marketLangs,
    marketLicenses,
    marketSource,
    marketStatus,
    marketDatePosted,
    marketWorkTime,
    marketWeeklyHours,
    marketDuration,
    showDurationFilter,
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
      setMarketMinExpYears(0);
      setMarketMaxExpYears(10);
      setMarketMatchProfileExp(false);
      setMarketCompanyTypes(ALL_COMPANY_TYPES);
      setMarketScoreMin(0);
      setMarketTjmMin(0);
      setMarketScreenType("all");
      setMarketSalaryMin(0);
      setMarketShiftType("all");
      setMarketMaxTransit("all");
      setMarketWeekendWork("all");
      setMarketStartDateMin("");
      setMarketDiploma([]);
      setMarketLangs([]);
      setMarketLicenses([]);
      setMarketCerts([]);
      setMarketSource("all");
      setMarketStatus("all");
      setMarketDatePosted("all");
      setMarketWorkTime("all");
      setMarketWeeklyHours("all");
      setMarketDuration("all");
      props.onMarketSortByChange("score");
    }
  };

  const crmTotalPages = Math.max(1, Math.ceil(crmResults.list.length / pageSize));
  const marketTotalPages = Math.max(1, Math.ceil(filteredOffers.length / pageSize));
  const safeCrmPage = Math.min(crmPage, crmTotalPages);
  const safeMarketPage = Math.min(marketPage, marketTotalPages);

  const goToPage = (setter: (p: number) => void, nextPage: number) => {
    setter(nextPage);
    listTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div ref={listTopRef} className="space-y-5">
      {/* Unified Hero Search Card */}
      <Card className="gap-4 p-4 sm:p-5">
        <div className="grid gap-2.5 md:grid-cols-[1.5fr_1.15fr_auto]">
          <SearchAutocompleteInput
            value={inputQ}
            onChange={setInputQ}
            onSelectSuggestion={(val) => {
              setInputQ(val);
              props.onSearchQChange(val);
              props.onTriggerSearch();
            }}
            onEnter={() => {
              props.onSearchQChange(inputQ);
              props.onTriggerSearch();
            }}
            suggestionsPool={searchSuggestions}
            placeholder="Rechercher une entreprise, métier, compétence, secteur..."
          />

          <CityAutocompleteInput
            value={props.searchLocation}
            onChange={props.onSearchLocationChange}
            cities={availableCities}
            placeholder="Ville ou région"
            onEnter={props.onTriggerSearch}
            size="md"
            rightSlot={
              <>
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
              </>
            }
          />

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
            <div className="inline-flex h-8 items-center rounded-md border bg-background p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={cn(
                  "inline-flex h-6.5 items-center gap-1 rounded px-2 text-xs font-medium transition-colors",
                  viewMode === "list"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <List className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Liste</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("map")}
                className={cn(
                  "inline-flex h-6.5 items-center gap-1 rounded px-2 text-xs font-medium transition-colors",
                  viewMode === "map"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <MapIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Carte</span>
              </button>
            </div>
            {props.scope === "crm" ? (
              <>
                <Button
                  type="button"
                  variant={crmRecruitingOnly ? "secondary" : "outline"}
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => setCrmRecruitingOnly((v) => !v)}
                >
                  Qui recrutent
                </Button>
                <select
                  value={props.crmSortBy}
                  onChange={(e) => props.onCrmSortByChange(e.target.value as CrmSortBy)}
                  className="h-8 rounded-md border bg-background px-2.5 text-xs font-medium outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="score">Pertinence</option>
                  <option value="recruiting">Qui recrutent le +</option>
                  <option value="recent">Dernière action</option>
                  <option value="name">Nom (A-Z)</option>
                </select>
              </>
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
                  <div className="inline-flex h-8 items-center rounded-md border bg-background p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={cn(
                  "inline-flex h-6.5 items-center gap-1 rounded px-2 text-xs font-medium transition-colors",
                  viewMode === "list"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <List className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Liste</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("map")}
                className={cn(
                  "inline-flex h-6.5 items-center gap-1 rounded px-2 text-xs font-medium transition-colors",
                  viewMode === "map"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <MapIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Carte</span>
              </button>
            </div>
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
                  {showDurationFilter && (
                    <div className="space-y-1 border-t pt-2">
                      <div className="font-medium text-foreground">Durée du contrat</div>
                      <select
                        value={marketDuration}
                        onChange={(e) => setMarketDuration(e.target.value)}
                        className="h-7 w-full rounded-md border bg-background px-2 text-xs"
                      >
                        <option value="all">Toutes durées</option>
                        <option value="lt1">Moins d&apos;1 mois</option>
                        <option value="1_3">1 à 3 mois</option>
                        <option value="3_6">3 à 6 mois</option>
                        <option value="6_12">6 à 12 mois</option>
                        <option value="gt12">Plus de 12 mois</option>
                      </select>
                    </div>
                  )}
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
                  <div className="space-y-1.5 border-t pt-2">
                    <div className="flex items-center justify-between font-medium">
                      <span>Expérience</span>
                      <span className="tabular-nums text-foreground">
                        {formatExpRangeLabel(marketMinExpYears, marketMaxExpYears)}
                      </span>
                    </div>
                    <Slider
                      min={0}
                      max={10}
                      step={1}
                      value={[marketMinExpYears, marketMaxExpYears]}
                      onValueChange={(v) => {
                        const lo = v[0] ?? 0;
                        const hi = v[1] ?? 10;
                        setMarketMinExpYears(Math.min(lo, hi));
                        setMarketMaxExpYears(Math.max(lo, hi));
                      }}
                    />
                    <label className="flex cursor-pointer items-center gap-1.5 pt-1 text-[11px] text-muted-foreground">
                      <Checkbox
                        checked={marketMatchProfileExp}
                        onCheckedChange={(v) => setMarketMatchProfileExp(Boolean(v))}
                      />
                      <span>
                        Compatible avec mon profil (≤ {props.userProfile?.experience_years ?? 0} ans)
                      </span>
                    </label>
                  </div>
                </div>

                <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold text-foreground">
                    <span>Métiers &amp; Catégories ({marketMetiers.length}/{ALL_METIER_KEYS.length})</span>
                    <button
                      type="button"
                      onClick={() =>
                        setMarketMetiers(marketMetiers.length === ALL_METIER_KEYS.length ? [] : ALL_METIER_KEYS)
                      }
                      className="text-[11px] font-medium text-primary hover:underline"
                    >
                      {marketMetiers.length === ALL_METIER_KEYS.length ? "Tout décocher" : "Tout cocher"}
                    </button>
                  </div>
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

                <div className="space-y-3 rounded-lg border bg-muted/30 p-3 text-xs">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between font-semibold text-foreground">
                      <span>Score min</span>
                      <Badge variant="secondary">{marketScoreMin}+</Badge>
                    </div>
                    <Slider min={0} max={95} step={5} value={[marketScoreMin]} onValueChange={(v) => setMarketScoreMin(v[0] ?? 0)} />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between font-semibold text-foreground">
                      <span>Salaire annuel min</span>
                      <Badge variant="secondary">{formatSalaryMinLabel(marketSalaryMin)}</Badge>
                    </div>
                    <Slider min={0} max={80000} step={2000} value={[marketSalaryMin]} onValueChange={(v) => setMarketSalaryMin(v[0] ?? 0)} />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between font-semibold text-foreground">
                      <span>TJM min</span>
                      <Badge variant="secondary">{marketTjmMin > 0 ? `${marketTjmMin}€` : "Tous"}</Badge>
                    </div>
                    <Slider min={0} max={900} step={50} value={[marketTjmMin]} onValueChange={(v) => setMarketTjmMin(v[0] ?? 0)} />
                  </div>
                  <div className="space-y-1.5 rounded-md border bg-background px-2.5 py-2">
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span>Heures / semaine</span>
                      <span className="tabular-nums text-foreground">
                        {(() => {
                          const [lo, hi] = parseWeeklyHoursRange(marketWeeklyHours);
                          return formatWeeklyHoursLabel(lo, hi);
                        })()}
                      </span>
                    </div>
                    <Slider
                      min={WEEKLY_HOURS_MIN}
                      max={WEEKLY_HOURS_MAX}
                      step={1}
                      value={parseWeeklyHoursRange(marketWeeklyHours)}
                      onValueChange={(v) => {
                        const lo = v[0] ?? WEEKLY_HOURS_MIN;
                        const hi = v[1] ?? WEEKLY_HOURS_MAX;
                        setMarketWeeklyHours(serializeWeeklyHoursRange(Math.min(lo, hi), Math.max(lo, hi)));
                      }}
                    />
                  </div>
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
                    <select value={marketShiftType} onChange={(e) => setMarketShiftType(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                      <option value="all">Horaires : Tous</option>
                      <option value="day">Journée</option>
                      <option value="night">Nuit / Décalés</option>
                    </select>
                    <select
                      value={marketMaxTransit}
                      onChange={(e) => setMarketMaxTransit(e.target.value)}
                      title={
                        props.userProfile?.home_lat != null
                          ? "Filtre uniquement les offres dont l'adresse exacte est connue (aller-retour en transports en commun)"
                          : "Renseignez votre adresse dans Profil pour activer ce filtre"
                      }
                      className="h-7 rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="all">Trajet transports : Tous</option>
                      <option value="30">Trajet transports A/R ≤ 30 min</option>
                      <option value="45">Trajet transports A/R ≤ 45 min</option>
                      <option value="60">Trajet transports A/R ≤ 60 min</option>
                      <option value="90">Trajet transports A/R ≤ 90 min</option>
                    </select>
                    <select value={marketWeekendWork} onChange={(e) => setMarketWeekendWork(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                      <option value="all">Week-end / Fériés : Tous</option>
                      <option value="no_weekend">Sans week-end / fériés</option>
                      <option value="weekend_only">Inclut week-end / fériés</option>
                    </select>
                    <label className="inline-flex h-7 items-center gap-1.5 rounded-md border bg-background px-2 text-xs">
                      <span className="text-muted-foreground">Début ≥</span>
                      <input
                        type="date"
                        value={marketStartDateMin}
                        onChange={(e) => setMarketStartDateMin(e.target.value)}
                        title="Filtrer les offres dont la prise de poste connue est à partir de cette date"
                        className="bg-transparent text-xs outline-none"
                      />
                    </label>
                  </div>
                  <div className="space-y-1.5 border-t pt-2">
                    <div className="flex items-center justify-between font-semibold text-foreground">
                      <span>Diplômes ({marketDiploma.length ? `${marketDiploma.length}` : "Tous"})</span>
                      {marketDiploma.length > 0 && (
                        <button type="button" onClick={() => setMarketDiploma([])} className="text-[11px] font-medium text-primary hover:underline">
                          Tous
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {DIPLOMA_OPTIONS.map((opt) => (
                        <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                          <Checkbox checked={marketDiploma.includes(opt.key)} onCheckedChange={() => toggleArrayItem(marketDiploma, opt.key, setMarketDiploma)} />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5 border-t pt-2">
                    <div className="flex items-center justify-between font-semibold text-foreground">
                      <span>Langues ({marketLangs.length ? `${marketLangs.length}` : "Toutes"})</span>
                      {marketLangs.length > 0 && (
                        <button type="button" onClick={() => setMarketLangs([])} className="text-[11px] font-medium text-primary hover:underline">
                          Toutes
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {LANG_OPTIONS.map((opt) => (
                        <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                          <Checkbox checked={marketLangs.includes(opt.key)} onCheckedChange={() => toggleArrayItem(marketLangs, opt.key, setMarketLangs)} />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5 border-t pt-2">
                    <div className="flex items-center justify-between font-semibold text-foreground">
                      <span>Permis &amp; Certifs ({marketLicenses.length ? `${marketLicenses.length}` : "Tous"})</span>
                      {marketLicenses.length > 0 && (
                        <button type="button" onClick={() => setMarketLicenses([])} className="text-[11px] font-medium text-primary hover:underline">
                          Tous
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {LICENSE_OPTIONS.map((opt) => (
                        <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                          <Checkbox checked={marketLicenses.includes(opt.key)} onCheckedChange={() => toggleArrayItem(marketLicenses, opt.key, setMarketLicenses)} />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5 border-t pt-2">
                    <div className="flex items-center justify-between font-semibold text-foreground">
                      <span>Certifications ({marketCerts.length ? `${marketCerts.length}` : "Toutes"})</span>
                      {marketCerts.length > 0 && (
                        <button type="button" onClick={() => setMarketCerts([])} className="text-[11px] font-medium text-primary hover:underline">
                          Toutes
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {CERT_OPTIONS.map((opt) => (
                        <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                          <Checkbox checked={marketCerts.includes(opt.key)} onCheckedChange={() => toggleArrayItem(marketCerts, opt.key, setMarketCerts)} />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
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
              <div className="inline-flex h-8 items-center rounded-md border bg-background p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={cn(
                  "inline-flex h-6.5 items-center gap-1 rounded px-2 text-xs font-medium transition-colors",
                  viewMode === "list"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <List className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Liste</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("map")}
                className={cn(
                  "inline-flex h-6.5 items-center gap-1 rounded px-2 text-xs font-medium transition-colors",
                  viewMode === "map"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <MapIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Carte</span>
              </button>
            </div>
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
                    {showDurationFilter && (
                      <div className="space-y-1 border-t pt-2">
                        <div className="font-medium text-foreground">Durée du contrat</div>
                        <select
                          value={marketDuration}
                          onChange={(e) => setMarketDuration(e.target.value)}
                          className="h-7 w-full rounded-md border bg-background px-2 text-xs"
                        >
                          <option value="all">Toutes durées</option>
                          <option value="lt1">Moins d&apos;1 mois</option>
                          <option value="1_3">1 à 3 mois</option>
                          <option value="3_6">3 à 6 mois</option>
                          <option value="6_12">6 à 12 mois</option>
                          <option value="gt12">Plus de 12 mois</option>
                        </select>
                      </div>
                    )}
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
                    <div className="space-y-1.5 border-t pt-2">
                      <div className="flex items-center justify-between font-medium">
                        <span>Expérience</span>
                        <span className="tabular-nums text-foreground">
                          {formatExpRangeLabel(marketMinExpYears, marketMaxExpYears)}
                        </span>
                      </div>
                      <Slider
                        min={0}
                        max={10}
                        step={1}
                        value={[marketMinExpYears, marketMaxExpYears]}
                        onValueChange={(v) => {
                          const lo = v[0] ?? 0;
                          const hi = v[1] ?? 10;
                          setMarketMinExpYears(Math.min(lo, hi));
                          setMarketMaxExpYears(Math.max(lo, hi));
                        }}
                      />
                      <label className="flex cursor-pointer items-center gap-1.5 pt-1 text-[11px] text-muted-foreground">
                        <Checkbox
                          checked={marketMatchProfileExp}
                          onCheckedChange={(v) => setMarketMatchProfileExp(Boolean(v))}
                        />
                        <span>
                          Compatible avec mon profil (≤ {props.userProfile?.experience_years ?? 0} ans)
                        </span>
                      </label>
                    </div>
                  </div>
                  <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border bg-muted/30 p-3 text-xs">
                    <div className="flex items-center justify-between font-semibold text-foreground">
                      <span>Métiers &amp; Catégories ({marketMetiers.length}/{ALL_METIER_KEYS.length})</span>
                      <button
                        type="button"
                        onClick={() =>
                          setMarketMetiers(marketMetiers.length === ALL_METIER_KEYS.length ? [] : ALL_METIER_KEYS)
                        }
                        className="text-[11px] font-medium text-primary hover:underline"
                      >
                        {marketMetiers.length === ALL_METIER_KEYS.length ? "Tout décocher" : "Tout cocher"}
                      </button>
                    </div>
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
                  <div className="space-y-3 rounded-lg border bg-muted/30 p-3 text-xs lg:col-span-3">
                    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between font-semibold text-foreground">
                          <span>Score min</span>
                          <Badge variant="secondary">{marketScoreMin}+</Badge>
                        </div>
                        <Slider min={0} max={95} step={5} value={[marketScoreMin]} onValueChange={(v) => setMarketScoreMin(v[0] ?? 0)} />
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between font-semibold text-foreground">
                          <span>Salaire annuel min</span>
                          <Badge variant="secondary">{formatSalaryMinLabel(marketSalaryMin)}</Badge>
                        </div>
                        <Slider min={0} max={80000} step={2000} value={[marketSalaryMin]} onValueChange={(v) => setMarketSalaryMin(v[0] ?? 0)} />
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between font-semibold text-foreground">
                          <span>TJM min</span>
                          <Badge variant="secondary">{marketTjmMin > 0 ? `${marketTjmMin}€` : "Tous"}</Badge>
                        </div>
                        <Slider min={0} max={900} step={50} value={[marketTjmMin]} onValueChange={(v) => setMarketTjmMin(v[0] ?? 0)} />
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between font-semibold text-foreground">
                          <span>Heures / semaine</span>
                          <span className="tabular-nums">
                            {(() => {
                              const [lo, hi] = parseWeeklyHoursRange(marketWeeklyHours);
                              return formatWeeklyHoursLabel(lo, hi);
                            })()}
                          </span>
                        </div>
                        <Slider
                          min={WEEKLY_HOURS_MIN}
                          max={WEEKLY_HOURS_MAX}
                          step={1}
                          value={parseWeeklyHoursRange(marketWeeklyHours)}
                          onValueChange={(v) => {
                            const lo = v[0] ?? WEEKLY_HOURS_MIN;
                            const hi = v[1] ?? WEEKLY_HOURS_MAX;
                            setMarketWeeklyHours(serializeWeeklyHoursRange(Math.min(lo, hi), Math.max(lo, hi)));
                          }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 border-t pt-2.5 sm:grid-cols-3 lg:grid-cols-4">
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
                      <select value={marketShiftType} onChange={(e) => setMarketShiftType(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Horaires : Tous</option>
                        <option value="day">Journée</option>
                        <option value="night">Nuit / Décalés</option>
                      </select>
                      <select
                        value={marketMaxTransit}
                        onChange={(e) => setMarketMaxTransit(e.target.value)}
                        title={
                          props.userProfile?.home_lat != null
                            ? "Filtre uniquement les offres dont l'adresse exacte est connue (aller-retour en transports en commun)"
                            : "Renseignez votre adresse dans Profil pour activer ce filtre"
                        }
                        className="h-7 rounded-md border bg-background px-2 text-xs"
                      >
                        <option value="all">Trajet transports : Tous</option>
                        <option value="30">Trajet transports A/R ≤ 30 min</option>
                        <option value="45">Trajet transports A/R ≤ 45 min</option>
                        <option value="60">Trajet transports A/R ≤ 60 min</option>
                        <option value="90">Trajet transports A/R ≤ 90 min</option>
                      </select>
                      <select value={marketWeekendWork} onChange={(e) => setMarketWeekendWork(e.target.value)} className="h-7 rounded-md border bg-background px-2 text-xs">
                        <option value="all">Week-end / Fériés : Tous</option>
                        <option value="no_weekend">Sans week-end / fériés</option>
                        <option value="weekend_only">Inclut week-end / fériés</option>
                      </select>
                      <label className="inline-flex h-7 items-center gap-1.5 rounded-md border bg-background px-2 text-xs">
                        <span className="text-muted-foreground">Début ≥</span>
                        <input
                          type="date"
                          value={marketStartDateMin}
                          onChange={(e) => setMarketStartDateMin(e.target.value)}
                          title="Filtrer les offres dont la prise de poste connue est à partir de cette date"
                          className="bg-transparent text-xs outline-none"
                        />
                      </label>
                    </div>

                    <div className="grid gap-3 border-t pt-2.5 md:grid-cols-2">
                      <div className="space-y-1.5 md:col-span-2">
                        <div className="flex items-center justify-between font-semibold text-foreground">
                          <span>Diplômes ({marketDiploma.length ? `${marketDiploma.length} sélectionné(s)` : "Tous"})</span>
                          {marketDiploma.length > 0 && (
                            <button type="button" onClick={() => setMarketDiploma([])} className="text-[11px] font-medium text-primary hover:underline">
                              Tous
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {DIPLOMA_OPTIONS.map((opt) => (
                            <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                              <Checkbox checked={marketDiploma.includes(opt.key)} onCheckedChange={() => toggleArrayItem(marketDiploma, opt.key, setMarketDiploma)} />
                              <span>{opt.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between font-semibold text-foreground">
                          <span>Langues ({marketLangs.length ? `${marketLangs.length} sélectionnée(s)` : "Toutes"})</span>
                          {marketLangs.length > 0 && (
                            <button type="button" onClick={() => setMarketLangs([])} className="text-[11px] font-medium text-primary hover:underline">
                              Toutes
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {LANG_OPTIONS.map((opt) => (
                            <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                              <Checkbox checked={marketLangs.includes(opt.key)} onCheckedChange={() => toggleArrayItem(marketLangs, opt.key, setMarketLangs)} />
                              <span>{opt.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between font-semibold text-foreground">
                          <span>Permis &amp; Certifs ({marketLicenses.length ? `${marketLicenses.length} sélectionné(s)` : "Tous"})</span>
                          {marketLicenses.length > 0 && (
                            <button type="button" onClick={() => setMarketLicenses([])} className="text-[11px] font-medium text-primary hover:underline">
                              Tous
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {LICENSE_OPTIONS.map((opt) => (
                            <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                              <Checkbox checked={marketLicenses.includes(opt.key)} onCheckedChange={() => toggleArrayItem(marketLicenses, opt.key, setMarketLicenses)} />
                              <span>{opt.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-1.5 md:col-span-2 border-t pt-2">
                        <div className="flex items-center justify-between font-semibold text-foreground">
                          <span>Certifications ({marketCerts.length ? `${marketCerts.length} sélectionnée(s)` : "Toutes"})</span>
                          {marketCerts.length > 0 && (
                            <button type="button" onClick={() => setMarketCerts([])} className="text-[11px] font-medium text-primary hover:underline">
                              Toutes
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {CERT_OPTIONS.map((opt) => (
                            <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                              <Checkbox checked={marketCerts.includes(opt.key)} onCheckedChange={() => toggleArrayItem(marketCerts, opt.key, setMarketCerts)} />
                              <span>{opt.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>
        )}
      </Card>

      {/* Full-Container 50/50 Tabs (Entreprises & Annonces) */}
      <Tabs value={props.scope} onValueChange={(v) => props.onScopeChange(v as SearchScope)}>
        <TabsList className="grid h-11 w-full grid-cols-2 p-1">
          <TabsTrigger value="crm" className="gap-2 text-sm font-medium">
            <Building2 className="h-4 w-4" />
            <span>Entreprises</span>
            <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
              <SlidingNumber number={crmResults.list.length} />
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="market" className="gap-2 text-sm font-medium">
            <Briefcase className="h-4 w-4" />
            <span>Annonces</span>
            <Badge variant="secondary" className="h-5 px-1.5 text-[11px] tabular-nums">
              <SlidingNumber number={filteredOffers.length} />
            </Badge>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Results List or Map */}
      <div className="space-y-3">
        {viewMode === "map" ? (
          props.scope === "crm" ? (
            <Suspense fallback={<Card className="p-8 text-center text-xs text-muted-foreground">Chargement de la carte...</Card>}>
              <MapView
                items={crmMapData.items}
                unlocatedCount={crmMapData.unlocatedCount}
                entityLabel="entreprise(s)"
                onOpenItem={(item) => {
                  props.onSearchQChange((item as CrmItem).name);
                  setViewMode("list");
                }}
              />
            </Suspense>
          ) : (
            <Suspense fallback={<Card className="p-8 text-center text-xs text-muted-foreground">Chargement de la carte...</Card>}>
              <MapView
                items={offerMapData.items}
                unlocatedCount={offerMapData.unlocatedCount}
                entityLabel="annonce(s)"
                onOpenItem={(offer) => props.onSelectOffer?.(offer as Offer)}
              />
            </Suspense>
          )
        ) : props.scope === "crm" ? (
          crmResults.list.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              Aucune entreprise ne correspond à ces critères.
            </Card>
          ) : (
            <>
              {crmResults.list
                .slice((safeCrmPage - 1) * pageSize, safeCrmPage * pageSize)
                .map((item) => {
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
              <PaginationBar
                page={safeCrmPage}
                totalPages={crmTotalPages}
                totalItems={crmResults.list.length}
                pageSize={pageSize}
                onPageChange={(p) => goToPage(setCrmPage, p)}
                onPageSizeChange={(sz) => {
                  setPageSize(sz);
                  setCrmPage(1);
                  setMarketPage(1);
                }}
              />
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
            {filteredOffers
              .slice((safeMarketPage - 1) * pageSize, safeMarketPage * pageSize)
              .map((offer) => (
              <OfferCard
                key={offer.url}
                offer={offer}
                isViewed={props.isOfferViewed?.(offer.url)}
                onSelectOffer={props.onSelectOffer}
                onDismiss={props.onDismissOffer}
                onToggleStatus={props.onToggleOfferStatus}
              />
            ))}
            <PaginationBar
              page={safeMarketPage}
              totalPages={marketTotalPages}
              totalItems={filteredOffers.length}
              pageSize={pageSize}
              onPageChange={(p) => goToPage(setMarketPage, p)}
              onPageSizeChange={(sz) => {
                setPageSize(sz);
                setCrmPage(1);
                setMarketPage(1);
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}
