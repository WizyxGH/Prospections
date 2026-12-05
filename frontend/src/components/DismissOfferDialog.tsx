import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Offer } from "@/types";

export const DISMISS_REASONS = [
  { key: "wrong_location", label: "Mauvaise ville / trop loin" },
  { key: "wrong_category", label: "Mauvaise catégorie / hors métier" },
  { key: "too_much_exp", label: "Trop d'expérience, diplôme ou permis requis" },
  { key: "bad_contract_schedule", label: "Contrat, salaire ou horaires inadaptés" },
  { key: "duplicate_or_expired", label: "Doublon, déjà vue ou offre expirée" },
  { key: "company_not_interested", label: "Entreprise qui ne m'intéresse pas" },
] as const;

interface DismissOfferDialogProps {
  offer: Offer | null;
  onCancel: () => void;
  onConfirm: (reason: string, reasonDetail?: string) => void;
}

export function DismissOfferDialog({ offer, onCancel, onConfirm }: DismissOfferDialogProps) {
  const [detail, setDetail] = useState("");

  useEffect(() => {
    setDetail("");
  }, [offer?.url]);

  useEffect(() => {
    if (!offer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [offer, onCancel]);

  if (!offer) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dismiss-offer-title"
        className="w-full max-w-md rounded-t-2xl border bg-background p-4 shadow-2xl sm:rounded-xl sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="dismiss-offer-title" className="text-sm font-semibold text-foreground">
              Pourquoi écarter cette annonce ?
            </h3>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {offer.title}
              {offer.company ? ` · ${offer.company}` : ""}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            onClick={onCancel}
            aria-label="Annuler"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="mt-3 grid gap-1.5">
          {DISMISS_REASONS.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => onConfirm(r.key, detail.trim() || undefined)}
              className="flex w-full items-center justify-between rounded-lg border bg-card px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent"
            >
              <span>{r.label}</span>
              <span className="text-[10px] text-muted-foreground">Choisir</span>
            </button>
          ))}
        </div>

        <div className="mt-3 space-y-2 border-t pt-3">
          <input
            type="text"
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && detail.trim()) {
                e.preventDefault();
                onConfirm("other", detail.trim());
              }
            }}
            placeholder="Précision optionnelle (ex: ville réelle, mot-clé, bug)..."
            className="h-8 w-full rounded-md border bg-background px-2.5 text-xs outline-none focus:ring-1 focus:ring-primary"
          />
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" className="h-8 text-xs text-muted-foreground" onClick={() => onConfirm("unspecified", detail.trim() || undefined)}>
              Écarter sans préciser
            </Button>
            {detail.trim() && (
              <Button type="button" size="sm" className="h-8 text-xs" onClick={() => onConfirm("other", detail.trim())}>
                Envoyer cette raison
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
