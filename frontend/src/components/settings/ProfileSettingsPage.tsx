import { useEffect, useMemo, useState } from "react";
import { RotateCcw, Save, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { KeywordTagsInput, parseKeywordTags } from "@/components/ui/keyword-tags-input";
import { Switch } from "@/components/animate-ui/components/radix/switch";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import { restoreOfferApi, saveProfileSettingsApi, unblockCompanyApi } from "@/lib/api";
import { cleanCompanyName, findExcludedOfferMatches, formatFrenchDate } from "@/lib/radar";
import type { Offer, RecommendationsData, UserProfile } from "@/types";

export const DEFAULT_PROFILE: UserProfile = {
  education_level: "bac_3",
  diplomas: [],
  licenses: [],
  languages: ["Français"],
  language_levels: { Français: "Natif" },
  skills: [],
  certifications: [],
  has_portfolio: false,
  excluded_keywords: [],
  excluded_companies: [],
  exclude_companies_completely: false,
  experience_years: 0,
  experience_level: "mid",
  pitch: "",
};

const LICENSE_OPTIONS = [
  "Permis B",
  "Véhiculé",
  "Permis A / Moto",
  "Permis C / Poids lourd",
  "CACES",
];

const LANGUAGE_OPTIONS = ["Français", "Anglais", "Espagnol", "Italien", "Allemand"];
const LANGUAGE_LEVEL_OPTIONS = [
  { value: "A1", label: "A1 · Débutant" },
  { value: "A2", label: "A2 · Élémentaire" },
  { value: "B1", label: "B1 · Intermédiaire" },
  { value: "B2", label: "B2 · Avancé" },
  { value: "C1", label: "C1 · Courant" },
  { value: "C2", label: "C2 · Maîtrise" },
  { value: "Natif", label: "Natif" },
];

interface ProfileSettingsPageProps {
  initialProfile: UserProfile;
  recs: RecommendationsData;
  rawOffers?: Offer[];
  onOpenOffer?: (offer: Offer) => void;
  onProfileSaved: (profile: UserProfile) => void;
  onRefreshAll: () => Promise<void>;
  onOffersChanged: () => void;
}

export function ProfileSettingsPage({
  initialProfile,
  recs,
  rawOffers = [],
  onOpenOffer,
  onProfileSaved,
  onRefreshAll,
  onOffersChanged,
}: ProfileSettingsPageProps) {
  const [profile, setProfile] = useState<UserProfile>(initialProfile);
  const [diplomasInput, setDiplomasInput] = useState((initialProfile.diplomas || []).join(", "));
  const [skillsInput, setSkillsInput] = useState((initialProfile.skills || []).join(", "));
  const [certsInput, setCertsInput] = useState((initialProfile.certifications || []).join(", "));
  const [excludedInput, setExcludedInput] = useState((initialProfile.excluded_keywords || []).join(", "));
  const [excludedCompaniesInput, setExcludedCompaniesInput] = useState((initialProfile.excluded_companies || []).join(", "));
  const [showExcludedOffers, setShowExcludedOffers] = useState(false);
  const [saving, setSaving] = useState(false);

  const excludedTerms = useMemo(() => parseKeywordTags(excludedCompaniesInput), [excludedCompaniesInput]);
  const excludedMatches = useMemo(
    () => findExcludedOfferMatches(rawOffers, excludedTerms),
    [rawOffers, excludedTerms]
  );

  useEffect(() => {
    setProfile(initialProfile);
    setDiplomasInput((initialProfile.diplomas || []).join(", "));
    setSkillsInput((initialProfile.skills || []).join(", "));
    setCertsInput((initialProfile.certifications || []).join(", "));
    setExcludedInput((initialProfile.excluded_keywords || []).join(", "));
    setExcludedCompaniesInput((initialProfile.excluded_companies || []).join(", "));
  }, [initialProfile]);

  const toggleList = (key: "licenses" | "languages", val: string) => {
    setProfile((prev) => {
      const current = prev[key] || [];
      const next = current.includes(val) ? current.filter((x) => x !== val) : [...current, val];
      return { ...prev, [key]: next };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const homeAddress = (profile.home_address || "").trim();
      let homeLat = profile.home_lat ?? null;
      let homeLng = profile.home_lng ?? null;
      if (!homeAddress) {
        homeLat = null;
        homeLng = null;
      } else if (
        homeAddress !== (initialProfile.home_address || "").trim() ||
        homeLat == null ||
        homeLng == null
      ) {
        try {
          const geoRes = await fetch(
            `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(homeAddress)}&limit=1`
          );
          if (geoRes.ok) {
            const geoJson = await geoRes.json();
            const coords = geoJson?.features?.[0]?.geometry?.coordinates;
            if (Array.isArray(coords) && coords.length >= 2) {
              homeLng = Number(coords[0]);
              homeLat = Number(coords[1]);
            }
          }
        } catch {
          // Géocodage optionnel : ne pas bloquer la sauvegarde du profil
        }
      }

      const payload: UserProfile = {
        ...profile,
        home_address: homeAddress,
        home_lat: homeLat,
        home_lng: homeLng,
        experience_years: Math.max(0, Math.min(60, Number(profile.experience_years) || 0)),
        diplomas: parseKeywordTags(diplomasInput),
        skills: parseKeywordTags(skillsInput),
        certifications: parseKeywordTags(certsInput),
        excluded_keywords: parseKeywordTags(excludedInput),
        excluded_companies: parseKeywordTags(excludedCompaniesInput),
        exclude_companies_completely: Boolean(profile.exclude_companies_completely),
        pitch: (profile.pitch || "").trim(),
      };
      const res = await saveProfileSettingsApi(payload);
      if (res && res.ok === false) {
        throw new Error("Sauvegarde refusée par le serveur");
      }
      setProfile(payload);
      setDiplomasInput(payload.diplomas.join(", "));
      setSkillsInput(payload.skills.join(", "));
      setCertsInput(payload.certifications.join(", "));
      setExcludedInput(payload.excluded_keywords.join(", "));
      setExcludedCompaniesInput((payload.excluded_companies || []).join(", "));
      onProfileSaved(payload);
      toast.success(
        res?.rescored
          ? `Profil enregistré ! Pertinence recalculée sur ${res.rescored} offres.`
          : "Profil enregistré !"
      );
      onOffersChanged();
    } catch {
      toast.error("Erreur lors de l'enregistrement du profil");
    } finally {
      setSaving(false);
    }
  };

  const handleUnblockCompany = async (company: string) => {
    await unblockCompanyApi(company);
    toast.success(`Entreprise "${company}" débloquée`);
    await onRefreshAll();
    onOffersChanged();
  };

  const handleRestoreOffer = async (url: string) => {
    await restoreOfferApi(url);
    toast.success("Offre restaurée dans le flux");
    await onRefreshAll();
    onOffersChanged();
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Qualifications, diplômes & permis</CardTitle>
          <CardDescription className="text-xs">
            Ces informations ajustent automatiquement la pertinence des offres selon vos prérequis réels.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Niveau d&apos;études le plus élevé</label>
              <select
                value={profile.education_level}
                onChange={(e) =>
                  setProfile((p) => ({
                    ...p,
                    education_level: e.target.value as UserProfile["education_level"],
                  }))
                }
                className="h-9 w-full rounded-md border bg-background px-2.5 text-xs"
              >
                <option value="sans_diplome">Sans diplôme</option>
                <option value="cap_bep">CAP / BEP</option>
                <option value="bac">Baccalauréat</option>
                <option value="bac_2">Bac +2 (BTS, DUT)</option>
                <option value="bac_3">Bac +3 (Licence, Bachelor)</option>
                <option value="bac_5">Bac +5 et plus (Master, Ingénieur)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Années d&apos;expérience</label>
              <Input
                type="number"
                min={0}
                max={60}
                value={profile.experience_years}
                onChange={(e) =>
                  setProfile((p) => ({ ...p, experience_years: Math.max(0, Number(e.target.value) || 0) }))
                }
                className="text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Niveau d&apos;expérience</label>
              <select
                value={profile.experience_level}
                onChange={(e) =>
                  setProfile((p) => ({
                    ...p,
                    experience_level: e.target.value as UserProfile["experience_level"],
                  }))
                }
                className="h-9 w-full rounded-md border bg-background px-2.5 text-xs"
              >
                <option value="junior">Junior (0 - 2 ans)</option>
                <option value="mid">Intermédiaire / Confirmé (2 - 5 ans)</option>
                <option value="senior">Senior / Lead (5+ ans)</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Diplômes obtenus</label>
              <KeywordTagsInput
                value={diplomasInput}
                onChange={setDiplomasInput}
                placeholder="Ex: Licence Communication, BTS Design..."
                helperText="Appuyez sur Entrée ou virgule pour ajouter un diplôme"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Certifications & habilitations</label>
              <KeywordTagsInput
                value={certsInput}
                onChange={setCertsInput}
                placeholder="Ex: CQP ASA, SST, TOEIC, Google Ads..."
                helperText="Appuyez sur Entrée ou virgule pour ajouter une certification"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Compétences & outils maîtrisés</label>
              <KeywordTagsInput
                value={skillsInput}
                onChange={setSkillsInput}
                placeholder="Ex: Figma, Design System, Copywriting..."
                helperText="Appuyez sur Entrée ou virgule pour ajouter une compétence"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Contraintes ou mots-clés à pénaliser</label>
              <KeywordTagsInput
                value={excludedInput}
                onChange={setExcludedInput}
                placeholder="Ex: travail de nuit, port de charges..."
                helperText="Appuyez sur Entrée ou virgule pour ajouter un mot-clé"
              />
            </div>
          </div>

          <div className="space-y-2.5 rounded-lg border bg-muted/20 p-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">
                Entreprises, secteurs ou valeurs à écarter
              </label>
              <KeywordTagsInput
                value={excludedCompaniesInput}
                onChange={setExcludedCompaniesInput}
                placeholder="Ex: tabac, vape, cigarette électronique, Philip Morris..."
                helperText="Applique un fort malus (-50 pts) si le nom d'entreprise, secteur ou texte contient l'un de ces termes"
              />
            </div>
            <div className="flex items-center justify-between border-t pt-2">
              <div className="space-y-0.5">
                <div className="text-xs font-medium">Exclure complètement ces annonces</div>
                <div className="text-[11px] text-muted-foreground">
                  Masque totalement les offres correspondantes au lieu d&apos;appliquer seulement un malus
                </div>
              </div>
              <Switch
                checked={Boolean(profile.exclude_companies_completely)}
                onCheckedChange={(v) => setProfile((prev) => ({ ...prev, exclude_companies_completely: v }))}
              />
            </div>
            {excludedTerms.length > 0 && (
              <div className="space-y-2 border-t pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <Badge variant={excludedMatches.length > 0 ? "destructive" : "secondary"}>
                      {excludedMatches.length} annonce{excludedMatches.length > 1 ? "s" : ""} {profile.exclude_companies_completely ? "exclue" : "pénalisée"}{excludedMatches.length > 1 ? "s" : ""}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      sur {rawOffers.length} offres chargées
                    </span>
                  </div>
                  {excludedMatches.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => setShowExcludedOffers((v) => !v)}
                    >
                      {showExcludedOffers ? "Masquer la liste" : `Voir les ${excludedMatches.length} annonce${excludedMatches.length > 1 ? "s" : ""}`}
                    </Button>
                  )}
                </div>
                {showExcludedOffers && excludedMatches.length > 0 && (
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {excludedMatches.map(({ offer, matchedTerms }) => (
                      <div
                        key={offer.url}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="truncate font-medium text-foreground">
                            {offer.title || "Offre d'emploi"}
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {cleanCompanyName(offer.company) || "Entreprise non précisée"}
                            {offer.location ? ` · ${offer.location}` : ""}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {matchedTerms.map((term) => (
                            <Badge key={term} variant="outline" className="text-[10px]">
                              {term}
                            </Badge>
                          ))}
                          {onOpenOffer && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-[11px]"
                              onClick={() => onOpenOffer(offer)}
                            >
                              Ouvrir
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
              <div className="text-xs font-semibold">Permis & mobilité</div>
              <div className="flex flex-wrap gap-3">
                {LICENSE_OPTIONS.map((lic) => (
                  <label key={lic} className="flex cursor-pointer items-center gap-1.5 text-xs">
                    <Checkbox
                      checked={(profile.licenses || []).includes(lic)}
                      onCheckedChange={() => toggleList("licenses", lic)}
                    />
                    <span>{lic}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
              <div className="text-xs font-semibold">Langues parlées &amp; niveau</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {LANGUAGE_OPTIONS.map((lg) => {
                  const active = (profile.languages || []).includes(lg);
                  const level = profile.language_levels?.[lg] || (lg === "Français" ? "Natif" : "B2");
                  return (
                    <div key={lg} className="flex items-center justify-between gap-2 rounded border bg-background/60 px-2 py-1.5">
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                        <Checkbox
                          checked={active}
                          onCheckedChange={() => {
                            toggleList("languages", lg);
                            setProfile((prev) => {
                              const nextLevels = { ...(prev.language_levels || {}) };
                              if (!active && !nextLevels[lg]) {
                                nextLevels[lg] = lg === "Français" ? "Natif" : "B2";
                              }
                              return { ...prev, language_levels: nextLevels };
                            });
                          }}
                        />
                        <span>{lg}</span>
                      </label>
                      {active && (
                        <select
                          aria-label={`Niveau en ${lg}`}
                          value={level}
                          onChange={(e) =>
                            setProfile((prev) => ({
                              ...prev,
                              language_levels: { ...(prev.language_levels || {}), [lg]: e.target.value },
                            }))
                          }
                          className="h-7 rounded border bg-background px-1.5 text-[11px]"
                        >
                          {LANGUAGE_LEVEL_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border bg-muted/20 px-3 py-2.5">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold">Portfolio / Book disponible</div>
              <div className="text-[11px] text-muted-foreground">
                Valorise les annonces demandant un book ou portfolio
              </div>
            </div>
            <Switch
              checked={profile.has_portfolio}
              onCheckedChange={(checked) => setProfile((p) => ({ ...p, has_portfolio: checked }))}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium">Adresse du domicile (pour estimer le temps de trajet)</label>
            <input
              type="text"
              value={profile.home_address || ""}
              onChange={(e) =>
                setProfile((p) => ({
                  ...p,
                  home_address: e.target.value,
                  home_lat: null,
                  home_lng: null,
                }))
              }
              placeholder="Ex: 15 Avenue Jean Médecin, 06000 Nice"
              className="h-9 w-full rounded-md border bg-background px-3 text-xs outline-none focus:ring-2 focus:ring-ring"
            />
            <p className="text-[11px] text-muted-foreground">
              {profile.home_lat != null && profile.home_lng != null
                ? "Adresse géolocalisée : vous pouvez maintenant choisir un plafond dans le filtre « Trajet transports » sur la page Recherche (désactivé par défaut)."
                : "Géolocalisée automatiquement à l'enregistrement. Utilisée uniquement lorsque vous activez le filtre « Trajet transports » et que l'adresse exacte de l'offre est connue."}
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium">Pitch / Présentation courte (optionnel)</label>
            <textarea
              rows={3}
              value={profile.pitch}
              onChange={(e) => setProfile((p) => ({ ...p, pitch: e.target.value }))}
              placeholder="Ex: Designer UI/UX & Product, spécialisé Design System et prototypage Figma..."
              className="w-full rounded-md border bg-background px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="flex justify-end border-t pt-4">
            <RippleButton type="button" size="sm" disabled={saving} onClick={handleSave} className="gap-1.5">
              <Save className="h-3.5 w-3.5" />
              {saving ? "Recalcul en cours..." : "Enregistrer mon profil et recalculer la pertinence"}
              <RippleButtonRipples />
            </RippleButton>
          </div>
        </CardContent>
      </Card>

      {(recs.disliked_companies.length > 0 || recs.dismissed_offers.length > 0) && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Exclusions & annonces écartées</CardTitle>
            <CardDescription className="text-xs">
              Débloquez une entreprise ou restaurez une annonce que vous aviez écartée.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {recs.disliked_companies.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {recs.disliked_companies.map((comp) => (
                  <Badge key={comp} variant="secondary" className="gap-1.5 py-1 pl-2.5 pr-1.5 text-xs">
                    {comp}
                    <button
                      type="button"
                      onClick={() => handleUnblockCompany(comp)}
                      className="rounded-full p-0.5 hover:bg-background"
                      title={`Débloquer ${comp}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            )}
            {recs.dismissed_offers.slice(-5).reverse().map((o) => (
              <div
                key={o.url}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-medium text-foreground">{o.title || "Offre d'emploi"}</div>
                  <div className="text-muted-foreground">
                    {o.company || "Entreprise non précisée"}
                    {o.dismissed_at && ` · Écartée le ${formatFrenchDate(o.dismissed_at)}`}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 text-xs"
                  onClick={() => handleRestoreOffer(o.url)}
                >
                  <RotateCcw className="h-3 w-3" />
                  Restaurer
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
