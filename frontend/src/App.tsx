import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Navbar } from "@/components/Navbar";
import { DismissOfferDialog } from "@/components/DismissOfferDialog";
import type { CrmItem } from "@/components/CrmCard";

const SearchView = lazy(() => import("@/components/SearchView").then((m) => ({ default: m.SearchView })));

const FavsView = lazy(() => import("@/components/FavsView").then((m) => ({ default: m.FavsView })));
const OfferDetailView = lazy(() => import("@/components/OfferDetailView").then((m) => ({ default: m.OfferDetailView })));
const CompanyDetailView = lazy(() => import("@/components/CompanyDetailView").then((m) => ({ default: m.CompanyDetailView })));
const SettingsView = lazy(() => import("@/components/SettingsView").then((m) => ({ default: m.SettingsView })));
import {
  dismissOfferApi,
  fetchCompanyAliasesApi,
  fetchNetwork,
  fetchOffers,
  fetchProspects,
  fetchUserSettings,
  fetchViewedOffersApi,
  initServiceWorker,
  markProspectSentApi,
  restoreOfferApi,
  saveViewedOffersApi,
  updateNetworkApi,
  updateOfferStatusApi,
  updateProspectApi,
} from "@/lib/api";
import { applyConsultationScoring, applyProfileExclusions, deduplicateOffers, isProspectStarred, registerLearnedCompanyAlias, setLearnedCompanyAliases, toggleStarProspectInStorage } from "@/lib/radar";
import { syncUrlSearchParams } from "@/lib/url-params";
import type {
  CrmSortBy,
  CrmTargetType,
  MainView,
  MarketSortBy,
  NetworkContact,
  Offer,
  Prospect,
  SearchAlert,
  SearchScope,
  UserProfile,
} from "@/types";

const VIEW_PATHS: Record<MainView, string> = {
  search: "/",
  favs: "/favorites",
  offer: "/offer",
  company: "/company",
  settings: "/settings",
  profile: "/settings/profile",
  alerts: "/settings/alerts",
  notifications: "/settings/notifications",
};

const BASE_PREFIX = (import.meta.env.BASE_URL || "/").replace(/\/+$/, "");

function withBase(path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${BASE_PREFIX}${clean}` || "/";
}

function viewFromPath(pathname: string): MainView {
  let clean = pathname.replace(/\/+$/, "") || "/";
  if (BASE_PREFIX && clean.startsWith(BASE_PREFIX)) {
    clean = clean.slice(BASE_PREFIX.length) || "/";
  }
  for (const [view, path] of Object.entries(VIEW_PATHS) as [MainView, string][]) {
    if (path === clean) return view;
  }
  return "search";
}

function readStorageCache<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorageCache(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

interface PersistedUiState {
  scope?: SearchScope;
  searchQ?: string;
  searchLocation?: string;
  searchRadius?: string;
  crmStatus?: string;
  crmSize?: string;
  crmMinScore?: number;
  crmHasEmail?: boolean;
  crmTargetType?: CrmTargetType;
  crmSortBy?: CrmSortBy;
  marketSortBy?: MarketSortBy;
}

const UI_STATE_KEY = "p_ui_state";

export function App() {
  const initialUi = useMemo(() => readStorageCache<PersistedUiState>(UI_STATE_KEY, {}), []);
  const initialUrlParams = useMemo(() => {
    if (viewFromPath(window.location.pathname) !== "search") return null;
    const sp = new URLSearchParams(window.location.search);
    return Array.from(sp.keys()).length > 0 ? sp : null;
  }, []);
  const [activeView, setActiveView] = useState<MainView>(() => viewFromPath(window.location.pathname));
  const [scope, setScope] = useState<SearchScope>(() => {
    const urlTab = initialUrlParams?.get("tab");
    if (urlTab === "market" || urlTab === "crm") return urlTab;
    return initialUi.scope === "market" ? "market" : "crm";
  });

  const navigateView = useCallback((view: MainView) => {
    setActiveView(view);
    const target = withBase(VIEW_PATHS[view] || "/");
    if (window.location.pathname !== target) {
      window.history.pushState(null, "", target);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => setActiveView(viewFromPath(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Search bar state (URL params > localStorage > defaults)
  const [searchQ, setSearchQ] = useState(() => initialUrlParams?.get("q") ?? initialUi.searchQ ?? "");
  const [searchLocation, setSearchLocation] = useState(
    () => initialUrlParams?.get("city") ?? initialUi.searchLocation ?? "Nice"
  );
  const [searchRadius, setSearchRadius] = useState(
    () => initialUrlParams?.get("radius") ?? initialUi.searchRadius ?? "exact"
  );

  // CRM state (hydrated synchronously from cache for instant display)
  const [prospects, setProspects] = useState<Prospect[]>(() => readStorageCache("p_cache_prospects", []));
  const [network, setNetwork] = useState<NetworkContact[]>(() => readStorageCache("p_cache_network", []));
  const [crmStatus, setCrmStatus] = useState(
    () => initialUrlParams?.get("status") ?? initialUi.crmStatus ?? ""
  );
  const [crmSize, setCrmSize] = useState(
    () => initialUrlParams?.get("size") ?? initialUi.crmSize ?? ""
  );
  const [crmMinScore, setCrmMinScore] = useState(() => {
    const u = initialUrlParams?.get("min_score");
    return u !== null ? Number(u) || 0 : (initialUi.crmMinScore ?? 0);
  });
  const [crmHasEmail, setCrmHasEmail] = useState(() => {
    const u = initialUrlParams?.get("email");
    return u !== null ? u === "1" : (initialUi.crmHasEmail ?? false);
  });
  const [crmTargetType, setCrmTargetType] = useState<CrmTargetType>(
    () => (initialUrlParams?.get("target") as CrmTargetType) || initialUi.crmTargetType || "all"
  );
  const [crmSortBy, setCrmSortBy] = useState<CrmSortBy>(() => {
    const sortVal = initialUrlParams?.get("sort");
    if (scope === "crm" && sortVal && ["score", "name", "age", "recent"].includes(sortVal)) return sortVal as CrmSortBy;
    return initialUi.crmSortBy ?? "score";
  });
  const [starTick, setStarTick] = useState(0);

  // Market state (hydrated synchronously from cache for instant display)
  const [offers, setOffers] = useState<Offer[]>(() => readStorageCache("p_cache_offers", []));
  const [marketLoading, setMarketLoading] = useState<boolean>(() => readStorageCache("p_cache_offers", []).length === 0);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [totalOffersCount, setTotalOffersCount] = useState<number>(() => readStorageCache("p_cache_offers", []).length);
  const [marketSortBy, setMarketSortBy] = useState<MarketSortBy>(() => {
    const sortVal = initialUrlParams?.get("sort");
    if (sortVal && ["score", "date", "salary", "tjm"].includes(sortVal)) return sortVal as MarketSortBy;
    return initialUi.marketSortBy ?? "score";
  });

  useEffect(() => {
    writeStorageCache(UI_STATE_KEY, {
      scope,
      searchQ,
      searchLocation,
      searchRadius,
      crmStatus,
      crmSize,
      crmMinScore,
      crmHasEmail,
      crmTargetType,
      crmSortBy,
      marketSortBy,
    } satisfies PersistedUiState);
  }, [
    scope,
    searchQ,
    searchLocation,
    searchRadius,
    crmStatus,
    crmSize,
    crmMinScore,
    crmHasEmail,
    crmTargetType,
    crmSortBy,
    marketSortBy,
  ]);

  // Synchroniser les paramètres de recherche dans l'URL pour rendre le lien partageable
  useEffect(() => {
    if (activeView !== "search") return;
    const activeSort = scope === "market" ? marketSortBy : crmSortBy;
    const isDefaultScope = scope === "crm" && !searchQ.trim() && searchLocation === "Nice" && searchRadius === "exact";
    syncUrlSearchParams(
      withBase("/"),
      [
        { key: "tab", value: scope, isDefault: isDefaultScope },
        { key: "q", value: searchQ.trim() },
        {
          key: "city",
          value: searchLocation.trim(),
          isDefault: searchLocation.trim() === "Nice" && isDefaultScope,
        },
        { key: "radius", value: searchRadius, isDefault: searchRadius === "exact" },
        { key: "sort", value: activeSort, isDefault: activeSort === "score" },
        ...(scope === "crm"
          ? [
              { key: "status", value: crmStatus },
              { key: "size", value: crmSize },
              { key: "min_score", value: crmMinScore > 0 ? String(crmMinScore) : "" },
              { key: "email", value: crmHasEmail ? "1" : "" },
              { key: "target", value: crmTargetType, isDefault: crmTargetType === "all" },
            ]
          : []),
      ],
      scope === "crm" ? [] : ["status", "size", "min_score", "email", "target"]
    );
  }, [
    activeView,
    scope,
    searchQ,
    searchLocation,
    searchRadius,
    crmStatus,
    crmSize,
    crmMinScore,
    crmHasEmail,
    crmTargetType,
    crmSortBy,
    marketSortBy,
  ]);
  const [appliedAlert, setAppliedAlert] = useState<SearchAlert | null>(null);
  const [selectedOffer, setSelectedOffer] = useState<Offer | null>(null);
  const [selectedCompany, setSelectedCompany] = useState<{ name: string; siren?: string } | null>(null);
  const [viewedUrls, setViewedUrls] = useState<Set<string>>(
    () => new Set(readStorageCache<string[]>("p_viewed_offers", []))
  );
  const viewedUrlsRef = useRef(viewedUrls);
  viewedUrlsRef.current = viewedUrls;

  const isOfferViewed = useCallback(
    (offerOrUrl: Offer | string) => {
      if (typeof offerOrUrl === "string") return viewedUrls.has(offerOrUrl);
      if (offerOrUrl.url && viewedUrls.has(offerOrUrl.url)) return true;
      return Boolean(offerOrUrl.alt_sources?.some((a) => a.url && viewedUrls.has(a.url)));
    },
    [viewedUrls]
  );
  const scoredOffers = useMemo(
    () => applyProfileExclusions(applyConsultationScoring(offers, viewedUrls), userProfile),
    [offers, viewedUrls, userProfile]
  );

  const markOfferViewed = useCallback((offer: Offer) => {
    const urls = [offer.url, ...(offer.alt_sources || []).map((a) => a.url)].filter(Boolean);
    const missing = urls.filter((u) => !viewedUrlsRef.current.has(u));
    if (!missing.length) return;
    const next = new Set(viewedUrlsRef.current);
    for (const u of missing) next.add(u);
    viewedUrlsRef.current = next;
    writeStorageCache("p_viewed_offers", Array.from(next).slice(-5000));
    setViewedUrls(next);
    void saveViewedOffersApi(missing);
  }, []);

  const handleOpenOffer = useCallback(
    (offer: Offer) => {
      setSelectedOffer(offer);
      markOfferViewed(offer);
      setActiveView("offer");
      const offerPath = offer.id ? `/offer?id=${offer.id}` : `/offer?url=${encodeURIComponent(offer.url)}`;
      window.history.pushState(null, "", withBase(offerPath));
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [markOfferViewed]
  );

  const handleOpenCompany = useCallback((name: string, siren?: string) => {
    setSelectedCompany({ name, siren });
    setActiveView("company");
    const sp = new URLSearchParams({ name });
    if (siren) sp.set("siren", siren);
    window.history.pushState(null, "", withBase(`/company?${sp.toString()}`));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const resolvedCompany = useMemo(() => {
    if (selectedCompany) return selectedCompany;
    if (activeView === "company") {
      const sp = new URLSearchParams(window.location.search);
      const name = sp.get("name") || "";
      const siren = sp.get("siren") || undefined;
      if (name || siren) return { name, siren };
    }
    return null;
  }, [selectedCompany, activeView]);

  const resolvedOffer = useMemo(() => {
    if (selectedOffer) {
      return offers.find((o) => o.url === selectedOffer.url) || selectedOffer;
    }
    if (activeView === "offer") {
      const sp = new URLSearchParams(window.location.search);
      const idParam = Number(sp.get("id"));
      if (idParam > 0) {
        const byId = offers.find((o) => o.id === idParam);
        if (byId) return byId;
      }
      const urlParam = sp.get("url");
      if (urlParam) return offers.find((o) => o.url === urlParam) || null;
    }
    return null;
  }, [selectedOffer, activeView, offers]);

  const handleApplyAlert = useCallback(
    (alert: SearchAlert) => {
      setSearchQ(alert.query || "");
      setSearchLocation(alert.city || "");
      setSearchRadius(alert.radius || "25");
      setScope("market");
      setAppliedAlert(alert);
      navigateView("search");
      toast.success(`Alerte « ${alert.name} » appliquée`);
    },
    [navigateView]
  );

  const crmAbortRef = useRef<AbortController | null>(null);

  const loadCRM = useCallback(async () => {
    if (crmAbortRef.current) crmAbortRef.current.abort();
    const ctrl = new AbortController();
    crmAbortRef.current = ctrl;

    try {
      const [pData, nData] = await Promise.all([
        fetchProspects(
          {
            q: searchQ.trim(),
            loc: searchLocation.trim(),
            radius: searchRadius,
            status: crmStatus,
            size: crmSize,
            min_score: String(crmMinScore),
            has_email: crmHasEmail ? "1" : "0",
          },
          ctrl.signal
        ),
        fetchNetwork(
          {
            q: searchQ.trim(),
            loc: searchLocation.trim(),
            radius: searchRadius,
            status: crmStatus,
          },
          ctrl.signal
        ),
      ]);
      setProspects(pData);
      setNetwork(nData);
      if (!searchQ.trim() && !crmStatus && !crmSize && crmMinScore === 0 && !crmHasEmail) {
        writeStorageCache("p_cache_prospects", pData);
        writeStorageCache("p_cache_network", nData);
      }
    } catch (e: unknown) {
      if (e instanceof Error && e.name !== "AbortError") {
        console.error("Erreur chargement CRM:", e);
      }
    }
  }, [searchQ, searchLocation, searchRadius, crmStatus, crmSize, crmMinScore, crmHasEmail]);

  const loadOffers = useCallback(async () => {
    try {
      const [aliases, res] = await Promise.all([
        fetchCompanyAliasesApi(),
        fetchOffers(1200),
      ]);
      setLearnedCompanyAliases(aliases);
      if (res && res.offers) {
        const mapped = deduplicateOffers(
          res.offers.map((o) => ({
            ...o,
            offer_type: o.contract || o.offer_type || "cdi",
          }))
        );
        setOffers(mapped);
        writeStorageCache("p_cache_offers", mapped.slice(0, 1200));
        const totalActive = res.counts
          ? (res.counts.nouveau || 0) + (res.counts.sauvegardé || 0) + (res.counts.postulé || 0)
          : mapped.length;
        setTotalOffersCount(totalActive || mapped.length);

        setTimeout(async () => {
          try {
            let offset = 1200;
            const pageSize = 3500;
            const extraRaw: Offer[] = [];
            while (offset < 35000) {
              const batchPair = await Promise.all([
                fetchOffers(pageSize, "", offset),
                fetchOffers(pageSize, "", offset + pageSize).catch(() => null),
              ]);
              const b1 = batchPair[0]?.offers || [];
              const b2 = batchPair[1]?.offers || [];
              if (b1.length) extraRaw.push(...b1);
              if (b2.length) extraRaw.push(...b2);
              if (b1.length < pageSize || b2.length < pageSize) break;
              offset += pageSize * 2;
            }
            if (extraRaw.length) {
              const mappedExtra = extraRaw.map((o) => ({
                ...o,
                offer_type: o.contract || o.offer_type || "cdi",
              }));
              setOffers((prev) => {
                const seen = new Set(prev.map((o) => o.url));
                const next = mappedExtra.filter((o) => o.url && !seen.has(o.url));
                if (!next.length) return prev;
                return deduplicateOffers([...prev, ...next]);
              });
            }
          } catch {
            // Keep fast initial batch if background fetch fails
          }
        }, 200);
      }
    } catch (e) {
      console.warn("Impossible de charger les offres:", e);
    } finally {
      setMarketLoading(false);
    }
  }, []);

  const expiredLoadedRef = useRef(false);
  const loadExpiredOffers = useCallback(async () => {
    if (expiredLoadedRef.current) return;
    expiredLoadedRef.current = true;
    try {
      const results = await Promise.all([
        fetchOffers(500, "expiré").catch(() => null),
        fetchOffers(500, "rejeté").catch(() => null),
        fetchOffers(500, "archivé").catch(() => null),
        fetchOffers(500, "refusé").catch(() => null),
      ]);
      const allExtra = results.flatMap((res) => res?.offers || []);
      if (allExtra.length) {
        const mapped = allExtra.map((o) => ({
          ...o,
          offer_type: o.contract || o.offer_type || "cdi",
        }));
        setOffers((prev) => {
          const seen = new Set(prev.map((o) => o.url));
          const extra = mapped.filter((o) => o.url && !seen.has(o.url));
          return extra.length ? [...prev, ...extra] : prev;
        });
      }
    } catch {
      expiredLoadedRef.current = false;
    }
  }, []);

  useEffect(() => {
    initServiceWorker();
    loadOffers();
    fetchUserSettings()
      .then((s) => {
        if (s?.profile) setUserProfile(s.profile);
      })
      .catch(() => {});
    fetchViewedOffersApi().then((cloudUrls) => {
      if (!cloudUrls.length) {
        const local = readStorageCache<string[]>("p_viewed_offers", []);
        if (local.length) void saveViewedOffersApi(local);
        return;
      }
      setViewedUrls((prev) => {
        const merged = Array.from(new Set([...Array.from(prev), ...cloudUrls])).slice(-5000);
        writeStorageCache("p_viewed_offers", merged);
        if (merged.length > cloudUrls.length) {
          void saveViewedOffersApi(merged);
        }
        return new Set(merged);
      });
    });
  }, [loadOffers]);

  const initialCrmLoadedRef = useRef(false);
  const crmNeeded = activeView === "favs" || activeView === "company" || activeView === "offer" || (activeView === "search" && scope === "crm");

  useEffect(() => {
    if (initialCrmLoadedRef.current) return;
    if (!crmNeeded) {
      const idleTimer = setTimeout(() => {
        if (!initialCrmLoadedRef.current) {
          initialCrmLoadedRef.current = true;
          loadCRM();
        }
      }, 2500);
      return () => clearTimeout(idleTimer);
    }
    initialCrmLoadedRef.current = true;
    loadCRM();
  }, [loadCRM, crmNeeded]);

  const checkStarred = useCallback(
    (item: Prospect | CrmItem) => {
      void starTick;
      const isClient = "_kind" in item ? item._kind === "client" : true;
      return isProspectStarred(item, isClient);
    },
    [starTick]
  );

  const handleToggleStar = (item: Prospect | CrmItem) => {
    const isClient = "_kind" in item ? item._kind === "client" : true;
    const nowStarred = toggleStarProspectInStorage(item, isClient);
    setStarTick((t) => t + 1);
    toast.success(nowStarred ? "Entreprise ajoutée aux favoris ★" : "Entreprise retirée des favoris");
  };

  const handleCrmStatusUpdate = async (item: CrmItem, newStatus: string) => {
    const isClient = item._kind === "client";
    if (isClient) {
      await updateProspectApi({ siren: item.siren, status: newStatus });
      setProspects((prev) =>
        prev.map((p) => (p.siren === item.siren ? { ...p, status: newStatus } : p))
      );
      if (newStatus.toLowerCase() === "refusé" || newStatus.toLowerCase() === "archivé") {
        loadOffers();
      }
    } else {
      await updateNetworkApi({ linkedin_url: item.linkedin_url, status: newStatus });
      setNetwork((prev) =>
        prev.map((n) => (n.linkedin_url === item.linkedin_url ? { ...n, status: newStatus } : n))
      );
    }
    toast.success(`Statut mis à jour : ${newStatus}`);
  };

  const handleCrmSaveNotes = async (item: CrmItem, notes: string) => {
    const isClient = item._kind === "client";
    if (isClient) {
      await updateProspectApi({ siren: item.siren, notes });
      setProspects((prev) => prev.map((p) => (p.siren === item.siren ? { ...p, notes } : p)));
    } else {
      await updateNetworkApi({ linkedin_url: item.linkedin_url, notes });
      setNetwork((prev) =>
        prev.map((n) => (n.linkedin_url === item.linkedin_url ? { ...n, notes } : n))
      );
    }
    toast.success("Notes enregistrées");
  };

  const handleCrmMarkSent = async (item: CrmItem) => {
    if (item._kind !== "client") return;
    const res = await markProspectSentApi(item.siren);
    setProspects((prev) => prev.map((p) => (p.siren === item.siren ? { ...p, ...res } : p)));
    toast.success(`Envoi enregistré · Prochaine relance : ${res.next_action_at || "programmée"}`);
  };

  const [pendingDismissOffer, setPendingDismissOffer] = useState<Offer | null>(null);

  const handleDismissOffer = async (offer: Offer) => {
    const isDismissed = offer.status === "rejeté" || offer.status === "refusé";
    if (isDismissed) {
      setOffers((prev) => prev.map((o) => (o.url === offer.url ? { ...o, status: "nouveau" } : o)));
      toast.success("Annonce rétablie.");
      try {
        await restoreOfferApi(offer.url);
      } catch {
        toast.error("Erreur lors du rétablissement de l'offre");
      }
      return;
    }
    setPendingDismissOffer(offer);
  };

  const confirmDismissOffer = async (reason: string, reasonDetail?: string) => {
    const offer = pendingDismissOffer;
    if (!offer) return;
    setPendingDismissOffer(null);
    setOffers((prev) => {
      const next = prev.map((o) => (o.url === offer.url ? { ...o, status: "rejeté" } : o));
      setTimeout(() => writeStorageCache("p_cache_offers", next), 0);
      return next;
    });

    toast.success("Annonce écartée.");

    try {
      await dismissOfferApi({
        url: offer.url,
        title: offer.title,
        company: offer.company,
        category: offer.metier || "",
        keyword: "",
        reason,
        reason_detail: reasonDetail,
        block_company: reason === "company_not_interested",
      });
    } catch {
      toast.error("Erreur lors de l'exclusion de l'offre");
    }
  };

  const handleToggleOfferStatus = async (offer: Offer, targetStatus: "sauvegardé" | "postulé" | string) => {
    const prevStatus = offer.status || "nouveau";
    const isToggle = targetStatus === "sauvegardé" || targetStatus === "postulé";
    const nextStatus = isToggle && prevStatus === targetStatus ? "nouveau" : targetStatus;

    setOffers((prev) => {
      const next = prev.map((o) => (o.url === offer.url ? { ...o, status: nextStatus } : o));
      setTimeout(() => writeStorageCache("p_cache_offers", next), 0);
      return next;
    });

    try {
      const res = await updateOfferStatusApi(offer.url, nextStatus);
      if (res && res.ok === false) {
        throw new Error("Offre introuvable sur le serveur");
      }
      if (targetStatus === "sauvegardé") {
        toast.success(nextStatus === "sauvegardé" ? "Offre ajoutée aux favoris ★" : "Retirée des favoris");
      } else if (nextStatus === "nouveau") {
        toast.success("Statut réinitialisé");
      } else {
        toast.success(`Statut mis à jour : ${nextStatus.replace("_", " ")}`);
      }
    } catch (err) {
      setOffers((prev) =>
        prev.map((o) => (o.url === offer.url ? { ...o, status: prevStatus } : o))
      );
      const detail = err instanceof Error && err.message ? ` (${err.message})` : "";
      toast.error(`Erreur lors de la mise à jour${detail}`);
    }
  };

  const totalFavs = useMemo(() => {
    const favOffersCount = offers.filter((o) => o.status === "sauvegardé").length;
    const favCrmCount = prospects.filter((p) => checkStarred(p)).length;
    return favOffersCount + favCrmCount;
  }, [offers, prospects, checkStarred]);

  return (
    <div className="min-h-screen bg-background pb-24 md:pb-10">
      <Navbar activeView={activeView} onSelectView={navigateView} totalFavs={totalFavs} />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className={activeView === "search" ? "block" : "hidden"}>
          <SearchView
            isActiveSearchView={activeView === "search"}
            scope={scope}
            onScopeChange={setScope}
            searchQ={searchQ}
            onSearchQChange={setSearchQ}
            searchLocation={searchLocation}
            onSearchLocationChange={setSearchLocation}
            searchRadius={searchRadius}
            onSearchRadiusChange={setSearchRadius}
            onTriggerSearch={loadCRM}
            prospects={prospects}
            network={network}
            crmStatus={crmStatus}
            onCrmStatusChange={setCrmStatus}
            crmSize={crmSize}
            onCrmSizeChange={setCrmSize}
            crmMinScore={crmMinScore}
            onCrmMinScoreChange={setCrmMinScore}
            crmHasEmail={crmHasEmail}
            onCrmHasEmailChange={setCrmHasEmail}
            crmTargetType={crmTargetType}
            onCrmTargetTypeChange={setCrmTargetType}
            crmSortBy={crmSortBy}
            onCrmSortByChange={setCrmSortBy}
            isStarred={checkStarred}
            onToggleStar={handleToggleStar}
            onCrmStatusUpdate={handleCrmStatusUpdate}
            onCrmSaveNotes={handleCrmSaveNotes}
            onCrmMarkSent={handleCrmMarkSent}
            offers={scoredOffers}
            userProfile={userProfile ?? undefined}
            totalOffersCount={totalOffersCount}
            marketSortBy={marketSortBy}
            onMarketSortByChange={setMarketSortBy}
            appliedAlert={appliedAlert}
            isOfferViewed={isOfferViewed}
            onSelectOffer={handleOpenOffer}
            onDismissOffer={handleDismissOffer}
            onToggleOfferStatus={handleToggleOfferStatus}
            onLoadExpiredOffers={loadExpiredOffers}
          />
        </div>

        <Suspense
          fallback={
            <div className="space-y-5 animate-pulse">
              <div className="h-8 w-24 rounded-md bg-muted" />
              <div className="rounded-xl border bg-card p-6 space-y-3">
                <div className="flex items-center gap-3.5">
                  <div className="h-12 w-12 rounded-xl bg-muted" />
                  <div className="space-y-2 flex-1">
                    <div className="h-5 w-48 rounded bg-muted" />
                    <div className="h-3.5 w-72 rounded bg-muted" />
                  </div>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="h-36 rounded-xl border bg-card p-4 space-y-3">
                  <div className="h-4 w-3/4 rounded bg-muted" />
                  <div className="h-3 w-1/2 rounded bg-muted" />
                  <div className="h-3 w-2/3 rounded bg-muted" />
                </div>
                <div className="h-36 rounded-xl border bg-card p-4 space-y-3">
                  <div className="h-4 w-3/4 rounded bg-muted" />
                  <div className="h-3 w-1/2 rounded bg-muted" />
                  <div className="h-3 w-2/3 rounded bg-muted" />
                </div>
              </div>
            </div>
          }
        >
          {activeView === "offer" && (
            <OfferDetailView
              offer={resolvedOffer}
              allOffers={offers}
              prospects={prospects}
              onBack={() => navigateView("search")}
              onDismiss={handleDismissOffer}
              onToggleStatus={handleToggleOfferStatus}
              onSelectCompany={handleOpenCompany}
              onMarkViewed={markOfferViewed}
              onOfferMerged={(_keepUrl, dropUrl, keepCompany, dropCompany) => {
                if (dropCompany && keepCompany) {
                  registerLearnedCompanyAlias(dropCompany, keepCompany);
                }
                setOffers((prev) => {
                  const next = deduplicateOffers(prev.filter((o) => o.url !== dropUrl));
                  writeStorageCache("p_cache_offers", next);
                  return next;
                });
              }}
              onOfferExpired={(url) => {
                setOffers((prev) => {
                  const next = prev.filter((o) => o.url !== url);
                  writeStorageCache("p_cache_offers", next);
                  return next;
                });
              }}
            />
          )}

          {activeView === "company" && resolvedCompany && (
            <CompanyDetailView
              companyName={resolvedCompany.name}
              siren={resolvedCompany.siren}
              prospects={prospects}
              offers={scoredOffers}
              loading={marketLoading}
              onBack={() => window.history.back()}
              isOfferViewed={isOfferViewed}
              onSelectOffer={handleOpenOffer}
              onDismissOffer={handleDismissOffer}
              onToggleOfferStatus={handleToggleOfferStatus}
              isStarred={checkStarred}
              onToggleStar={handleToggleStar}
              onCrmStatusUpdate={handleCrmStatusUpdate}
              onCrmSaveNotes={handleCrmSaveNotes}
              onCrmMarkSent={handleCrmMarkSent}
            />
          )}

          {activeView === "favs" && (
            <FavsView
              offers={scoredOffers}
              prospects={prospects}
              isStarred={checkStarred}
              isOfferViewed={isOfferViewed}
              onSelectOffer={handleOpenOffer}
              onDismissOffer={handleDismissOffer}
              onToggleOfferStatus={handleToggleOfferStatus}
              onToggleProspectStar={handleToggleStar}
            />
          )}

          {(activeView === "settings" || activeView === "profile" || activeView === "alerts" || activeView === "notifications") && (
            <SettingsView
              page={activeView}
              offers={scoredOffers}
              rawOffers={offers}
              onOpenOffer={handleOpenOffer}
              onNavigate={navigateView}
              onOffersChanged={loadOffers}
              onApplyAlert={handleApplyAlert}
              onProfileChange={setUserProfile}
            />
          )}
        </Suspense>
      </main>

      <Toaster position="bottom-right" richColors />
      <DismissOfferDialog
        offer={pendingDismissOffer}
        onCancel={() => setPendingDismissOffer(null)}
        onConfirm={confirmDismissOffer}
      />
    </div>
  );
}

export default App;
