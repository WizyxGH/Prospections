/**
 * RADAR — GESTION DES PARAMÈTRES (RECOMMANDATIONS & NOTIFICATIONS)
 */

let settingsData = {
  notifications: {
    push_enabled: false,
    min_score: 70,
    alert_frequency: "instant",
    sound_enabled: true
  }
};

let recommendationsData = {
  disliked_companies: [],
  disliked_keywords: [],
  disliked_categories: [],
  dismissed_offers: []
};

function initSettings() {
  const btnSubRecs = $("subtab-btn-recs");
  const btnSubNotifs = $("subtab-btn-notifs");
  const panelRecs = $("settings-panel-recs");
  const panelNotifs = $("settings-panel-notifs");

  if (btnSubRecs && btnSubNotifs) {
    btnSubRecs.addEventListener("click", () => {
      btnSubRecs.classList.add("active");
      btnSubNotifs.classList.remove("active");
      if (panelRecs) panelRecs.classList.add("active");
      if (panelNotifs) panelNotifs.classList.remove("active");
      loadRecommendationsSettings();
    });

    btnSubNotifs.addEventListener("click", () => {
      btnSubNotifs.classList.add("active");
      btnSubRecs.classList.remove("active");
      if (panelNotifs) panelNotifs.classList.add("active");
      if (panelRecs) panelRecs.classList.remove("active");
      loadNotificationsSettings();
    });
  }

  // Bindings Notifications
  const pushToggle = $("notif-push-toggle");
  if (pushToggle) {
    pushToggle.addEventListener("change", async (e) => {
      if (e.target.checked) {
        const ok = await requestPushPermission();
        if (!ok) {
          e.target.checked = false;
        }
      }
    });
  }

  const scoreSlider = $("notif-score-slider");
  const scoreVal = $("notif-score-val");
  if (scoreSlider && scoreVal) {
    scoreSlider.addEventListener("input", () => {
      scoreVal.textContent = `${scoreSlider.value}+`;
    });
  }

  const btnSaveNotifs = $("btn-save-notifs");
  if (btnSaveNotifs) {
    btnSaveNotifs.addEventListener("click", saveNotificationsSettings);
  }

  const btnTestNotif = $("btn-test-notif");
  if (btnTestNotif) {
    btnTestNotif.addEventListener("click", sendTestNotification);
  }

  const btnResetRecs = $("btn-reset-recs");
  if (btnResetRecs) {
    btnResetRecs.addEventListener("click", resetAllRecommendations);
  }

  loadRecommendationsSettings();
  loadNotificationsSettings();
}

async function loadRecommendationsSettings() {
  try {
    const res = await fetch("/api/recommendations");
    if (!res.ok) return;
    recommendationsData = await res.json();
    renderRecommendationsUI();
  } catch (e) {
    console.error("Erreur chargement recommandations:", e);
  }
}

function renderRecommendationsUI() {
  // 1. Entreprises exclues
  const compContainer = $("recs-companies-container");
  if (compContainer) {
    compContainer.replaceChildren();
    const list = recommendationsData.disliked_companies || [];
    if (list.length === 0) {
      compContainer.append(el("span", { class: "settings-empty-hint" }, "Aucune entreprise masquée."));
    } else {
      list.forEach(comp => {
        const pill = el("span", { class: "settings-pill" },
          document.createTextNode(comp),
          el("button", {
            class: "settings-pill-remove",
            title: `Débloquer ${comp}`,
            onclick: () => unblockCompany(comp)
          }, "×")
        );
        compContainer.append(pill);
      });
    }
  }

  // 2. Mots-clés / Métiers pénalisés
  const kwContainer = $("recs-keywords-container");
  if (kwContainer) {
    kwContainer.replaceChildren();
    const list = recommendationsData.disliked_keywords || [];
    if (list.length === 0) {
      kwContainer.append(el("span", { class: "settings-empty-hint" }, "Aucun mot-clé pénalisé."));
    } else {
      list.forEach(kw => {
        const pill = el("span", { class: "settings-pill" },
          document.createTextNode(kw),
          el("button", {
            class: "settings-pill-remove",
            title: `Débloquer le critère "${kw}"`,
            onclick: () => unblockKeyword(kw)
          }, "×")
        );
        kwContainer.append(pill);
      });
    }
  }

  // 3. Annonces écartées
  const dismissedContainer = $("recs-dismissed-container");
  if (dismissedContainer) {
    dismissedContainer.replaceChildren();
    const list = recommendationsData.dismissed_offers || [];
    if (list.length === 0) {
      dismissedContainer.append(el("div", { class: "settings-empty-hint", style: "padding: 12px 0;" }, "Aucune annonce écartée. Lorsque vous cliquez sur « Je ne suis pas intéressé » sur une offre, elle apparaît ici et affine vos critères."));
    } else {
      list.slice().reverse().forEach(o => {
        const row = el("div", { class: "dismissed-offer-row" },
          el("div", { class: "dismissed-offer-info" },
            el("div", { class: "dismissed-offer-title" }, o.title || "Offre d'emploi"),
            el("div", { class: "dismissed-offer-meta" },
              el("span", {}, o.company || "Entreprise"),
              o.dismissed_at ? el("span", {}, `· Écartée le ${formatDateFr(o.dismissed_at)}`) : null
            )
          ),
          el("button", {
            class: "btn-restore-offer",
            onclick: () => restoreOffer(o.url)
          }, "Restaurer l'offre")
        );
        dismissedContainer.append(row);
      });
    }
  }

  const dismissedCount = $("recs-dismissed-count");
  if (dismissedCount) {
    dismissedCount.textContent = (recommendationsData.dismissed_offers || []).length;
  }
}

async function unblockCompany(company) {
  try {
    await fetch("/api/recommendations/unblock-company", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company })
    });
    showToast(`Entreprise "${company}" débloquée`);
    loadRecommendationsSettings();
    if (typeof loadStoredOffers === "function") loadStoredOffers();
  } catch (e) {
    showToast("Erreur lors du déblocage", false);
  }
}

async function unblockKeyword(keyword) {
  try {
    await fetch("/api/recommendations/unblock-keyword", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keyword })
    });
    showToast(`Critère "${keyword}" débloqué`);
    loadRecommendationsSettings();
    if (typeof loadStoredOffers === "function") loadStoredOffers();
  } catch (e) {
    showToast("Erreur lors du déblocage", false);
  }
}

async function restoreOffer(url) {
  try {
    await fetch("/api/recommendations/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url })
    });
    showToast("Offre restaurée dans le flux");
    loadRecommendationsSettings();
    if (typeof loadStoredOffers === "function") loadStoredOffers();
  } catch (e) {
    showToast("Erreur lors de la restauration", false);
  }
}

async function resetAllRecommendations() {
  if (!confirm("Voulez-vous vraiment réinitialiser tous vos critères d'exclusion et restaurer les annonces masquées ?")) {
    return;
  }
  try {
    await fetch("/api/recommendations/reset", { method: "POST" });
    showToast("Toutes les exclusions ont été réinitialisées");
    loadRecommendationsSettings();
    if (typeof loadStoredOffers === "function") loadStoredOffers();
  } catch (e) {
    showToast("Erreur lors de la réinitialisation", false);
  }
}

async function loadNotificationsSettings() {
  try {
    const res = await fetch("/api/settings");
    if (!res.ok) return;
    const data = await res.json();
    settingsData = data;

    const notifs = data.notifications || {};
    const pushToggle = $("notif-push-toggle");
    if (pushToggle) {
      pushToggle.checked = Boolean(notifs.push_enabled && ("Notification" in window) && Notification.permission === "granted");
    }

    const scoreSlider = $("notif-score-slider");
    const scoreVal = $("notif-score-val");
    if (scoreSlider && scoreVal) {
      scoreSlider.value = notifs.min_score || 70;
      scoreVal.textContent = `${scoreSlider.value}+`;
    }

    const soundToggle = $("notif-sound-toggle");
    if (soundToggle) {
      soundToggle.checked = notifs.sound_enabled !== false;
    }
  } catch (e) {
    console.error("Erreur chargement paramètres notifs:", e);
  }
}

async function saveNotificationsSettings() {
  const pushToggle = $("notif-push-toggle");
  const scoreSlider = $("notif-score-slider");
  const soundToggle = $("notif-sound-toggle");

  const payload = {
    notifications: {
      push_enabled: pushToggle ? pushToggle.checked : false,
      min_score: scoreSlider ? Number(scoreSlider.value) : 70,
      sound_enabled: soundToggle ? soundToggle.checked : true
    }
  };

  try {
    const res = await fetch("/api/settings/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      showToast("Préférences de notifications enregistrées !");
    }
  } catch (e) {
    showToast("Erreur lors de l'enregistrement", false);
  }
}

async function sendTestNotification() {
  if (!("Notification" in window)) {
    showToast("Ce navigateur ne prend pas en charge les notifications.", false);
    return;
  }
  if (Notification.permission !== "granted") {
    const granted = await requestPushPermission();
    if (granted) await triggerTestNotification();
  } else {
    await triggerTestNotification();
  }
}

async function triggerTestNotification() {
  const title = "Nouvelle opportunité qualifiée (Score 94/100)";
  const options = {
    body: "Product Designer Senior · Nice (CDI / Hybride)\nDétectée à l'instant sur le marché.",
    icon: "/favicon.ico",
    badge: "/favicon.ico",
    tag: "radar-test",
    data: { url: "/" }
  };

  const sent = await sendSystemNotification(title, options);
  if (sent) {
    showToast("Notification de test envoyée !");
  } else {
    showToast("Impossible d'afficher la notification système. Vérifiez les autorisations.", false);
  }
}
