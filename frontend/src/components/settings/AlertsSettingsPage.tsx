import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Copy, Pencil, Plus, Save, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CityAutocompleteInput, extractAvailableCities } from "@/components/CityAutocompleteInput";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { KeywordTagsInput, parseKeywordTags } from "@/components/ui/keyword-tags-input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/animate-ui/components/radix/switch";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import { saveSearchAlertsApi } from "@/lib/api";
import {
  ALL_METIER_KEYS,
  CERT_OPTIONS,
  COMPANY_TYPE_OPTIONS,
  CONTRACT_OPTIONS,
  countAlertMatches,
  DIPLOMA_OPTIONS,
  expandLegacyMetierKeys,
  extractExcludedJobSuggestions,
  formatExpRangeLabel,
  formatSalaryMinLabel,
  formatWeeklyHoursLabel,
  JOB_TAXONOMY,
  LANG_OPTIONS,
  LICENSE_OPTIONS,
  MODE_OPTIONS,
  normalizeDiplomaFilter,
  normalizeLangFilter,
  normalizeLicenseFilter,
  parseWeeklyHoursRange,
  serializeWeeklyHoursRange,
  WEEKLY_HOURS_MAX,
  WEEKLY_HOURS_MIN,
} from "@/lib/radar";
import type { Offer, SearchAlert, UserProfile } from "@/types";

interface AlertFormState {
  name: string;
  query: string;
  city: string;
  radius: string;
  contracts: string[];
  modes: string[];
  metiers: string[];
  excluded_jobs: string[];
  company_types: string[];
  min_exp_years: number;
  max_exp_years: number;
  min_tjm: number;
  diploma: string[];
  certifications: string[];
  screen_type: "all" | "screen" | "noscreen";
  work_time: "all" | "fulltime" | "parttime";
  rqth: "all" | "exclude" | "only";
  weekly_hours: string;
  shift_type: "all" | "day" | "night";
  weekend_work: "all" | "no_weekend" | "weekend_only";
  start_date_min: string;
  max_transit_min: number;
  lang: string[];
  license: string[];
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
  metiers: ALL_METIER_KEYS,
  excluded_jobs: [],
  company_types: ["startup", "agence", "grand_groupe", "pme"],
  min_exp_years: 0,
  max_exp_years: 10,
  min_tjm: 0,
  diploma: [],
  certifications: [],
  screen_type: "all",
  work_time: "all",
  rqth: "all",
  weekly_hours: "all",
  shift_type: "all",
  weekend_work: "all",
  start_date_min: "",
  max_transit_min: 0,
  lang: [],
  license: [],
  min_salary: 0,
  min_score: 60,
  frequency: "daily",
};

interface AlertsSettingsPageProps {
  alerts: SearchAlert[];
  offers?: Offer[];
  userProfile?: UserProfile;
  onAlertsChange: (next: SearchAlert[]) => void;
  onApplyAlert?: (alert: SearchAlert) => void;
  onModeChange?: (mode: "list" | "form") => void;
}

export function AlertsSettingsPage({ alerts, offers = [], userProfile, onAlertsChange, onApplyAlert, onModeChange }: AlertsSettingsPageProps) {
  const [mode, setMode] = useState<"list" | "form">("list");
  useEffect(() => {
    onModeChange?.(mode);
  }, [mode, onModeChange]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AlertFormState>(EMPTY_FORM);
  const [excludeJobDraft, setExcludeJobDraft] = useState("");
  const availableCities = useMemo(() => extractAvailableCities(offers), [offers]);

  const toggleList = (key: "contracts" | "modes" | "metiers" | "company_types" | "lang" | "license" | "diploma" | "certifications", val: string) => {
    setForm((prev) => {
      const curr = prev[key];
      return { ...prev, [key]: curr.includes(val) ? curr.filter((x) => x !== val) : [...curr, val] };
    });
  };

  const loadIntoForm = (al: SearchAlert, isDuplicate: boolean) => {
    setEditingId(isDuplicate ? null : al.id);
    setMode("form");
    setForm({
      name: isDuplicate ? `${al.name} (copie)` : al.name || "",
      query: al.query || "",
      city: al.city || "",
      radius: al.radius || "25",
      contracts: al.contracts || ["freelance", "cdi"],
      modes: al.modes || ["remote", "hybrid", "onsite"],
      metiers: al.metiers?.length ? expandLegacyMetierKeys(al.metiers) : ALL_METIER_KEYS,
      excluded_jobs: Array.isArray(al.excluded_jobs) ? al.excluded_jobs : [],
      company_types: al.company_types?.length ? al.company_types : ["startup", "agence", "grand_groupe", "pme"],
      min_exp_years: al.min_exp_years ?? 0,
      max_exp_years: al.max_exp_years ?? 10,
      min_tjm: al.min_tjm ?? 0,
      diploma: normalizeDiplomaFilter(al.diploma),
      certifications: Array.isArray(al.certifications) ? al.certifications : [],
      screen_type: al.screen_type || "all",
      work_time: al.work_time || "all",
      rqth: al.rqth || "all",
      weekly_hours: al.weekly_hours || "all",
      shift_type: al.shift_type || "all",
      weekend_work: al.weekend_work || "all",
      start_date_min: al.start_date_min || "",
      max_transit_min: al.max_transit_min ?? 0,
      lang: normalizeLangFilter(al.lang),
      license: normalizeLicenseFilter(al.license),
      min_salary: al.min_salary ?? 0,
      min_score: al.min_score ?? 60,
      frequency: al.frequency || "daily",
    });
  };

  const handleSave = async () => {
    const cleanCity = form.city.trim();
    const cleanQuery = form.query.trim();
    const cleanName = form.name.trim() || `${cleanQuery || "Toutes offres"} · ${cleanCity || "Partout"}`;
    const draftTerms = excludeJobDraft
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedExcluded = Array.from(new Set([...form.excluded_jobs, ...draftTerms]));
    const payload = {
      ...form,
      excluded_jobs: mergedExcluded,
      name: cleanName,
      query: cleanQuery,
      city: cleanCity,
      diploma: form.diploma.length ? form.diploma : ("all" as const),
      certifications: form.certifications.length ? form.certifications : ("all" as const),
      lang: form.lang.length ? form.lang : ("all" as const),
      license: form.license.length ? form.license : ("all" as const),
    };
    setExcludeJobDraft("");

    const next = editingId
      ? alerts.map((a) => (a.id === editingId ? { ...a, ...payload } : a))
      : [{ id: `alert_${Date.now()}`, ...payload, enabled: true, created_at: new Date().toISOString() }, ...alerts];

    onAlertsChange(next);
    const wasEditing = Boolean(editingId);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setMode("list");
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

  if (mode === "form") {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5 text-xs"
            onClick={() => {
              setEditingId(null);
              setForm(EMPTY_FORM);
              setMode("list");
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Retour aux alertes ({alerts.length})
          </Button>
        </div>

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
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium">Nom de l&apos;alerte</label>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Ex: Product Designer Nice / Remote"
                className="text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Ville</label>
                <CityAutocompleteInput
                  value={form.city}
                  onChange={(val) => setForm((f) => ({ ...f, city: val }))}
                  cities={availableCities}
                  placeholder="Ex: Nice, Pons..."
                  size="sm"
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

          <div className="space-y-1">
            <label className="text-xs font-medium">Mots-clés</label>
            <KeywordTagsInput
              value={form.query}
              onChange={(val) => setForm((f) => ({ ...f, query: val }))}
              placeholder="Ex: Product Designer, Figma, UI/UX"
            />
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
              <label className="text-xs font-semibold text-foreground">Contrats</label>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                {CONTRACT_OPTIONS.map((ct) => (
                  <label key={ct.key} className="flex cursor-pointer items-center gap-1.5 text-xs">
                    <Checkbox
                      checked={form.contracts.includes(ct.key)}
                      onCheckedChange={() => toggleList("contracts", ct.key)}
                    />
                    <span>{ct.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Présence</label>
                <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                  {MODE_OPTIONS.map((m) => (
                    <label key={m.key} className="flex cursor-pointer items-center gap-1.5 text-xs">
                      <Checkbox
                        checked={form.modes.includes(m.key)}
                        onCheckedChange={() => toggleList("modes", m.key)}
                      />
                      <span>{m.label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Fréquence</label>
                <select
                  value={form.frequency}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, frequency: e.target.value as SearchAlert["frequency"] }))
                  }
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                >
                  <option value="instant">Instantanée</option>
                  <option value="daily">Quotidienne</option>
                  <option value="weekly">Hebdomadaire</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-3">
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
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium">
                <span>Expérience</span>
                <span className="tabular-nums">
                  {formatExpRangeLabel(form.min_exp_years, form.max_exp_years)}
                </span>
              </div>
              <Slider
                min={0}
                max={10}
                step={1}
                value={[form.min_exp_years, form.max_exp_years]}
                onValueChange={(v) => {
                  const lo = v[0] ?? 0;
                  const hi = v[1] ?? 10;
                  setForm((f) => ({ ...f, min_exp_years: Math.min(lo, hi), max_exp_years: Math.max(lo, hi) }));
                }}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium">
                <span>Salaire annuel min</span>
                <span className="tabular-nums">{formatSalaryMinLabel(form.min_salary)}</span>
              </div>
              <Slider
                min={0}
                max={80000}
                step={2000}
                value={[form.min_salary]}
                onValueChange={(v) => setForm((f) => ({ ...f, min_salary: v[0] ?? 0 }))}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium">
                <span>TJM min</span>
                <span className="tabular-nums">{form.min_tjm > 0 ? `${form.min_tjm}€` : "Tous"}</span>
              </div>
              <Slider
                min={0}
                max={900}
                step={50}
                value={[form.min_tjm]}
                onValueChange={(v) => setForm((f) => ({ ...f, min_tjm: v[0] ?? 0 }))}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between text-xs font-medium">
                <span>Heures / semaine</span>
                <span className="tabular-nums">
                  {(() => {
                    const [lo, hi] = parseWeeklyHoursRange(form.weekly_hours);
                    return formatWeeklyHoursLabel(lo, hi);
                  })()}
                </span>
              </div>
              <Slider
                min={WEEKLY_HOURS_MIN}
                max={WEEKLY_HOURS_MAX}
                step={1}
                value={parseWeeklyHoursRange(form.weekly_hours)}
                onValueChange={(v) => {
                  const lo = v[0] ?? WEEKLY_HOURS_MIN;
                  const hi = v[1] ?? WEEKLY_HOURS_MAX;
                  setForm((f) => ({
                    ...f,
                    weekly_hours: serializeWeeklyHoursRange(Math.min(lo, hi), Math.max(lo, hi)),
                  }));
                }}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label className="text-xs font-medium">Écran</label>
              <div className="inline-flex h-8 w-full items-center rounded-md border bg-background p-0.5 text-xs">
                {(
                  [
                    { value: "all", label: "Tous" },
                    { value: "screen", label: "Avec" },
                    { value: "noscreen", label: "Sans" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        screen_type: f.screen_type === opt.value && opt.value !== "all" ? "all" : opt.value,
                      }))
                    }
                    className={`flex-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      form.screen_type === opt.value
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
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
              <label className="text-xs font-medium">RQTH / EA</label>
              <div className="inline-flex h-8 w-full items-center rounded-md border bg-background p-0.5 text-xs">
                {(
                  [
                    { value: "all", label: "Tous" },
                    { value: "exclude", label: "Hors RQTH" },
                    { value: "only", label: "RQTH seul" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        rqth: f.rqth === opt.value && opt.value !== "all" ? "all" : opt.value,
                      }))
                    }
                    className={`flex-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      form.rqth === opt.value
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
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
              <label className="text-xs font-medium">Week-end &amp; jours fériés</label>
              <select
                value={form.weekend_work}
                onChange={(e) =>
                  setForm((f) => ({ ...f, weekend_work: e.target.value as AlertFormState["weekend_work"] }))
                }
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="all">Tous</option>
                <option value="no_weekend">Sans week-end / fériés</option>
                <option value="weekend_only">Inclut week-end / fériés</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Trajet transports A/R</label>
              <select
                value={String(form.max_transit_min || 0)}
                onChange={(e) =>
                  setForm((f) => ({ ...f, max_transit_min: Number(e.target.value) || 0 }))
                }
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="0">Tous</option>
                <option value="30">≤ 30 min</option>
                <option value="45">≤ 45 min</option>
                <option value="60">≤ 60 min</option>
                <option value="90">≤ 90 min</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Prise de poste à partir du</label>
              <input
                type="date"
                value={form.start_date_min}
                onChange={(e) => setForm((f) => ({ ...f, start_date_min: e.target.value }))}
                className="h-8 w-full rounded-md border bg-background px-2 text-xs"
              />
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3 text-xs">
              <div className="flex items-center justify-between font-semibold text-foreground">
                <span>Diplômes ({form.diploma.length ? `${form.diploma.length} sélectionné(s)` : "Tous"})</span>
                {form.diploma.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, diploma: [] }))}
                    className="text-[11px] font-medium text-primary hover:underline"
                  >
                    Tous
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                {DIPLOMA_OPTIONS.map((opt) => (
                  <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                    <Checkbox
                      checked={form.diploma.includes(opt.key)}
                      onCheckedChange={() => toggleList("diploma", opt.key)}
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3 text-xs">
              <div className="flex items-center justify-between font-semibold text-foreground">
                <span>Certifications ({form.certifications.length ? `${form.certifications.length} sélectionnée(s)` : "Toutes"})</span>
                {form.certifications.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, certifications: [] }))}
                    className="text-[11px] font-medium text-primary hover:underline"
                  >
                    Toutes
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                {CERT_OPTIONS.map((opt) => (
                  <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                    <Checkbox
                      checked={form.certifications.includes(opt.key)}
                      onCheckedChange={() => toggleList("certifications", opt.key)}
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3 text-xs">
              <div className="flex items-center justify-between font-semibold text-foreground">
                <span>Langues ({form.lang.length ? `${form.lang.length} sélectionnée(s)` : "Toutes"})</span>
                {form.lang.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, lang: [] }))}
                    className="text-[11px] font-medium text-primary hover:underline"
                  >
                    Toutes
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                {LANG_OPTIONS.map((opt) => (
                  <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                    <Checkbox
                      checked={form.lang.includes(opt.key)}
                      onCheckedChange={() => toggleList("lang", opt.key)}
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3 text-xs">
              <div className="flex items-center justify-between font-semibold text-foreground">
                <span>Permis &amp; Certifs ({form.license.length ? `${form.license.length} sélectionné(s)` : "Tous"})</span>
                {form.license.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, license: [] }))}
                    className="text-[11px] font-medium text-primary hover:underline"
                  >
                    Tous
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                {LICENSE_OPTIONS.map((opt) => (
                  <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
                    <Checkbox
                      checked={form.license.includes(opt.key)}
                      onCheckedChange={() => toggleList("license", opt.key)}
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-2.5 text-xs">
              <div className="font-medium">Types d&apos;entreprises</div>
              <div className="flex flex-wrap gap-2.5">
                {COMPANY_TYPE_OPTIONS.map((ct) => (
                  <label key={ct.key} className="flex cursor-pointer items-center gap-1">
                    <Checkbox
                      checked={form.company_types.includes(ct.key)}
                      onCheckedChange={() => toggleList("company_types", ct.key)}
                    />
                    <span>{ct.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5 text-xs">
              <div className="flex items-center justify-between font-medium">
                <span>Métiers exclus (intitulés ou codes ROME)</span>
                {form.excluded_jobs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, excluded_jobs: [] }))}
                    className="text-[11px] text-primary hover:underline"
                  >
                    Tout effacer
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <Input
                  list="alert-excluded-jobs-suggestions"
                  value={excludeJobDraft}
                  onChange={(e) => setExcludeJobDraft(e.target.value)}
                  placeholder="Ex: Plongeur / Plongeuse en restauration (G1605), hôte de caisse…"
                  className="h-9 flex-1 text-xs"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const val = excludeJobDraft.trim();
                      if (val && !form.excluded_jobs.includes(val)) {
                        setForm((f) => ({ ...f, excluded_jobs: [...f.excluded_jobs, val] }));
                      }
                      setExcludeJobDraft("");
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 shrink-0 gap-1 px-2.5 text-xs"
                  onClick={() => {
                    const val = excludeJobDraft.trim();
                    if (val && !form.excluded_jobs.includes(val)) {
                      setForm((f) => ({ ...f, excluded_jobs: [...f.excluded_jobs, val] }));
                    }
                    setExcludeJobDraft("");
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Ajouter
                </Button>
                <datalist id="alert-excluded-jobs-suggestions">
                  {extractExcludedJobSuggestions(offers).map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              {form.excluded_jobs.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {form.excluded_jobs.map((job) => (
                    <Badge key={job} variant="secondary" className="gap-1 text-[11px]">
                      {job}
                      <button
                        type="button"
                        onClick={() =>
                          setForm((f) => ({ ...f, excluded_jobs: f.excluded_jobs.filter((x) => x !== job) }))
                        }
                        className="ml-0.5 text-muted-foreground hover:text-foreground"
                        title="Retirer"
                      >
                        ×
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-2.5 text-xs">
              <div className="flex items-center justify-between font-medium">
                <span>Métiers &amp; Catégories ({form.metiers.length}/{ALL_METIER_KEYS.length})</span>
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      metiers: f.metiers.length === ALL_METIER_KEYS.length ? [] : ALL_METIER_KEYS,
                    }))
                  }
                  className="text-[11px] text-primary hover:underline"
                >
                  {form.metiers.length === ALL_METIER_KEYS.length ? "Tout décocher" : "Tout cocher"}
                </button>
              </div>
              <div className="max-h-28 space-y-1.5 overflow-y-auto pr-1">
                {JOB_TAXONOMY.map((cat) => (
                  <div key={cat.category} className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                      {cat.categoryLabel} :
                    </span>
                    {cat.subs.map((sub) => (
                      <label key={sub.key} className="flex cursor-pointer items-center gap-1">
                        <Checkbox
                          checked={form.metiers.includes(sub.key)}
                          onCheckedChange={() => toggleList("metiers", sub.key)}
                        />
                        <span>{sub.label}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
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
    </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant="secondary">{alerts.length}</Badge>
        <Button
          type="button"
          size="sm"
          className="h-8 gap-1.5 text-xs"
          onClick={() => {
            setEditingId(null);
            setForm(EMPTY_FORM);
            setMode("form");
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Nouvelle alerte
        </Button>
      </div>
      <div className="space-y-2">
        {alerts.length === 0 ? (
          <p className="py-2 text-xs text-muted-foreground">
            Aucune alerte enregistrée pour le moment. Cliquez sur « Nouvelle alerte » pour suivre vos recherches clés.
          </p>
        ) : (
          alerts.map((al) => (
            <div
              key={al.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 text-xs"
            >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">{al.name}</span>
                    {(() => {
                      const matchCount = countAlertMatches(offers, al, userProfile);
                      return (
                        <Badge
                          variant={matchCount > 0 ? "default" : "secondary"}
                          className="h-5 px-2 text-[10px] tabular-nums"
                        >
                          {matchCount} résultat{matchCount > 1 ? "s" : ""}
                        </Badge>
                      );
                    })()}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                    {parseKeywordTags(al.query).map((kw) => (
                      <Badge key={kw} variant="outline">
                        {kw}
                      </Badge>
                    ))}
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
                    {al.rqth && al.rqth !== "all" && (
                      <Badge variant="outline">{al.rqth === "exclude" ? "Hors postes RQTH" : "Postes RQTH / EA"}</Badge>
                    )}
                    {al.weekly_hours && al.weekly_hours !== "all" && (
                      <Badge variant="outline">{al.weekly_hours}h/sem</Badge>
                    )}
                    {al.max_transit_min ? (
                      <Badge variant="outline">Trajet A/R ≤ {al.max_transit_min} min</Badge>
                    ) : null}
                    {al.weekend_work && al.weekend_work !== "all" && (
                      <Badge variant="outline">
                        {al.weekend_work === "no_weekend" ? "Sans week-end / fériés" : "Avec week-end / fériés"}
                      </Badge>
                    )}
                    {al.start_date_min && (
                      <Badge variant="outline">Début ≥ {al.start_date_min}</Badge>
                    )}
                    {al.excluded_jobs?.length ? (
                      <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700">
                        Exclus : {al.excluded_jobs.slice(0, 2).join(", ")}
                        {al.excluded_jobs.length > 2 ? ` +${al.excluded_jobs.length - 2}` : ""}
                      </Badge>
                    ) : null}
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
      </div>
    </div>
  );
}
