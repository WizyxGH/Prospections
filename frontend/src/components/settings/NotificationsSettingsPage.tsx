import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/animate-ui/components/radix/switch";
import { RippleButton, RippleButtonRipples } from "@/components/animate-ui/components/buttons/ripple";
import { requestPushPermission, saveNotificationSettingsApi, sendSystemNotification } from "@/lib/api";
import type { NotificationSettings } from "@/types";

interface NotificationsSettingsPageProps {
  initialNotifs: NotificationSettings;
}

export function NotificationsSettingsPage({ initialNotifs }: NotificationsSettingsPageProps) {
  const [pushEnabled, setPushEnabled] = useState(Boolean(initialNotifs.push_enabled));
  const [soundEnabled, setSoundEnabled] = useState(initialNotifs.sound_enabled !== false);

  const handleTogglePush = async (checked: boolean) => {
    if (checked) {
      const granted = await requestPushPermission();
      if (!granted && "Notification" in window && Notification.permission === "denied") {
        toast.error("Notifications bloquées par le navigateur.");
        setPushEnabled(false);
        return;
      }
    }
    setPushEnabled(checked);
  };

  const handleSave = async () => {
    try {
      await saveNotificationSettingsApi({
        notifications: {
          push_enabled: pushEnabled,
          min_score: initialNotifs.min_score ?? 60,
          alert_frequency: "instant",
          sound_enabled: soundEnabled,
        },
      });
      toast.success("Préférences de notifications enregistrées !");
    } catch {
      toast.error("Erreur lors de l'enregistrement");
    }
  };

  const handleTest = async () => {
    if (!("Notification" in window)) {
      toast.error("Ce navigateur ne prend pas en charge les notifications.");
      return;
    }
    if (Notification.permission !== "granted") {
      const granted = await requestPushPermission();
      if (!granted) {
        toast.error("Autorisation requise pour tester les notifications.");
        return;
      }
    }
    const sent = await sendSystemNotification("Nouvelle opportunité détectée", {
      body: "Une nouvelle annonce correspond à votre alerte de recherche.",
      icon: "/favicon.ico",
      badge: "/favicon.ico",
      tag: "radar-test",
      data: { url: "/" },
    });
    if (sent) toast.success("Notification de test envoyée !");
    else toast.error("Impossible d'afficher la notification système.");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Notifications Push</CardTitle>
        <CardDescription className="text-xs">
          Recevez une alerte système dès qu&apos;une nouvelle offre correspond à vos alertes de recherche.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-sm font-medium">Activer les notifications push</div>
            <div className="text-xs text-muted-foreground">
              Notifications natives bureau et mobile via Service Worker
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

        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
          <Button type="button" variant="outline" size="sm" onClick={handleTest}>
            Tester la notification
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
