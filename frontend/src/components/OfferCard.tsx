import { memo } from "react";
import { Check, ExternalLink, Eye, EyeOff, MapPin, Star, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import { EntityAvatar } from "@/components/EntityAvatar";
import { ScoreBadge } from "@/components/ScoreBadge";
import {
  cleanCompanyName,
  cleanOfferSummary,
  formatSectorLabel,
  formatTimeAgo,
  getContractBadgeInfo,
  getOfferAddress,
  getOfferMode,
  getOfferTags,
  getRecruiterLinkedInUrl,
} from "@/lib/radar";
import { cn } from "@/lib/utils";
import type { Offer } from "@/types";

interface OfferCardProps {
  offer: Offer;
  isViewed?: boolean;
  onSelectOffer?: (offer: Offer) => void;
  onDismiss: (offer: Offer) => void;
  onToggleStatus: (offer: Offer, targetStatus: "sauvegardé" | "postulé") => void;
}

export const OfferCard = memo(function OfferCard({ offer, isViewed = false, onSelectOffer, onDismiss, onToggleStatus }: OfferCardProps) {
  const tagsInfo = getOfferTags(offer);
  const cleanCompany = cleanCompanyName(offer.company || "");
  const displayCompany = offer.prospect_match?.name || cleanCompany || "Entreprise";
  const website = offer.prospect_match?.website;
  const recruiterUrl = getRecruiterLinkedInUrl(cleanCompany);

  const isFav = offer.status === "sauvegardé";
  const isApplied = offer.status === "postulé";
  const isArchived = offer.status === "archivé" || offer.status === "expiré";
  const isFresh = Boolean(offer.is_new_discovery || offer.status === "nouveau") && !isFav && !isApplied && !isArchived && !isViewed;
  const timeAgo = offer.first_seen_at ? formatTimeAgo(offer.first_seen_at) : formatTimeAgo(offer.published);

  const mode = getOfferMode(offer);
  const modeLabel = mode === "remote" ? "Full Remote" : mode === "hybrid" ? "Hybride" : "Sur site";
  const modeClass =
    mode === "remote"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : mode === "hybrid"
        ? "bg-indigo-50 text-indigo-700 border-indigo-200"
        : "bg-slate-100 text-slate-700 border-slate-200";

  const contractInfo = getContractBadgeInfo(offer);
  const address = getOfferAddress(offer);
  const cleanedSummary = cleanOfferSummary(offer.summary || "", {
    company: displayCompany,
    location: offer.location,
    city: offer.city,
    rate: offer.rate,
    metier: offer.metier,
  });
  const descriptionText = offer.details_snippet || cleanedSummary;

  return (
    <div>
      <Card
        onClick={() => onSelectOffer?.(offer)}
        className={cn(
          "min-w-0 max-w-full gap-3 overflow-hidden p-4 [overflow-wrap:anywhere] transition-shadow hover:shadow-md",
          onSelectOffer && "cursor-pointer",
          isFav && "border-amber-300 bg-amber-50/30",
          isViewed && !isFav && !isApplied && "bg-muted/25 opacity-90"
        )}
      >
        {/* Top Row */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <h3 className="min-w-0 break-words text-base font-semibold leading-snug text-foreground">
              <a
                href={offer.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="break-words hover:text-primary hover:underline"
              >
                {offer.title}
              </a>
            </h3>

            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
              <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
                <EntityAvatar
                  name={displayCompany}
                  company={cleanCompany}
                  website={website}
                  isClient={true}
                  className="h-6 w-6 rounded-md p-0.5 text-[10px]"
                />
                <span className="min-w-0 break-words font-semibold text-foreground/90">{displayCompany}</span>
              </span>
                {website && (
                  <a
                    href={website.startsWith("http") ? website : `https://${website}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    title={`Site web officiel : ${website}`}
                    className="inline-flex items-center text-muted-foreground hover:text-primary"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                {offer.prospect_match?.sector && (
                  <span>· {formatSectorLabel(offer.prospect_match.sector)}</span>
                )}
                {offer.prospect_match?.size && (
                  <span className="text-muted-foreground/80">· {offer.prospect_match.size}</span>
                )}
                <span>·</span>
                {mode !== "remote" ? (
                  <span className="inline-flex items-center gap-1" title="Lieu de travail physique">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    {address}
                  </span>
                ) : (
                  <span>{offer.location || "Full Remote"}</span>
                )}
                <Badge variant="secondary" className="h-5 px-2 text-xs font-medium">
                  {offer.source || "Annonce"}
                </Badge>
                {timeAgo && <span className="text-xs">· Découverte {timeAgo}</span>}
                {isViewed && !isFav && !isApplied && (
                  <Badge variant="outline" className="h-5 gap-1 border-slate-200 bg-slate-100 px-2 text-xs text-slate-600">
                    <Eye className="h-3 w-3" />
                    Consultée
                  </Badge>
                )}
                {isFresh && (
                  <Badge className="h-5 border-emerald-200 bg-emerald-50 px-2 text-xs text-emerald-700 hover:bg-emerald-50">
                    Nouveau
                  </Badge>
                )}
            </div>
          </div>

          {/* Top Actions */}
          <div className="flex shrink-0 items-center gap-1.5">
            <ScoreBadge
              score={offer.score}
              title={`Pertinence offre : ${offer.score || 0}/100`}
            />

            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9 text-muted-foreground hover:border-red-200 hover:bg-red-50 hover:text-red-600"
              title="Je ne suis pas intéressé (écarter l'offre et pénaliser ce profil dans le scoring)"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss(offer);
              }}
            >
              <EyeOff className="h-4 w-4" />
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon"
              className={cn(
                "h-9 w-9",
                isFav
                  ? "border-amber-300 bg-amber-50 text-amber-600 hover:bg-amber-100"
                  : "text-muted-foreground hover:border-amber-200 hover:bg-amber-50 hover:text-amber-600"
              )}
              title={isFav ? "Retirer des favoris" : "Ajouter aux favoris"}
              onClick={(e) => {
                e.stopPropagation();
                onToggleStatus(offer, "sauvegardé");
              }}
            >
              <Star className={cn("h-4 w-4", isFav && "fill-amber-500 text-amber-500")} />
            </Button>
          </div>
        </div>

        {/* Tags Row */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className={cn("font-medium", contractInfo.className)}>
            {contractInfo.label}
          </Badge>
          <Badge variant="outline" className={cn("font-medium", modeClass)}>
            {modeLabel}
          </Badge>

          {offer.prospect_match && (
            <Badge
              variant="outline"
              className="gap-1 border-emerald-200 bg-emerald-50 font-semibold text-emerald-700"
              title={`Entreprise répertoriée dans votre CRM : ${offer.prospect_match.name} · Statut : ${offer.prospect_match.status || "à contacter"}`}
            >
              <Users className="h-3 w-3" />
              CRM : {offer.prospect_match.status || "À contacter"}
            </Badge>
          )}

          {offer.prospect_match?.decision_makers &&
            offer.prospect_match.decision_makers !== "—" && (() => {
              const makers = offer.prospect_match.decision_makers
                .split(";")
                .map((s) => s.trim())
                .filter(Boolean);
              const label = makers.length > 1 ? `${makers[0]} (+${makers.length - 1})` : makers[0];
              return (
                <Badge
                  variant="outline"
                  className="max-w-full gap-1 border-blue-200 bg-blue-50 text-blue-700"
                  title={`Décideurs CRM : ${offer.prospect_match.decision_makers}`}
                >
                  <Users className="h-3 w-3 shrink-0" />
                  <span className="truncate">{label}</span>
                </Badge>
              );
            })()}

          {tagsInfo.primaryMetierTag && (
            <Badge variant="secondary" className="font-normal">
              {tagsInfo.primaryMetierTag.label}
            </Badge>
          )}

          {offer.rate && (
            <Badge variant="outline" className="border-emerald-200 bg-emerald-50 font-semibold text-emerald-700">
              {offer.rate}
            </Badge>
          )}

          {tagsInfo.screenKey === "noscreen" && (
            <Badge variant="outline" className="border-orange-200 bg-orange-50 text-orange-700">
              Sans écran
            </Badge>
          )}

          {offer.education && (
            <Badge variant="outline" className="border-indigo-200 bg-indigo-50 text-indigo-700">
              {offer.education}
            </Badge>
          )}

          {offer.experience_req && (
            <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-700">
              {offer.experience_req}
            </Badge>
          )}

          {offer.certifications && (
            <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700">
              {offer.certifications}
            </Badge>
          )}

          {tagsInfo.reqTags.map((r) => (
            <Badge key={r.key} variant="outline" className="text-muted-foreground">
              {r.label}
            </Badge>
          ))}
        </div>

        {/* Summary */}
        {descriptionText && (
          <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
            {descriptionText}
          </p>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={isApplied ? "secondary" : "outline"}
              size="sm"
              className={cn(
                "h-8 gap-1.5 text-xs",
                isApplied && "border-emerald-200 bg-emerald-50 font-semibold text-emerald-700 hover:bg-emerald-100"
              )}
              onClick={(e) => {
                e.stopPropagation();
                onToggleStatus(offer, "postulé");
              }}
            >
              <Check className="h-3.5 w-3.5" />
              {isApplied ? "Postulé" : "Postuler"}
            </Button>

            {recruiterUrl && (
              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" asChild>
                <a href={recruiterUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
                  <Users className="h-3.5 w-3.5" />
                  Recruteurs
                </a>
              </Button>
            )}
          </div>

          <RippleButton size="sm" className="h-8 gap-1.5 text-xs" asChild>
            <a href={offer.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
              Consulter l&apos;offre
              <ExternalLink className="h-3.5 w-3.5" />
              <RippleButtonRipples />
            </a>
          </RippleButton>
        </div>
      </Card>
    </div>
  );
});
