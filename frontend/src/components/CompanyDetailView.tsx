import { useMemo } from "react";
import { ArrowLeft, Briefcase, Building2, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CrmCard, type CrmItem } from "@/components/CrmCard";
import { EntityAvatar } from "@/components/EntityAvatar";
import { OfferCard } from "@/components/OfferCard";
import { cleanCompanyName } from "@/lib/radar";
import type { Offer, Prospect } from "@/types";

interface CompanyDetailViewProps {
  companyName: string;
  siren?: string;
  prospects: Prospect[];
  offers: Offer[];
  onBack: () => void;
  isOfferViewed?: (url: string) => boolean;
  onSelectOffer: (offer: Offer) => void;
  onDismissOffer: (offer: Offer) => void;
  onToggleOfferStatus: (offer: Offer, targetStatus: "sauvegardé" | "postulé") => void;
  isStarred: (item: Prospect | CrmItem) => boolean;
  onToggleStar: (item: Prospect | CrmItem) => void;
  onCrmStatusUpdate: (item: CrmItem, status: string) => Promise<void>;
  onCrmSaveNotes: (item: CrmItem, notes: string) => Promise<void>;
  onCrmMarkSent: (item: CrmItem) => Promise<void>;
}

function normalizeName(raw: string): string {
  return (raw || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(sas|sasu|sarl|sa|eurl|sci|groupe?|france)\b/g, " ")
    .replace(/[^a-z0-9]/g, "");
}

export function CompanyDetailView({
  companyName,
  siren,
  prospects,
  offers,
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
  const targetKey = useMemo(() => normalizeName(cleanCompanyName(companyName) || companyName), [companyName]);

  const matchedProspect = useMemo(() => {
    if (siren) {
      const bySiren = prospects.find((p) => p.siren === siren);
      if (bySiren) return bySiren;
    }
    if (!targetKey) return null;
    return (
      prospects.find((p) => {
        const pKey = normalizeName(p.name);
        return pKey === targetKey || (pKey.length >= 4 && targetKey.length >= 4 && (pKey.includes(targetKey) || targetKey.includes(pKey)));
      }) || null
    );
  }, [prospects, siren, targetKey]);

  const displayCompany = matchedProspect?.name || cleanCompanyName(companyName) || companyName || "Entreprise";

  const companyOffers = useMemo(() => {
    const seen = new Set<string>();
    const list: Offer[] = [];
    for (const o of offers) {
      if (!o.url || seen.has(o.url)) continue;
      const status = (o.status || "nouveau").toLowerCase();
      if (status === "expiré" || status === "rejeté") continue;

      const matchesSiren = Boolean(siren && o.prospect_match?.siren === siren);
      const oKey = normalizeName(cleanCompanyName(o.company || "") || o.company || "");
      const mKey = normalizeName(o.prospect_match?.name || "");
      const matchesName =
        Boolean(targetKey) &&
        ((oKey && (oKey === targetKey || (oKey.length >= 4 && targetKey.length >= 4 && (oKey.includes(targetKey) || targetKey.includes(oKey))))) ||
          (mKey && mKey === targetKey));

      if (matchesSiren || matchesName) {
        seen.add(o.url);
        list.push(o);
      }
    }
    return list.sort((a, b) => (b.score || 0) - (a.score || 0));
  }, [offers, siren, targetKey]);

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

      {crmItem ? (
        <CrmCard
          item={crmItem}
          isStarred={isStarred(crmItem)}
          onToggleStar={onToggleStar}
          onStatusChange={onCrmStatusUpdate}
          onSaveNotes={onCrmSaveNotes}
          onMarkSent={onCrmMarkSent}
          showScore={true}
        />
      ) : (
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <EntityAvatar name={displayCompany} company={companyName} isClient className="h-12 w-12 rounded-xl" />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-bold tracking-tight text-foreground">{displayCompany}</h1>
                  <Badge variant="secondary" className="gap-1 text-xs">
                    <Building2 className="h-3 w-3" />
                    Employeur
                  </Badge>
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
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Briefcase className="h-4 w-4 text-primary" />
            Annonces de {displayCompany}
            <Badge variant="secondary" className="tabular-nums">
              {companyOffers.length}
            </Badge>
          </h2>
        </div>

        {companyOffers.length === 0 ? (
          <Card className="p-6 text-center text-xs text-muted-foreground">
            Aucune autre annonce active trouvée pour cette entreprise.
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {companyOffers.map((offer) => (
              <OfferCard
                key={offer.url}
                offer={offer}
                isViewed={isOfferViewed?.(offer.url)}
                onSelectOffer={onSelectOffer}
                onDismiss={onDismissOffer}
                onToggleStatus={onToggleOfferStatus}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
