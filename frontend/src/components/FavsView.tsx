import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Briefcase, Building2, ExternalLink, Flame, Layers, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/animate-ui/components/animate/tabs";
import { EntityAvatar } from "@/components/EntityAvatar";
import { ScoreBadge } from "@/components/ScoreBadge";
import { cleanCompanyName, formatCity, formatSectorLabel, getContractBadgeInfo } from "@/lib/radar";
import type { Offer, Prospect } from "@/types";

interface FavsViewProps {
  offers: Offer[];
  prospects: Prospect[];
  isStarred: (p: Prospect) => boolean;
  onToggleOfferFav: (offer: Offer) => void;
  onToggleProspectStar: (prospect: Prospect) => void;
}

export function FavsView({
  offers,
  prospects,
  isStarred,
  onToggleOfferFav,
  onToggleProspectStar,
}: FavsViewProps) {
  const [subfilter, setSubfilter] = useState<"all" | "offers" | "crm">("all");

  const favOffers = offers.filter((o) => o.status === "sauvegardé");
  const starredCrm = prospects.filter((p) => isStarred(p));

  const showOffers = subfilter === "all" || subfilter === "offers";
  const showCrm = subfilter === "all" || subfilter === "crm";

  const isEmpty =
    (showOffers ? favOffers.length : 0) + (showCrm ? starredCrm.length : 0) === 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Vos favoris</h2>
          <p className="text-sm text-muted-foreground">
            Opportunités sauvegardées et entreprises prioritaires du CRM
          </p>
        </div>

        <Tabs value={subfilter} onValueChange={(v) => setSubfilter(v as "all" | "offers" | "crm")}>
          <TabsList>
            <TabsTrigger value="all" className="gap-1.5 px-3 text-xs">
              <Layers className="h-3.5 w-3.5" />
              <span>Tous ({favOffers.length + starredCrm.length})</span>
            </TabsTrigger>
            <TabsTrigger value="offers" className="gap-1.5 px-3 text-xs">
              <Briefcase className="h-3.5 w-3.5" />
              <span>Annonces ({favOffers.length})</span>
            </TabsTrigger>
            <TabsTrigger value="crm" className="gap-1.5 px-3 text-xs">
              <Building2 className="h-3.5 w-3.5" />
              <span>Entreprises ({starredCrm.length})</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {isEmpty ? (
        <Card className="flex flex-col items-center justify-center gap-2 p-10 text-center">
          <Star className="h-8 w-8 text-muted-foreground/40" />
          <p className="text-sm font-medium">Aucun favori pour le moment</p>
          <p className="text-xs text-muted-foreground">
            Cliquez sur l&apos;étoile d&apos;une annonce ou d&apos;une entreprise pour la retrouver ici.
          </p>
        </Card>
      ) : (
        <div className="space-y-6">
          {showOffers && favOffers.length > 0 && (
            <div className="space-y-3">
              {subfilter === "all" && (
                <h3 className="text-sm font-semibold text-foreground">
                  Annonces sauvegardées ({favOffers.length})
                </h3>
              )}
              <AnimatePresence>
                {favOffers.map((o) => {
                  const cleanComp = cleanCompanyName(o.company || "");
                  const displayComp = o.prospect_match?.name || cleanComp || "Entreprise";
                  const website = o.prospect_match?.website;
                  const contractInfo = getContractBadgeInfo(o);

                  return (
                    <motion.div
                      key={o.url}
                      layout
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                    >
                      <Card className="gap-3 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-3">
                            <EntityAvatar name={displayComp} company={cleanComp} website={website} />
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                <span className="font-semibold text-foreground">{displayComp}</span>
                                {website && (
                                  <a
                                    href={website.startsWith("http") ? website : `https://${website}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center hover:text-primary"
                                    title={`Site web officiel : ${website}`}
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                                <span>·</span>
                                <span>{o.location || "Nice"}</span>
                                <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
                                  {o.source || "Annonce"}
                                </Badge>
                              </div>
                              <h4 className="text-sm font-semibold">
                                <a
                                  href={o.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="hover:text-primary hover:underline"
                                >
                                  {o.title}
                                </a>
                              </h4>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <ScoreBadge score={o.score} />
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-9 w-9 border-amber-300 bg-amber-50 text-amber-600"
                              title="Retirer des favoris"
                              onClick={() => onToggleOfferFav(o)}
                            >
                              <Star className="h-4 w-4 fill-amber-500 text-amber-500" />
                            </Button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {o.prospect_match && (
                              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 font-semibold text-emerald-700">
                                CRM : {o.prospect_match.status || "À contacter"}
                              </Badge>
                            )}
                            {o.rate && (
                              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 font-semibold text-emerald-700">
                                {o.rate}
                              </Badge>
                            )}
                            <Badge variant="outline" className={contractInfo.className}>
                              {contractInfo.label}
                            </Badge>
                          </div>

                          <Button size="sm" className="h-8 gap-1.5 text-xs" asChild>
                            <a href={o.url} target="_blank" rel="noopener noreferrer">
                              Consulter l&apos;offre
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                        </div>
                      </Card>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}

          {showCrm && starredCrm.length > 0 && (
            <div className="space-y-3">
              {subfilter === "all" && (
                <h3 className="text-sm font-semibold text-foreground">
                  Entreprises favorites ({starredCrm.length})
                </h3>
              )}
              <AnimatePresence>
                {starredCrm.map((p) => (
                  <motion.div
                    key={p.siren}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                  >
                    <Card className="flex flex-row items-center justify-between gap-3 p-4">
                      <div className="flex min-w-0 items-center gap-3">
                        <ScoreBadge score={p.score} />
                        <EntityAvatar name={p.name} website={p.website} linkedin={p.linkedin} />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-foreground">{p.name}</span>
                            {p.active_offer && (
                              <Badge
                                variant="outline"
                                className="gap-1 border-red-200 bg-red-50 font-semibold text-red-600"
                                title={`Offre active : ${p.active_offer.title}`}
                              >
                                <Flame className="h-3 w-3" />
                                Offre en cours
                              </Badge>
                            )}
                            <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
                              {p.status || "En favori"}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span>{formatSectorLabel(p.sector, p.naf)}</span>
                            <span>·</span>
                            <span>{formatCity(p.city)}</span>
                            {p.website && (
                              <a
                                href={p.website.startsWith("http") ? p.website : `https://${p.website}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center hover:text-primary"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-9 w-9 shrink-0 border-amber-300 bg-amber-50 text-amber-600"
                        title="Retirer des favoris"
                        onClick={() => onToggleProspectStar(p)}
                      >
                        <Star className="h-4 w-4 fill-amber-500 text-amber-500" />
                      </Button>
                    </Card>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}
