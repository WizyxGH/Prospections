/**
 * RADAR — APPLICATION ENTRYPOINT
 */

const VIEWS = ["crm", "market", "favs", "settings"];

function switchView(targetView) {
  if (!VIEWS.includes(targetView)) return;

  // Active le bon panneau
  VIEWS.forEach(v => {
    const panel = $(`view-${v}`);
    if (panel) panel.classList.toggle("active", v === targetView);

    const desktopTab = $(`tab-btn-${v}`);
    if (desktopTab) desktopTab.classList.toggle("active", v === targetView);

    const mobileBtn = $(`mnav-${v}`);
    if (mobileBtn) mobileBtn.classList.toggle("active", v === targetView);
  });

  // Actions spécifiques lors de l'activation
  if (targetView === "favs" && typeof renderFavsView === "function") {
    renderFavsView();
  } else if (targetView === "settings" && typeof loadRecommendationsSettings === "function") {
    loadRecommendationsSettings();
    loadNotificationsSettings();
  }

  // Scroll fluide vers le haut
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.addEventListener("DOMContentLoaded", () => {
  // Navigation desktop & mobile
  VIEWS.forEach(v => {
    const desktopTab = $(`tab-btn-${v}`);
    if (desktopTab) {
      desktopTab.addEventListener("click", () => switchView(v));
    }

    const mobileBtn = $(`mnav-${v}`);
    if (mobileBtn) {
      mobileBtn.addEventListener("click", () => switchView(v));
    }
  });

  // Bouton de recherche rapide sur mobile (action ergonomique en bas)
  const mobileSearchTrigger = $("mobile-search-trigger");
  if (mobileSearchTrigger) {
    mobileSearchTrigger.addEventListener("click", () => {
      const activeView = VIEWS.find(v => {
        const p = $(`view-${v}`);
        return p && p.classList.contains("active");
      });
      const input = (activeView === "crm") ? $("crm-search") : $("market-q");
      if (input) {
        input.scrollIntoView({ behavior: "smooth", block: "center" });
        setTimeout(() => input.focus(), 250);
      }
    });
  }

  // Initialisation des modules
  initCRM();
  initMarket();
  if (typeof initFavs === "function") initFavs();
  if (typeof initSettings === "function") initSettings();

  // Chargement des données au démarrage (0ms)
  loadCRMData();
  loadStoredOffers();
});
