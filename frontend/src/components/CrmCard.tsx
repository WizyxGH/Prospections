import { memo, useState } from "react";
import { motion } from "motion/react";
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Flame,
  MapPin,
  Send,
  Star,
  Unlock,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/animate-ui/primitives/radix/collapsible";
import {
  Tabs,
  TabsContent,
  TabsContents,
  TabsList,
  TabsTrigger,
} from "@/components/animate-ui/components/animate/tabs";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import { EntityAvatar } from "@/components/EntityAvatar";
import { ScoreBadge } from "@/components/ScoreBadge";
import {
  CRM_STATUS_LIST,
  formatCompanyName,
  formatDetailedAddress,
  formatSectorLabel,
  formatTimeAgo,
  getCareersAction,
  getContractFit,
  getDesignersLinkedInUrl,
  getLinkedInInfo,
  getPersonLinkedInUrl,
} from "@/lib/radar";
import { cn } from "@/lib/utils";
import type { NetworkContact, Prospect } from "@/types";

export type CrmItem = (Prospect & { _kind: "client" }) | (NetworkContact & { _kind: "esn" });

interface CrmCardProps {
  item: CrmItem;
  isStarred: boolean;
  onToggleStar: (item: CrmItem) => void;
  onStatusChange: (item: CrmItem, newStatus: string) => Promise<void>;
  onSaveNotes: (item: CrmItem, notes: string) => Promise<void>;
  onMarkSent: (item: CrmItem) => Promise<void>;
  showScore?: boolean;
}

function getStatusBadgeClass(statusText: string): string {
  if (statusText.includes("prise de contact")) return "bg-sky-50 text-sky-700 border-sky-200";
  if (statusText.includes("envoyé")) return "bg-indigo-50 text-indigo-700 border-indigo-200";
  if (
    statusText.includes("répondu") ||
    statusText.includes("rendez-vous") ||
    statusText.includes("client") ||
    statusText.includes("intéressé") ||
    statusText.includes("discussion")
  ) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (statusText.includes("blacklist")) return "bg-zinc-900 text-zinc-100 border-zinc-800";
  if (statusText.includes("ne recrute pas") || statusText.includes("pas intéressé") || statusText.includes("refus")) {
    return "bg-red-50 text-red-700 border-red-200";
  }
  if (statusText.includes("veille")) return "bg-amber-50 text-amber-700 border-amber-200";
  if (statusText.includes("archivé")) return "bg-slate-100 text-slate-500 border-slate-200";
  return "bg-slate-50 text-slate-700 border-slate-200";
}

export const CrmCard = memo(function CrmCard({
  item,
  isStarred,
  onToggleStar,
  onStatusChange,
  onSaveNotes,
  onMarkSent,
  showScore = false,
}: CrmCardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [notes, setNotes] = useState(item.notes || "");
  const [unlockedMuted, setUnlockedMuted] = useState(false);

  const isClient = item._kind === "client";
  const clientItem = item as Prospect;
  const esnItem = item as NetworkContact;

  const statusText = (item.status || "à contacter").toLowerCase();
  const isBlacklisted = statusText.includes("blacklist");
  const isArchived = statusText.includes("archivé") || statusText.includes("archive") || statusText.includes("refus");
  const isMuted = isBlacklisted || isArchived;

  const liInfo = getLinkedInInfo(item, isClient);
  const fit = getContractFit(isClient ? clientItem : {}, isClient);
  const careersAction = isClient ? getCareersAction(clientItem) : null;
  const hasLiveOffer = Boolean(careersAction?.isLive) || Boolean(isClient && clientItem.active_offer);
  const preciseAddress = formatDetailedAddress(isClient ? clientItem.address : "", item.city);

  const displayName = isClient ? formatCompanyName(clientItem.name) : esnItem.company || "ESN";
  const firstEmail = isClient ? (clientItem.emails || "").split(";")[0].trim() : "";

  const copyText = (text: string, label = "Copié dans le presse-papier !") => {
    navigator.clipboard.writeText(text).then(() => toast.success(label));
  };

  // Message templates
  const overflowMsg = `Bonjour,\n\nJ'ai vu que vous portiez le produit chez ${displayName} avec une équipe interne.\n\nEn tant qu'UI/UX designer freelance senior basé sur la région, je sais que les roadmaps de refonte et les sprints Figma s'engorgent vite.\n\nSi jamais votre équipe fait face à des pics de charge ou a un besoin ponctuel de renfort opérationnel immédiat (Design System, audit UX, maquettes prêtes pour dev), je serais ravi d'échanger 10 minutes avec vous ou votre Lead Designer.\n\nAu plaisir d'échanger !`;
  const cdiMsg = `Bonjour,\n\nJe suis avec beaucoup d'attention le développement de vos solutions chez ${displayName}.\n\nDesigner UI/UX & Product senior basé dans la région (${item.city || "Nice / Sophia"}), je conçois des interfaces logicielles intuitives et des Design Systems qui fluidifient la collaboration entre Product Owners et équipes techniques.\n\nSi vous prévoyez d'étoffer votre équipe interne ou d'ouvrir un poste en CDI (Product Designer / UI-UX) pour accompagner vos prochains cycles de release, je serais ravi d'échanger avec vous sur vos priorités actuelles.\n\nBien cordialement,`;
  const socialMsg = `Bonjour,\n\nJe suis avec attention la communication et les projets de ${displayName}.\n\nEn tant que spécialiste Social Media & Content Creator basé à Nice, j'accompagne des marques et agences sur leur stratégie de visibilité : création de formats courts engageants, calendrier de publication et engagement de communauté.\n\nAu plaisir d'échanger !`;
  const esnPartnerMsg = `Bonjour,\n\nJe suis Product & UI/UX designer freelance basé sur la région de Nice / Sophia Antipolis.\n\nJe collabore avec des ESN et cabinets de conseil partenaires en renfort de staffing (sous-traitance freelance, mission régie ou forfait) sur des projets d'ergonomie logicielle, refontes de portails SaaS et création de Design Systems Figma.\n\nBien cordialement,`;
  const linkedinCdiMsg = `Bonjour ${isClient ? clientItem.decision_makers || "" : ""}, je suis de près vos produits chez ${displayName}. Designer UI/UX senior basé dans le 06, je serais ravi d'échanger avec vous si vous projetez d'intégrer un Product Designer dans votre équipe interne. Ravi de nous connecter !`;

  const msgList = isClient
    ? [
        {
          key: "email_freelance",
          label: "Mission Freelance",
          subject: clientItem.email_subject || `Refonte UX & optimisation chez ${displayName}`,
          body: clientItem.email_1 || overflowMsg,
        },
        {
          key: "social_media",
          label: "Social Media",
          subject: `Stratégie social media & contenu pour ${displayName}`,
          body: socialMsg,
        },
        {
          key: "email_cdi",
          label: "Spontanée CDI",
          subject: `Candidature Spontanée : UI/UX & Product Designer chez ${displayName}`,
          body: cdiMsg,
        },
        {
          key: "overflow",
          label: "Renfort Équipe",
          subject: "Renfort UI/UX sur vos sprints / pics de charge ?",
          body: overflowMsg,
        },
        ...(clientItem.relance_1
          ? [
              {
                key: "relance_1",
                label: "Relance J+4",
                subject: clientItem.email_subject ? `Re: ${clientItem.email_subject}` : "",
                body: clientItem.relance_1,
              },
            ]
          : []),
        {
          key: "linkedin_free",
          label: "LinkedIn Freelance",
          subject: "",
          body: clientItem.linkedin_message || overflowMsg,
        },
        {
          key: "linkedin_cdi",
          label: "LinkedIn CDI",
          subject: "",
          body: linkedinCdiMsg,
        },
      ]
    : [
        {
          key: "esn_linkedin",
          label: "LinkedIn Partenariat",
          subject: "",
          body: esnItem.linkedin_message || esnPartnerMsg,
        },
        {
          key: "esn_email",
          label: "Email Partenariat",
          subject: `Partenariat UI/UX Design Freelance — Renfort missions ${esnItem.company || ""}`,
          body: esnItem.email_1 || esnPartnerMsg,
        },
      ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.06 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
    >
      <Card
        className={cn(
          "gap-0 overflow-hidden p-0 transition-shadow hover:shadow-md",
          isMuted && "opacity-65 grayscale-[0.35]"
        )}
      >
        <Collapsible open={isOpen} onOpenChange={setIsOpen}>
          {/* Summary Row */}
          <CollapsibleTrigger asChild>
            <div
              role="button"
              tabIndex={0}
              className="flex w-full cursor-pointer items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-muted/30"
            >
              <div className="flex min-w-0 items-center gap-3">
                {showScore && <ScoreBadge score={item.score} />}

                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <EntityAvatar
                      name={isClient ? clientItem.name : esnItem.name}
                      company={isClient ? clientItem.name : esnItem.company}
                      website={isClient ? clientItem.website : undefined}
                      linkedin={isClient ? clientItem.linkedin : esnItem.linkedin_url}
                      photo_url={!isClient ? esnItem.photo_url : undefined}
                      avatar_url={!isClient ? esnItem.avatar_url : undefined}
                      isClient={isClient}
                      className={cn("h-6 w-6 p-0.5 text-[10px]", isClient && "rounded-md")}
                    />
                    <h3 className="text-base font-semibold leading-snug text-foreground">{displayName}</h3>

                    {hasLiveOffer && (
                      <Badge
                        variant="outline"
                        className="gap-1 border-red-200 bg-red-50 font-semibold text-red-600"
                        title="Offre d'emploi ou de mission active détectée"
                      >
                        <Flame className="h-3 w-3" />
                        Offre en cours
                      </Badge>
                    )}

                    <Badge
                      variant="outline"
                      className={cn(
                        "font-medium",
                        fit.type === "cdi"
                          ? "border-blue-200 bg-blue-50 text-blue-700"
                          : "border-violet-200 bg-violet-50 text-violet-700"
                      )}
                      title={fit.hint}
                    >
                      {fit.label}
                    </Badge>

                    <Badge
                      variant="outline"
                      className={cn("font-medium", getStatusBadgeClass(statusText))}
                      title={item.updated_at ? `Dernière action : ${item.updated_at}` : ""}
                    >
                      {item.status && item.status !== "à contacter" && item.updated_at
                        ? `${item.status} · ${formatTimeAgo(item.updated_at)}`
                        : item.status || "à contacter"}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
                    {isClient ? (
                      <span className="font-medium text-foreground/80">
                        {formatSectorLabel(clientItem.sector, clientItem.naf)}
                      </span>
                    ) : (
                      <span className="font-semibold text-sky-700">
                        {esnItem.name}
                        {esnItem.title ? ` · ${esnItem.title}` : ""}
                      </span>
                    )}
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3 shrink-0" />
                      {preciseAddress}
                    </span>
                    {isClient && clientItem.size && (
                      <span>· {clientItem.size}</span>
                    )}
                    {isClient &&
                      ((clientItem.notes || "").toLowerCase().includes("designer") ||
                        (clientItem.sector || "").toLowerCase().includes("studio de design")) && (
                        <Badge
                          variant="outline"
                          className="h-5 gap-1 border-emerald-200 bg-emerald-50 px-1.5 text-[11px] font-semibold text-emerald-700"
                        >
                          <Users className="h-3 w-3" />
                          Équipe UX en place
                        </Badge>
                      )}
                    {isClient && clientItem.website && (
                      <a
                        href={
                          clientItem.website.startsWith("http")
                            ? clientItem.website
                            : `https://${clientItem.website}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        title="Visiter le site officiel"
                        className="inline-flex items-center text-muted-foreground hover:text-primary"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className={cn(
                    "h-8 w-8",
                    isStarred
                      ? "border-amber-300 bg-amber-50 text-amber-600"
                      : "text-muted-foreground hover:border-amber-200 hover:text-amber-600"
                  )}
                  title={isStarred ? "Retirer des favoris" : "Ajouter aux favoris"}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleStar(item);
                  }}
                >
                  <Star className={cn("h-4 w-4", isStarred && "fill-amber-500 text-amber-500")} />
                </Button>

                {item.next_action_at && (
                  <span className="hidden text-xs text-muted-foreground sm:inline">
                    Relance : {item.next_action_at}
                  </span>
                )}

                <ChevronDown
                  className={cn(
                    "h-4 w-4 text-muted-foreground transition-transform duration-200",
                    isOpen && "rotate-180"
                  )}
                />
              </div>
            </div>
          </CollapsibleTrigger>

          {/* Animated Detail Fold */}
          <CollapsibleContent className="border-t bg-muted/15">
            <div className="space-y-4 p-4">
              {/* Active Offer Banner */}
              {isClient && clientItem.active_offer?.url && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-sm">
                  <div className="flex items-center gap-2.5">
                    <Flame className="h-4 w-4 shrink-0 text-red-600" />
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-red-900">Offre active sur le marché :</span>
                      <span className="font-medium text-foreground">{clientItem.active_offer.title}</span>
                      {clientItem.active_offer.contract && (
                        <Badge variant="outline" className="border-blue-200 bg-blue-50 text-[11px] text-blue-700">
                          {clientItem.active_offer.contract.toUpperCase()}
                        </Badge>
                      )}
                      {clientItem.active_offer.source && (
                        <span className="text-xs text-muted-foreground">
                          · Source : {clientItem.active_offer.source}
                        </span>
                      )}
                    </div>
                  </div>
                  <Button variant="outline" size="sm" className="h-7 gap-1 border-red-300 bg-white text-xs font-semibold text-red-600 hover:bg-red-50" asChild>
                    <a href={clientItem.active_offer.url} target="_blank" rel="noopener noreferrer">
                      Voir l&apos;offre
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </Button>
                </div>
              )}

              {/* Network Connections */}
              {isClient && clientItem.network_connections && clientItem.network_connections.length > 0 && (
                <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-sm">
                  <div className="font-semibold text-emerald-800">
                    Relation(s) LinkedIn dans cette entreprise ({clientItem.network_connections.length})
                  </div>
                  {clientItem.network_connections.map((c, idx) => (
                    <div key={idx} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <strong>{c.name}</strong> — {c.title || "Poste non renseigné"}
                        {c.connected_on && (
                          <span className="ml-1.5 text-muted-foreground">(connecté le {c.connected_on})</span>
                        )}
                      </div>
                      {c.linkedin_url && (
                        <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" asChild>
                          <a href={c.linkedin_url} target="_blank" rel="noopener noreferrer">
                            Profil LinkedIn
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Contacts Bar */}
              <div className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-3">
                <div className="min-w-0 space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    {isClient ? "Décideur" : "Rôle / Poste"}
                  </span>
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-medium">
                    {isClient ? (() => {
                      const raw = clientItem.decision_makers || "";
                      const makers = raw.split(/\s*;\s*/).map((s) => s.trim()).filter(Boolean);
                      const first = makers[0] || "—";
                      const extra = makers.length > 1 ? makers.length - 1 : 0;
                      return (
                        <>
                          <span className="min-w-0 truncate" title={raw || undefined}>
                            {first}
                          </span>
                          {extra > 0 && (
                            <Badge variant="secondary" className="h-5 shrink-0 px-1.5 text-[10px]" title={raw}>
                              +{extra}
                            </Badge>
                          )}
                        </>
                      );
                    })() : (
                      <span className="min-w-0 truncate">{esnItem.title || "—"}</span>
                    )}
                    {isClient && clientItem.decision_makers && clientItem.decision_makers !== "—" && (
                      <Button variant="outline" size="sm" className="h-6 shrink-0 px-2 text-[11px] text-sky-700" asChild>
                        <a
                          href={getPersonLinkedInUrl(clientItem.decision_makers, clientItem.name)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          LinkedIn ↗
                        </a>
                      </Button>
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Email
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 text-sm">
                    <span className="truncate font-mono text-xs">{firstEmail || "—"}</span>
                    {firstEmail && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 gap-1 px-2 text-[11px]"
                        onClick={() => copyText(firstEmail, "Email copié !")}
                      >
                        <Copy className="h-3 w-3" />
                        Copier
                      </Button>
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Téléphone
                  </span>
                  <div className="font-mono text-xs">{isClient ? clientItem.phones || "—" : "—"}</div>
                </div>
              </div>

              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <select
                    value={item.status || "à contacter"}
                    disabled={isMuted && !unlockedMuted}
                    onChange={(e) => onStatusChange(item, e.target.value)}
                    className="h-8 rounded-md border bg-background px-2.5 text-xs font-medium outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                  >
                    {CRM_STATUS_LIST.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>

                  {isMuted && !unlockedMuted && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1 text-xs"
                      onClick={() => setUnlockedMuted(true)}
                    >
                      <Unlock className="h-3 w-3" />
                      Modifier
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {careersAction && (
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn(
                        "h-8 gap-1.5 text-xs",
                        careersAction.isLive
                          ? "border-red-200 bg-red-50 font-semibold text-red-600 hover:bg-red-100"
                          : "text-sky-700"
                      )}
                      title={careersAction.title}
                      asChild
                    >
                      <a href={careersAction.url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" />
                        {careersAction.label}
                      </a>
                    </Button>
                  )}

                  {isClient && (
                    <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs text-sky-700" asChild>
                      <a
                        href={getDesignersLinkedInUrl(clientItem.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Users className="h-3.5 w-3.5" />
                        Designers UX/UI ↗
                      </a>
                    </Button>
                  )}

                  <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" asChild>
                    <a href={liInfo.url} target="_blank" rel="noopener noreferrer" title={liInfo.title}>
                      <ExternalLink className="h-3.5 w-3.5" />
                      LinkedIn
                    </a>
                  </Button>

                  {isClient && (
                    <RippleButton
                      type="button"
                      size="sm"
                      className="h-8 gap-1.5 text-xs"
                      onClick={() => onMarkSent(item)}
                    >
                      <Send className="h-3.5 w-3.5" />
                      Marquer envoyé (+relance)
                      <RippleButtonRipples />
                    </RippleButton>
                  )}
                </div>
              </div>

              {/* Message Templates (Animate UI Tabs) */}
              <div className="rounded-lg border bg-card p-3">
                <Tabs defaultValue={msgList[0]?.key}>
                  <TabsList className="h-auto w-full flex-wrap justify-start gap-1">
                    {msgList.map((m) => (
                      <TabsTrigger key={m.key} value={m.key} className="flex-none px-2.5 py-1 text-xs">
                        {m.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  <TabsContents>
                    {msgList.map((m) => (
                      <TabsContent key={m.key} value={m.key} className="mt-3 space-y-2">
                        {m.subject && (
                          <div className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2.5 py-1.5 text-xs">
                            <span className="truncate font-medium">Objet : {m.subject}</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 gap-1 px-2 text-[11px]"
                              onClick={() => copyText(m.subject, "Objet copié !")}
                            >
                              <Copy className="h-3 w-3" />
                              Objet
                            </Button>
                          </div>
                        )}
                        <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-md border bg-background p-3 font-sans text-xs leading-relaxed text-foreground/90">
                          {m.body || "Aucun message généré."}
                        </pre>
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1.5 text-xs"
                            onClick={() => copyText(m.body || "", "Message copié !")}
                          >
                            <Copy className="h-3 w-3" />
                            Copier le message
                          </Button>
                        </div>
                      </TabsContent>
                    ))}
                  </TabsContents>
                </Tabs>
              </div>

              {/* Notes */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Notes personnelles, contexte d'échange, prochaines étapes..."
                  rows={2}
                  className="flex-1 rounded-md border bg-background px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-ring"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => onSaveNotes(item, notes)}
                >
                  <Check className="h-3.5 w-3.5" />
                  Enregistrer notes
                </Button>
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </Card>
    </motion.div>
  );
});
