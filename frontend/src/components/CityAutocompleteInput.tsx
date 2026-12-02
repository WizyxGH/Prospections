import { useMemo, useState, type ReactNode } from "react";
import { MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { isOfferHiddenFromActive } from "@/lib/radar";
import { cn } from "@/lib/utils";
import type { Offer } from "@/types";

export interface CitySuggestion {
  label: string;
  count: number;
}

const IGNORED_LOCATIONS = new Set([
  "france",
  "remote",
  "télétravail",
  "teletravail",
  "full remote",
  "non précisé",
  "partout",
  "emea",
  "apac",
  "worldwide",
  "europe",
  "maroc",
  "tunisie",
  "brésil",
  "indonésie",
  "ukraine",
]);

const JUNK_LOCATION_RE =
  /\b(designer|product|ux|ui|manager|senior|junior|level|staff|care|clg|ajouter|favoris|candidature|recruteur|cdi|cdd|freelance|t[eé]l[eé]travail|remote|mission|worldwide|emea|apac|offre|suivi|paywalls|growth|brand|visual|connect)\b|[€%@]|[\u{1F300}-\u{1FAFF}]/iu;

const VALID_CITY_RE = /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’\-\s]{1,30}$/;

function toTitleCity(s: string): string {
  return s
    .toLowerCase()
    .replace(/(^|[\s\-'])([a-zà-ÿ])/g, (_, sep, ch) => sep + ch.toUpperCase())
    .replace(/\b(Sur|Du|De|Des|La|Le|Les|En)\b/g, (w) => w.toLowerCase());
}

export function extractAvailableCities(offers: Offer[]): CitySuggestion[] {
  const counts = new Map<string, CitySuggestion>();

  for (const o of offers) {
    if (isOfferHiddenFromActive(o)) continue;
    let clean = "";
    for (const candidate of [o.city, o.location]) {
      const raw = (candidate || "").trim();
      if (!raw || raw.length > 60) continue;

      const segments = raw
        .replace(/,\s*france$/i, "")
        .replace(/\([^)]*\)/g, "")
        .replace(/\b\d{5}\b/g, "")
        .split(/[,·/]|\s+[–-]\s+/)
        .map((segment) => segment.replace(/\s+/g, " ").trim());

      const validSegment = segments.find(
        (segment) =>
          VALID_CITY_RE.test(segment) &&
          !IGNORED_LOCATIONS.has(segment.toLowerCase()) &&
          !JUNK_LOCATION_RE.test(segment)
      );
      if (validSegment) {
        clean = validSegment;
        break;
      }
    }
    if (!clean) continue;

    const key = clean.toLowerCase();
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { label: toTitleCity(clean), count: 1 });
    }
  }

  return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

interface CityAutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  cities: CitySuggestion[];
  placeholder?: string;
  onEnter?: () => void;
  rightSlot?: ReactNode;
  size?: "sm" | "md";
  className?: string;
}

export function CityAutocompleteInput({
  value,
  onChange,
  cities,
  placeholder = "Ville ou région",
  onEnter,
  rightSlot,
  size = "sm",
  className,
}: CityAutocompleteInputProps) {
  const [open, setOpen] = useState(false);

  const suggestions = useMemo(() => {
    const term = value.trim().toLowerCase();
    if (!term) return cities.slice(0, 12);
    return cities.filter((c) => c.label.toLowerCase().includes(term)).slice(0, 12);
  }, [cities, value]);

  return (
    <div className={cn("relative", className)}>
      <div
        className={cn(
          "flex items-center rounded-md border border-input bg-background shadow-2xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50",
          size === "md" ? "h-10" : "h-9"
        )}
      >
        <MapPin className={cn("shrink-0 text-muted-foreground", size === "md" ? "ml-3 h-4 w-4" : "ml-2.5 h-3.5 w-3.5")} />
        <input
          type="search"
          value={value}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              setOpen(false);
              onEnter?.();
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          placeholder={placeholder}
          className={cn(
            "min-w-0 flex-1 bg-transparent px-2 outline-none placeholder:text-muted-foreground",
            size === "md" ? "text-sm" : "text-xs"
          )}
          autoComplete="off"
        />
        {rightSlot}
      </div>

      {open && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-lg border bg-popover p-1 shadow-lg">
          {suggestions.map((c) => (
            <button
              key={c.label}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(c.label);
                setOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground"
            >
              <span className="flex items-center gap-1.5 font-medium">
                <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                {c.label}
              </span>
              <Badge variant="secondary" className="h-4 px-1.5 text-[10px] tabular-nums">
                {c.count}
              </Badge>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
