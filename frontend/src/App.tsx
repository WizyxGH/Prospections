import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Navbar } from "@/components/Navbar";
import { SearchView } from "@/components/SearchView";
import type { CrmItem } from "@/components/CrmCard";

const FavsView = lazy(() => import("@/components/FavsView").then((m) => ({ default: m.FavsView })));
const SettingsView = lazy(() => import("@/components/SettingsView").then((m) => ({ default: m.SettingsView })));
import {
  dismissOfferApi,
  fetchNetwork,
  fetchOffers,
  fetchProspects,
  initServiceWorker,
  markProspectSentApi,
  updateNetworkApi,
  updateOfferStatusApi,
  updateProspectApi,
} from "@/lib/api";
import { isProspectStarred, toggleStarProspectInStorage } from "@/lib/radar";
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
} from "@/types";

const VIEW_PATHS: Record<MainView, string> = {
  search: "/",
  favs: "/favoris",
  settings: "/parametres",
  profile: "/parametres/profil",
  alerts: "/parametres/alertes",
  notifications: "/parametres/notifications",
};

function viewFromPath(pathname: string): MainView {
  const clean = pathname.replace(/\/+$/, "") || "/";
  for (const [view, path] of Object.entries(VIEW_PATHS) as [MainView, string][]) {
    if (path === clean) return view;
  }
  return "search";
}

export function App() {
  const [activeView, setActiveView] = useState<MainView>(() => viewFromPath(window.location.pathname));
  const [scope, setScope] = useState<SearchScope>("crm");

  const navigateView = useCallback((view: MainView) => {
    setActiveView(view);
    const target = VIEW_PATHS[view] || "/";
    if (window.location.pathname !== target) {
      window.history.pushState(null, "", target);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => setActiveView(viewFromPath(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Search bar state
  const [searchQ, setSearchQ] = useState("");
  const [searchLocation, setSearchLocation] = useState("Nice");
  const [searchRadius, setSearchRadius] = useState("exact");

  // CRM state
  const [prospects, setProspects] = useState<Prospect[]>([]);
  const [network, setNetwork] = useState<NetworkContact[]>([]);
  const [crmStatus, setCrmStatus] = useState("");
  const [crmSize, setCrmSize] = useState("");
  const [crmMinScore, setCrmMinScore] = useState(0);
  const [crmHasEmail, setCrmHasEmail] = useState(false);
  const [crmTargetType, setCrmTargetType] = useState<CrmTargetType>("all");
  const [crmSortBy, setCrmSortBy] = useState<CrmSortBy>("score");
  const [starTick, setStarTick] = useState(0);

  // Market state
  const [offers, setOffers] = useState<Offer[]>([]);
  const [totalOffersCount, setTotalOffersCount] = useState(0);
  const [marketSortBy, setMarketSortBy] = useState<MarketSortBy>("score");
  const [appliedAlert, setAppliedAlert] = useState<SearchAlert | null>(null);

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
    } catch (e: unknown) {
      if (e instanceof Error && e.name !== "AbortError") {
        console.error("Erreur chargement CRM:", e);
      }
    }
  }, [searchQ, searchLocation, searchRadius, crmStatus, crmSize, crmMinScore, crmHasEmail]);

  const loadOffers = useCallback(async () => {
    try {
      const res = await fetchOffers(2000);
      if (res && res.offers) {
        setOffers(
          res.offers.map((o) => ({
            ...o,
            offer_type: o.contract || o.offer_type || "cdi",
          }))
        );
        const totalActive = res.counts
          ? (res.counts.nouveau || 0) + (res.counts.sauvegardé || 0) + (res.counts.postulé || 0)
          : res.total || res.offers.length;
        setTotalOffersCount(totalActive || res.offers.length);
      }
    } catch (e) {
      console.warn("Impossible de charger les offres:", e);
    }
  }, []);

  useEffect(() => {
    initServiceWorker();
    loadOffers();
  }, [loadOffers]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadCRM();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadCRM]);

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

  const handleDismissOffer = async (offer: Offer) => {
    const cleanComp = (offer.company || "").trim().toLowerCase();
    let similarPenalized = 0;

    setOffers((prev) => {
      const remaining = prev.filter((o) => o.url !== offer.url);
      if (cleanComp && cleanComp !== "entreprise" && cleanComp !== "confidentiel") {
        return remaining.map((o) => {
          const c = (o.company || "").trim().toLowerCase();
          if (c === cleanComp || (c && (c.includes(cleanComp) || cleanComp.includes(c)))) {
            similarPenalized++;
            return { ...o, score: Math.max(0, (o.score || 0) - 45) };
          }
          return o;
        });
      }
      return remaining;
    });

    toast.success(
      similarPenalized > 0
        ? `Offre écartée. Scoring réajusté (-45 pts pour ${similarPenalized} annonce(s) de ${offer.company})`
        : `Offre écartée. Entreprise "${offer.company || "cible"}" pénalisée dans l'algorithme.`
    );

    try {
      await dismissOfferApi({
        url: offer.url,
        title: offer.title,
        company: offer.company,
        category: offer.metier || "",
        keyword: "",
      });
    } catch {
      toast.error("Erreur lors de l'exclusion de l'offre");
    }
  };

  const handleToggleOfferStatus = async (offer: Offer, targetStatus: "sauvegardé" | "postulé") => {
    const prevStatus = offer.status || "nouveau";
    const nextStatus = prevStatus === targetStatus ? "nouveau" : targetStatus;

    setOffers((prev) =>
      prev.map((o) => (o.url === offer.url ? { ...o, status: nextStatus } : o))
    );

    try {
      await updateOfferStatusApi(offer.url, nextStatus);
      if (targetStatus === "sauvegardé") {
        toast.success(nextStatus === "sauvegardé" ? "Offre ajoutée aux favoris ★" : "Retirée des favoris");
      } else {
        toast.success(nextStatus === "postulé" ? "Candidature marquée !" : "Statut réinitialisé");
      }
    } catch {
      setOffers((prev) =>
        prev.map((o) => (o.url === offer.url ? { ...o, status: prevStatus } : o))
      );
      toast.error("Erreur lors de la mise à jour");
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
            offers={offers}
            totalOffersCount={totalOffersCount}
            marketSortBy={marketSortBy}
            onMarketSortByChange={setMarketSortBy}
            appliedAlert={appliedAlert}
            onDismissOffer={handleDismissOffer}
            onToggleOfferStatus={handleToggleOfferStatus}
          />
        </div>

        <Suspense
          fallback={
            <div className="py-12 text-center text-sm text-muted-foreground">Chargement...</div>
          }
        >
          {activeView === "favs" && (
            <FavsView
              offers={offers}
              prospects={prospects}
              isStarred={checkStarred}
              onToggleOfferFav={(o) => handleToggleOfferStatus(o, "sauvegardé")}
              onToggleProspectStar={handleToggleStar}
            />
          )}

          {(activeView === "settings" || activeView === "profile" || activeView === "alerts" || activeView === "notifications") && (
            <SettingsView
              page={activeView}
              onNavigate={navigateView}
              onOffersChanged={loadOffers}
              onApplyAlert={handleApplyAlert}
            />
          )}
        </Suspense>
      </main>

      <Toaster position="bottom-right" richColors />
    </div>
  );
}

export default App;
