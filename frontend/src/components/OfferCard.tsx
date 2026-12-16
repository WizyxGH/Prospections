import { memo } from "react";
import { ExternalLink, Eye, EyeOff, MapPin, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EntityAvatar } from "@/components/EntityAvatar";
import {
  cleanCompanyName,
  cleanOfferSummary,
  decodeAndStripHtml,
  formatOfferExperience,
  formatSectorLabel,
  formatTimeAgo,
  getApplicationStatusInfo,
  getContractBadgeInfo,
  getOfferDisplayRate,
  getOfferDisplaySource,
  getOfferDurationLabel,
  getOfferLogoUrl,
  getOfferMode,
  getOfferStartDate,
  getOfferTags,
  inferCompanyFromOffer,
  refineOfferAddress,
} from "@/lib/radar";
import { cn } from "@/lib/utils";
import type { Offer, Prospect } from "@/types";

interface OfferCardProps {
  offer: Offer;
  prospects?: Prospect[];
  isViewed?: boolean;
  onSelectOffer?: (offer: Offer) => void;
  onDismiss: (offer: Offer) => void;
  onToggleStatus: (offer: Offer, targetStatus: "sauvegardé" | "postulé" | string) => void;
}

export const OfferCard = memo(function OfferCard({ offer, prospects, isViewed = false, onSelectOffer, onDismiss, onToggleStatus }: OfferCardProps) {
  const tagsInfo = getOfferTags(offer);
  const cleanCompany = cleanCompanyName(offer.company || "");
  const cleanPmName = cleanCompanyName(offer.prospect_match?.name || "") || offer.prospect_match?.name || "";
  const inferredCompany = !cleanCompany || cleanCompany === "Entreprise non précisée" ? inferCompanyFromOffer(offer) : "";
  const resolvedCompany = cleanPmName || (cleanCompany && cleanCompany !== "Entreprise non précisée" ? cleanCompany : "") || inferredCompany;
  const displayCompany = resolvedCompany || "Entreprise non précisée";
  const website = offer.prospect_match?.website;

  const isFav = offer.status === "sauvegardé";
  const appStatusInfo = getApplicationStatusInfo(offer.status);
  const isApplied = Boolean(appStatusInfo);
  const isArchived = offer.status === "archivé" || offer.status === "expiré";
  const expReq = formatOfferExperience(offer);
  const isFresh = Boolean(offer.is_new_discovery || offer.status === "nouveau") && !isFav && !isApplied && !isArchived && !isViewed;
  const timeAgo = offer.first_seen_at ? formatTimeAgo(offer.first_seen_at) : formatTimeAgo(offer.published);
  const publishedAgo = offer.published ? formatTimeAgo(offer.published) : "";

  const mode = getOfferMode(offer);
  const modeLabel = mode === "remote" ? "Full Remote" : mode === "hybrid" ? "Hybride" : "Sur site";
  const modeClass =
    mode === "remote"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : mode === "hybrid"
        ? "bg-indigo-50 text-indigo-700 border-indigo-200"
        : "bg-slate-100 text-slate-700 border-slate-200";

  const contractInfo = getContractBadgeInfo(offer);
  const startDate = getOfferStartDate(offer);
  const durationLabel = getOfferDurationLabel(offer);
  const displayRate = getOfferDisplayRate(offer);
  const { address } = refineOfferAddress(
    offer,
    prospects ?? (offer.prospect_match ? [offer.prospect_match] : [])
  );
  const cleanedSummary = cleanOfferSummary(offer.summary || "", {
    company: displayCompany,
    location: offer.location,
    city: offer.city,
    rate: offer.rate,
    metier: offer.metier,
  });
  const summaryParts = cleanedSummary.split(/\s*[·•]\s*/).map((p) => p.trim()).filter(Boolean);
  const candidateInfoOnly = summaryParts
    .filter((part) => /\b(?:\d+\s*candidat(?:ure)?s?|premiers?\s+candidats?|candidats?\s+d[eé]j[àa]|postul[eé]s?)\b/i.test(part))
    .join(" · ");
  const isPureMetaSummary =
    !offer.details_snippet &&
    Boolean(cleanedSummary) &&
    summaryParts.every(
      (part) =>
        part.length <= 45 &&
        (/^(?:publi[eé]e?\s+le|il\s+y\s+a|emploi\s+local|\d[\d\s.,–-]*€)/i.test(part) ||
          cleanedSummary.includes("·"))
    );
  const descriptionText = decodeAndStripHtml(offer.details_snippet || "") || (isPureMetaSummary ? candidateInfoOnly : cleanedSummary);

  const isExpired = offer.status === "expiré";
  const eduText = (offer.education || "").trim();
  const hasEdu = Boolean(eduText && !eduText.includes("[object Object]"));
  const certItems = (offer.certifications || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && !s.includes("[object Object]") && !/^pack\s*office$/i.test(s))
    .filter((s, i, arr) => arr.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i)
    .filter((s, _, arr) => !(s.toUpperCase() === "CACES" && arr.some((x) => x.toUpperCase() !== "CACES" && x.toUpperCase().startsWith("CACES"))));
  const certLow = certItems.join(", ").toLowerCase();
  const visibleReqTags = tagsInfo.reqTags
    .filter((r) => {
      if (r.key === "diploma_req" && hasEdu) return false;
      if (r.key === "diploma_book" && (certLow.includes("book") || certLow.includes("portfolio"))) return false;
      if (r.key === "license_caces" && certLow.includes("caces")) return false;
      if (r.key === "license_fimo" && (certLow.includes("fimo") || certLow.includes("fco"))) return false;
      if (r.key === "license_req" && certLow.includes("permis")) return false;
      if (r.key.startsWith("license_")) {
        const cleanLic = r.label.replace(/\s+requis$/i, "").toLowerCase();
        if (certLow.includes(cleanLic)) return false;
      }
      return true;
    })
    .slice(0, 4);

  return (
    <Card
      onClick={() => onSelectOffer?.(offer)}
      className={cn(
        "min-w-0 max-w-full gap-2.5 overflow-hidden p-4 [overflow-wrap:anywhere] transition-shadow hover:shadow-md",
        onSelectOffer && "cursor-pointer",
        isFav && "border-amber-300 bg-amber-50/30",
        isExpired && "border-red-200/80 bg-red-50/20 opacity-85",
        isViewed && !isFav && !isApplied && !isExpired && "bg-muted/25 opacity-90"
      )}
    >
        {/* Top Row */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <h3 className="min-w-0 break-words text-base font-semibold leading-snug text-foreground">
              {offer.title}
            </h3>

            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
              <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
                <EntityAvatar
                  name={displayCompany}
                  company={cleanCompany}
                  website={website}
                  logo_url={getOfferLogoUrl(offer)}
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
                  {getOfferDisplaySource(offer)}
                </Badge>
                {offer.alt_sources && offer.alt_sources.length > 0 && offer.alt_sources.map((alt) => (
                  <a
                    key={alt.url}
                    href={alt.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    title={`Également publiée sur ${alt.source}`}
                  >
                    <Badge variant="outline" className="h-5 px-1.5 text-[11px] font-normal text-muted-foreground hover:border-primary hover:text-primary">
                      +{alt.source}
                    </Badge>
                  </a>
                ))}
                {timeAgo && <span className="text-xs">· Découverte {timeAgo}</span>}
                {publishedAgo && publishedAgo !== timeAgo && (
                  <span className="text-xs text-muted-foreground/80">· Publiée {publishedAgo}</span>
                )}
                {appStatusInfo && (
                  <Badge variant="outline" className={cn("h-5 px-2 text-xs font-semibold", appStatusInfo.badgeClass)}>
                    {appStatusInfo.label}
                  </Badge>
                )}
                {isViewed && !isFav && !isApplied && (
                  <Badge variant="outline" className="h-5 gap-1 border-slate-200 bg-slate-100 px-2 text-xs text-slate-600">
                    <Eye className="h-3 w-3" />
                    Consultée
                  </Badge>
                )}
                {isExpired && (
                  <Badge variant="outline" className="h-5 border-red-200 bg-red-50 px-2 text-xs font-medium text-red-700">
                    Expirée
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
            {(() => {
              const isDismissed = offer.status === "rejeté" || offer.status === "refusé";
              return (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className={cn(
                    "h-9 w-9",
                    isDismissed
                      ? "border-red-300 bg-red-50 text-red-600 hover:bg-red-100"
                      : "text-muted-foreground hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                  )}
                  title={
                    isDismissed
                      ? "Rétablir cette annonce (annuler l'écartement)"
                      : "Je ne suis pas intéressé (écarter l'offre et pénaliser ce profil dans le scoring)"
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    onDismiss(offer);
                  }}
                >
                  <EyeOff className="h-4 w-4" />
                </Button>
              );
            })()}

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

        {/* Primary Meta Row */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className={cn("font-medium", contractInfo.className)}>
            {contractInfo.label}
          </Badge>
          {durationLabel && (
            <Badge variant="secondary" className="font-normal">
              {durationLabel}
            </Badge>
          )}
          <Badge variant="outline" className={cn("font-medium", modeClass)}>
            {modeLabel}
          </Badge>
          {displayRate && (
            <Badge variant="outline" className="border-emerald-200 bg-emerald-50 font-semibold text-emerald-700">
              {displayRate}
            </Badge>
          )}
          {tagsInfo.primaryMetierTag && (
            <Badge variant="secondary" className="font-normal">
              {tagsInfo.primaryMetierTag.label}
            </Badge>
          )}
          {tagsInfo.screenKey === "noscreen" && (
            <Badge variant="outline" className="border-orange-200 bg-orange-50 text-orange-700">
              Sans écran
            </Badge>
          )}
          {startDate && (
            <Badge variant="secondary" className="font-normal">
              Début : {startDate}
            </Badge>
          )}
        </div>

        {/* Secondary Requirements Line */}
        {((offer.education && !offer.education.includes("[object Object]")) ||
          Boolean(expReq) ||
          certItems.length > 0 ||
          visibleReqTags.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {offer.education && !offer.education.includes("[object Object]") && (
              <Badge variant="outline" className="border-indigo-200/80 bg-indigo-50/60 text-indigo-700">
                Diplôme : {offer.education}
              </Badge>
            )}
            {expReq && (
              <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-700">
                Exp. : {expReq}
              </Badge>
            )}
            {certItems.map((cert) => (
              <Badge key={cert} variant="outline" className="border-amber-200/80 bg-amber-50/70 text-amber-800">
                {cert}
              </Badge>
            ))}
            {visibleReqTags.map((r) => (
              <Badge key={r.key} variant="outline" className="text-muted-foreground">
                {r.label}
              </Badge>
            ))}
          </div>
        )}

        {/* Summary */}
        {descriptionText && (
          <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
            {descriptionText}
          </p>
        )}
      </Card>
  );
});
