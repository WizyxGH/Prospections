import { useState } from "react";
import { Copy, Pencil, Plus, Save, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/animate-ui/components/radix/switch";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import { saveSearchAlertsApi } from "@/lib/api";
import type { SearchAlert } from "@/types";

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

interface AlertFormState {
  name: string;
  query: string;
  city: string;
  radius: string;
  contracts: string[];
  modes: string[];
  screen_type: "all" | "screen" | "noscreen";
  work_time: "all" | "fulltime" | "parttime";
  weekly_hours: string;
  shift_type: "all" | "day" | "night";
  lang: "all" | "fr" | "en";
  license: "all" | "required" | "no";
  min_salary: number;
  min_score: number;
  frequency: "instant" | "daily" | "weekly";
}

const EMPTY_FORM: AlertFormState = {
  name: "",
  query: "",
  city: "",
  radius: "25",
  contracts: ["freelance", "cdi"],
  modes: ["remote", "hybrid", "onsite"],
  screen_type: "all",
  work_time: "all",
  weekly_hours: "all",
  shift_type: "all",
  lang: "all",
  license: "all",
  min_salary: 0,
  min_score: 60,
  frequency: "daily",
};

interface AlertsSettingsPageProps {
  alerts: SearchAlert[];
  onAlertsChange: (next: SearchAlert[]) => void;
  onApplyAlert?: (alert: SearchAlert) => void;
}

export function AlertsSettingsPage({ alerts, onAlertsChange, onApplyAlert }: AlertsSettingsPageProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AlertFormState>(EMPTY_FORM);

  const toggleList = (key: "contracts" | "modes", val: string) => {
    setForm((prev) => {
      const curr = prev[key];
      return { ...prev, [key]: curr.includes(val) ? curr.filter((x) => x !== val) : [...curr, val] };
    });
  };

  const loadIntoForm = (al: SearchAlert, isDuplicate: boolean) => {
    setEditingId(isDuplicate ? null : al.id);
    setForm({
      name: isDuplicate ? `${al.name} (copie)` : al.name || "",
      query: al.query || "",
      city: al.city || "",
      radius: al.radius || "25",
      contracts: al.contracts || ["freelance", "cdi"],
      modes: al.modes || ["remote", "hybrid", "onsite"],
      screen_type: al.screen_type || "all",
      work_time: al.work_time || "all",
      weekly_hours: al.weekly_hours || "all",
      shift_type: al.shift_type || "all",
      lang: al.lang || "all",
      license: al.license || "all",
      min_salary: al.min_salary ?? 0,
      min_score: al.min_score ?? 60,
      frequency: al.frequency || "daily",
    });
  };

  const handleSave = async () => {
    const cleanCity = form.city.trim();
    const cleanQuery = form.query.trim();
    const cleanName = form.name.trim() || `${cleanQuery || "Toutes offres"} · ${cleanCity || "Partout"}`;
    const payload = { ...form, name: cleanName, query: cleanQuery, city: cleanCity };

    const next = editingId
      ? alerts.map((a) => (a.id === editingId ? { ...a, ...payload } : a))
      : [{ id: `alert_${Date.now()}`, ...payload, enabled: true, created_at: new Date().toISOString() }, ...alerts];

    onAlertsChange(next);
    const wasEditing = Boolean(editingId);
    setEditingId(null);
    setForm(EMPTY_FORM);
    try {
      const res = await saveSearchAlertsApi(next);
      if (res?.ok) {
        toast.success(wasEditing ? `Alerte "${cleanName}" mise à jour !` : `Alerte "${cleanName}" enregistrée !`);
      } else {
        toast.error("Erreur lors de la sauvegarde sur le serveur");
      }
    } catch {
      toast.error("Erreur lors de l'enregistrement de l'alerte");
    }
  };

  const handleToggle = async (id: string, enabled: boolean) => {
    const next = alerts.map((a) => (a.id === id ? { ...a, enabled } : a));
    onAlertsChange(next);
    try {
      await saveSearchAlertsApi(next);
    } catch {
      toast.error("Erreur lors de la mise à jour");
    }
  };

  const handleDelete = async (id: string) => {
    const next = alerts.filter((a) => a.id !== id);
    onAlertsChange(next);
    if (editingId === id) {
      setEditingId(null);
      setForm(EMPTY_FORM);
    }
    try {
      await saveSearchAlertsApi(next);
      toast.success("Alerte supprimée");
    } catch {
      toast.error("Erreur lors de la suppression");
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            {editingId ? "Modifier l'alerte de recherche" : "Nouvelle alerte de recherche"}
          </CardTitle>
          <CardDescription className="text-xs">
            Enregistrez autant d&apos;alertes que souhaité avec vos critères favoris.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">Nom de l&apos;alerte</label>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Ex: Product Designer Nice / Remote"
                className="text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Mots-clés</label>
              <Input
                value={form.query}
                onChange={(e) => setForm((f) => ({ ...f, query: e.target.value }))}
                placeholder="Ex: Product Designer, Figma, UI/UX"
                className="text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Ville</label>
                <Input
                  value={form.city}
                  onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                  placeholder="Ex: Nice, Pons..."
                  className="text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Rayon</label>
                <select
                  value={form.radius}
                  onChange={(e) => setForm((f) => ({ ...f, radius: e.target.value }))}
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

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Contrats</label>
              <div className="flex flex-wrap gap-2">
                {CONTRACT_OPTIONS.map((ct) => (
                  <label key={ct.key} className="flex cursor-pointer items-center gap-1 text-xs">
                    <Checkbox
                      checked={form.contracts.includes(ct.key)}
                      onCheckedChange={() => toggleList("contracts", ct.key)}
                    />
                    <span>{ct.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Présence</label>
              <div className="flex flex-wrap gap-2">
                {MODE_OPTIONS.map((m) => (
                  <label key={m.key} className="flex cursor-pointer items-center gap-1 text-xs">
                    <Checkbox
                      checked={form.modes.includes(m.key)}
                      onCheckedChange={() => toggleList("modes", m.key)}
                    />
                    <span>{m.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium">
                <span>Pertinence min</span>
                <Badge variant="secondary">{form.min_score}+</Badge>
              </div>
              <Slider
                min={0}
                max={95}
                step={5}
                value={[form.min_score]}
                onValueChange={(v) => setForm((f) => ({ ...f, min_score: v[0] ?? 60 }))}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Fréquence</label>
              <select
                value={form.frequency}
                onChange={(e) =>
                  setForm((f) => ({ ...f, frequency: e.target.value as SearchAlert["frequency"] }))
                }
                className="h-9 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="instant">Instantanée</option>
                <option value="daily">Quotidienne</option>
                <option value="weekly">Hebdomadaire</option>
              </select>
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <div className="space-y-1">
              <label className="text-xs font-medium">Écran</label>
              <select
                value={form.screen_type}
                onChange={(e) =>
                  setForm((f) => ({ ...f, screen_type: e.target.value as AlertFormState["screen_type"] }))
                }
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="all">Tous</option>
                <option value="screen">Avec écran</option>
                <option value="noscreen">Sans écran</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Temps</label>
              <select
                value={form.work_time}
                onChange={(e) =>
                  setForm((f) => ({ ...f, work_time: e.target.value as AlertFormState["work_time"] }))
                }
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="all">Tous</option>
                <option value="fulltime">Temps plein</option>
                <option value="parttime">Temps partiel</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Heures / sem</label>
              <select
                value={form.weekly_hours}
                onChange={(e) => setForm((f) => ({ ...f, weekly_hours: e.target.value }))}
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="all">Toutes</option>
                <option value="lte20">≤ 20h</option>
                <option value="21_30">21h – 30h</option>
                <option value="35">35h</option>
                <option value="gte39">≥ 39h</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Horaires</label>
              <select
                value={form.shift_type}
                onChange={(e) =>
                  setForm((f) => ({ ...f, shift_type: e.target.value as AlertFormState["shift_type"] }))
                }
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="all">Tous</option>
                <option value="day">Journée</option>
                <option value="night">Nuit / Décalés</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Salaire min</label>
              <select
                value={form.min_salary}
                onChange={(e) => setForm((f) => ({ ...f, min_salary: Number(e.target.value) }))}
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value={0}>Tous</option>
                <option value={30000}>≥ 30k €</option>
                <option value={40000}>≥ 40k €</option>
                <option value={50000}>≥ 50k €</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Permis B</label>
              <select
                value={form.license}
                onChange={(e) =>
                  setForm((f) => ({ ...f, license: e.target.value as AlertFormState["license"] }))
                }
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="all">Indifférent</option>
                <option value="required">Requis</option>
                <option value="no">Sans permis</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            {editingId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingId(null);
                  setForm(EMPTY_FORM);
                }}
              >
                Annuler
              </Button>
            )}
            <RippleButton type="button" size="sm" onClick={handleSave} className="gap-1.5">
              {editingId ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {editingId ? "Mettre à jour l'alerte" : "Enregistrer cette alerte"}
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
                      {al.city || "France"} (
                      {al.radius === "all" ? "Toute la France" : al.radius === "exact" ? "Exact" : `+${al.radius} km`})
                    </Badge>
                    {al.screen_type && al.screen_type !== "all" && (
                      <Badge variant="outline">{al.screen_type === "noscreen" ? "Sans écran" : "Avec écran"}</Badge>
                    )}
                    {al.work_time && al.work_time !== "all" && (
                      <Badge variant="outline">{al.work_time === "parttime" ? "Temps partiel" : "Temps plein"}</Badge>
                    )}
                    {al.weekly_hours && al.weekly_hours !== "all" && (
                      <Badge variant="outline">{al.weekly_hours}h/sem</Badge>
                    )}
                    {al.min_salary ? <Badge variant="outline">≥ {al.min_salary / 1000}k€</Badge> : null}
                    <Badge variant="outline">Pertinence {al.min_score}+</Badge>
                    <Badge variant="secondary">
                      {al.frequency === "instant" ? "Instantanée" : al.frequency === "weekly" ? "Hebdo" : "Quotidienne"}
                    </Badge>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {onApplyAlert && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5 text-xs"
                      onClick={() => onApplyAlert(al)}
                      title="Appliquer cette alerte dans la recherche"
                    >
                      <Search className="h-3.5 w-3.5" />
                      Voir
                    </Button>
                  )}
                  <Switch checked={al.enabled} onCheckedChange={(checked) => handleToggle(al.id, checked)} />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      loadIntoForm(al, true);
                      toast.info("Critères copiés dans le formulaire — modifiez le nom et enregistrez.");
                    }}
                    title="Dupliquer pour créer une nouvelle alerte"
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-foreground"
                    onClick={() => loadIntoForm(al, false)}
                    title="Modifier l'alerte"
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-red-600"
                    onClick={() => handleDelete(al.id)}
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
    </div>
  );
}
