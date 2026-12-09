import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Plus, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Slider } from "@/components/ui/slider";
import {
  ALL_METIER_KEYS,
  DURATION_MAX,
  DURATION_MIN,
  JOB_TAXONOMY,
  WEEKLY_HOURS_MAX,
  WEEKLY_HOURS_MIN,
  formatDurationLabel,
  formatWeeklyHoursLabel,
  parseDurationRange,
  parseWeeklyHoursRange,
  serializeDurationRange,
  serializeWeeklyHoursRange,
} from "@/lib/radar";
import { cn } from "@/lib/utils";
import type { UserProfile } from "@/types";

export interface FilterOption {
  key: string;
  label: string;
}

export interface DurationOption {
  value: string;
  label: string;
}

export interface MarketFiltersPanelProps {
  layout: "mobile" | "desktop";
  allContracts: string[];
  contractLabels: Record<string, string>;
  durationOptions: readonly DurationOption[];
  diplomaOptions: readonly FilterOption[];
  langOptions: readonly FilterOption[];
  licenseOptions: readonly FilterOption[];
  certOptions: readonly FilterOption[];
  availableSources: string[];
  userProfile?: UserProfile;
  showDurationFilter: boolean;
  marketContracts: string[];
  setMarketContracts: (v: string[]) => void;
  marketDuration: string;
  setMarketDuration: (v: string) => void;
  marketModes: string[];
  setMarketModes: (v: string[]) => void;
  marketMinExpYears: number;
  setMarketMinExpYears: (v: number) => void;
  marketMaxExpYears: number;
  setMarketMaxExpYears: (v: number) => void;
  marketMatchProfileExp: boolean;
  setMarketMatchProfileExp: (v: boolean) => void;
  marketMetiers: string[];
  setMarketMetiers: (v: string[]) => void;
  marketExcludedJobs: string[];
  setMarketExcludedJobs: (v: string[]) => void;
  excludedJobSuggestions?: string[];
  marketScoreMin: number;
  setMarketScoreMin: (v: number) => void;
  marketSalaryMin: number;
  setMarketSalaryMin: (v: number) => void;
  marketTjmMin: number;
  setMarketTjmMin: (v: number) => void;
  marketWeeklyHours: string;
  setMarketWeeklyHours: (v: string) => void;
  marketStatus: string;
  setMarketStatus: (v: string) => void;
  marketSource: string;
  setMarketSource: (v: string) => void;
  marketScreenType: string;
  setMarketScreenType: (v: string) => void;
  marketDatePosted: string;
  setMarketDatePosted: (v: string) => void;
  marketWorkTime: string;
  setMarketWorkTime: (v: string) => void;
  marketRqth: string;
  setMarketRqth: (v: string) => void;
  marketReplacement: string;
  setMarketReplacement: (v: string) => void;
  marketShiftType: string;
  setMarketShiftType: (v: string) => void;
  marketMaxTransit: string;
  setMarketMaxTransit: (v: string) => void;
  marketWeekendWork: string;
  setMarketWeekendWork: (v: string) => void;
  marketStartDateMin: string;
  setMarketStartDateMin: (v: string) => void;
  marketDiploma: string[];
  setMarketDiploma: (v: string[]) => void;
  marketLangs: string[];
  setMarketLangs: (v: string[]) => void;
  marketLicenses: string[];
  setMarketLicenses: (v: string[]) => void;
  marketCerts: string[];
  setMarketCerts: (v: string[]) => void;
  toggleArrayItem: (arr: string[], item: string, setter: (next: string[]) => void) => void;
  formatExpRangeLabel: (minY: number, maxY: number) => string;
  formatSalaryMinLabel: (val: number) => string;
}

function FilterSection({
  title,
  badge,
  isMobile,
  defaultOpen = true,
  className,
  children,
}: {
  title: string;
  badge?: string | number;
  isMobile: boolean;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (!isMobile) {
    return (
      <div className={cn("space-y-2.5 rounded-lg border bg-muted/30 p-3 text-xs", className)}>
        <div className="flex items-center justify-between gap-2 font-semibold text-foreground">
          <span>{title}</span>
          {badge !== undefined && badge !== 0 && badge !== "" && (
            <Badge variant="secondary" className="text-[10px] font-medium">
              {badge}
            </Badge>
          )}
        </div>
        {children}
      </div>
    );
  }
  return (
    <div className={cn("rounded-lg border bg-muted/30 text-sm", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 py-3 text-left font-semibold text-foreground"
      >
        <span className="flex items-center gap-2">
          <span>{title}</span>
          {badge !== undefined && badge !== 0 && badge !== "" && (
            <Badge variant="secondary" className="text-xs font-medium">
              {badge}
            </Badge>
          )}
        </span>
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="space-y-3.5 border-t px-3.5 py-3.5">{children}</div>}
    </div>
  );
}

const STATUS_OPTIONS: readonly FilterOption[] = [
  { key: "nouveau", label: "Nouveau" },
  { key: "non_consultee", label: "Non consultées" },
  { key: "consultee", label: "Consultées" },
  { key: "sauvegardé", label: "Favoris" },
  { key: "à_postuler", label: "À postuler" },
  { key: "postulé", label: "Postulé" },
  { key: "relancé", label: "Relancé" },
  { key: "entretien", label: "Entretien" },
  { key: "offre", label: "Offre reçue" },
  { key: "refusé", label: "Refusé" },
  { key: "expiré", label: "Expirées" },
];

function parseCsvFilter(val: string): string[] {
  return val && val !== "all" ? val.split(",").map((s) => s.trim()).filter(Boolean) : [];
}

function serializeCsvFilter(arr: string[]): string {
  return arr.length > 0 ? arr.join(",") : "all";
}

function MultiSelectDropdown({
  label,
  emptyLabel,
  options,
  selected,
  setSelected,
  toggleArrayItem,
  isMobile,
}: {
  label: string;
  emptyLabel: string;
  options: readonly FilterOption[];
  selected: string[];
  setSelected: (v: string[]) => void;
  toggleArrayItem: (arr: string[], item: string, setter: (next: string[]) => void) => void;
  isMobile: boolean;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const summary =
    selected.length === 0
      ? `${label} : ${emptyLabel}`
      : selected.length <= 2
        ? `${label} : ${options
            .filter((o) => selected.includes(o.key))
            .map((o) => o.label)
            .join(", ")}`
        : `${label} (${selected.length})`;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-md border bg-background text-left transition-colors hover:bg-accent/40",
          isMobile ? "h-11 px-3 text-sm" : "h-8 px-2.5 text-xs",
          selected.length > 0 && "border-primary/50 font-medium text-foreground"
        )}
      >
        <span className="truncate">{summary}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className={cn(
          "absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-md border bg-popover p-2 shadow-md",
          isMobile ? "text-sm" : "text-xs"
        )}>
          <div className="mb-1.5 flex items-center justify-between border-b pb-1.5">
            <span className="font-semibold text-foreground">{label}</span>
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => setSelected([])}
                className={cn("font-medium text-primary hover:underline", isMobile ? "px-2 py-1 text-xs" : "text-[11px]")}
              >
                {emptyLabel}
              </button>
            )}
          </div>
          <div className="space-y-1">
            {options.map((opt) => (
              <label
                key={opt.key}
                className={cn(
                  "flex cursor-pointer items-center gap-2.5 rounded hover:bg-accent/50",
                  isMobile ? "min-h-[44px] px-2.5 py-2" : "px-1.5 py-1"
                )}
              >
                <Checkbox
                  className={isMobile ? "h-5 w-5" : undefined}
                  checked={selected.includes(opt.key)}
                  onCheckedChange={() => toggleArrayItem(selected, opt.key, setSelected)}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MultiCheckGroup({
  label,
  emptyLabel,
  options,
  selected,
  setSelected,
  toggleArrayItem,
}: {
  label: string;
  emptyLabel: string;
  options: readonly FilterOption[];
  selected: string[];
  setSelected: (v: string[]) => void;
  toggleArrayItem: (arr: string[], item: string, setter: (next: string[]) => void) => void;
}) {
  return (
    <div className="space-y-1.5 border-t pt-2">
      <div className="flex items-center justify-between font-semibold text-foreground">
        <span>
          {label} ({selected.length ? selected.length : emptyLabel})
        </span>
        {selected.length > 0 && (
          <button
            type="button"
            onClick={() => setSelected([])}
            className="text-[11px] font-medium text-primary hover:underline"
          >
            {emptyLabel}
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1.5">
        {options.map((opt) => (
          <label key={opt.key} className="flex cursor-pointer items-center gap-1.5">
            <Checkbox
              checked={selected.includes(opt.key)}
              onCheckedChange={() => toggleArrayItem(selected, opt.key, setSelected)}
            />
            <span>{opt.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

export function MarketFiltersPanel(p: MarketFiltersPanelProps) {
  const [metierQuery, setMetierQuery] = useState("");
  const [excludeJobInput, setExcludeJobInput] = useState("");
  const [excludeSuggestOpen, setExcludeSuggestOpen] = useState(false);
  const [excludeActiveIdx, setExcludeActiveIdx] = useState(0);
  const excludeInputNorm = excludeJobInput
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  const baseExcludePool = [
    "plonge", "caissier", "hôte de caisse", "ménage", "agent d'entretien",
    "téléconseiller", "téléprospection", "manutentionnaire", "préparateur de commandes",
    "livreur", "cariste", "serveur", "commis", "cuisinier", "barista",
    "agent de sécurité", "aide-soignant", "auxiliaire de vie", "femme de chambre",
    ...(p.excludedJobSuggestions || []),
  ];
  const excludeSuggestions = Array.from(
    new Map(
      baseExcludePool
        .map((s) => s.trim())
        .filter(Boolean)
        .filter((s) => !p.marketExcludedJobs.includes(s.toLowerCase()))
        .map((s) => [
          s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase(),
          s,
        ])
    ).entries()
  )
    .filter(([norm]) => !excludeInputNorm || norm.includes(excludeInputNorm))
    .slice(0, 8)
    .map(([, label]) => label);

  const addExcludedJob = (raw: string) => {
    const clean = raw.trim().toLowerCase();
    if (!clean) return;
    if (!p.marketExcludedJobs.includes(clean)) {
      p.setMarketExcludedJobs([...p.marketExcludedJobs, clean]);
    }
    setExcludeJobInput("");
    setExcludeSuggestOpen(false);
    setExcludeActiveIdx(0);
  };
  const isMobile = p.layout === "mobile";
  const selectCls = cn(
    "w-full min-w-0 rounded-md border bg-background",
    isMobile ? "h-11 px-3 text-sm" : "h-8 px-2 text-xs"
  );

  const [hoursLo, hoursHi] = parseWeeklyHoursRange(p.marketWeeklyHours);
  const [durLo, durHi] = parseDurationRange(p.marketDuration);
  const selectedStatuses = parseCsvFilter(p.marketStatus);
  const selectedSources = parseCsvFilter(p.marketSource);
  const sourceOptions: FilterOption[] = p.availableSources.map((src) => ({
    key: src.toLowerCase(),
    label: src,
  }));

  const toggleCsvItem = (current: string, item: string, setter: (v: string) => void) => {
    const arr = parseCsvFilter(current);
    const next = arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];
    setter(serializeCsvFilter(next));
  };

  const contractCount =
    (p.marketContracts.length < p.allContracts.length ? 1 : 0) +
    (p.marketModes.length < 3 ? 1 : 0) +
    (p.showDurationFilter && p.marketDuration !== "all" ? 1 : 0) +
    (p.marketMinExpYears > 0 || p.marketMaxExpYears < 10 || p.marketMatchProfileExp ? 1 : 0);

  const scheduleCount =
    (hoursLo > WEEKLY_HOURS_MIN || hoursHi < WEEKLY_HOURS_MAX ? 1 : 0) +
    (p.marketWorkTime !== "all" ? 1 : 0) +
    (p.marketShiftType !== "all" ? 1 : 0) +
    (p.marketWeekendWork !== "all" ? 1 : 0) +
    (p.marketStartDateMin ? 1 : 0);

  const condCount =
    (selectedStatuses.length > 0 ? 1 : 0) +
    (selectedSources.length > 0 ? 1 : 0) +
    (p.marketScreenType !== "all" ? 1 : 0) +
    (p.marketDatePosted !== "all" ? 1 : 0) +
    (p.marketRqth !== "all" ? 1 : 0) +
    (p.marketReplacement !== "all" ? 1 : 0) +
    (p.marketMaxTransit !== "all" ? 1 : 0) +
    (p.marketScoreMin > 0 ? 1 : 0) +
    (p.marketSalaryMin > 0 ? 1 : 0) +
    (p.marketTjmMin > 0 ? 1 : 0);

  const reqCount =
    p.marketDiploma.length + p.marketLangs.length + p.marketLicenses.length + p.marketCerts.length;

  const metierQ = metierQuery.trim().toLowerCase();
  const filteredTaxonomy = metierQ
    ? JOB_TAXONOMY.map((cat) => ({
        ...cat,
        subs: cat.subs.filter(
          (s) =>
            s.label.toLowerCase().includes(metierQ) ||
            cat.categoryLabel.toLowerCase().includes(metierQ)
        ),
      })).filter((cat) => cat.subs.length > 0)
    : JOB_TAXONOMY;

  return (
    <div className={cn("grid gap-3", !isMobile && "border-t pt-4 md:grid-cols-2 xl:grid-cols-3")}>
      <FilterSection title="Contrats, Présence & Expérience" badge={contractCount} isMobile={isMobile} defaultOpen={!isMobile}>
        <div className={cn("flex flex-wrap", isMobile ? "gap-2" : "gap-x-3 gap-y-1.5")}>
          {p.allContracts.map((ct) => (
            <label
              key={ct}
              className={cn(
                "flex cursor-pointer items-center gap-2",
                isMobile && "min-h-[44px] rounded-lg border bg-background px-3 py-2 text-sm"
              )}
            >
              <Checkbox
                className={isMobile ? "h-5 w-5" : undefined}
                checked={p.marketContracts.includes(ct)}
                onCheckedChange={() => p.toggleArrayItem(p.marketContracts, ct, p.setMarketContracts)}
              />
              <span>{p.contractLabels[ct] ?? ct}</span>
            </label>
          ))}
        </div>
        {p.showDurationFilter && (
          <div className="space-y-1.5 border-t pt-2">
            <div className="flex items-center justify-between font-medium">
              <span>Durée du contrat</span>
              <span className="tabular-nums text-foreground">{formatDurationLabel(durLo, durHi)}</span>
            </div>
            <Slider
              min={DURATION_MIN}
              max={DURATION_MAX}
              step={1}
              value={[durLo, durHi]}
              onValueChange={(v) => {
                const lo = v[0] ?? DURATION_MIN;
                const hi = v[1] ?? DURATION_MAX;
                p.setMarketDuration(serializeDurationRange(Math.min(lo, hi), Math.max(lo, hi)));
              }}
            />
          </div>
        )}
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 border-t pt-2">
          {[
            { k: "remote", l: "Full Remote" },
            { k: "hybrid", l: "Hybride" },
            { k: "onsite", l: "Sur site" },
          ].map((m) => (
            <label key={m.k} className="flex cursor-pointer items-center gap-1.5">
              <Checkbox
                checked={p.marketModes.includes(m.k)}
                onCheckedChange={() => p.toggleArrayItem(p.marketModes, m.k, p.setMarketModes)}
              />
              <span>{m.l}</span>
            </label>
          ))}
        </div>
        <div className="space-y-1.5 border-t pt-2">
          <div className="flex items-center justify-between font-medium">
            <span>Expérience</span>
            <span className="tabular-nums text-foreground">
              {p.formatExpRangeLabel(p.marketMinExpYears, p.marketMaxExpYears)}
            </span>
          </div>
          <Slider
            min={0}
            max={10}
            step={1}
            value={[p.marketMinExpYears, p.marketMaxExpYears]}
            onValueChange={(v) => {
              const lo = v[0] ?? 0;
              const hi = v[1] ?? 10;
              p.setMarketMinExpYears(Math.min(lo, hi));
              p.setMarketMaxExpYears(Math.max(lo, hi));
            }}
          />
          <label className="flex cursor-pointer items-center gap-1.5 pt-1 text-[11px] text-muted-foreground">
            <Checkbox
              checked={p.marketMatchProfileExp}
              onCheckedChange={(v) => p.setMarketMatchProfileExp(Boolean(v))}
            />
            <span>Compatible avec mon profil (≤ {p.userProfile?.experience_years ?? 0} ans)</span>
          </label>
        </div>
      </FilterSection>

      <FilterSection title="Horaires & Rythme" badge={scheduleCount} isMobile={isMobile} defaultOpen={!isMobile}>
        <div className="space-y-1.5 rounded-md border bg-background px-2.5 py-2">
          <div className="flex items-center justify-between text-xs font-medium">
            <span>Heures / semaine</span>
            <span className="tabular-nums text-foreground">{formatWeeklyHoursLabel(hoursLo, hoursHi)}</span>
          </div>
          <Slider
            min={WEEKLY_HOURS_MIN}
            max={WEEKLY_HOURS_MAX}
            step={1}
            value={[hoursLo, hoursHi]}
            onValueChange={(v) => {
              const lo = v[0] ?? WEEKLY_HOURS_MIN;
              const hi = v[1] ?? WEEKLY_HOURS_MAX;
              p.setMarketWeeklyHours(serializeWeeklyHoursRange(Math.min(lo, hi), Math.max(lo, hi)));
            }}
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select value={p.marketWorkTime} onChange={(e) => p.setMarketWorkTime(e.target.value)} className={selectCls}>
            <option value="all">Temps : Tous</option>
            <option value="fulltime">Temps plein</option>
            <option value="parttime">Temps partiel</option>
          </select>
          <select value={p.marketShiftType} onChange={(e) => p.setMarketShiftType(e.target.value)} className={selectCls}>
            <option value="all">Horaires : Tous</option>
            <option value="day">Journée</option>
            <option value="night">Nuit / Décalés</option>
          </select>
          <select value={p.marketWeekendWork} onChange={(e) => p.setMarketWeekendWork(e.target.value)} className={selectCls}>
            <option value="all">Week-end / Fériés : Tous</option>
            <option value="no_weekend">Sans week-end / fériés</option>
            <option value="weekend_only">Inclut week-end / fériés</option>
          </select>
          <label className={cn("inline-flex items-center gap-1.5 rounded-md border bg-background px-2 text-xs", isMobile ? "h-9" : "h-8")}>
            <span className="shrink-0 text-muted-foreground">Début ≥</span>
            <input
              type="date"
              value={p.marketStartDateMin}
              onChange={(e) => p.setMarketStartDateMin(e.target.value)}
              title="Filtrer les offres dont la prise de poste connue est à partir de cette date"
              className="w-full min-w-0 bg-transparent text-xs outline-none"
            />
          </label>
        </div>
      </FilterSection>

      <FilterSection
        title="Métiers & Catégories"
        badge={`${p.marketMetiers.length}/${ALL_METIER_KEYS.length}`}
        isMobile={isMobile}
        defaultOpen={!isMobile}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={metierQuery}
              onChange={(e) => setMetierQuery(e.target.value)}
              placeholder="Filtrer un métier..."
              className="h-7 w-full rounded-md border bg-background pl-7 pr-2 text-xs outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <button
            type="button"
            onClick={() =>
              p.setMarketMetiers(
                p.marketMetiers.length === ALL_METIER_KEYS.length ? [] : ALL_METIER_KEYS
              )
            }
            className="shrink-0 text-[11px] font-medium text-primary hover:underline"
          >
            {p.marketMetiers.length === ALL_METIER_KEYS.length ? "Tout décocher" : "Tout cocher"}
          </button>
        </div>
        <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
          {filteredTaxonomy.map((cat) => (
            <div key={cat.category} className="space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {cat.categoryLabel}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {cat.subs.map((sub) => (
                  <label key={sub.key} className="flex cursor-pointer items-center gap-1.5">
                    <Checkbox
                      checked={p.marketMetiers.includes(sub.key)}
                      onCheckedChange={() =>
                        p.toggleArrayItem(p.marketMetiers, sub.key, p.setMarketMetiers)
                      }
                    />
                    <span>{sub.label}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-1.5 border-t pt-2">
          <div className="flex items-center justify-between text-[11px] font-medium text-foreground">
            <span>Exclure des métiers précis</span>
            {p.marketExcludedJobs.length > 0 && (
              <button
                type="button"
                onClick={() => p.setMarketExcludedJobs([])}
                className="text-primary hover:underline"
              >
                Vider
              </button>
            )}
          </div>
          <div className="relative flex gap-1.5">
            <input
              type="text"
              value={excludeJobInput}
              onFocus={() => setExcludeSuggestOpen(true)}
              onBlur={() => setTimeout(() => setExcludeSuggestOpen(false), 150)}
              onChange={(e) => {
                setExcludeJobInput(e.target.value);
                setExcludeSuggestOpen(true);
                setExcludeActiveIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" && excludeSuggestions.length > 0) {
                  e.preventDefault();
                  setExcludeSuggestOpen(true);
                  setExcludeActiveIdx((i) => (i + 1) % excludeSuggestions.length);
                } else if (e.key === "ArrowUp" && excludeSuggestions.length > 0) {
                  e.preventDefault();
                  setExcludeSuggestOpen(true);
                  setExcludeActiveIdx((i) => (i - 1 + excludeSuggestions.length) % excludeSuggestions.length);
                } else if (e.key === "Escape") {
                  setExcludeSuggestOpen(false);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (excludeSuggestOpen && excludeInputNorm && excludeSuggestions[excludeActiveIdx]) {
                    addExcludedJob(excludeSuggestions[excludeActiveIdx]);
                  } else {
                    addExcludedJob(excludeJobInput);
                  }
                }
              }}
              placeholder="Ex: plonge, caissier, ménage..."
              className="h-7 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-primary"
            />
            <button
              type="button"
              onClick={() => addExcludedJob(excludeJobInput)}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border bg-muted/50 px-2 text-[11px] font-medium hover:bg-muted"
              title="Ajouter à la liste d'exclusion"
            >
              <Plus className="h-3 w-3" />
              Exclure
            </button>
            {excludeSuggestOpen && excludeSuggestions.length > 0 && (
              <div className="absolute top-8 left-0 right-0 z-50 max-h-44 overflow-y-auto rounded-md border bg-popover p-1 shadow-md">
                {excludeSuggestions.map((s, idx) => (
                  <button
                    key={s}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      addExcludedJob(s);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs transition-colors",
                      idx === excludeActiveIdx ? "bg-accent text-accent-foreground" : "hover:bg-muted"
                    )}
                  >
                    <span className="truncate">{s}</span>
                    <span className="ml-2 shrink-0 text-[10px] text-muted-foreground">Exclure</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {p.marketExcludedJobs.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {p.marketExcludedJobs.map((term) => (
                <Badge key={term} variant="secondary" className="gap-1 px-1.5 py-0.5 text-[11px] font-normal">
                  <span>− {term}</span>
                  <button
                    type="button"
                    onClick={() => p.setMarketExcludedJobs(p.marketExcludedJobs.filter((x) => x !== term))}
                    className="rounded-full hover:text-destructive"
                    aria-label={`Retirer ${term}`}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-1 pt-0.5">
            {["plonge", "caissier", "ménage", "téléconseiller"]
              .filter((s) => !p.marketExcludedJobs.includes(s))
              .map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => addExcludedJob(s)}
                  className="rounded border border-dashed px-1.5 py-0.5 text-[10px] text-muted-foreground hover:border-primary hover:text-foreground"
                >
                  − {s}
                </button>
              ))}
          </div>
        </div>
      </FilterSection>

      <FilterSection
        title="Prérequis & Profil"
        badge={reqCount}
        isMobile={isMobile}
        defaultOpen={!isMobile}
      >
        <MultiCheckGroup
          label="Diplômes"
          emptyLabel="Tous"
          options={p.diplomaOptions}
          selected={p.marketDiploma}
          setSelected={p.setMarketDiploma}
          toggleArrayItem={p.toggleArrayItem}
        />
        <div className="grid gap-2 border-t pt-2 sm:grid-cols-2">
          <MultiSelectDropdown
            label="Langues"
            emptyLabel="Toutes"
            options={p.langOptions}
            selected={p.marketLangs}
            setSelected={p.setMarketLangs}
            toggleArrayItem={p.toggleArrayItem}
            isMobile={isMobile}
          />
          <MultiSelectDropdown
            label="Permis de conduire"
            emptyLabel="Tous"
            options={p.licenseOptions}
            selected={p.marketLicenses}
            setSelected={p.setMarketLicenses}
            toggleArrayItem={p.toggleArrayItem}
            isMobile={isMobile}
          />
        </div>
        <MultiCheckGroup
          label="Certifications"
          emptyLabel="Toutes"
          options={p.certOptions}
          selected={p.marketCerts}
          setSelected={p.setMarketCerts}
          toggleArrayItem={p.toggleArrayItem}
        />
      </FilterSection>

      <FilterSection
        title="Rémunération, Score & Conditions"
        badge={condCount}
        isMobile={isMobile}
        defaultOpen={!isMobile}
        className={!isMobile ? "md:col-span-2 xl:col-span-3" : undefined}
      >
        <div className="grid gap-3 md:grid-cols-3">
          <div className="space-y-2.5 rounded-md border bg-background p-2.5 md:col-span-2">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <span>Rémunération minimum</span>
              <span className="normal-case font-normal">Montants en brut / HT</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-medium text-foreground">
                  <span>Salaire annuel min (brut)</span>
                  <Badge variant="secondary">{p.formatSalaryMinLabel(p.marketSalaryMin)}</Badge>
                </div>
                <Slider min={0} max={80000} step={2000} value={[p.marketSalaryMin]} onValueChange={(v) => p.setMarketSalaryMin(v[0] ?? 0)} />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-medium text-foreground">
                  <span>TJM min (HT)</span>
                  <Badge variant="secondary">{p.marketTjmMin > 0 ? `${p.marketTjmMin}€ HT` : "Tous"}</Badge>
                </div>
                <Slider min={0} max={900} step={50} value={[p.marketTjmMin]} onValueChange={(v) => p.setMarketTjmMin(v[0] ?? 0)} />
              </div>
            </div>
          </div>
          <div className="space-y-2 rounded-md border bg-background p-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Pertinence
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-medium text-foreground">
                <span>Score min</span>
                <Badge variant="secondary">{p.marketScoreMin}+</Badge>
              </div>
              <Slider min={0} max={95} step={5} value={[p.marketScoreMin]} onValueChange={(v) => p.setMarketScoreMin(v[0] ?? 0)} />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 border-t pt-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <MultiSelectDropdown
            label="Statut"
            emptyLabel="Tous"
            options={STATUS_OPTIONS}
            selected={selectedStatuses}
            setSelected={(next) => p.setMarketStatus(serializeCsvFilter(next))}
            toggleArrayItem={(_, item) => toggleCsvItem(p.marketStatus, item, p.setMarketStatus)}
            isMobile={isMobile}
          />
          <MultiSelectDropdown
            label="Sources"
            emptyLabel="Toutes"
            options={sourceOptions}
            selected={selectedSources}
            setSelected={(next) => p.setMarketSource(serializeCsvFilter(next))}
            toggleArrayItem={(_, item) => toggleCsvItem(p.marketSource, item, p.setMarketSource)}
            isMobile={isMobile}
          />
          <select value={p.marketDatePosted} onChange={(e) => p.setMarketDatePosted(e.target.value)} className={selectCls}>
            <option value="all">Toute date</option>
            <option value="1">24 dernières heures</option>
            <option value="7">7 derniers jours</option>
            <option value="30">30 derniers jours</option>
          </select>
          <div className={cn("inline-flex w-full items-center rounded-md border bg-background p-0.5", isMobile ? "h-11 text-sm" : "h-8 text-xs")}>
            {(
              [
                { value: "all", label: "Écran : Tous" },
                { value: "screen", label: "Avec écran" },
                { value: "noscreen", label: "Sans écran" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => p.setMarketScreenType(p.marketScreenType === opt.value && opt.value !== "all" ? "all" : opt.value)}
                className={cn(
                  "flex-1 rounded font-medium transition-colors",
                  isMobile ? "py-2 text-xs" : "px-2 py-1 text-[11px]",
                  p.marketScreenType === opt.value
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className={cn("inline-flex w-full items-center rounded-md border bg-background p-0.5", isMobile ? "h-11 text-sm" : "h-8 text-xs")}>
            {(
              [
                { value: "all", label: "RQTH : Tous" },
                { value: "exclude", label: "Hors RQTH" },
                { value: "only", label: "RQTH seul" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => p.setMarketRqth(p.marketRqth === opt.value && opt.value !== "all" ? "all" : opt.value)}
                className={cn(
                  "flex-1 rounded font-medium transition-colors",
                  isMobile ? "py-2 text-xs" : "px-2 py-1 text-[11px]",
                  p.marketRqth === opt.value
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className={cn("inline-flex w-full items-center rounded-md border bg-background p-0.5", isMobile ? "h-11 text-sm" : "h-8 text-xs")}>
            {(
              [
                { value: "all", label: "Rempl. : Tous" },
                { value: "exclude", label: "Hors rempl." },
                { value: "only", label: "Remplacement" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => p.setMarketReplacement(p.marketReplacement === opt.value && opt.value !== "all" ? "all" : opt.value)}
                className={cn(
                  "flex-1 rounded font-medium transition-colors",
                  isMobile ? "py-2 text-xs" : "px-2 py-1 text-[11px]",
                  p.marketReplacement === opt.value
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <select
            value={p.marketMaxTransit}
            onChange={(e) => p.setMarketMaxTransit(e.target.value)}
            title={
              p.userProfile?.home_lat != null
                ? "Filtre uniquement les offres dont l'adresse exacte est connue (aller-retour en transports en commun)"
                : "Renseignez votre adresse dans Profil pour activer ce filtre"
            }
            className={selectCls}
          >
            <option value="all">Trajet transports : Tous</option>
            <option value="30">Trajet transports A/R ≤ 30 min</option>
            <option value="45">Trajet transports A/R ≤ 45 min</option>
            <option value="60">Trajet transports A/R ≤ 60 min</option>
            <option value="90">Trajet transports A/R ≤ 90 min</option>
          </select>
        </div>
      </FilterSection>
    </div>
  );
}
