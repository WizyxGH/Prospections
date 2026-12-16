import { useEffect, useMemo, useRef, useState } from "react";
import { apiUrl, mergeOffersApi } from "@/lib/api";
import {
  ArrowLeft,
  Award,
  Briefcase,
  Building2,
  Calendar,
  Check,
  ExternalLink,
  EyeOff,
  FileText,
  GitMerge,
  GraduationCap,
  Mail,
  MapPin,
  Sparkles,
  Star,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import { EntityAvatar } from "@/components/EntityAvatar";
import { ScoreBadge } from "@/components/ScoreBadge";
import {
  APPLICATION_STATUS_OPTIONS,
  cleanCompanyName,
  cleanOfferSummary,
  decodeAndStripHtml,
  extractOfferBenefits,
  BENEFIT_LABELS,
  formatFrenchDate,
  formatOfferExperience,
  formatOfferRate,
  formatSectorLabel,
  formatTimeAgo,
  getApplicationStatusInfo,
  getContractBadgeInfo,
  getOfferDisplaySource,
  getOfferDurationLabel,
  getOfferLogoUrl,
  getOfferMode,
  getOfferApplicationDeadline,
  getOfferStartDate,
  getOfferTags,
  getRecruiterLinkedInUrl,
  inferCompanyFromOffer,
  refineOfferAddress,
} from "@/lib/radar";
import { cn } from "@/lib/utils";
import type { Offer, Prospect } from "@/types";

type OfferSectionKind = "entreprise" | "missions" | "profil" | "avantages" | "processus" | "details";

interface OfferSection {
  kind: OfferSectionKind;
  title: string;
  lines: string[];
}

const HELLOWORK_ALERT_BLOCK_RE =
  /Cr[eé]ez\s+votre\s+compte\s+Hellowork\s+et\s+activez\s+votre\s+alerte[\s\S]*?(?:Stage\s+de\s+lyc[eé]e(?:\s+Postuler)?|Postuler)\b/gi;

function stripOfferBoilerplate(raw: string): string {
  const cleaned = decodeAndStripHtml(raw || "")
    .replace(/\\r\\n|\\n/g, "\n")
    .replace(/\\t/g, " ")
    .replace(/(?:^|\n)[^\n]{1,60}\s+en\s+images\s*[\s\S]*$/i, "")
    .replace(HELLOWORK_ALERT_BLOCK_RE, "")
    .replace(/^\s*(?:Cr[eé]ez\s+votre\s+compte\s+Hellowork\s+et\s+activez\s+votre\s+alerte|Cr[eé]ez\s+une\s+alerte)\s*$/gim, "");
  return cleaned
    .split("\n")
    .filter((ln) => {
      const t = ln.trim();
      if (!t) return true;
      if (/^(?:window\.|document\.|dataLayer\.|function\s*\(|(?:var|const|let)\s+[a-zA-Z_$][\w$]*\s*=|@(?:media|keyframes|font-face)\b|\{"@context"|\.[a-z0-9_-]+\s*\{|\/\*[\s\S]*\*\/$)/i.test(t)) {
        return false;
      }
      if (/(?:nous\s+utilisons\s+des\s+cookies|gestion\s+des\s+cookies|politique\s+(?:de\s+|relative\s+aux\s+)?cookies|g[eé]rer\s+(?:mes\s+)?pr[eé]f[eé]rences|accepter\s+(?:et\s+continuer|tous\s+les\s+cookies)|refuser\s+tous\s+les\s+cookies|param[eè]tres\s+des\s+cookies|consentement\s+aux\s+cookies|didomi|axeptio|onetrust|cookiebot|tarteaucitron)/i.test(t)) {
        return false;
      }
      return true;
    })
    .join("\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const SECTION_RULES: { kind: OfferSectionKind; title: string; re: RegExp }[] = [
  {
    kind: "entreprise",
    title: "À propos de l'entreprise",
    re: /^(?:[àa]\s+propos(?:\s+de\s+l['’]entreprise)?|qui\s+sommes[- ]?nous|pr[eé]sentation\s+de\s+l['’]entreprise|notre\s+entreprise|l['’]entreprise|about\s+us)\s*:?\s*(.*)$/i,
  },
  {
    kind: "missions",
    title: "Missions & Poste",
    re: /^(?:vos\s+missions|missions(?:\s+principales)?|descriptif\s+du\s+poste|description\s+du\s+poste|le\s+poste|vos\s+responsabilit[eé]s|responsabilit[eé]s|activit[eé]s\s+principales|ce\s+que\s+vous\s+ferez|role|responsibilities)\s*:?\s*(.*)$/i,
  },
  {
    kind: "profil",
    title: "Profil recherché",
    re: /^(?:profil(?:\s+recherch[eé])?|votre\s+profil|comp[eé]tences(?:\s+requises|\s+attendues)?|pr[eé]requis|qualifications|exp[eé]rience(?:\s+souhait[eé]e)?|savoir[- ][eê]tre|requirements|who\s+you\s+are)\s*:?\s*(.*)$/i,
  },
  {
    kind: "processus",
    title: "Étapes du recrutement",
    re: /^(?:processus\s+(?:de\s+recrutement|d['’]embauche|d['’]entretien)|d[eé]roulement\s+(?:du\s+recrutement|des\s+entretiens?)|(?:les\s+)?[eé]tapes\s+(?:de|du|pour)\s+(?:recrutement|processus|nous\s+rejoindre)|comment\s+se\s+d[eé]roule\s+le\s+recrutement|modalit[eé]s\s+de\s+recrutement|recruitment\s+process|hiring\s+process)\s*\??\s*:?\s*(.*)$/i,
  },
  {
    kind: "avantages",
    title: "Conditions & Avantages",
    re: /^(?:conditions(?:\s+de\s+travail)?|avantages|ce\s+que\s+nous\s+offrons|r[eé]mun[eé]ration(?:\s*&\s*avantages)?|horaires|modalit[eé]s|benefits|what\s+we\s+offer|secteur|langues)\s*:?\s*(.*)$/i,
  },
];

function extractRecruitmentSteps(lines: string[]): string[] {
  const joined = lines.join("\n");
  const inlineSplit = joined
    .split(/(?=(?:\b[1-9][.)]\s+|\b[EÉeé]tape\s*\d+\s*[:\-–]))/)
    .map((s) => s.trim())
    .filter(Boolean);
  const baseLines = inlineSplit.length > 1 ? inlineSplit : lines;
  return baseLines
    .flatMap((ln) => (/\s*(?:->|→|➜)\s*/.test(ln) ? ln.split(/\s*(?:->|→|➜)\s*/) : [ln]))
    .map((ln) =>
      ln
        .replace(/^[-•*▪‣]\s+/, "")
        .replace(/^(?:[EÉeé]tape\s*\d+\s*[:\-–]\s*|\d+[.)]\s*)/, "")
        .trim()
    )
    .filter((ln) => ln.length >= 3 && !/(?:les\s+[eé]tapes\s+de\s+recrutement\s+peuvent\s+varier|peuvent\s+varier\s+selon\s+l['’]offre|selon\s+l['’]offre\s+[àa]\s+laquelle\s+vous\s+postulez)/i.test(ln));
}

function parseOfferSections(raw: string): OfferSection[] {
  const normalized = stripOfferBoilerplate(raw);
  const lines = normalized
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];

  const buckets = new Map<OfferSectionKind, OfferSection>();
  let current: OfferSectionKind = "details";

  const pushLine = (kind: OfferSectionKind, title: string, line: string) => {
    let sec = buckets.get(kind);
    if (!sec) {
      sec = { kind, title, lines: [] };
      buckets.set(kind, sec);
    }
    sec.lines.push(line);
  };

  for (const line of lines) {
    let matchedRule: (typeof SECTION_RULES)[number] | null = null;
    let remainder = "";
    for (const rule of SECTION_RULES) {
      const m = line.match(rule.re);
      if (m && (line.includes(":") || line.length <= 65)) {
        matchedRule = rule;
        remainder = (m[1] || "").trim();
        break;
      }
    }
    if (matchedRule) {
      current = matchedRule.kind;
      if (remainder) {
        const prefix = /^(horaires|secteur|langues)\b/i.test(line) ? `${line.split(":")[0].trim()} : ` : "";
        pushLine(current, matchedRule.title, `${prefix}${remainder}`);
      } else if (!buckets.has(current)) {
        buckets.set(current, { kind: current, title: matchedRule.title, lines: [] });
      }
      continue;
    }
    const fallbackTitle =
      current === "details"
        ? "Présentation de l'offre"
        : SECTION_RULES.find((r) => r.kind === current)?.title || "Détails de l'annonce";
    pushLine(current, fallbackTitle, line);
  }

  const order: OfferSectionKind[] = ["entreprise", "details", "missions", "profil", "processus", "avantages"];
  return order
    .map((k) => buckets.get(k))
    .filter((s): s is OfferSection => Boolean(s && s.lines.length > 0));
}

function SectionIcon({ kind }: { kind: OfferSectionKind }) {
  switch (kind) {
    case "entreprise":
      return <Building2 className="h-4 w-4 text-primary" />;
    case "missions":
      return <Briefcase className="h-4 w-4 text-primary" />;
    case "profil":
      return <GraduationCap className="h-4 w-4 text-primary" />;
    case "processus":
      return <Users className="h-4 w-4 text-primary" />;
    case "avantages":
      return <Sparkles className="h-4 w-4 text-primary" />;
    default:
      return <FileText className="h-4 w-4 text-primary" />;
  }
}

interface OfferDetailViewProps {
  offer: Offer | null;
  allOffers?: Offer[];
  prospects?: Prospect[];
  onBack: () => void;
  onDismiss: (offer: Offer) => void;
  onToggleStatus: (offer: Offer, targetStatus: "sauvegardé" | "postulé" | string) => void;
  onOfferExpired?: (url: string) => void;
  onOfferMerged?: (keepUrl: string, dropUrl: string, keepCompany?: string, dropCompany?: string) => void;
  onMarkViewed?: (offer: Offer) => void;
  onSelectCompany?: (companyName: string, siren?: string) => void;
}

export function OfferDetailView({ offer: initialOffer, allOffers = [], prospects = [], onBack, onDismiss, onToggleStatus, onOfferExpired, onOfferMerged, onMarkViewed, onSelectCompany }: OfferDetailViewProps) {
  const [enriched, setEnriched] = useState<Offer | null>(initialOffer);
  const [isExpired, setIsExpired] = useState(false);
  const [loading, setLoading] = useState(!initialOffer);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeSearch, setMergeSearch] = useState("");
  const [mergingUrl, setMergingUrl] = useState<string | null>(null);
  const [mergeFeedback, setMergeFeedback] = useState<string>("");
  const onOfferExpiredRef = useRef(onOfferExpired);
  onOfferExpiredRef.current = onOfferExpired;
  const onMarkViewedRef = useRef(onMarkViewed);
  onMarkViewedRef.current = onMarkViewed;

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
    setEnriched(null);
    setIsExpired(false);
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
          setEnriched((prev) => (prev && prev.url === data.offer.url ? { ...prev, ...data.offer } : data.offer));
          onMarkViewedRef.current?.(data.offer);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialOffer?.url, initialOffer?.id]);

  const offer = useMemo(() => {
    if (enriched && (!initialOffer || enriched.url === initialOffer.url)) {
      if (!initialOffer) return enriched;
      return {
        ...enriched,
        status: initialOffer.status ?? enriched.status,
        notes: initialOffer.notes ?? enriched.notes,
        score: initialOffer.score ?? enriched.score,
        prospect_match: enriched.prospect_match ?? initialOffer.prospect_match,
        alt_sources: enriched.alt_sources ?? initialOffer.alt_sources,
      };
    }
    return initialOffer;
  }, [enriched, initialOffer]);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);

  useEffect(() => {
    setSourcePickerOpen(false);
  }, [offer?.url]);

  useEffect(() => {
    if (!sourcePickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSourcePickerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sourcePickerOpen]);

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

  const displayTitle = (offer.title || "")
    .replace(/\b(H\s*\/\s*F)\s*\(\s*H\s*\/\s*F\s*\)/gi, "$1")
    .replace(/(\(\s*H\s*\/\s*F\s*\))\s*\(\s*H\s*\/\s*F\s*\)/gi, "$1");
  const expReq = formatOfferExperience(offer);
  const tagsInfo = getOfferTags(offer);
  const cleanCompany = cleanCompanyName(offer.company || "");
  const cleanPmName = cleanCompanyName(offer.prospect_match?.name || "") || offer.prospect_match?.name || "";
  const inferredCompany = !cleanCompany || cleanCompany === "Entreprise non précisée" ? inferCompanyFromOffer(offer) : "";
  const displayCompany = cleanPmName || (cleanCompany && cleanCompany !== "Entreprise non précisée" ? cleanCompany : "") || inferredCompany || "Entreprise non précisée";
  const website = offer.prospect_match?.website;
  const recruiterUrl = getRecruiterLinkedInUrl(cleanCompany);

  const applyEmail = (() => {
    const emailRe = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
    const isValidApplyEmail = (e: string) =>
      !/^(?:noreply|no-reply|ne-pas-repondre|dpo|rgpd|gdpr|privacy|legal|abuse|webmaster|mailer-daemon)@/i.test(e) &&
      !/@(?:example\.|sentry\.io|wixpress\.com|w3\.org)/i.test(e);
    const isRecruitEmail = (e: string) =>
      /^(?:recrutement|rh|candidature|carriere|jobs?|talent|hr)[._-]?@/i.test(e) ||
      /^(?:recrutement|rh|candidature|carriere|jobs?|talent)\b/i.test(e);
    const textEmails = (`${offer.details_snippet || ""} ${offer.summary || ""}`.match(emailRe) || [])
      .map((e) => e.toLowerCase())
      .filter(isValidApplyEmail);
    if (textEmails.length > 0) {
      return textEmails.find(isRecruitEmail) || textEmails[0];
    }
    const matchedProspect = prospects.find(
      (p) =>
        (offer.prospect_match?.siren && p.siren === offer.prospect_match.siren) ||
        (cleanCompany && p.name && p.name.toLowerCase() === cleanCompany.toLowerCase())
    );
    const crmEmails = (offer.prospect_match?.emails || matchedProspect?.emails || "")
      .split(/[,;]+/)
      .map((e: string) => e.trim().toLowerCase())
      .filter((e: string) => e.includes("@") && isValidApplyEmail(e));
    if (crmEmails.length > 0) {
      return crmEmails.find(isRecruitEmail) || crmEmails[0];
    }
    return "";
  })();

  const isFav = offer.status === "sauvegardé";
  const appStatusInfo = getApplicationStatusInfo(offer.status);
  const isApplied = Boolean(appStatusInfo);
  const mode = getOfferMode(offer);
  const modeLabel = mode === "remote" ? "Full Remote" : mode === "hybrid" ? "Hybride" : "Sur site";
  const contractInfo = getContractBadgeInfo(offer);
  const startDate = getOfferStartDate(offer);
  const applicationDeadline = getOfferApplicationDeadline(offer);
  const durationLabel = getOfferDurationLabel(offer);
  const displayRate = formatOfferRate(offer.rate);
  const { address, isSirene: isSireneAddress } = refineOfferAddress(offer, prospects);
  const timeAgo = offer.first_seen_at ? formatTimeAgo(offer.first_seen_at) : formatTimeAgo(offer.published);

  const cleanedSummary = cleanOfferSummary(offer.summary || "", {
    company: displayCompany,
    location: offer.location,
    city: offer.city,
    rate: offer.rate,
    metier: offer.metier,
  });

  const rawCerts = (offer.certifications || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const movedToolCerts = rawCerts.filter((c) => /^pack\s*office$/i.test(c));
  const displayCerts = rawCerts.filter((c) => !/^pack\s*office$/i.test(c)).join(", ");
  const skillList = Array.from(
    new Set([
      ...(offer.skills_req || "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length >= 2 && !BENEFIT_LABELS.has(s.toLowerCase()) && !/^(?:un\s+lieu|un\s+local|une?\s+[eé]quipe)$/i.test(s)),
      ...movedToolCerts,
    ])
  );
  const benefitsList = extractOfferBenefits(offer);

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
              {durationLabel && (
                <Badge variant="secondary" className="font-normal">
                  Durée : {durationLabel}
                </Badge>
              )}
              {startDate && (
                <Badge variant="secondary" className="font-normal">
                  Prise de poste : {startDate}
                </Badge>
              )}
              {applicationDeadline && (
                <Badge variant="secondary" className="font-normal">
                  Candidature avant le {applicationDeadline}
                </Badge>
              )}
              <Badge variant="outline" className="font-medium">
                {modeLabel}
              </Badge>
              <Badge variant="secondary" className="text-xs font-medium">
                {offer.source || "Annonce"}
              </Badge>
              {displayRate && (
                <Badge variant="outline" className="border-emerald-200 bg-emerald-50 font-semibold text-emerald-700">
                  {displayRate}
                </Badge>
              )}
            </div>

            <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">{displayTitle}</h1>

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
                    logo_url={getOfferLogoUrl(offer)}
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
                    logo_url={getOfferLogoUrl(offer)}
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
              {mode !== "remote" && address ? (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                    address.includes(",") || /\d/.test(address)
                      ? address
                      : offer.latitude != null && offer.longitude != null
                        ? `${offer.latitude},${offer.longitude}`
                        : address
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:text-primary hover:underline"
                  title={
                    isSireneAddress
                      ? "Adresse exacte de l'établissement (Sirene) — Ouvrir dans Google Maps"
                      : "Ouvrir l'adresse dans Google Maps"
                  }
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  {address}
                  <ExternalLink className="h-3 w-3 opacity-60" />
                </a>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  {offer.location || "Full Remote"}
                </span>
              )}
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
                  title={isDismissed ? "Rétablir cette annonce" : "Je ne suis pas intéressé"}
                  onClick={() => {
                    onDismiss(offer);
                    if (!isDismissed) {
                      onBack();
                    }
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
              onClick={() => onToggleStatus(offer, "sauvegardé")}
            >
              <Star className={cn("h-4 w-4", isFav && "fill-amber-500 text-amber-500")} />
            </Button>
            {allOffers.length > 1 && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className={cn(
                  "h-9 w-9",
                  mergeOpen
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "text-muted-foreground hover:border-primary/30 hover:bg-primary/5 hover:text-primary"
                )}
                title="Fusionner un doublon avec cette annonce"
                onClick={() => {
                  setMergeOpen((v) => !v);
                  setMergeFeedback("");
                }}
              >
                <GitMerge className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

        {mergeOpen && (
          <div className="rounded-lg border bg-muted/30 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-foreground">
                Fusionner un doublon dans cette annonce (l&apos;autre offre sera masquée et le système apprendra l&apos;alias)
              </div>
              <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={() => setMergeOpen(false)}>
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
            <input
              type="text"
              value={mergeSearch}
              onChange={(e) => setMergeSearch(e.target.value)}
              placeholder="Rechercher par titre, entreprise ou ID (ex: 43204)..."
              className="w-full rounded-md border bg-background px-2.5 py-1.5 text-xs outline-none focus:border-primary"
            />
            {mergeFeedback && <div className="text-xs text-emerald-700">{mergeFeedback}</div>}
            <div className="max-h-52 overflow-y-auto space-y-1.5">
              {(() => {
                const q = mergeSearch.trim().toLowerCase();
                const titleWords = new Set((offer.title || "").toLowerCase().split(/\W+/).filter((w) => w.length >= 4));
                const candidates = allOffers
                  .filter((cand) => cand.url && cand.url !== offer.url && cand.status !== "expiré" && cand.status !== "rejeté")
                  .filter((cand) => {
                    if (!q) return true;
                    return (
                      (cand.title || "").toLowerCase().includes(q) ||
                      (cand.company || "").toLowerCase().includes(q) ||
                      String(cand.id || "").includes(q) ||
                      (cand.url || "").toLowerCase().includes(q)
                    );
                  })
                  .sort((a, b) => {
                    const simScore = (x: Offer) => {
                      let s = 0;
                      for (const w of (x.title || "").toLowerCase().split(/\W+/)) {
                        if (w.length >= 4 && titleWords.has(w)) s += 2;
                      }
                      if (x.location && offer.location && x.location.toLowerCase().includes(offer.location.split(",")[0].toLowerCase())) s += 1;
                      return s;
                    };
                    return simScore(b) - simScore(a);
                  })
                  .slice(0, 12);
                if (candidates.length === 0) {
                  return <div className="text-xs text-muted-foreground py-2 text-center">Aucune autre offre correspondante.</div>;
                }
                return candidates.map((cand) => (
                  <div key={cand.url} className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-foreground">{cand.title}</div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {cand.company || "Entreprise non précisée"} · {cand.location || "Lieu N/C"} · {cand.source || "Annonce"}
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 shrink-0 text-[11px]"
                      disabled={mergingUrl === cand.url}
                      onClick={async () => {
                        setMergingUrl(cand.url);
                        try {
                          const res = await mergeOffersApi({
                            keep_url: offer.url,
                            drop_url: cand.url,
                            keep_company: offer.company,
                            drop_company: cand.company,
                            keep_title: offer.title,
                            drop_title: cand.title,
                          });
                          onOfferMerged?.(offer.url, cand.url, offer.company, cand.company);
                          setMergeFeedback(
                            res.learned_alias
                              ? `Offres dédupliquées et fusionnées (variante ${res.learned_alias.alias} -> ${res.learned_alias.canonical}).`
                              : "Offres dédupliquées et fusionnées."
                          );
                        } catch {
                          setMergeFeedback("Erreur lors de la fusion.");
                        } finally {
                          setMergingUrl(null);
                        }
                      }}
                    >
                      {mergingUrl === cand.url ? "Fusion..." : "Fusionner"}
                    </Button>
                  </div>
                ));
              })()}
            </div>
          </div>
        )}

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
                {expReq && (
                  <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-700">
                    Expérience : {expReq}
                  </Badge>
                )}
                {displayCerts && (
                  <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700">
                    <Award className="mr-1 h-3 w-3" />
                    {displayCerts}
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
                  !expReq &&
                  !displayCerts &&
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
              {benefitsList.length > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="flex items-center gap-1 font-medium text-muted-foreground">
                    <Check className="h-3.5 w-3.5" />
                    Avantages & conditions
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {benefitsList.map((bf) => (
                      <Badge key={bf} variant="outline" className="font-normal">
                        {bf}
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
              {(() => {
                const rawM = (offer.metier || "")
                  .trim()
                  .replace(/^([A-Z]\d{4})\s*[:\-–]\s*(.+?)\s*\(\1\)$/i, "$2")
                  .replace(/\s*\([A-Z]\d{4}\)\s*$/i, "")
                  .trim();
                const isGenericLocal = /^emploi\s+local$/i.test(rawM);
                const resolvedM = isGenericLocal
                  ? tagsInfo.metierTags.filter((m) => m.key !== "autre").map((m) => m.label).join(", ")
                  : rawM;
                if (!resolvedM) return null;
                return (
                  <div className="flex items-center gap-1.5 pt-1 text-muted-foreground">
                    <Briefcase className="h-3.5 w-3.5" />
                    Métier détecté : <span className="font-medium text-foreground">{resolvedM}</span>
                  </div>
                );
              })()}
              {applyEmail && (
                <div className="flex items-center gap-1.5 pt-1 text-muted-foreground">
                  <Mail className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    E-mail candidature :{" "}
                    <a
                      href={`mailto:${applyEmail}?subject=${encodeURIComponent(`Candidature – ${offer.title}`)}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {applyEmail}
                    </a>
                  </span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {(offer.details_snippet || cleanedSummary) && (() => {
          const rawOrig = offer.details_snippet || cleanedSummary || "";
          const noiseLineRe = /^(?:salaires?\s+pour\b.*|.+\bjob\s+types\s+in\b.*|comment\s+(?:devenir|faire)\b.*\?|que\s+fait\s+un(?:e)?\b.*\?|formation\s+en\b.*:\s*le\s+guide|les\s+m[eé]tiers\s+du\b.*:\s*\d+\s*r[oô]les?\s+[àa]\s+d[eé]couvrir|.+,\s*[a-zà-ÿ'\-\s]+\(\d{2,3}\)\s*:\s*emplois?)$/i;
          const seenParas = new Set<string>();
          const rawText = rawOrig
            .split(/\n+/)
            .filter((line) => {
              const trimmed = line.trim();
              if (!trimmed) return true;
              if (noiseLineRe.test(trimmed)) return false;
              const norm = trimmed.toLowerCase().replace(/\s+/g, " ");
              if (norm.length >= 45 && seenParas.has(norm)) return false;
              if (norm.length >= 45) seenParas.add(norm);
              return true;
            })
            .join("\n")
            .trim();
          const sections = parseOfferSections(rawText);
          return (
            <div className="min-w-0 space-y-3 overflow-hidden">
              {sections.length > 0 ? (
                <div className="grid min-w-0 gap-3">
                  {sections.map((sec) => {
                    const isProcess = sec.kind === "processus";
                    const steps = isProcess ? extractRecruitmentSteps(sec.lines) : [];
                    return (
                      <div key={sec.kind} className="min-w-0 space-y-2.5 overflow-hidden rounded-xl border bg-muted/15 p-4">
                        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                          <SectionIcon kind={sec.kind} />
                          {sec.title}
                        </h2>
                        {isProcess && steps.length > 0 ? (
                          <ol className="space-y-2">
                            {steps.map((step, idx) => (
                              <li key={idx} className="flex min-w-0 items-start gap-2.5 text-sm leading-relaxed text-foreground/90">
                                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-semibold text-primary tabular-nums">
                                  {idx + 1}
                                </span>
                                <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{step}</span>
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <div className="min-w-0 space-y-1.5 break-words text-sm leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">
                            {sec.lines.map((line, idx) => {
                              const isBullet = /^[-•*▪‣]\s+/.test(line);
                              if (isBullet) {
                                return (
                                  <div key={idx} className="flex min-w-0 items-start gap-2 pl-1">
                                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/70" />
                                    <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{line.replace(/^[-•*▪‣]\s+/, "")}</span>
                                  </div>
                                );
                              }
                              return <p key={idx} className="min-w-0 break-words [overflow-wrap:anywhere]">{line}</p>;
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="min-w-0 space-y-2 overflow-hidden rounded-xl border bg-muted/15 p-4">
                  <h2 className="text-sm font-semibold text-foreground">Détails de l&apos;annonce</h2>
                  <p className="min-w-0 whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{rawText}</p>
                </div>
              )}
            </div>
          );
        })()}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={isApplied ? "secondary" : "outline"}
              size="sm"
              className={cn(
                "h-9 gap-1.5 text-xs",
                appStatusInfo?.badgeClass
              )}
              onClick={() => onToggleStatus(offer, "postulé")}
            >
              <Check className="h-3.5 w-3.5" />
              {appStatusInfo ? appStatusInfo.label : "Marquer comme postulé"}
            </Button>
            <select
              value={appStatusInfo ? appStatusInfo.key : "nouveau"}
              onChange={(e) => onToggleStatus(offer, e.target.value)}
              aria-label="Étape de candidature"
              className="h-9 rounded-md border bg-background px-2 text-xs font-medium"
            >
              <option value="nouveau">Étape : Aucune (Nouveau)</option>
              {APPLICATION_STATUS_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>

            {applyEmail && (
              <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs" asChild>
                <a
                  href={`mailto:${applyEmail}?subject=${encodeURIComponent(`Candidature – ${offer.title}`)}`}
                  title={`Envoyer un e-mail à ${applyEmail}`}
                >
                  <Mail className="h-3.5 w-3.5" />
                  Postuler par e-mail
                </a>
              </Button>
            )}
            {recruiterUrl && (
              <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs" asChild>
                <a href={recruiterUrl} target="_blank" rel="noopener noreferrer">
                  <Users className="h-3.5 w-3.5" />
                  Recruteurs LinkedIn
                </a>
              </Button>
            )}
          </div>

          {(() => {
            const seenExt = new Set<string>();
            const externalSources: Array<{ source: string; url: string; primary?: boolean }> = [];
            if (offer.url) {
              seenExt.add(offer.url);
              externalSources.push({
                source: getOfferDisplaySource(offer),
                url: offer.url,
                primary: true,
              });
            }
            for (const alt of offer.alt_sources || []) {
              if (!alt.url || seenExt.has(alt.url)) continue;
              seenExt.add(alt.url);
              externalSources.push({
                source: alt.source || getOfferDisplaySource({ ...offer, source: alt.source, url: alt.url }),
                url: alt.url,
              });
            }
            const hasMultipleSources = externalSources.length > 1;
            return (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {hasMultipleSources ? (
                    <RippleButton
                      type="button"
                      size="sm"
                      className="h-9 gap-1.5 text-xs"
                      onClick={() => setSourcePickerOpen(true)}
                    >
                      Consulter l&apos;annonce ({externalSources.length} sources)
                      <ExternalLink className="h-3.5 w-3.5" />
                      <RippleButtonRipples />
                    </RippleButton>
                  ) : (
                    <RippleButton size="sm" className="h-9 gap-1.5 text-xs" asChild>
                      <a href={offer.url} target="_blank" rel="noopener noreferrer">
                        Consulter l&apos;annonce originale ({getOfferDisplaySource(offer)})
                        <ExternalLink className="h-3.5 w-3.5" />
                        <RippleButtonRipples />
                      </a>
                    </RippleButton>
                  )}
                </div>

                {sourcePickerOpen && hasMultipleSources && (
                  <div
                    className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
                    onClick={() => setSourcePickerOpen(false)}
                  >
                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="source-picker-title"
                      className="w-full max-w-md rounded-t-2xl border bg-background p-4 shadow-2xl sm:rounded-xl sm:p-5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 id="source-picker-title" className="text-sm font-semibold text-foreground">
                            Choisir la source à consulter
                          </h3>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {offer.title}
                            {displayCompany ? ` · ${displayCompany}` : ""}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0"
                          onClick={() => setSourcePickerOpen(false)}
                          aria-label="Fermer"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>

                      <div className="mt-3 grid gap-2">
                        {externalSources.map((srcItem) => {
                          let host = "";
                          try {
                            host = new URL(srcItem.url).hostname.replace(/^www\./, "");
                          } catch {
                            host = "";
                          }
                          return (
                            <a
                              key={srcItem.url}
                              href={srcItem.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => setSourcePickerOpen(false)}
                              className="flex w-full items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-accent"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-semibold text-foreground">{srcItem.source}</span>
                                  {srcItem.primary && (
                                    <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                                      Principale
                                    </Badge>
                                  )}
                                </div>
                                {host && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{host}</p>}
                              </div>
                              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </Card>
    </div>
  );
}
