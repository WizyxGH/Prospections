import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/animate-ui/components/radix/switch";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import {
  requestPushPermission,
  saveNotificationSettingsApi,
  sendPushTestApi,
  subscribeToPushApi,
  unsubscribeFromPushApi,
} from "@/lib/api";
import type { NotificationSettings } from "@/types";

const NOTIF_CONTRACTS = [
  { key: "freelance", label: "Freelance" },
  { key: "cdi", label: "CDI" },
  { key: "cdd", label: "CDD" },
  { key: "interim", label: "Intérim" },
  { key: "alternance", label: "Alternance" },
];

interface NotificationsSettingsPageProps {
  initialNotifs: NotificationSettings;
}

export function NotificationsSettingsPage({ initialNotifs }: NotificationsSettingsPageProps) {
  const [pushEnabled, setPushEnabled] = useState(Boolean(initialNotifs.push_enabled));
  const [soundEnabled, setSoundEnabled] = useState(initialNotifs.sound_enabled !== false);
  const [minScore, setMinScore] = useState<number>(initialNotifs.min_score ?? 60);
  const [frequency, setFrequency] = useState<NotificationSettings["alert_frequency"]>(
    initialNotifs.alert_frequency || "instant"
  );
  const [quietEnabled, setQuietEnabled] = useState(Boolean(initialNotifs.quiet_hours_enabled));
  const [quietStart, setQuietStart] = useState(initialNotifs.quiet_hours_start || "22:00");
  const [quietEnd, setQuietEnd] = useState(initialNotifs.quiet_hours_end || "08:00");
  const [newOnly, setNewOnly] = useState(initialNotifs.new_only !== false);
  const [contracts, setContracts] = useState<string[]>(
    initialNotifs.contracts?.length ? initialNotifs.contracts : ["freelance", "cdi", "cdd"]
  );

  const toggleContract = (key: string) => {
    setContracts((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const handleTogglePush = async (checked: boolean) => {
    if (checked) {
      try {
        const granted = await requestPushPermission();
        if (!granted) {
          toast.error("Autorisez les notifications dans les paramètres du navigateur, puis rechargez cette page.");
          setPushEnabled(false);
          return;
        }
      } catch {
        toast.error("Impossible de demander l'autorisation de notification.");
        setPushEnabled(false);
        return;
      }
    }
    setPushEnabled(checked);
  };

  const handleSave = async () => {
    try {
      if (pushEnabled) await subscribeToPushApi();
      const result = await saveNotificationSettingsApi({
        notifications: {
          push_enabled: pushEnabled,
          min_score: minScore,
          alert_frequency: frequency,
          sound_enabled: soundEnabled,
          quiet_hours_enabled: quietEnabled,
          quiet_hours_start: quietStart,
          quiet_hours_end: quietEnd,
          new_only: newOnly,
          contracts,
        },
      });
      if (!result.ok) throw new Error("Préférences non enregistrées.");
      if (!pushEnabled) await unsubscribeFromPushApi();
      toast.success("Préférences de notifications enregistrées !");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erreur lors de l'enregistrement");
    }
  };

  const handleTest = async () => {
    if (!pushEnabled) {
      toast.error("Activez et enregistrez d'abord les notifications push.");
      return;
    }
    try {
      const result = await sendPushTestApi();
      if (result.sent > 0) toast.success("Notification push envoyée !");
      else toast.error("Aucun abonnement push n'a reçu la notification.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Échec de l'envoi de la notification push.");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Notifications Push</CardTitle>
        <CardDescription className="text-xs">
          Recevez une notification système quand une collecte automatique découvre une annonce correspondant à une alerte activée.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {"Notification" in window && Notification.permission === "denied" && (
          <p className="text-xs text-destructive" role="alert">
            Les notifications sont bloquées pour ce site. Autorisez-les dans les paramètres du navigateur, puis rechargez la page.
          </p>
        )}
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-sm font-medium">Activer les notifications push</div>
            <div className="text-xs text-muted-foreground">
              Notifications Web Push lors des collectes automatiques
            </div>
          </div>
          <Switch checked={pushEnabled} onCheckedChange={handleTogglePush} />
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-sm font-medium">Son de notification</div>
            <div className="text-xs text-muted-foreground">
              Émettre un signal sonore lors des alertes importantes
            </div>
          </div>
          <Switch checked={soundEnabled} onCheckedChange={setSoundEnabled} />
        </div>

        <div className="flex items-center justify-between gap-4 border-t pt-4">
          <div className="space-y-0.5">
            <div className="text-sm font-medium">Nouvelles annonces uniquement</div>
            <div className="text-xs text-muted-foreground">
              Ne pas re-notifier les offres déjà vues ou déjà en base
            </div>
          </div>
          <Switch checked={newOnly} onCheckedChange={setNewOnly} />
        </div>

        <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm font-medium">
              <span>Score minimum</span>
              <Badge variant="secondary">{minScore}+</Badge>
            </div>
            <Slider min={0} max={95} step={5} value={[minScore]} onValueChange={(v) => setMinScore(v[0] ?? 60)} />
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium">Fréquence d&apos;envoi</label>
            <select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as NotificationSettings["alert_frequency"])}
              className="h-9 w-full rounded-md border bg-background px-2.5 text-xs"
            >
              <option value="instant">Instantanée (dès qu&apos;une offre sort)</option>
              <option value="daily">Résumé quotidien</option>
              <option value="weekly">Résumé hebdomadaire</option>
            </select>
          </div>
        </div>

        <div className="space-y-2 border-t pt-4">
          <div className="text-sm font-medium">Contrats notifiés</div>
          <div className="flex flex-wrap gap-3">
            {NOTIF_CONTRACTS.map((ct) => (
              <label key={ct.key} className="flex cursor-pointer items-center gap-1.5 text-xs">
                <Checkbox checked={contracts.includes(ct.key)} onCheckedChange={() => toggleContract(ct.key)} />
                <span>{ct.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-3 border-t pt-4">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-sm font-medium">Heures calmes (Ne pas déranger)</div>
              <div className="text-xs text-muted-foreground">
                Mettre les notifications en pause sur cette plage horaire
              </div>
            </div>
            <Switch checked={quietEnabled} onCheckedChange={setQuietEnabled} />
          </div>
          {quietEnabled && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">De</span>
              <input
                type="time"
                value={quietStart}
                onChange={(e) => setQuietStart(e.target.value)}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              />
              <span className="text-muted-foreground">à</span>
              <input
                type="time"
                value={quietEnd}
                onChange={(e) => setQuietEnd(e.target.value)}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
          <Button type="button" variant="outline" size="sm" onClick={handleTest}>
            Tester la notification push
          </Button>
          <RippleButton type="button" size="sm" onClick={handleSave}>
            Enregistrer les préférences
            <RippleButtonRipples />
          </RippleButton>
        </div>
      </CardContent>
    </Card>
  );
}
