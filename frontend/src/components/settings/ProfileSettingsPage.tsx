import { useState } from "react";
import { RotateCcw, Save, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/animate-ui/components/radix/switch";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import { restoreOfferApi, saveProfileSettingsApi, unblockCompanyApi } from "@/lib/api";
import { formatFrenchDate } from "@/lib/radar";
import type { RecommendationsData, UserProfile } from "@/types";

export const DEFAULT_PROFILE: UserProfile = {
  education_level: "bac_3",
  diplomas: [],
  licenses: [],
  languages: ["Français"],
  skills: [],
  certifications: [],
  has_portfolio: false,
  excluded_keywords: [],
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

function parseCsvList(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const clean = part.trim().replace(/\s+/g, " ");
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

interface ProfileSettingsPageProps {
  initialProfile: UserProfile;
  recs: RecommendationsData;
  onProfileSaved: (profile: UserProfile) => void;
  onRefreshAll: () => Promise<void>;
  onOffersChanged: () => void;
}

export function ProfileSettingsPage({
  initialProfile,
  recs,
  onProfileSaved,
  onRefreshAll,
  onOffersChanged,
}: ProfileSettingsPageProps) {
  const [profile, setProfile] = useState<UserProfile>(initialProfile);
  const [diplomasInput, setDiplomasInput] = useState((initialProfile.diplomas || []).join(", "));
  const [skillsInput, setSkillsInput] = useState((initialProfile.skills || []).join(", "));
  const [certsInput, setCertsInput] = useState((initialProfile.certifications || []).join(", "));
  const [excludedInput, setExcludedInput] = useState((initialProfile.excluded_keywords || []).join(", "));
  const [saving, setSaving] = useState(false);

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
      const payload: UserProfile = {
        ...profile,
        experience_years: Math.max(0, Math.min(60, Number(profile.experience_years) || 0)),
        diplomas: parseCsvList(diplomasInput),
        skills: parseCsvList(skillsInput),
        certifications: parseCsvList(certsInput),
        excluded_keywords: parseCsvList(excludedInput),
        pitch: (profile.pitch || "").trim(),
      };
      const res = await saveProfileSettingsApi(payload);
      setProfile(payload);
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
              <label className="text-xs font-medium">Diplômes obtenus (séparés par des virgules)</label>
              <Input
                value={diplomasInput}
                onChange={(e) => setDiplomasInput(e.target.value)}
                placeholder="Ex: Licence Communication, BTS Design..."
                className="text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Certifications & habilitations</label>
              <Input
                value={certsInput}
                onChange={(e) => setCertsInput(e.target.value)}
                placeholder="Ex: CQP ASA, SST, TOEIC, Google Ads..."
                className="text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Compétences & outils maîtrisés</label>
              <Input
                value={skillsInput}
                onChange={(e) => setSkillsInput(e.target.value)}
                placeholder="Ex: Figma, Design System, Copywriting..."
                className="text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Contraintes ou mots-clés à pénaliser</label>
              <Input
                value={excludedInput}
                onChange={(e) => setExcludedInput(e.target.value)}
                placeholder="Ex: travail de nuit, port de charges..."
                className="text-xs"
              />
            </div>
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
              <div className="text-xs font-semibold">Langues parlées</div>
              <div className="flex flex-wrap gap-3">
                {LANGUAGE_OPTIONS.map((lg) => (
                  <label key={lg} className="flex cursor-pointer items-center gap-1.5 text-xs">
                    <Checkbox
                      checked={(profile.languages || []).includes(lg)}
                      onCheckedChange={() => toggleList("languages", lg)}
                    />
                    <span>{lg}</span>
                  </label>
                ))}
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
                    {o.company || "Entreprise"}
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
