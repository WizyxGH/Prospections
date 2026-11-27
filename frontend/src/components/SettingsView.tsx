import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Bell, RotateCcw, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import {
  Tabs,
  TabsContent,
  TabsContents,
  TabsList,
  TabsTrigger,
} from "@/components/animate-ui/components/animate/tabs";
import { Switch } from "@/components/animate-ui/components/radix/switch";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import {
  fetchRecommendations,
  fetchUserSettings,
  requestPushPermission,
  resetRecommendationsApi,
  restoreOfferApi,
  saveNotificationSettingsApi,
  sendSystemNotification,
  unblockCompanyApi,
  unblockKeywordApi,
} from "@/lib/api";
import { formatFrenchDate } from "@/lib/radar";
import type { RecommendationsData } from "@/types";

interface SettingsViewProps {
  onOffersChanged: () => void;
}

export function SettingsView({ onOffersChanged }: SettingsViewProps) {
  const [recs, setRecs] = useState<RecommendationsData>({
    disliked_companies: [],
    disliked_keywords: [],
    disliked_categories: [],
    dismissed_offers: [],
  });
  const [pushEnabled, setPushEnabled] = useState(true);
  const [minScore, setMinScore] = useState(50);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const loadAll = async () => {
    try {
      const [rData, sData] = await Promise.all([fetchRecommendations(), fetchUserSettings()]);
      setRecs(rData);
      if (sData?.notifications) {
        setPushEnabled(Boolean(sData.notifications.push_enabled));
        setMinScore(sData.notifications.min_score ?? 70);
        setSoundEnabled(sData.notifications.sound_enabled !== false);
      }
    } catch (e) {
      console.error("Erreur chargement paramètres:", e);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleUnblockCompany = async (company: string) => {
    await unblockCompanyApi(company);
    toast.success(`Entreprise "${company}" débloquée`);
    await loadAll();
    onOffersChanged();
  };

  const handleUnblockKeyword = async (kw: string) => {
    await unblockKeywordApi(kw);
    toast.success(`Critère "${kw}" débloqué`);
    await loadAll();
    onOffersChanged();
  };

  const handleRestoreOffer = async (url: string) => {
    await restoreOfferApi(url);
    toast.success("Offre restaurée dans le flux");
    await loadAll();
    onOffersChanged();
  };

  const handleResetAll = async () => {
    if (!window.confirm("Voulez-vous vraiment réinitialiser toutes vos exclusions ?")) return;
    await resetRecommendationsApi();
    toast.success("Toutes les exclusions ont été réinitialisées");
    await loadAll();
    onOffersChanged();
  };

  const handleTogglePush = async (checked: boolean) => {
    if (checked) {
      const granted = await requestPushPermission();
      if (!granted && "Notification" in window && Notification.permission === "denied") {
        toast.error("Notifications bloquées par le navigateur.");
        setPushEnabled(false);
        return;
      }
    }
    setPushEnabled(checked);
  };

  const handleSaveNotifs = async () => {
    try {
      await saveNotificationSettingsApi({
        notifications: {
          push_enabled: pushEnabled,
          min_score: minScore,
          alert_frequency: "instant",
          sound_enabled: soundEnabled,
        },
      });
      toast.success("Préférences de notifications enregistrées !");
    } catch {
      toast.error("Erreur lors de l'enregistrement");
    }
  };

  const handleTestNotif = async () => {
    if (!("Notification" in window)) {
      toast.error("Ce navigateur ne prend pas en charge les notifications.");
      return;
    }
    if (Notification.permission !== "granted") {
      const granted = await requestPushPermission();
      if (!granted) {
        toast.error("Autorisation requise pour tester les notifications.");
        return;
      }
    }
    const sent = await sendSystemNotification("Nouvelle opportunité qualifiée (Score 94/100)", {
      body: "Product Designer Senior · Nice (CDI / Hybride)\nDétectée à l'instant sur le marché.",
      icon: "/favicon.ico",
      badge: "/favicon.ico",
      tag: "radar-test",
      data: { url: "/" },
    });
    if (sent) toast.success("Notification de test envoyée !");
    else toast.error("Impossible d'afficher la notification système.");
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Paramètres</h2>
        <p className="text-sm text-muted-foreground">
          Affinez vos recommandations de scoring et vos alertes en temps réel.
        </p>
      </div>

      <Tabs defaultValue="recs">
        <TabsList>
          <TabsTrigger value="recs" className="gap-1.5 px-4 text-xs">
            <Sparkles className="h-3.5 w-3.5" />
            Recommandations
          </TabsTrigger>
          <TabsTrigger value="notifs" className="gap-1.5 px-4 text-xs">
            <Bell className="h-3.5 w-3.5" />
            Notifications
          </TabsTrigger>
        </TabsList>

        <TabsContents className="mt-4">
          <TabsContent value="recs" className="space-y-4">
            <Card className="border-primary/20 bg-primary/3">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Système de recommandation personnalisé</CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  Lorsque vous cliquez sur le bouton <strong>« Je ne suis pas intéressé »</strong> sur une
                  offre, l&apos;entreprise et les critères associés sont enregistrés. Les annonces
                  similaires subissent immédiatement une pénalité (-45 pts) dans l&apos;algorithme de
                  scoring.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex justify-end pt-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                  onClick={handleResetAll}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Réinitialiser toutes les exclusions
                </Button>
              </CardContent>
            </Card>

            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Entreprises masquées / pénalisées</CardTitle>
                  <CardDescription className="text-xs">
                    Cliquez sur × pour autoriser à nouveau (-45 pts levés)
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {recs.disliked_companies.length === 0 ? (
                    <span className="text-xs text-muted-foreground">Aucune entreprise masquée.</span>
                  ) : (
                    recs.disliked_companies.map((comp) => (
                      <Badge key={comp} variant="secondary" className="gap-1.5 py-1 pl-2.5 pr-1.5 text-xs">
                        {comp}
                        <button
                          type="button"
                          onClick={() => handleUnblockCompany(comp)}
                          className="rounded-full p-0.5 hover:bg-background"
                          title={`Débloquer ${comp}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Critères & mots-clés pénalisés</CardTitle>
                  <CardDescription className="text-xs">
                    Cliquez sur × pour retirer la pénalité
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {recs.disliked_keywords.length === 0 ? (
                    <span className="text-xs text-muted-foreground">Aucun mot-clé pénalisé.</span>
                  ) : (
                    recs.disliked_keywords.map((kw) => (
                      <Badge key={kw} variant="secondary" className="gap-1.5 py-1 pl-2.5 pr-1.5 text-xs">
                        {kw}
                        <button
                          type="button"
                          onClick={() => handleUnblockKeyword(kw)}
                          className="rounded-full p-0.5 hover:bg-background"
                          title={`Débloquer "${kw}"`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-sm">
                  <span>Annonces écartées</span>
                  <Badge variant="secondary">{recs.dismissed_offers.length}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {recs.dismissed_offers.length === 0 ? (
                  <p className="py-2 text-xs text-muted-foreground">
                    Aucune annonce écartée. Lorsque vous cliquez sur « Je ne suis pas intéressé » sur une
                    offre, elle apparaît ici.
                  </p>
                ) : (
                  recs.dismissed_offers
                    .slice()
                    .reverse()
                    .map((o) => (
                      <div
                        key={o.url}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="font-medium text-foreground">{o.title || "Offre d'emploi"}</div>
                          <div className="text-muted-foreground">
                            {o.company || "Entreprise"}
                            {o.dismissed_at && ` · Écartée le ${formatFrenchDate(o.dismissed_at)}`}
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 gap-1 text-xs"
                          onClick={() => handleRestoreOffer(o.url)}
                        >
                          <RotateCcw className="h-3 w-3" />
                          Restaurer l&apos;offre
                        </Button>
                      </div>
                    ))
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="notifs" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Alertes & Notifications Push</CardTitle>
                <CardDescription className="text-xs">
                  Recevez une alerte système dès qu&apos;une opportunité à fort score est détectée.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <div className="text-sm font-medium">Activer les notifications push</div>
                    <div className="text-xs text-muted-foreground">
                      Notifications natives bureau et mobile via Service Worker
                    </div>
                  </div>
                  <Switch checked={pushEnabled} onCheckedChange={handleTogglePush} />
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Score minimum pour alerte</span>
                    <Badge variant="secondary" className="tabular-nums">
                      {minScore}+
                    </Badge>
                  </div>
                  <Slider
                    min={0}
                    max={95}
                    step={5}
                    value={[minScore]}
                    onValueChange={(vals) => setMinScore(vals[0] ?? 70)}
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <div className="text-sm font-medium">Son de notification</div>
                    <div className="text-xs text-muted-foreground">
                      Émettre un signal sonore lors des alertes importantes
                    </div>
                  </div>
                  <Switch checked={soundEnabled} onCheckedChange={setSoundEnabled} />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
                  <Button type="button" variant="outline" size="sm" onClick={handleTestNotif}>
                    Tester la notification
                  </Button>
                  <RippleButton type="button" size="sm" onClick={handleSaveNotifs}>
                    Enregistrer les préférences
                    <RippleButtonRipples />
                  </RippleButton>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </TabsContents>
      </Tabs>
    </motion.div>
  );
}
