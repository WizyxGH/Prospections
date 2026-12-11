import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft, Bell, BookmarkPlus, ChevronRight, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertsSettingsPage } from "@/components/settings/AlertsSettingsPage";
import { NotificationsSettingsPage } from "@/components/settings/NotificationsSettingsPage";
import { DEFAULT_PROFILE, ProfileSettingsPage } from "@/components/settings/ProfileSettingsPage";
import { fetchRecommendations, fetchUserSettings } from "@/lib/api";
import type { MainView, NotificationSettings, Offer, RecommendationsData, SearchAlert, UserProfile } from "@/types";

export type SettingsPage = "settings" | "profile" | "alerts" | "notifications";

interface SettingsViewProps {
  page: SettingsPage;
  offers?: Offer[];
  rawOffers?: Offer[];
  onOpenOffer?: (offer: Offer) => void;
  onNavigate: (view: MainView) => void;
  onOffersChanged: () => void;
  onApplyAlert?: (alert: SearchAlert) => void;
  onProfileChange?: (profile: UserProfile) => void;
}

const PAGE_META: Record<SettingsPage, { title: string; subtitle: string }> = {
  settings: {
    title: "Paramètres",
    subtitle: "Choisissez la section que vous souhaitez configurer.",
  },
  profile: {
    title: "Mon profil",
    subtitle: "Renseignez vos diplômes, permis, langues et compétences pour affiner la pertinence des offres.",
  },
  alerts: {
    title: "Alertes de recherche",
    subtitle: "Enregistrez vos recherches favorites et choisissez leur fréquence de suivi.",
  },
  notifications: {
    title: "Notifications",
    subtitle: "Configurez les notifications push navigateur et les signaux sonores.",
  },
};

export function SettingsView({ page, offers = [], rawOffers, onOpenOffer, onNavigate, onOffersChanged, onApplyAlert, onProfileChange }: SettingsViewProps) {
  const [loaded, setLoaded] = useState(false);
  const [recs, setRecs] = useState<RecommendationsData>({
    disliked_companies: [],
    disliked_keywords: [],
    disliked_categories: [],
    dismissed_offers: [],
  });
  const [notifs, setNotifs] = useState<NotificationSettings>({
    push_enabled: true,
    min_score: 60,
    alert_frequency: "instant",
    sound_enabled: true,
  });
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [alerts, setAlerts] = useState<SearchAlert[]>([]);

  const [alertsInFormMode, setAlertsInFormMode] = useState(false);

  const loadAll = async () => {
    try {
      const [rData, sData] = await Promise.all([fetchRecommendations(), fetchUserSettings()]);
      setRecs(rData);
      if (sData?.notifications) setNotifs(sData.notifications);
      if (sData?.profile) setProfile({ ...DEFAULT_PROFILE, ...sData.profile });
      if (Array.isArray(sData?.alerts)) setAlerts(sData.alerts);
    } catch (e) {
      console.error("Erreur chargement paramètres:", e);
    } finally {
      setLoaded(true);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const meta = PAGE_META[page];

  return (
    <motion.div
      key={page}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      className="space-y-5"
    >
      <div className="space-y-1.5">
        {page !== "settings" && !(page === "alerts" && alertsInFormMode) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onNavigate("settings")}
            className="-ml-2 h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Retour aux paramètres
          </Button>
        )}
        <h2 className="text-xl font-semibold tracking-tight">{meta.title}</h2>
        <p className="text-sm text-muted-foreground">{meta.subtitle}</p>
      </div>

      {page === "settings" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => onNavigate("profile")}
            className="group flex flex-col justify-between gap-4 rounded-xl border bg-card p-5 text-left transition-all hover:border-primary/40 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <User className="h-5 w-5" />
              </span>
              <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-foreground">Mon profil</div>
              <p className="text-xs text-muted-foreground">
                Diplômes, permis, langues, compétences et portfolio pour affiner les recommandations.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("alerts")}
            className="group flex flex-col justify-between gap-4 rounded-xl border bg-card p-5 text-left transition-all hover:border-primary/40 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <BookmarkPlus className="h-5 w-5" />
              </span>
              <div className="flex items-center gap-2">
                {alerts.length > 0 && (
                  <Badge variant="secondary" className="text-xs">
                    {alerts.length}
                  </Badge>
                )}
                <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-foreground">Alertes de recherche</div>
              <p className="text-xs text-muted-foreground">
                Créez, modifiez et activez vos recherches enregistrées avec critères détaillés.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("notifications")}
            className="group flex flex-col justify-between gap-4 rounded-xl border bg-card p-5 text-left transition-all hover:border-primary/40 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Bell className="h-5 w-5" />
              </span>
              <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-foreground">Notifications</div>
              <p className="text-xs text-muted-foreground">
                Notifications push navigateur et signal sonore lors de nouvelles alertes.
              </p>
            </div>
          </button>
        </div>
      )}

      {loaded && page === "profile" && (
        <ProfileSettingsPage
          initialProfile={profile}
          recs={recs}
          rawOffers={rawOffers ?? offers}
          onOpenOffer={onOpenOffer}
          onProfileSaved={(p) => {
            setProfile(p);
            onProfileChange?.(p);
          }}
          onRefreshAll={loadAll}
          onOffersChanged={onOffersChanged}
        />
      )}

      {loaded && page === "alerts" && (
        <AlertsSettingsPage alerts={alerts} offers={offers} userProfile={profile} onAlertsChange={setAlerts} onApplyAlert={onApplyAlert} onModeChange={(m) => setAlertsInFormMode(m === "form")} />
      )}

      {loaded && page === "notifications" && (
        <NotificationsSettingsPage initialNotifs={notifs} />
      )}
    </motion.div>
  );
}
