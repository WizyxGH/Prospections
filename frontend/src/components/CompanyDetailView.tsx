import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Briefcase, Building2, ExternalLink, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CrmCard, type CrmItem } from "@/components/CrmCard";
import { EntityAvatar } from "@/components/EntityAvatar";
import { OfferCard } from "@/components/OfferCard";
import { fetchCompanyDetail } from "@/lib/api";
import { cleanCompanyName, getCompanyGroupInfo, isOfferHiddenFromActive } from "@/lib/radar";
import type { Offer, Prospect } from "@/types";

interface CompanyDetailViewProps {
  companyName: string;
  siren?: string;
  prospects: Prospect[];
  offers: Offer[];
  loading?: boolean;
  onBack: () => void;
  isOfferViewed?: (offerOrUrl: Offer | string) => boolean;
  onSelectOffer: (offer: Offer) => void;
  onDismissOffer: (offer: Offer) => void;
  onToggleOfferStatus: (offer: Offer, targetStatus: string) => void;
  isStarred: (item: Prospect | CrmItem) => boolean;
  onToggleStar: (item: Prospect | CrmItem) => void;
  onCrmStatusUpdate: (item: CrmItem, status: string) => Promise<void>;
  onCrmSaveNotes: (item: CrmItem, notes: string) => Promise<void>;
  onCrmMarkSent: (item: CrmItem) => Promise<void>;
}

function companyWords(raw: string): string[] {
  return (raw || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(sas|sasu|sarl|sa|eurl|sci|groupe?|france)\b/g, " ")
    .replace(/\s*-\s*(?:\d{2,3}|2[ab])\s*$/i, " ")
    .match(/[a-z0-9]+/g) || [];
}

function normalizeName(raw: string): string {
  return companyWords(raw).join("");
}

function companiesMatch(aRaw: string, bRaw: string): boolean {
  const wa = companyWords(aRaw);
  const wb = companyWords(bRaw);
  if (!wa.length || !wb.length) return false;
  const ka = wa.join("");
  const kb = wb.join("");
  if (ka === kb) return true;
  const [shorter, longer] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (shorter.length < 2 || shorter.join("").length < 4) return false;
  return shorter.every((w, idx) => longer[idx] === w);
}

export function CompanyDetailView({
  companyName,
  siren,
  prospects,
  offers,
  loading = false,
  onBack,
  isOfferViewed,
  onSelectOffer,
  onDismissOffer,
  onToggleOfferStatus,
  isStarred,
  onToggleStar,
  onCrmStatusUpdate,
  onCrmSaveNotes,
  onCrmMarkSent,
}: CompanyDetailViewProps) {
  const [companyQuery, setCompanyQuery] = useState("");
  const [fastData, setFastData] = useState<{ prospect: Prospect | null; offers: Offer[]; loaded: boolean }>({
    prospect: null,
    offers: [],
    loaded: false,
  });
  const cleanedCompany = useMemo(() => cleanCompanyName(companyName), [companyName]);
  const targetKey = useMemo(() => normalizeName(cleanedCompany), [cleanedCompany]);

  useEffect(() => {
    if (!companyName && !siren) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    setFastData((prev) => ({ ...prev, loaded: false }));
    fetchCompanyDetail(companyName, siren, ctrl.signal)
      .then((res) => {
        clearTimeout(timer);
        setFastData({
          prospect: res.prospect || null,
          offers: Array.isArray(res.offers) ? res.offers : [],
          loaded: true,
        });
      })
      .catch(() => {
        clearTimeout(timer);
        setFastData((prev) => ({ ...prev, loaded: true }));
      });
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [companyName, siren]);

  const matchedProspect = useMemo(() => {
    if (siren) {
      const bySiren = prospects.find((p) => p.siren === siren);
      if (bySiren) return bySiren;
    }
    if (targetKey) {
      const byName = prospects.find((p) => companiesMatch(p.name || "", cleanedCompany));
      if (byName) return byName;
    }
    return fastData.prospect;
  }, [prospects, siren, targetKey, cleanedCompany, fastData.prospect]);

  const displayCompany = matchedProspect?.name || cleanedCompany || "Entreprise non précisée";

  const targetGroup = useMemo(() => getCompanyGroupInfo(cleanedCompany || companyName), [cleanedCompany, companyName]);

  const sourceOffers = useMemo(() => {
    if (offers.length > 0) return offers;
    return fastData.offers;
  }, [offers, fastData.offers]);

  const companyOffers = useMemo(() => {
    const seen = new Set<string>();
    const list: Offer[] = [];
    for (const o of sourceOffers) {
      if (!o.url || seen.has(o.url)) continue;
      if (isOfferHiddenFromActive(o)) continue;

      const matchesSiren = Boolean(siren && o.prospect_match?.siren === siren);
      const oClean = cleanCompanyName(o.company || "");
      const mName = o.prospect_match?.name || "";
      const oGroup = targetGroup ? getCompanyGroupInfo(oClean || o.company || "") || getCompanyGroupInfo(mName) : null;
      const matchesGroup = Boolean(targetGroup && oGroup && oGroup.id === targetGroup.id);
      const matchesName =
        Boolean(targetKey) &&
        ((oClean && companiesMatch(oClean, cleanedCompany)) ||
          (mName && normalizeName(mName) === targetKey));

      if (matchesSiren || matchesName || matchesGroup) {
        seen.add(o.url);
        list.push(o);
      }
    }
    return list.sort((a, b) => (b.score || 0) - (a.score || 0));
  }, [sourceOffers, siren, targetKey, targetGroup, cleanedCompany]);

  const filteredCompanyOffers = useMemo(() => {
    const q = companyQuery.trim().toLowerCase();
    if (!q) return companyOffers;
    return companyOffers.filter((o) => {
      const hay = `${o.title || ""} ${o.location || ""} ${o.city || ""} ${o.contract || ""} ${o.summary || ""} ${o.details_snippet || ""} ${o.skills_req || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [companyOffers, companyQuery]);

  const matchedLocations: string[] = useMemo(() => {
    const raw = matchedProspect?.locations as unknown;
    if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
    if (typeof raw === "string" && raw.trim().startsWith("[")) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
      } catch {
        return [];
      }
    }
    return [];
  }, [matchedProspect?.locations]);

  const crmItem: CrmItem | null = matchedProspect ? { ...matchedProspect, _kind: "client" } : null;
  const linkedInSearchUrl = `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(displayCompany)}`;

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
        Retour
      </Button>

      {loading && !fastData.loaded && !crmItem ? (
        <Card className="p-5 sm:p-6 animate-pulse">
          <div className="flex items-center gap-3.5">
            <div className="h-12 w-12 rounded-xl bg-muted" />
            <div className="flex-1 space-y-2">
              <div className="h-5 w-52 rounded bg-muted" />
              <div className="h-3.5 w-80 max-w-full rounded bg-muted" />
            </div>
          </div>
        </Card>
      ) : crmItem ? (
        <>
          <CrmCard
            item={crmItem}
            isStarred={isStarred(crmItem)}
            onToggleStar={onToggleStar}
            onStatusChange={onCrmStatusUpdate}
            onSaveNotes={onCrmSaveNotes}
            onMarkSent={onCrmMarkSent}
            showScore={true}
          />
          {(matchedProspect?.hq_address || matchedLocations.length > 0) && (
            <Card className="p-4 space-y-2 text-xs">
              {matchedProspect?.hq_address && (
                <div>
                  <span className="font-semibold text-foreground">Siège social : </span>
                  <span className="text-muted-foreground">{matchedProspect.hq_address}</span>
                </div>
              )}
              {matchedLocations.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-foreground">Établissements / Sites :</span>
                  {matchedLocations.map((loc) => (
                    <Badge key={loc} variant="outline" className="text-[11px]">
                      {loc}
                    </Badge>
                  ))}
                </div>
              )}
            </Card>
          )}
        </>
      ) : (
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <EntityAvatar
                name={displayCompany}
                company={companyName}
                website={matchedProspect?.website}
                logo_url={companyOffers.find((o) => o.logo_url)?.logo_url}
                isClient
                className="h-12 w-12 rounded-xl"
              />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-bold tracking-tight text-foreground">{displayCompany}</h1>
                  <Badge variant="secondary" className="gap-1 text-xs">
                    <Building2 className="h-3 w-3" />
                    Employeur
                  </Badge>
                  {targetGroup && (
                    <Badge variant="outline" className="text-xs">
                      Groupe : {targetGroup.label}
                    </Badge>
                  )}
                  {(() => {
                    const sec =
                      matchedProspect?.sector ||
                      companyOffers.find((o) => o.metier && !/^(?:emploi local|autre(?:\s+m[eé]tier)?)$/i.test(o.metier.trim()))?.metier ||
                      "";
                    return sec ? (
                      <Badge variant="outline" className="text-xs">
                        Secteur : {sec}
                      </Badge>
                    ) : null;
                  })()}
                </div>
                <p className="text-xs text-muted-foreground">
                  Fiche CRM complète non encore rattachée — retrouvez ci-dessous toutes ses annonces actives.
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" asChild>
              <a href={linkedInSearchUrl} target="_blank" rel="noopener noreferrer">
                Voir sur LinkedIn
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          </div>
        </Card>
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Briefcase className="h-4 w-4 text-primary" />
            Annonces de {displayCompany}
            <Badge variant="secondary" className="tabular-nums">
              {filteredCompanyOffers.length}{companyQuery.trim() ? ` / ${companyOffers.length}` : ""}
            </Badge>
          </h2>
          {companyOffers.length > 0 && (
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={companyQuery}
                onChange={(e) => setCompanyQuery(e.target.value)}
                placeholder="Rechercher dans cette entreprise…"
                className="h-8 pl-8 pr-7 text-xs"
              />
              {companyQuery && (
                <button
                  type="button"
                  onClick={() => setCompanyQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Effacer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {loading && !fastData.loaded && filteredCompanyOffers.length === 0 ? (
          <div className="grid gap-3 md:grid-cols-2 animate-pulse">
            {[0, 1, 2, 3].map((idx) => (
              <Card key={idx} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-2 flex-1">
                    <div className="h-4 w-3/4 rounded bg-muted" />
                    <div className="h-3 w-1/2 rounded bg-muted" />
                  </div>
                  <div className="h-6 w-12 rounded-full bg-muted" />
                </div>
                <div className="h-3 w-5/6 rounded bg-muted" />
                <div className="flex gap-2 pt-1">
                  <div className="h-5 w-16 rounded-full bg-muted" />
                  <div className="h-5 w-20 rounded-full bg-muted" />
                </div>
              </Card>
            ))}
          </div>
        ) : filteredCompanyOffers.length === 0 ? (
          <Card className="p-6 text-center text-xs text-muted-foreground">
            {companyQuery.trim()
              ? "Aucune annonce de cette entreprise ne correspond à votre recherche."
              : "Aucune autre annonce active trouvée pour cette entreprise."}
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {filteredCompanyOffers.map((offer) => (
              <OfferCard
                key={offer.url}
                offer={offer}
                isViewed={isOfferViewed?.(offer)}
                onSelectOffer={onSelectOffer}
                onDismiss={(target) => {
                  setFastData((prev) => ({
                    ...prev,
                    offers: prev.offers.map((item) => (item.url === target.url ? { ...item, status: "rejeté" } : item)),
                  }));
                  onDismissOffer(target);
                }}
                onToggleStatus={(target, targetStatus) => {
                  const prevSt = target.status || "nouveau";
                  const nextSt = (targetStatus === "sauvegardé" || targetStatus === "postulé") && prevSt === targetStatus ? "nouveau" : targetStatus;
                  setFastData((prev) => ({
                    ...prev,
                    offers: prev.offers.map((item) => (item.url === target.url ? { ...item, status: nextSt } : item)),
                  }));
                  onToggleOfferStatus(target, targetStatus);
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
