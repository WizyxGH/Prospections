import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Bell, BookmarkPlus, Plus, RotateCcw, Save, Sparkles, Trash2, User, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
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
  saveProfileSettingsApi,
  saveSearchAlertsApi,
  sendSystemNotification,
  unblockCompanyApi,
  unblockKeywordApi,
} from "@/lib/api";
import { formatFrenchDate } from "@/lib/radar";
import type { RecommendationsData, SearchAlert, UserProfile } from "@/types";

interface SettingsViewProps {
  onOffersChanged: () => void;
}

const DEFAULT_PROFILE: UserProfile = {
  target_roles: ["Product Designer", "UI/UX Designer", "Copywriter", "Social Media Manager"],
  skills: ["Figma", "Design System", "UX Research", "Prototyping", "Copywriting"],
  excluded_keywords: [],
  experience_years: 4,
  experience_level: "mid",
  preferred_cities: ["Nice", "Pons", "Remote"],
  preferred_contracts: ["freelance", "cdi"],
  preferred_modes: ["remote", "hybrid", "onsite"],
  target_tjm: 450,
  target_salary: 42000,
  pitch: "",
};

const CONTRACT_OPTIONS = [
  { key: "freelance", label: "Freelance" },
  { key: "cdi", label: "CDI" },
  { key: "cdd", label: "CDD" },
  { key: "interim", label: "Intérim" },
  { key: "alternance", label: "Alternance" },
  { key: "stage", label: "Stage" },
];

const MODE_OPTIONS = [
  { key: "remote", label: "Full Remote" },
  { key: "hybrid", label: "Hybride" },
  { key: "onsite", label: "Sur site" },
];

const parseCsvList = (raw: string): string[] =>
  raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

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

  // Profile state
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [rolesInput, setRolesInput] = useState(DEFAULT_PROFILE.target_roles.join(", "));
  const [skillsInput, setSkillsInput] = useState(DEFAULT_PROFILE.skills.join(", "));
  const [excludedInput, setExcludedInput] = useState("");
  const [citiesInput, setCitiesInput] = useState(DEFAULT_PROFILE.preferred_cities.join(", "));
  const [savingProfile, setSavingProfile] = useState(false);

  // Search alerts state
  const [alerts, setAlerts] = useState<SearchAlert[]>([]);
  const [alertName, setAlertName] = useState("");
  const [alertQuery, setAlertQuery] = useState("");
  const [alertCity, setAlertCity] = useState("Nice");
  const [alertRadius, setAlertRadius] = useState("25");
  const [alertContracts, setAlertContracts] = useState<string[]>(["freelance", "cdi"]);
  const [alertMinScore, setAlertMinScore] = useState(60);
  const [alertFrequency, setAlertFrequency] = useState<"instant" | "daily" | "weekly">("daily");

  const loadAll = async () => {
    try {
      const [rData, sData] = await Promise.all([fetchRecommendations(), fetchUserSettings()]);
      setRecs(rData);
      if (sData?.notifications) {
        setPushEnabled(Boolean(sData.notifications.push_enabled));
        setMinScore(sData.notifications.min_score ?? 70);
        setSoundEnabled(sData.notifications.sound_enabled !== false);
      }
      if (sData?.profile) {
        const merged = { ...DEFAULT_PROFILE, ...sData.profile };
        setProfile(merged);
        setRolesInput((merged.target_roles || []).join(", "));
        setSkillsInput((merged.skills || []).join(", "));
        setExcludedInput((merged.excluded_keywords || []).join(", "));
        setCitiesInput((merged.preferred_cities || []).join(", "));
      }
      if (Array.isArray(sData?.alerts)) {
        setAlerts(sData.alerts);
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
    const sent = await sendSystemNotification("Nouvelle opportunité qualifiée (Pertinence 94/100)", {
      body: "Product Designer Senior · Nice (CDI / Hybride)\nDétectée à l'instant sur le marché.",
      icon: "/favicon.ico",
      badge: "/favicon.ico",
      tag: "radar-test",
      data: { url: "/" },
    });
    if (sent) toast.success("Notification de test envoyée !");
    else toast.error("Impossible d'afficher la notification système.");
  };

  const toggleProfileList = (key: "preferred_contracts" | "preferred_modes", val: string) => {
    setProfile((prev) => {
      const current = prev[key] || [];
      const next = current.includes(val) ? current.filter((x) => x !== val) : [...current, val];
      return { ...prev, [key]: next };
    });
  };

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    try {
      const payload: UserProfile = {
        ...profile,
        target_roles: parseCsvList(rolesInput),
        skills: parseCsvList(skillsInput),
        excluded_keywords: parseCsvList(excludedInput),
        preferred_cities: parseCsvList(citiesInput),
      };
      const res = await saveProfileSettingsApi(payload);
      setProfile(payload);
      toast.success(
        res?.rescored
          ? `Profil enregistré ! Pertinence recalculée sur ${res.rescored} offres.`
          : "Profil enregistré !"
      );
      onOffersChanged();
    } catch {
      toast.error("Erreur lors de l'enregistrement du profil");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddAlert = async () => {
    const cleanName = alertName.trim() || `${alertQuery.trim() || "Toutes offres"} · ${alertCity.trim() || "Partout"}`;
    const newAlert: SearchAlert = {
      id: `alert_${Date.now()}`,
      name: cleanName,
      query: alertQuery.trim(),
      city: alertCity.trim(),
      radius: alertRadius,
      contracts: alertContracts,
      min_score: alertMinScore,
      frequency: alertFrequency,
      enabled: true,
      created_at: new Date().toISOString(),
    };
    const next = [newAlert, ...alerts];
    setAlerts(next);
    setAlertName("");
    setAlertQuery("");
    try {
      await saveSearchAlertsApi(next);
      toast.success(`Alerte "${cleanName}" enregistrée !`);
    } catch {
      toast.error("Erreur lors de l'enregistrement de l'alerte");
    }
  };

  const handleToggleAlert = async (id: string, enabled: boolean) => {
    const next = alerts.map((a) => (a.id === id ? { ...a, enabled } : a));
    setAlerts(next);
    try {
      await saveSearchAlertsApi(next);
    } catch {
      toast.error("Erreur lors de la mise à jour");
    }
  };

  const handleDeleteAlert = async (id: string) => {
    const next = alerts.filter((a) => a.id !== id);
    setAlerts(next);
    try {
      await saveSearchAlertsApi(next);
      toast.success("Alerte supprimée");
    } catch {
      toast.error("Erreur lors de la suppression");
    }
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
          Renseignez votre profil pour calibrer la pertinence des annonces et gérez vos alertes de recherche.
        </p>
      </div>

      <Tabs defaultValue="profile">
        <TabsList className="flex-wrap">
          <TabsTrigger value="profile" className="gap-1.5 px-3.5 text-xs">
            <User className="h-3.5 w-3.5" />
            Mon profil
          </TabsTrigger>
          <TabsTrigger value="alerts" className="gap-1.5 px-3.5 text-xs">
            <BookmarkPlus className="h-3.5 w-3.5" />
            Alertes de recherche
            {alerts.length > 0 && (
              <Badge variant="secondary" className="ml-1 h-4 px-1.5 text-[10px]">
                {alerts.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="recs" className="gap-1.5 px-3.5 text-xs">
            <Sparkles className="h-3.5 w-3.5" />
            Recommandations
          </TabsTrigger>
          <TabsTrigger value="notifs" className="gap-1.5 px-3.5 text-xs">
            <Bell className="h-3.5 w-3.5" />
            Notifications
          </TabsTrigger>
        </TabsList>

        <TabsContents className="mt-4">
          <TabsContent value="profile" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Profil candidat & critères de pertinence</CardTitle>
                <CardDescription className="text-xs">
                  Ces informations calibrent automatiquement le score de pertinence de chaque annonce en base.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Postes & titres visés (séparés par des virgules)</label>
                    <Input
                      value={rolesInput}
                      onChange={(e) => setRolesInput(e.target.value)}
                      placeholder="Product Designer, UI/UX Designer, Creative Strategist"
                      className="text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Compétences & mots-clés bonus</label>
                    <Input
                      value={skillsInput}
                      onChange={(e) => setSkillsInput(e.target.value)}
                      placeholder="Figma, Design System, UX Research, Copywriting"
                      className="text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Mots-clés ou secteurs à éviter</label>
                    <Input
                      value={excludedInput}
                      onChange={(e) => setExcludedInput(e.target.value)}
                      placeholder="stage, alternance, php, java, téléconseiller"
                      className="text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Villes & zones souhaitées</label>
                    <Input
                      value={citiesInput}
                      onChange={(e) => setCitiesInput(e.target.value)}
                      placeholder="Nice, Pons, Remote"
                      className="text-xs"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Années d&apos;expérience</label>
                    <Input
                      type="number"
                      min={0}
                      max={40}
                      value={profile.experience_years}
                      onChange={(e) =>
                        setProfile((p) => ({ ...p, experience_years: Number(e.target.value) || 0 }))
                      }
                      className="text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Niveau ciblé</label>
                    <select
                      value={profile.experience_level}
                      onChange={(e) =>
                        setProfile((p) => ({
                          ...p,
                          experience_level: e.target.value as UserProfile["experience_level"],
                        }))
                      }
                      className="h-9 w-full rounded-md border bg-background px-2.5 text-xs"
                    >
                      <option value="junior">Junior (0 - 2 ans)</option>
                      <option value="mid">Intermédiaire / Confirmé (2 - 5 ans)</option>
                      <option value="senior">Senior / Lead (5+ ans)</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">TJM cible (€ / jour)</label>
                    <Input
                      type="number"
                      min={0}
                      step={25}
                      value={profile.target_tjm}
                      onChange={(e) =>
                        setProfile((p) => ({ ...p, target_tjm: Number(e.target.value) || 0 }))
                      }
                      className="text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Salaire annuel min (€)</label>
                    <Input
                      type="number"
                      min={0}
                      step={1000}
                      value={profile.target_salary}
                      onChange={(e) =>
                        setProfile((p) => ({ ...p, target_salary: Number(e.target.value) || 0 }))
                      }
                      className="text-xs"
                    />
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
                    <div className="text-xs font-semibold">Contrats recherchés</div>
                    <div className="flex flex-wrap gap-3">
                      {CONTRACT_OPTIONS.map((ct) => (
                        <label key={ct.key} className="flex cursor-pointer items-center gap-1.5 text-xs">
                          <Checkbox
                            checked={(profile.preferred_contracts || []).includes(ct.key)}
                            onCheckedChange={() => toggleProfileList("preferred_contracts", ct.key)}
                          />
                          <span>{ct.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
                    <div className="text-xs font-semibold">Modes de travail acceptés</div>
                    <div className="flex flex-wrap gap-3">
                      {MODE_OPTIONS.map((m) => (
                        <label key={m.key} className="flex cursor-pointer items-center gap-1.5 text-xs">
                          <Checkbox
                            checked={(profile.preferred_modes || []).includes(m.key)}
                            onCheckedChange={() => toggleProfileList("preferred_modes", m.key)}
                          />
                          <span>{m.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Pitch / Présentation courte (optionnel)</label>
                  <textarea
                    rows={3}
                    value={profile.pitch}
                    onChange={(e) => setProfile((p) => ({ ...p, pitch: e.target.value }))}
                    placeholder="Designer UI/UX & Product senior, spécialisé Design System, prototypage Figma et stratégie social media..."
                    className="w-full rounded-md border bg-background px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>

                <div className="flex justify-end border-t pt-4">
                  <RippleButton
                    type="button"
                    size="sm"
                    disabled={savingProfile}
                    onClick={handleSaveProfile}
                    className="gap-1.5"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingProfile
                      ? "Recalcul en cours..."
                      : "Enregistrer mon profil et recalculer la pertinence"}
                    <RippleButtonRipples />
                  </RippleButton>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="alerts" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Nouvelle alerte de recherche</CardTitle>
                <CardDescription className="text-xs">
                  Enregistrez vos critères favoris pour être alerté dès qu&apos;une annonce correspondante est détectée.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Nom de l&apos;alerte</label>
                    <Input
                      value={alertName}
                      onChange={(e) => setAlertName(e.target.value)}
                      placeholder="Ex: Product Designer Nice / Remote"
                      className="text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Mots-clés</label>
                    <Input
                      value={alertQuery}
                      onChange={(e) => setAlertQuery(e.target.value)}
                      placeholder="Product Designer, Figma, UI/UX"
                      className="text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-xs font-medium">Ville</label>
                      <Input
                        value={alertCity}
                        onChange={(e) => setAlertCity(e.target.value)}
                        placeholder="Nice, Pons..."
                        className="text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium">Rayon</label>
                      <select
                        value={alertRadius}
                        onChange={(e) => setAlertRadius(e.target.value)}
                        className="h-9 w-full rounded-md border bg-background px-2 text-xs"
                      >
                        <option value="exact">Ville exacte</option>
                        <option value="10">+10 km</option>
                        <option value="25">+25 km</option>
                        <option value="50">+50 km</option>
                        <option value="100">+100 km</option>
                        <option value="all">Toute la France</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Contrats</label>
                    <div className="flex flex-wrap gap-2">
                      {CONTRACT_OPTIONS.slice(0, 4).map((ct) => (
                        <label key={ct.key} className="flex cursor-pointer items-center gap-1 text-xs">
                          <Checkbox
                            checked={alertContracts.includes(ct.key)}
                            onCheckedChange={() =>
                              setAlertContracts((prev) =>
                                prev.includes(ct.key) ? prev.filter((x) => x !== ct.key) : [...prev, ct.key]
                              )
                            }
                          />
                          <span>{ct.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span>Pertinence min</span>
                      <Badge variant="secondary">{alertMinScore}+</Badge>
                    </div>
                    <Slider
                      min={0}
                      max={95}
                      step={5}
                      value={[alertMinScore]}
                      onValueChange={(v) => setAlertMinScore(v[0] ?? 60)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Fréquence</label>
                    <select
                      value={alertFrequency}
                      onChange={(e) => setAlertFrequency(e.target.value as SearchAlert["frequency"])}
                      className="h-9 w-full rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="instant">Instantanée</option>
                      <option value="daily">Quotidienne</option>
                      <option value="weekly">Hebdomadaire</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end">
                  <RippleButton type="button" size="sm" onClick={handleAddAlert} className="gap-1.5">
                    <Plus className="h-3.5 w-3.5" />
                    Enregistrer cette alerte
                    <RippleButtonRipples />
                  </RippleButton>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-sm">
                  <span>Alertes enregistrées</span>
                  <Badge variant="secondary">{alerts.length}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {alerts.length === 0 ? (
                  <p className="py-2 text-xs text-muted-foreground">
                    Aucune alerte enregistrée pour le moment. Créez-en une ci-dessus pour suivre vos recherches clés.
                  </p>
                ) : (
                  alerts.map((al) => (
                    <div
                      key={al.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="font-semibold text-foreground">{al.name}</div>
                        <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                          {al.query && <Badge variant="outline">{al.query}</Badge>}
                          <Badge variant="outline">
                            {al.city || "France"} ({al.radius === "all" ? "Toute la France" : al.radius === "exact" ? "Exact" : `+${al.radius} km`})
                          </Badge>
                          <Badge variant="outline">Pertinence {al.min_score}+</Badge>
                          <Badge variant="secondary">
                            {al.frequency === "instant" ? "Instantanée" : al.frequency === "weekly" ? "Hebdo" : "Quotidienne"}
                          </Badge>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Switch
                          checked={al.enabled}
                          onCheckedChange={(checked) => handleToggleAlert(al.id, checked)}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-red-600"
                          onClick={() => handleDeleteAlert(al.id)}
                          title="Supprimer l'alerte"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </TabsContent>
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
