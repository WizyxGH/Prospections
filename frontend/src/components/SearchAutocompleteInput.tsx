import { useMemo, useState } from "react";
import { Briefcase, Building2, Layers, Search, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cleanCompanyName, isOfferHiddenFromActive, JOB_TAXONOMY } from "@/lib/radar";
import { cn } from "@/lib/utils";
import type { Offer, Prospect } from "@/types";

export type SearchSuggestionKind = "company" | "role" | "skill" | "sector";

export interface SearchSuggestion {
  label: string;
  kind: SearchSuggestionKind;
  count: number;
  normalized: string;
}

const KIND_META: Record<SearchSuggestionKind, { badge: string; icon: typeof Building2 }> = {
  company: { badge: "Entreprise", icon: Building2 },
  role: { badge: "Métier", icon: Briefcase },
  skill: { badge: "Compétence", icon: Sparkles },
  sector: { badge: "Secteur", icon: Layers },
};

function normalizeFold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function extractSearchSuggestions(offers: Offer[], prospects: Prospect[]): SearchSuggestion[] {
  const byKey = new Map<string, SearchSuggestion>();

  const add = (raw: string | undefined | null, kind: SearchSuggestionKind, weight = 1) => {
    let label = (raw || "").replace(/\s+/g, " ").trim();
    if (kind === "company") {
      label = cleanCompanyName(label)
        .replace(/\(\s*\d{2,5}\s*\)\s*$/g, "")
        .replace(/\s*[-–]\s*(?:\d{2,3}|2[ab])\s*$/i, "")
        .trim();
    }
    if (label.length < 2 || label.length > 70) return;
    const normalized = normalizeFold(label);
    if (!normalized || ["—", "-", "non precise", "entreprise", "confid", "[object object]"].includes(normalized)) return;
    const dedupeNorm =
      kind === "company"
        ? normalized
            .replace(/\b(?:sasu?|sarl|eurl|sa|sci|ei|snc)\b/g, " ")
            .replace(/[^a-z0-9]+/g, " ")
            .trim()
        : normalized.replace(/[^a-z0-9]+/g, " ").trim();
    if (!dedupeNorm) return;
    const key = `${kind}:${dedupeNorm}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += weight;
      if (label.length < existing.label.length && label.length >= 3) {
        existing.label = label;
      }
    } else {
      byKey.set(key, { label, kind, count: weight, normalized: dedupeNorm });
    }
  };

  for (const cat of JOB_TAXONOMY) {
    if (cat.category === "autre") continue;
    for (const sub of cat.subs) {
      add(sub.label, "role", 3);
    }
  }

  for (const o of offers) {
    if (isOfferHiddenFromActive(o)) continue;
    add(cleanCompanyName(o.company || ""), "company", 1);
    add(o.metier, "role", 1);
    if (o.skills_req) {
      for (const sk of o.skills_req.split(",")) add(sk, "skill", 1);
    }
    if (o.certifications) {
      for (const cert of o.certifications.split(",")) add(cert, "skill", 1);
    }
  }

  for (const p of prospects) {
    add(p.name, "company", 1);
    add(p.sector, "sector", 1);
  }

  return Array.from(byKey.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

interface SearchAutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  onSelectSuggestion: (value: string) => void;
  onEnter: () => void;
  suggestionsPool: SearchSuggestion[];
  placeholder?: string;
  className?: string;
}

export function SearchAutocompleteInput({
  value,
  onChange,
  onSelectSuggestion,
  onEnter,
  suggestionsPool,
  placeholder = "Rechercher une entreprise, métier, compétence, secteur...",
  className,
}: SearchAutocompleteInputProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const suggestions = useMemo(() => {
    const term = normalizeFold(value);
    if (!term) return suggestionsPool.slice(0, 10);
    const prefixMatches: SearchSuggestion[] = [];
    const containsMatches: SearchSuggestion[] = [];
    for (const item of suggestionsPool) {
      if (item.normalized.startsWith(term)) {
        prefixMatches.push(item);
      } else if (item.normalized.includes(term)) {
        containsMatches.push(item);
      }
      if (prefixMatches.length >= 12) break;
    }
    return [...prefixMatches, ...containsMatches].slice(0, 12);
  }, [suggestionsPool, value]);

  const choose = (label: string) => {
    setOpen(false);
    setActiveIndex(-1);
    onSelectSuggestion(label);
  };

  return (
    <div className={cn("relative", className)}>
      <div className="flex h-10 items-center rounded-md border border-input bg-background shadow-2xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
        <Search className="ml-3 h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          type="search"
          value={value}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => {
            onChange(e.target.value);
            setActiveIndex(-1);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              if (suggestions.length > 0) {
                e.preventDefault();
                setOpen(true);
                setActiveIndex((prev) => (prev + 1) % suggestions.length);
              }
            } else if (e.key === "ArrowUp") {
              if (suggestions.length > 0) {
                e.preventDefault();
                setOpen(true);
                setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
              }
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (open && activeIndex >= 0 && suggestions[activeIndex]) {
                choose(suggestions[activeIndex].label);
              } else {
                setOpen(false);
                onEnter();
              }
            } else if (e.key === "Escape") {
              setOpen(false);
              setActiveIndex(-1);
            }
          }}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground"
          autoComplete="off"
        />
      </div>

      {open && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 shadow-lg">
          {suggestions.map((item, idx) => {
            const meta = KIND_META[item.kind];
            const Icon = meta.icon;
            return (
              <button
                key={`${item.kind}:${item.normalized}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(item.label);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors",
                  idx === activeIndex ? "bg-accent text-accent-foreground" : "hover:bg-accent hover:text-accent-foreground"
                )}
              >
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{item.label}</span>
                </span>
                <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-[10px]">
                  {meta.badge}
                </Badge>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
