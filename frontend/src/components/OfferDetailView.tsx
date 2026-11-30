import { useEffect, useRef, useState } from "react";
import { apiUrl } from "@/lib/api";
import {
  ArrowLeft,
  Award,
  Briefcase,
  Building2,
  Calendar,
  Check,
  ExternalLink,
  EyeOff,
  GraduationCap,
  MapPin,
  Sparkles,
  Star,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import { EntityAvatar } from "@/components/EntityAvatar";
import { ScoreBadge } from "@/components/ScoreBadge";
import {
  cleanCompanyName,
  cleanOfferSummary,
  formatFrenchDate,
  formatSectorLabel,
  formatTimeAgo,
  getContractBadgeInfo,
  getOfferMode,
  getOfferTags,
  getRecruiterLinkedInUrl,
  refineOfferAddress,
} from "@/lib/radar";
import { cn } from "@/lib/utils";
import type { Offer, Prospect } from "@/types";

interface OfferDetailViewProps {
  offer: Offer | null;
  prospects?: Prospect[];
  onBack: () => void;
  onDismiss: (offer: Offer) => void;
  onToggleStatus: (offer: Offer, targetStatus: "sauvegardé" | "postulé") => void;
  onOfferExpired?: (url: string) => void;
  onSelectCompany?: (companyName: string, siren?: string) => void;
}

export function OfferDetailView({ offer: initialOffer, prospects = [], onBack, onDismiss, onToggleStatus, onOfferExpired, onSelectCompany }: OfferDetailViewProps) {
  const [enriched, setEnriched] = useState<Offer | null>(initialOffer);
  const [isExpired, setIsExpired] = useState(false);
  const [loading, setLoading] = useState(!initialOffer);
  const onOfferExpiredRef = useRef(onOfferExpired);
  onOfferExpiredRef.current = onOfferExpired;

  useEffect(() => {
    setEnriched(initialOffer);
    setIsExpired(initialOffer?.status === "expiré");
    if (initialOffer?.details_fetched && (initialOffer.details_snippet || "").length >= 120) {
      setLoading(false);
      return;
    }

    let queryParam = "";
    if (initialOffer) {
      queryParam = initialOffer.id
        ? `id=${initialOffer.id}`
        : `url=${encodeURIComponent(initialOffer.url)}`;
    } else {
      const sp = new URLSearchParams(window.location.search);
      const idParam = sp.get("id");
      const urlParam = sp.get("url");
      if (idParam) queryParam = `id=${encodeURIComponent(idParam)}`;
      else if (urlParam) queryParam = `url=${encodeURIComponent(urlParam)}`;
    }
    if (!queryParam) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(!initialOffer);
    fetch(apiUrl(`/api/offers/detail?${queryParam}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.expired || data?.offer?.status === "expiré") {
          setIsExpired(true);
          if (initialOffer?.url || data?.offer?.url) {
            onOfferExpiredRef.current?.(initialOffer?.url || data.offer.url);
          }
        }
        if (data?.offer) {
          setEnriched((prev) => (prev ? { ...prev, ...data.offer } : data.offer));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialOffer]);

  const offer = enriched || initialOffer;

  if (loading && !offer) {
    return (
      <div className="space-y-4">
        <Button type="button" variant="ghost" size="sm" onClick={onBack} className="-ml-2 gap-1.5 text-xs">
          <ArrowLeft className="h-3.5 w-3.5" />
          Retour aux annonces
        </Button>
        <Card className="p-8 text-center text-sm text-muted-foreground">Chargement de l&apos;annonce...</Card>
      </div>
    );
  }

  if (!offer || isExpired) {
    return (
      <div className="space-y-4">
        <Button type="button" variant="ghost" size="sm" onClick={onBack} className="-ml-2 gap-1.5 text-xs">
          <ArrowLeft className="h-3.5 w-3.5" />
          Retour aux annonces
        </Button>
        <Card className="p-8 text-center text-sm text-muted-foreground">
          {isExpired
            ? "Cette annonce n'est plus disponible et a été retirée des offres actives."
            : "Annonce introuvable ou expirée."}
        </Card>
      </div>
    );
  }

  const tagsInfo = getOfferTags(offer);
  const cleanCompany = cleanCompanyName(offer.company || "");
  const displayCompany = offer.prospect_match?.name || cleanCompany || "Entreprise";
  const website = offer.prospect_match?.website;
  const recruiterUrl = getRecruiterLinkedInUrl(cleanCompany);

  const isFav = offer.status === "sauvegardé";
  const isApplied = offer.status === "postulé";
  const mode = getOfferMode(offer);
  const modeLabel = mode === "remote" ? "Full Remote" : mode === "hybrid" ? "Hybride" : "Sur site";
  const contractInfo = getContractBadgeInfo(offer);
  const { address, isSirene: isSireneAddress } = refineOfferAddress(offer, prospects);
  const timeAgo = offer.first_seen_at ? formatTimeAgo(offer.first_seen_at) : formatTimeAgo(offer.published);

  const cleanedSummary = cleanOfferSummary(offer.summary || "", {
    company: displayCompany,
    location: offer.location,
    city: offer.city,
    rate: offer.rate,
    metier: offer.metier,
  });

  const skillList = (offer.skills_req || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return (
    <div className="space-y-5">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onBack}
        className="-ml-2 h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Retour aux annonces
      </Button>

      <Card className="gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className={cn("font-medium", contractInfo.className)}>
                {contractInfo.label}
              </Badge>
              <Badge variant="outline" className="font-medium">
                {modeLabel}
              </Badge>
              <Badge variant="secondary" className="text-xs font-medium">
                {offer.source || "Annonce"}
              </Badge>
              {offer.rate && (
                <Badge variant="outline" className="border-emerald-200 bg-emerald-50 font-semibold text-emerald-700">
                  {offer.rate}
                </Badge>
              )}
            </div>

            <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">{offer.title}</h1>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
              {onSelectCompany ? (
                <button
                  type="button"
                  onClick={() => onSelectCompany(displayCompany, offer.prospect_match?.siren)}
                  className="inline-flex items-center gap-2 rounded-md px-1 py-0.5 -ml-1 text-left transition-colors hover:bg-muted hover:text-primary"
                  title={`Voir la fiche entreprise et toutes les annonces de ${displayCompany}`}
                >
                  <EntityAvatar
                    name={displayCompany}
                    company={cleanCompany}
                    website={website}
                    isClient={true}
                    className="h-7 w-7 rounded-md p-0.5 text-[10px]"
                  />
                  <span className="font-semibold text-foreground underline-offset-4 hover:underline">{displayCompany}</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-2">
                  <EntityAvatar
                    name={displayCompany}
                    company={cleanCompany}
                    website={website}
                    isClient={true}
                    className="h-7 w-7 rounded-md p-0.5 text-[10px]"
                  />
                  <span className="font-semibold text-foreground">{displayCompany}</span>
                </span>
              )}
              {website && (
                <a
                  href={website.startsWith("http") ? website : `https://${website}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  Site web
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              <span
                className="inline-flex items-center gap-1"
                title={isSireneAddress ? "Adresse exacte de l'établissement (Sirene)" : undefined}
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                {mode !== "remote" ? address : offer.location || "Full Remote"}
              </span>
              {offer.published && (
                <span className="inline-flex items-center gap-1 text-xs">
                  <Calendar className="h-3.5 w-3.5 shrink-0" />
                  Publiée le {formatFrenchDate(offer.published)}
                </span>
              )}
              {timeAgo && <span className="text-xs">· Découverte {timeAgo}</span>}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <ScoreBadge score={offer.score} title={`Pertinence offre : ${offer.score || 0}/100`} />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9 text-muted-foreground hover:border-red-200 hover:bg-red-50 hover:text-red-600"
              title="Je ne suis pas intéressé"
              onClick={() => {
                onDismiss(offer);
                onBack();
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
              onClick={() => onToggleStatus(offer, "sauvegardé")}
            >
              <Star className={cn("h-4 w-4", isFav && "fill-amber-500 text-amber-500")} />
            </Button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Card className="bg-muted/20 shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm">
                <GraduationCap className="h-4 w-4 text-primary" />
                Prérequis & Profil recherché
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {offer.education && (
                  <Badge variant="outline" className="border-indigo-200 bg-indigo-50 text-indigo-700">
                    Formation : {offer.education}
                  </Badge>
                )}
                {offer.experience_req && (
                  <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-700">
                    Expérience : {offer.experience_req}
                  </Badge>
                )}
                {offer.certifications && (
                  <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700">
                    <Award className="mr-1 h-3 w-3" />
                    {offer.certifications}
                  </Badge>
                )}
                {tagsInfo.primaryMetierTag && (
                  <Badge variant="secondary">{tagsInfo.primaryMetierTag.label}</Badge>
                )}
                {tagsInfo.reqTags.map((r) => (
                  <Badge key={r.key} variant="outline">
                    {r.label}
                  </Badge>
                ))}
                {!offer.education &&
                  !offer.experience_req &&
                  !offer.certifications &&
                  tagsInfo.reqTags.length === 0 && (
                    <span className="text-muted-foreground">Aucun prérequis spécifique détecté dans l&apos;annonce.</span>
                  )}
              </div>

              {skillList.length > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="flex items-center gap-1 font-medium text-muted-foreground">
                    <Sparkles className="h-3.5 w-3.5" />
                    Compétences & outils mentionnés
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {skillList.map((sk) => (
                      <Badge key={sk} variant="secondary" className="font-normal">
                        {sk}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="bg-muted/20 shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm">
                <Building2 className="h-4 w-4 text-primary" />
                Informations entreprise & CRM
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {offer.prospect_match ? (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="border-emerald-200 bg-emerald-50 font-semibold text-emerald-700">
                      CRM : {offer.prospect_match.status || "À contacter"}
                    </Badge>
                    {offer.prospect_match.size && <Badge variant="outline">{offer.prospect_match.size}</Badge>}
                  </div>
                  {offer.prospect_match.sector && (
                    <p className="text-muted-foreground">Secteur : {formatSectorLabel(offer.prospect_match.sector)}</p>
                  )}
                  {offer.prospect_match.decision_makers && offer.prospect_match.decision_makers !== "—" && (
                    <p className="text-foreground">Décideurs : {offer.prospect_match.decision_makers}</p>
                  )}
                </div>
              ) : (
                <p className="text-muted-foreground">
                  Entreprise non encore répertoriée dans votre CRM local.
                </p>
              )}
              {offer.metier && (
                <div className="flex items-center gap-1.5 pt-1 text-muted-foreground">
                  <Briefcase className="h-3.5 w-3.5" />
                  Catégorie détectée : <span className="font-medium text-foreground">{offer.metier}</span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {(offer.details_snippet || cleanedSummary) && (
          <div className="space-y-2 rounded-xl border bg-muted/15 p-4">
            <h2 className="text-sm font-semibold text-foreground">Détails de l&apos;annonce</h2>
            {offer.details_snippet && (
              <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/90">
                {offer.details_snippet}
              </p>
            )}
            {cleanedSummary && cleanedSummary !== offer.details_snippet && (
              <p className="text-xs leading-relaxed text-muted-foreground">{cleanedSummary}</p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={isApplied ? "secondary" : "outline"}
              size="sm"
              className={cn(
                "h-9 gap-1.5 text-xs",
                isApplied && "border-emerald-200 bg-emerald-50 font-semibold text-emerald-700 hover:bg-emerald-100"
              )}
              onClick={() => onToggleStatus(offer, "postulé")}
            >
              <Check className="h-3.5 w-3.5" />
              {isApplied ? "Postulé" : "Marquer comme postulé"}
            </Button>

            {recruiterUrl && (
              <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs" asChild>
                <a href={recruiterUrl} target="_blank" rel="noopener noreferrer">
                  <Users className="h-3.5 w-3.5" />
                  Recruteurs LinkedIn
                </a>
              </Button>
            )}
          </div>

          <RippleButton size="sm" className="h-9 gap-1.5 text-xs" asChild>
            <a href={offer.url} target="_blank" rel="noopener noreferrer">
              Consulter l&apos;annonce originale
              <ExternalLink className="h-3.5 w-3.5" />
              <RippleButtonRipples />
            </a>
          </RippleButton>
        </div>
      </Card>
    </div>
  );
}
