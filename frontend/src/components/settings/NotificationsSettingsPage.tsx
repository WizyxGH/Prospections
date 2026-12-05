import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/animate-ui/components/radix/switch";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import {
  requestPushPermission,
  saveNotificationSettingsApi,
  sendEmailTestApi,
  sendPushTestApi,
  subscribeToPushApi,
  unsubscribeFromPushApi,
} from "@/lib/api";
import type { NotificationSettings } from "@/types";

interface NotificationsSettingsPageProps {
  initialNotifs: NotificationSettings;
}

export function NotificationsSettingsPage({ initialNotifs }: NotificationsSettingsPageProps) {
  const [pushEnabled, setPushEnabled] = useState(Boolean(initialNotifs.push_enabled));
  const [emailEnabled, setEmailEnabled] = useState(Boolean(initialNotifs.email_enabled));
  const [emailTo, setEmailTo] = useState(initialNotifs.email_to || "");
  const [soundEnabled, setSoundEnabled] = useState(initialNotifs.sound_enabled !== false);
  const [quietEnabled, setQuietEnabled] = useState(Boolean(initialNotifs.quiet_hours_enabled));
  const [quietStart, setQuietStart] = useState(initialNotifs.quiet_hours_start || "22:00");
  const [quietEnd, setQuietEnd] = useState(initialNotifs.quiet_hours_end || "08:00");
  const [newOnly, setNewOnly] = useState(initialNotifs.new_only !== false);
  const [favoriteExpiredEnabled, setFavoriteExpiredEnabled] = useState(initialNotifs.favorite_expired_enabled !== false);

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
    const cleanEmail = emailTo.trim();
    if (emailEnabled && (!cleanEmail || !cleanEmail.includes("@"))) {
      toast.error("Renseignez une adresse e-mail valide pour activer les alertes par e-mail.");
      return;
    }
    try {
      if (pushEnabled) await subscribeToPushApi();
      const result = await saveNotificationSettingsApi({
        notifications: {
          push_enabled: pushEnabled,
          email_enabled: emailEnabled,
          email_to: cleanEmail,
          min_score: initialNotifs.min_score ?? 60,
          alert_frequency: initialNotifs.alert_frequency || "instant",
          sound_enabled: soundEnabled,
          quiet_hours_enabled: quietEnabled,
          quiet_hours_start: quietStart,
          quiet_hours_end: quietEnd,
          new_only: newOnly,
          favorite_expired_enabled: favoriteExpiredEnabled,
        },
      });
      if (!result.ok) throw new Error("Préférences non enregistrées.");
      if (!pushEnabled) await unsubscribeFromPushApi();
      toast.success("Préférences de notifications enregistrées !");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erreur lors de l'enregistrement");
    }
  };

  const handleTestEmail = async () => {
    const cleanEmail = emailTo.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      toast.error("Renseignez d'abord une adresse e-mail valide.");
      return;
    }
    try {
      const result = await sendEmailTestApi(cleanEmail);
      if (result.sent) toast.success(`E-mail de test envoyé à ${cleanEmail} !`);
      else toast.error("L'e-mail de test n'a pas pu être envoyé.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Échec de l'envoi de l'e-mail de test.");
    }
  };

  const handleTest = async () => {
    if (!pushEnabled) {
      toast.error("Activez et enregistrez d'abord les notifications push.");
      return;
    }
    try {
      const granted = await requestPushPermission();
      if (!granted) {
        toast.error("Autorisez les notifications dans les paramètres du navigateur, puis rechargez cette page.");
        return;
      }
      await subscribeToPushApi();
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

        <div className="space-y-3 border-t pt-4">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-sm font-medium">Activer les alertes par e-mail</div>
              <div className="text-xs text-muted-foreground">
                Recevoir un récapitulatif par e-mail lors des collectes automatiques (via Resend)
              </div>
            </div>
            <Switch checked={emailEnabled} onCheckedChange={setEmailEnabled} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="email"
              value={emailTo}
              onChange={(e) => setEmailTo(e.target.value)}
              placeholder="vous@exemple.fr"
              className="h-8 max-w-xs text-xs"
            />
            <Button type="button" variant="outline" size="sm" onClick={handleTestEmail}>
              Tester l&apos;e-mail
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t pt-4">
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

        <div className="flex items-center justify-between gap-4 border-t pt-4">
          <div className="space-y-0.5">
            <div className="text-sm font-medium">Favoris expirés</div>
            <div className="text-xs text-muted-foreground">
              Me prévenir lorsqu&apos;une annonce enregistrée en favori n&apos;est plus disponible
            </div>
          </div>
          <Switch checked={favoriteExpiredEnabled} onCheckedChange={setFavoriteExpiredEnabled} />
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
