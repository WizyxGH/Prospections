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
import { MarketFiltersPanel } from "@/components/MarketFiltersPanel";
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
  extractExcludedJobSuggestions,
  getContractBadgeInfo,
  getContractFit,
  formatExpRangeLabel,
  formatSalaryMinLabel,
  getOfferAddress,
  getOfferAgeDays,
  getOfferCompanyType,
  getOfferDisplaySource,
  getOfferFingerprint,
  getOfferMinExperienceYears,
  getOfferMode,
  getOfferTags,
  getOfferCompensation,
  getOfferEffectiveHourlyRate,
  offerMatchesStartDate,
  offerMatchesTransit,
  parseStartDateIso,
  getOfferWeeklyHours,
  inferCompanyFromOffer,
  isRqthReserved,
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
  DURATION_OPTIONS,
  offerMatchesDuration,
  offerMatchesLocation,
  offerPassesExcludedJobs,
  parseWeeklyHoursRange,
  WEEKLY_HOURS_MAX,
  WEEKLY_HOURS_MIN,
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
  isOfferViewed?: (offerOrUrl: Offer | string) => boolean;
  onSelectOffer?: (offer: Offer) => void;
  onDismissOffer: (offer: Offer) => void;
  onToggleOfferStatus: (offer: Offer, targetStatus: string) => void;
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

  useEffect(() => {
    if (!isMobile || !drawerOpen) return;
    const prevHtml = document.documentElement.style.overflow;
    const prevBody = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
    };
  }, [isMobile, drawerOpen]);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "map">(() => {
    const u = urlParams?.get("view");
    if (u === "map") return "map";
    if (u === "list") return "list";
    return savedFilters.viewMode === "map" ? "map" : "list";
  });
  const [crmPage, setCrmPage] = useState(1);
  const [marketPage, setMarketPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(() =>
    savedFilters.pageSize === 100 ? 100 : 50
  );
  const [mobileSearchOpen, setMobileSearchOpen] = useState<boolean>(() => Boolean(props.searchQ));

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
    const u = urlParams?.get("contracts");
    if (u) return u.split(",").filter(Boolean);
    return Array.isArray(savedFilters.marketContracts) ? (savedFilters.marketContracts as string[]) : ALL_CONTRACTS;
  });
  const [marketModes, setMarketModes] = useState<string[]>(() => {
    const u = urlParams?.get("modes");
    if (u) return u.split(",").filter(Boolean);
    return Array.isArray(savedFilters.marketModes) ? (savedFilters.marketModes as string[]) : ALL_MODES;
  });
  const [marketMetiers, setMarketMetiers] = useState<string[]>(() => {
    const u = urlParams?.get("categories");
    if (u) return expandLegacyMetierKeys(u.split(",").filter(Boolean));
    return Array.isArray(savedFilters.marketMetiers)
      ? expandLegacyMetierKeys(savedFilters.marketMetiers as string[])
      : ALL_METIER_KEYS;
  });
  const [marketExcludedJobs, setMarketExcludedJobs] = useState<string[]>(() => {
    const u = urlParams?.get("exclude_jobs");
    if (u) return u.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    return Array.isArray(savedFilters.marketExcludedJobs)
      ? (savedFilters.marketExcludedJobs as string[]).map((s) => String(s).trim().toLowerCase()).filter(Boolean)
      : [];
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
    const u = urlParams?.get("companies");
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
    const u = urlParams?.get("rate");
    if (u !== null) return Number(u) || 0;
    return typeof savedFilters.marketTjmMin === "number" ? savedFilters.marketTjmMin : 0;
  });
  const [marketScreenType, setMarketScreenType] = useState<string>(
    () => urlParams?.get("screen") ?? (typeof savedFilters.marketScreenType === "string" ? savedFilters.marketScreenType : "all")
  );
  const [marketSalaryMin, setMarketSalaryMin] = useState<number>(() => {
    const u = urlParams?.get("salary");
    if (u !== null) return Number(u) || 0;
    return typeof savedFilters.marketSalaryMin === "number" ? savedFilters.marketSalaryMin : 0;
  });
  const [marketShiftType, setMarketShiftType] = useState<string>(
    () => urlParams?.get("shifts") ?? (typeof savedFilters.marketShiftType === "string" ? savedFilters.marketShiftType : "all")
  );
  const [marketMaxTransit, setMarketMaxTransit] = useState<string>(
    () => urlParams?.get("transit") ?? (typeof savedFilters.marketMaxTransit === "string" ? savedFilters.marketMaxTransit : "all")
  );
  const [marketWeekendWork, setMarketWeekendWork] = useState<string>(
    () => urlParams?.get("weekend") ?? (typeof savedFilters.marketWeekendWork === "string" ? savedFilters.marketWeekendWork : "all")
  );
  const [marketStartDateMin, setMarketStartDateMin] = useState<string>(
    () => urlParams?.get("start_date") ?? (typeof savedFilters.marketStartDateMin === "string" ? savedFilters.marketStartDateMin : "")
  );
  const [marketDiploma, setMarketDiploma] = useState<string[]>(() => {
    const u = urlParams?.get("diploma");
    if (u) return normalizeDiplomaFilter(u);
    return normalizeDiplomaFilter(savedFilters.marketDiploma);
  });
  const [marketLangs, setMarketLangs] = useState<string[]>(() => {
    const u = urlParams?.get("languages");
    if (u) return u.split(",").filter(Boolean);
    return normalizeLangFilter(savedFilters.marketLangs ?? savedFilters.marketLang);
  });
  const [marketLicenses, setMarketLicenses] = useState<string[]>(() => {
    const u = urlParams?.get("licenses");
    if (u) return u.split(",").filter(Boolean);
    return normalizeLicenseFilter(savedFilters.marketLicenses ?? savedFilters.marketLicense);
  });
  const [marketCerts, setMarketCerts] = useState<string[]>(() => {
    const u = urlParams?.get("certifications");
    if (u) return u.split(",").filter(Boolean);
    return Array.isArray(savedFilters.marketCerts) ? (savedFilters.marketCerts as string[]) : [];
  });
  const [marketSource, setMarketSource] = useState<string>(
    () => urlParams?.get("source") ?? (typeof savedFilters.marketSource === "string" ? savedFilters.marketSource : "all")
  );
  const [marketStatus, setMarketStatus] = useState<string>(() => {
    const raw = urlParams?.get("offer_status") ?? (typeof savedFilters.marketStatus === "string" ? savedFilters.marketStatus : "all");
    return raw.startsWith("archivé,rejeté,refusé") ? "all" : raw;
  });
  useEffect(() => {
    const statuses = marketStatus && marketStatus !== "all" ? marketStatus.split(",") : [];
    if (statuses.some((s) => s === "expiré" || s === "rejeté" || s === "archivé" || s === "refusé")) {
      props.onLoadExpiredOffers?.();
    }
  }, [marketStatus, props.onLoadExpiredOffers]);
  const [marketDatePosted, setMarketDatePosted] = useState<string>(
    () => urlParams?.get("date") ?? (typeof savedFilters.marketDatePosted === "string" ? savedFilters.marketDatePosted : "all")
  );
  const [marketWorkTime, setMarketWorkTime] = useState<string>(
    () => urlParams?.get("work_time") ?? (typeof savedFilters.marketWorkTime === "string" ? savedFilters.marketWorkTime : "all")
  );
  const [marketRqth, setMarketRqth] = useState<string>(
    () => urlParams?.get("rqth") ?? (typeof savedFilters.marketRqth === "string" ? savedFilters.marketRqth : "all")
  );
  const [marketReplacement, setMarketReplacement] = useState<string>(
    () => urlParams?.get("replacement") ?? (typeof savedFilters.marketReplacement === "string" ? savedFilters.marketReplacement : "all")
  );
  const [marketWeeklyHours, setMarketWeeklyHours] = useState<string>(
    () => urlParams?.get("hours") ?? (typeof savedFilters.marketWeeklyHours === "string" ? savedFilters.marketWeeklyHours : "all")
  );
  const [marketDuration, setMarketDuration] = useState<string>(
    () => urlParams?.get("duration") ?? (typeof savedFilters.marketDuration === "string" ? savedFilters.marketDuration : "all")
  );
  const showDurationFilter =
    marketContracts.length === 0 ||
    marketContracts.some((c) => !["cdi", "fonctionnaire", "associe"].includes(c));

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
          marketExcludedJobs,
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
          marketCerts,
          marketSource,
          marketStatus,
          marketDatePosted,
          marketWorkTime,
          marketRqth,
          marketReplacement,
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
    marketExcludedJobs,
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
    marketCerts,
    marketSource,
    marketStatus,
    marketDatePosted,
    marketWorkTime,
    marketRqth,
    marketReplacement,
    marketWeeklyHours,
    marketDuration,
  ]);

  useEffect(() => {
    if (props.isActiveSearchView === false) return;
    const marketFilterKeys = [
      "contracts", "modes", "categories", "exclude_jobs", "exp", "companies", "score", "rate", "salary",
      "screen", "shifts", "transit", "weekend", "start_date", "diploma", "languages", "licenses", "certifications",
      "source", "offer_status", "date", "work_time", "rqth", "hours", "duration",
    ];
    syncUrlSearchParams(
      window.location.pathname,
      [
        { key: "view", value: viewMode === "map" ? "map" : "", isDefault: viewMode !== "map" },
        ...(props.scope === "market"
          ? [
              { key: "contracts", value: marketContracts.join(","), isDefault: marketContracts.length === ALL_CONTRACTS.length },
              { key: "modes", value: marketModes.join(","), isDefault: marketModes.length === ALL_MODES.length },
              { key: "categories", value: marketMetiers.join(","), isDefault: marketMetiers.length === ALL_METIER_KEYS.length },
              { key: "exclude_jobs", value: marketExcludedJobs.join(","), isDefault: marketExcludedJobs.length === 0 },
              { key: "exp", value: `${marketMinExpYears}-${marketMaxExpYears}`, isDefault: marketMinExpYears === 0 && marketMaxExpYears === 10 },
              { key: "companies", value: marketCompanyTypes.join(","), isDefault: marketCompanyTypes.length === ALL_COMPANY_TYPES.length },
              { key: "score", value: String(marketScoreMin), isDefault: marketScoreMin <= 0 },
              { key: "rate", value: String(marketTjmMin), isDefault: marketTjmMin <= 0 },
              { key: "salary", value: String(marketSalaryMin), isDefault: marketSalaryMin <= 0 },
              { key: "screen", value: marketScreenType, isDefault: marketScreenType === "all" },
              { key: "shifts", value: marketShiftType, isDefault: marketShiftType === "all" },
              { key: "transit", value: marketMaxTransit, isDefault: marketMaxTransit === "all" },
              { key: "weekend", value: marketWeekendWork, isDefault: marketWeekendWork === "all" },
              { key: "start_date", value: marketStartDateMin, isDefault: !marketStartDateMin },
              { key: "diploma", value: marketDiploma.join(","), isDefault: marketDiploma.length === 0 },
              { key: "languages", value: marketLangs.join(","), isDefault: marketLangs.length === 0 },
              { key: "licenses", value: marketLicenses.join(","), isDefault: marketLicenses.length === 0 },
              { key: "certifications", value: marketCerts.join(","), isDefault: marketCerts.length === 0 },
              { key: "source", value: marketSource, isDefault: marketSource === "all" },
              { key: "offer_status", value: marketStatus, isDefault: marketStatus === "all" },
              { key: "date", value: marketDatePosted, isDefault: marketDatePosted === "all" },
              { key: "work_time", value: marketWorkTime, isDefault: marketWorkTime === "all" },
              { key: "rqth", value: marketRqth, isDefault: marketRqth === "all" },
              { key: "replacement", value: marketReplacement, isDefault: marketReplacement === "all" },
              { key: "hours", value: marketWeeklyHours, isDefault: marketWeeklyHours === "all" },
              { key: "duration", value: marketDuration, isDefault: marketDuration === "all" || !showDurationFilter },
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
    marketExcludedJobs,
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
    marketCerts,
    marketSource,
    marketStatus,
    marketDatePosted,
    marketWorkTime,
    marketRqth,
    marketReplacement,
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
    setMarketExcludedJobs(Array.isArray(al.excluded_jobs) ? al.excluded_jobs : []);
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
    setMarketRqth(al.rqth || "all");
    setMarketReplacement(al.replacement || "all");
    setMarketWeeklyHours(al.weekly_hours || "all");
    setMarketDuration(al.duration || "all");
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
      excluded_jobs: marketExcludedJobs,
      company_types: marketCompanyTypes,
      min_exp_years: marketMinExpYears,
      max_exp_years: marketMaxExpYears,
      match_profile_exp: marketMatchProfileExp || undefined,
      min_tjm: marketTjmMin,
      diploma: (marketDiploma.length ? marketDiploma.join(",") : "all") as SearchAlert["diploma"],
      screen_type: marketScreenType as SearchAlert["screen_type"],
      work_time: marketWorkTime as SearchAlert["work_time"],
      rqth: marketRqth as SearchAlert["rqth"],
      replacement: marketReplacement as SearchAlert["replacement"],
      weekly_hours: marketWeeklyHours,
      duration: showDurationFilter ? marketDuration : "all",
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

  // Unique sources from offers (+ social channels always available in filter)
  const availableSources = useMemo(() => {
    const s = new Set<string>(["Instagram", "TikTok", "X (Twitter)"]);
    props.offers.forEach((o) => {
      if (o.source) s.add(o.source);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b, "fr"));
  }, [props.offers]);

  const excludedJobSuggestions = useMemo(
    () => extractExcludedJobSuggestions(props.offers),
    [props.offers]
  );

  // Cities with active offers for autocomplete (strictly real cities/addresses)
  const availableCities = useMemo(() => extractAvailableCities(props.offers), [props.offers]);
  const searchSuggestions = useMemo(
    () => extractSearchSuggestions(props.offers, props.prospects),
    [props.offers, props.prospects]
  );

  useEffect(() => {
    const onOpenFilters = () => {
      setDrawerOpen((o) => !o);
      setMobileSearchOpen(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const onFocusSearch = () => {
      setMobileSearchOpen((o) => {
        const next = !o;
        if (next) {
          setTimeout(() => {
            listTopRef.current?.querySelector<HTMLInputElement>("input")?.focus();
          }, 60);
        }
        return next;
      });
      setDrawerOpen(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const onSetMobileView = (e: Event) => {
      const mode = (e as CustomEvent<{ mode?: string }>).detail?.mode;
      props.onScopeChange("market");
      setDrawerOpen(false);
      setMarketPage(1);
      if (mode === "archive") {
        setMarketStatus("archivé,rejeté,refusé,expiré");
        props.onLoadExpiredOffers?.();
      } else {
        setMarketStatus("all");
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    window.addEventListener("open-mobile-filters", onOpenFilters);
    window.addEventListener("focus-mobile-search", onFocusSearch);
    window.addEventListener("set-mobile-view", onSetMobileView);
    return () => {
      window.removeEventListener("open-mobile-filters", onOpenFilters);
      window.removeEventListener("focus-mobile-search", onFocusSearch);
      window.removeEventListener("set-mobile-view", onSetMobileView);
    };
  }, []);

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
          excluded_jobs: marketExcludedJobs,
          company_types: marketCompanyTypes,
          min_exp_years: marketMinExpYears,
          max_exp_years: marketMaxExpYears,
          match_profile_exp: marketMatchProfileExp || undefined,
          min_tjm: marketTjmMin,
          diploma: (marketDiploma.length ? marketDiploma.join(",") : "all") as SearchAlert["diploma"],
          screen_type: marketScreenType as SearchAlert["screen_type"],
          work_time: marketWorkTime as SearchAlert["work_time"],
      rqth: marketRqth as SearchAlert["rqth"],
          weekly_hours: marketWeeklyHours,
          duration: showDurationFilter ? marketDuration : "all",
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
    const statusList = marketStatus && marketStatus !== "all" ? marketStatus.split(",").map((s) => s.trim()).filter(Boolean) : [];
    const sourceList = marketSource && marketSource !== "all" ? marketSource.split(",").map((s) => s.trim()).filter(Boolean) : [];
    const matchesStatusSelection = (o: Offer, status: string) => {
      if (statusList.length === 0) return !isOfferHiddenFromActive(o);
      return statusList.some((st) => {
        if (st === "expiré") return isOfferExpired(o);
        if (st === "archivé" || st === "rejeté" || st === "refusé") return status === st;
        if (isOfferHiddenFromActive(o)) return false;
        if (st === "consultee") return Boolean(props.isOfferViewed?.(o));
        if (st === "non_consultee") return !props.isOfferViewed?.(o);
        return status === st;
      });
    };
    const matchesSourceSelection = (o: Offer) =>
      sourceList.length === 0 || sourceList.some((src) => (o.source || "").toLowerCase().includes(src));

    const includeHiddenInAlert = statusList.some(
      (s) => s === "expiré" || s === "rejeté" || s === "archivé" || s === "refusé"
    );
    const filtered = alertFilters
      ? filterOffersByAlert(unique, alertFilters, props.userProfile, { includeHidden: includeHiddenInAlert }).filter((o) => {
          const status = (o.status || "nouveau").toLowerCase();
          const ageDays = getOfferAgeDays(o);
          if (!matchesSourceSelection(o)) return false;
          if (marketDatePosted !== "all") {
            const maxDays = parseInt(marketDatePosted, 10);
            if (ageDays === null || ageDays > maxDays) return false;
          }
          if (statusList.length > 0 && !matchesStatusSelection(o, status)) return false;
          if (showDurationFilter && marketDuration !== "all" && !offerMatchesDuration(o, marketDuration)) return false;
          if (q) {
            const hay = `${o.title || ""} ${o.company || ""} ${cleanCompanyName(o.company)} ${inferCompanyFromOffer(o)} ${o.prospect_match?.name || ""} ${o.summary || ""} ${o.metier || ""} ${o.details_snippet || ""} ${o.skills_req || ""} ${o.education || ""} ${o.experience_req || ""} ${o.certifications || ""} ${o.notes || ""}`;
            if (!matchesSmartSearch(hay, q)) return false;
          }
          return true;
        })
      : unique.filter((o) => {
      const status = (o.status || "nouveau").toLowerCase();
      if (!matchesStatusSelection(o, status)) return false;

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
      if (!offerPassesExcludedJobs(o, marketExcludedJobs)) return false;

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
        if (!comp || !comp.tjm || comp.tjm < marketTjmMin) return false;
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
      if (!matchesSourceSelection(o)) return false;

      if (marketDatePosted !== "all") {
        const ageDays = getOfferAgeDays(o);
        const maxDays = parseInt(marketDatePosted, 10);
        if (ageDays === null || ageDays > maxDays) return false;
      }
      if (marketWorkTime !== "all" && getOfferWorkTime(o) !== marketWorkTime) return false;
      if (marketRqth === "exclude" && isRqthReserved(o)) return false;
      if (marketRqth === "only" && !isRqthReserved(o)) return false;
      if (marketReplacement === "exclude" && tagsInfo.isReplacement) return false;
      if (marketReplacement === "only" && !tagsInfo.isReplacement) return false;
      if (marketWeeklyHours !== "all") {
        const [minH, maxH] = parseWeeklyHoursRange(marketWeeklyHours);
        if (minH > WEEKLY_HOURS_MIN || maxH < WEEKLY_HOURS_MAX) {
          const hrs = getOfferWeeklyHours(o);
          if (hrs === null) return false;
          if (hrs < minH || (maxH < WEEKLY_HOURS_MAX && hrs > maxH)) return false;
        }
      }

      if (q) {
        const hay = `${o.title || ""} ${o.company || ""} ${cleanCompanyName(o.company)} ${inferCompanyFromOffer(o)} ${o.prospect_match?.name || ""} ${o.summary || ""} ${o.metier || ""} ${o.details_snippet || ""} ${o.skills_req || ""} ${o.education || ""} ${o.experience_req || ""} ${o.certifications || ""} ${o.notes || ""}`;
        if (!matchesSmartSearch(hay, q)) return false;
      }

      return true;
    });

    if (props.marketSortBy === "recent") {
      filtered.sort((a, b) =>
        (b.first_seen_at || b.published || "").localeCompare(a.first_seen_at || a.published || "")
      );
    } else if (props.marketSortBy === "start_date") {
      filtered.sort((a, b) => {
        const da = parseStartDateIso(a);
        const db = parseStartDateIso(b);
        if (da && db) return da !== db ? da.localeCompare(db) : (b.score || 0) - (a.score || 0);
        if (da) return -1;
        if (db) return 1;
        return (b.score || 0) - (a.score || 0);
      });
    } else if (props.marketSortBy === "rate") {
      filtered.sort((a, b) => {
        const ha = getOfferEffectiveHourlyRate(a);
        const hb = getOfferEffectiveHourlyRate(b);
        if (hb !== ha) return hb - ha;
        const va = getOfferCompensation(a)?.annual || 0;
        const vb = getOfferCompensation(b)?.annual || 0;
        return vb - va;
      });
    } else if (props.marketSortBy === "name") {
      filtered.sort((a, b) => (a.company || "").localeCompare(b.company || "", "fr", { sensitivity: "base" }));
    } else if (props.marketSortBy === "category") {
      filtered.sort((a, b) => {
        const ta = getOfferTags(a).primaryMetierTag;
        const tb = getOfferTags(b).primaryMetierTag;
        const aOther = !ta || ta.key === "autre" ? 1 : 0;
        const bOther = !tb || tb.key === "autre" ? 1 : 0;
        if (aOther !== bOther) return aOther - bOther;
        const la = ta?.label || "Autres métiers";
        const lb = tb?.label || "Autres métiers";
        const cmp = la.localeCompare(lb, "fr", { sensitivity: "base" });
        return cmp !== 0 ? cmp : (b.score || 0) - (a.score || 0);
      });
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

    // Regroupement multi-sources (ex. France Travail + HelloWork + Indeed) sur la fiche la plus riche
    const deduped: Offer[] = [];
    const seenIdx = new Map<string, number>();
    const normTitleKey = (t: string) =>
      (t || "")
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\b(?:h\s*\/\s*f|f\s*\/\s*h|h\/f\/x|cdi|cdd|int[eé]rim|alternance|stage|35h|39h)\b/gi, " ")
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(/\s+/)
        .slice(0, 6)
        .join(" ");
    const normCityKey = (o: Offer) =>
      (o.location || o.city || "")
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\b\d{2,5}\b/g, " ")
        .replace(/[^a-z]+/g, " ")
        .trim()
        .split(/\s+/)[0] || "";
    for (const o of filtered) {
      const tk = normTitleKey(o.title || "");
      const ck = cleanCompanyName(o.company || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
      const lk = normCityKey(o);
      if (tk.length >= 6 && ck.length >= 3 && ck !== "entreprisenonprecisee") {
        const key = `${tk}::${ck}::${lk}`;
        const prevIdx = seenIdx.get(key);
        if (prevIdx !== undefined) {
          const primary = deduped[prevIdx];
          const altSrc = getOfferDisplaySource(o);
          const primSrc = getOfferDisplaySource(primary);
          if (o.url && altSrc !== primSrc) {
            const alts = primary.alt_sources ? [...primary.alt_sources] : [];
            if (!alts.some((a) => a.source === altSrc)) {
              alts.push({ source: altSrc, url: o.url });
              deduped[prevIdx] = { ...primary, alt_sources: alts };
            }
          }
          continue;
        }
        seenIdx.set(key, deduped.length);
      }
      deduped.push(o);
    }

    return deduped;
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
    marketRqth,
    marketReplacement,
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
        subtitle: [cleanCompanyName(offer.company || "") || offer.company, getOfferAddress(offer) || offer.location || offer.city, offer.rate].filter(Boolean).join(" · "),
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
      "contracts", "modes", "categories", "exclude_jobs", "exp", "companies", "score", "rate", "salary",
      "screen", "shifts", "diploma", "languages", "licenses", "certifications", "source", "offer_status", "date", "work_time", "hours", "duration",
    ];
    syncUrlSearchParams(
      window.location.pathname,
      [
        { key: "view", value: viewMode === "map" ? "map" : "", isDefault: viewMode !== "map" },
        ...(props.scope === "market"
          ? [
              { key: "contracts", value: marketContracts.join(","), isDefault: marketContracts.length === ALL_CONTRACTS.length },
              { key: "modes", value: marketModes.join(","), isDefault: marketModes.length === ALL_MODES.length },
              { key: "categories", value: marketMetiers.join(","), isDefault: marketMetiers.length === ALL_METIER_KEYS.length },
              { key: "exclude_jobs", value: marketExcludedJobs.join(","), isDefault: marketExcludedJobs.length === 0 },
              { key: "exp", value: `${marketMinExpYears}-${marketMaxExpYears}`, isDefault: marketMinExpYears === 0 && marketMaxExpYears === 10 },
              { key: "companies", value: marketCompanyTypes.join(","), isDefault: marketCompanyTypes.length === ALL_COMPANY_TYPES.length },
              { key: "score", value: String(marketScoreMin), isDefault: marketScoreMin <= 0 },
              { key: "rate", value: String(marketTjmMin), isDefault: marketTjmMin <= 0 },
              { key: "salary", value: String(marketSalaryMin), isDefault: marketSalaryMin <= 0 },
              { key: "screen", value: marketScreenType, isDefault: marketScreenType === "all" },
              { key: "shifts", value: marketShiftType, isDefault: marketShiftType === "all" },
              { key: "diploma", value: marketDiploma.join(","), isDefault: marketDiploma.length === 0 },
              { key: "languages", value: marketLangs.join(","), isDefault: marketLangs.length === 0 },
              { key: "licenses", value: marketLicenses.join(","), isDefault: marketLicenses.length === 0 },
              { key: "certifications", value: marketCerts.join(","), isDefault: marketCerts.length === 0 },
              { key: "source", value: marketSource, isDefault: marketSource === "all" },
              { key: "offer_status", value: marketStatus, isDefault: marketStatus === "all" },
              { key: "date", value: marketDatePosted, isDefault: marketDatePosted === "all" },
              { key: "work_time", value: marketWorkTime, isDefault: marketWorkTime === "all" },
              { key: "hours", value: marketWeeklyHours, isDefault: marketWeeklyHours === "all" },
              { key: "duration", value: marketDuration, isDefault: marketDuration === "all" || !showDurationFilter },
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
    marketRqth,
    marketReplacement,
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
    if (marketRqth !== "all") c++;
    if (marketReplacement !== "all") c++;
    if (marketWeeklyHours !== "all") c++;
    if (showDurationFilter && marketDuration !== "all") c++;
    if (marketExcludedJobs.length > 0) c++;
    return c;
  }, [
    marketContracts,
    marketModes,
    marketMetiers,
    marketExcludedJobs,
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
    marketRqth,
    marketReplacement,
    marketWeeklyHours,
    marketDuration,
  ]);

  useEffect(() => {
    if (props.isActiveSearchView === false) return;
    const marketFilterKeys = [
      "contracts", "modes", "categories", "exclude_jobs", "exp", "companies", "score", "rate", "salary",
      "screen", "shifts", "diploma", "languages", "licenses", "certifications", "source", "offer_status", "date", "work_time", "hours", "duration",
    ];
    syncUrlSearchParams(
      window.location.pathname,
      [
        { key: "view", value: viewMode === "map" ? "map" : "", isDefault: viewMode !== "map" },
        ...(props.scope === "market"
          ? [
              { key: "contracts", value: marketContracts.join(","), isDefault: marketContracts.length === ALL_CONTRACTS.length },
              { key: "modes", value: marketModes.join(","), isDefault: marketModes.length === ALL_MODES.length },
              { key: "categories", value: marketMetiers.join(","), isDefault: marketMetiers.length === ALL_METIER_KEYS.length },
              { key: "exclude_jobs", value: marketExcludedJobs.join(","), isDefault: marketExcludedJobs.length === 0 },
              { key: "exp", value: `${marketMinExpYears}-${marketMaxExpYears}`, isDefault: marketMinExpYears === 0 && marketMaxExpYears === 10 },
              { key: "companies", value: marketCompanyTypes.join(","), isDefault: marketCompanyTypes.length === ALL_COMPANY_TYPES.length },
              { key: "score", value: String(marketScoreMin), isDefault: marketScoreMin <= 0 },
              { key: "rate", value: String(marketTjmMin), isDefault: marketTjmMin <= 0 },
              { key: "salary", value: String(marketSalaryMin), isDefault: marketSalaryMin <= 0 },
              { key: "screen", value: marketScreenType, isDefault: marketScreenType === "all" },
              { key: "shifts", value: marketShiftType, isDefault: marketShiftType === "all" },
              { key: "diploma", value: marketDiploma.join(","), isDefault: marketDiploma.length === 0 },
              { key: "languages", value: marketLangs.join(","), isDefault: marketLangs.length === 0 },
              { key: "licenses", value: marketLicenses.join(","), isDefault: marketLicenses.length === 0 },
              { key: "certifications", value: marketCerts.join(","), isDefault: marketCerts.length === 0 },
              { key: "source", value: marketSource, isDefault: marketSource === "all" },
              { key: "offer_status", value: marketStatus, isDefault: marketStatus === "all" },
              { key: "date", value: marketDatePosted, isDefault: marketDatePosted === "all" },
              { key: "work_time", value: marketWorkTime, isDefault: marketWorkTime === "all" },
              { key: "hours", value: marketWeeklyHours, isDefault: marketWeeklyHours === "all" },
              { key: "duration", value: marketDuration, isDefault: marketDuration === "all" || !showDurationFilter },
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
    marketRqth,
    marketReplacement,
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
      setMarketExcludedJobs([]);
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
      setMarketRqth("all");
      setMarketReplacement("all");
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

  const marketFilterProps = {
    allContracts: ALL_CONTRACTS,
    contractLabels: CONTRACT_LABELS,
    durationOptions: DURATION_OPTIONS,
    diplomaOptions: DIPLOMA_OPTIONS,
    langOptions: LANG_OPTIONS,
    licenseOptions: LICENSE_OPTIONS,
    certOptions: CERT_OPTIONS,
    availableSources,
    userProfile: props.userProfile,
    showDurationFilter,
    marketContracts,
    setMarketContracts,
    marketDuration,
    setMarketDuration,
    marketModes,
    setMarketModes,
    marketMinExpYears,
    setMarketMinExpYears,
    marketMaxExpYears,
    setMarketMaxExpYears,
    marketMatchProfileExp,
    setMarketMatchProfileExp,
    marketMetiers,
    setMarketMetiers,
    marketExcludedJobs,
    setMarketExcludedJobs,
    excludedJobSuggestions,
    marketScoreMin,
    setMarketScoreMin,
    marketSalaryMin,
    setMarketSalaryMin,
    marketTjmMin,
    setMarketTjmMin,
    marketWeeklyHours,
    setMarketWeeklyHours,
    marketStatus,
    setMarketStatus,
    marketSource,
    setMarketSource,
    marketScreenType,
    setMarketScreenType,
    marketDatePosted,
    setMarketDatePosted,
    marketWorkTime,
    setMarketWorkTime,
    marketRqth,
    setMarketRqth,
    marketReplacement,
    setMarketReplacement,
    marketShiftType,
    setMarketShiftType,
    marketMaxTransit,
    setMarketMaxTransit,
    marketWeekendWork,
    setMarketWeekendWork,
    marketStartDateMin,
    setMarketStartDateMin,
    marketDiploma,
    setMarketDiploma,
    marketLangs,
    setMarketLangs,
    marketLicenses,
    setMarketLicenses,
    marketCerts,
    setMarketCerts,
    toggleArrayItem,
    formatExpRangeLabel,
    formatSalaryMinLabel,
  };

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("mobile-filter-state", {
        detail: {
          count: activeFilterCount,
          open: drawerOpen,
          searchOpen: mobileSearchOpen,
          archive: marketStatus.startsWith("archivé,rejeté,refusé"),
        },
      })
    );
  }, [activeFilterCount, drawerOpen, mobileSearchOpen, marketStatus]);

  return (
    <div ref={listTopRef} className="space-y-3 sm:space-y-5">
      {/* Unified Hero Search Area (no outer white container) */}
      <div className="space-y-3">
        <div className={cn("grid gap-2.5 md:grid-cols-[1.5fr_1.15fr_auto]", !mobileSearchOpen && "hidden md:grid")}>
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
            {mobileSearchOpen && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setMobileSearchOpen(false)}
                title="Fermer la recherche"
                aria-label="Fermer la recherche"
                className="h-10 w-10 shrink-0 md:hidden"
              >
                <span className="text-base leading-none">×</span>
              </Button>
            )}
          </div>
        </div>

        {/* Harmonized Scope Toolbar (Filters + Reset + Sort) */}
        <div className={cn("flex flex-wrap items-center justify-between gap-2", mobileSearchOpen ? "border-t pt-3" : "md:border-t md:pt-3")}>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={drawerOpen ? "secondary" : "outline"}
              size="sm"
              className="hidden h-8 gap-2 text-xs md:inline-flex"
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
                className="hidden h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground md:inline-flex"
                onClick={resetActiveFilters}
              >
                <RotateCcw className="h-3 w-3" />
                Effacer filtres
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs">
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
                  onChange={(e) => {
                    props.onCrmSortByChange(e.target.value as CrmSortBy);
                    setCrmPage(1);
                  }}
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
                onChange={(e) => {
                  props.onMarketSortByChange(e.target.value as MarketSortBy);
                  setMarketPage(1);
                }}
                className="h-8 rounded-md border bg-background px-2.5 text-xs font-medium outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="score">Pertinence</option>
                <option value="recent">Plus récentes</option>
                <option value="start_date">Prise de poste</option>
                <option value="rate">Rémunération / TJM</option>
                <option value="category">Par catégorie</option>
                <option value="name">Entreprise (A-Z)</option>
              </select>
            )}
          </div>
        </div>

        {/* Filter Drawer (Desktop Collapsible / Mobile Bottom Sheet) */}
        {isMobile ? (
          drawerOpen && (
            <div
              className="fixed inset-0 z-50 flex flex-col justify-end bg-black/45 backdrop-blur-xs overscroll-none touch-none"
              onClick={() => setDrawerOpen(false)}
            >
              <div
                className="flex max-h-[85vh] flex-col rounded-t-2xl border-t bg-background shadow-2xl overscroll-contain"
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
                        className="h-10 w-10"
                        onClick={() => setDrawerOpen(false)}
                        aria-label="Fermer les filtres"
                      >
                        <X className="h-5 w-5" />
                      </Button>
                    </div>
                  </div>
                </div>
                <div className="overflow-y-auto overscroll-contain touch-pan-y px-4 py-3">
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
              <MarketFiltersPanel {...marketFilterProps} layout="mobile" />
            )}
                </div>
                <div className="flex gap-2 border-t bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                  {activeFilterCount > 0 && (
                    <Button type="button" variant="outline" className="h-11 shrink-0 gap-1.5 px-4 text-sm" onClick={resetActiveFilters}>
                      <RotateCcw className="h-4 w-4" />
                      Effacer
                    </Button>
                  )}
                  <Button type="button" className="h-11 flex-1 text-sm font-medium" onClick={() => setDrawerOpen(false)}>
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
                <div className="rounded-xl border bg-card p-4">
                  <MarketFiltersPanel {...marketFilterProps} layout="desktop" />
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>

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

      {/* View Mode Switcher (Liste / Carte) */}
      <div className="flex items-center justify-end">
        <div className="inline-flex h-8 items-center rounded-md border bg-background p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={cn(
              "inline-flex h-6.5 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors",
              viewMode === "list"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <List className="h-3.5 w-3.5" />
            <span>Liste</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("map")}
            className={cn(
              "inline-flex h-6.5 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors",
              viewMode === "map"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <MapIcon className="h-3.5 w-3.5" />
            <span>Carte</span>
          </button>
        </div>
      </div>

      {/* Results List or Map */}
      <div className="space-y-3">
        {viewMode === "map" ? (
          props.scope === "crm" ? (
            <Suspense fallback={<Card className="p-8 text-center text-xs text-muted-foreground">Chargement de la carte...</Card>}>
              <MapView
                items={crmMapData.items}
                unlocatedCount={crmMapData.unlocatedCount}
                entityLabel="entreprise(s)"
                homeLocation={
                  props.userProfile?.home_lat != null && props.userProfile?.home_lng != null
                    ? { lat: props.userProfile.home_lat, lng: props.userProfile.home_lng, address: props.userProfile.home_address }
                    : null
                }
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
                homeLocation={
                  props.userProfile?.home_lat != null && props.userProfile?.home_lng != null
                    ? { lat: props.userProfile.home_lat, lng: props.userProfile.home_lng, address: props.userProfile.home_address }
                    : null
                }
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
                prospects={props.prospects}
                isViewed={props.isOfferViewed?.(offer)}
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
