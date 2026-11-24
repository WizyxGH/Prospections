/**
 * RADAR — APPLICATION ENTRYPOINT & ORCHESTRATION UX
 */

const MAIN_VIEWS = ["search", "favs", "settings"];
let activeScope = "crm"; // 'crm' | 'market'

function switchView(targetView) {
  if (!MAIN_VIEWS.includes(targetView)) return;

  MAIN_VIEWS.forEach(v => {
    const panel = $(`view-${v}`);
    if (panel) panel.classList.toggle("active", v === targetView);

    const desktopTab = $(`tab-btn-${v}`);
    if (desktopTab) desktopTab.classList.toggle("active", v === targetView);
  });

  // Mise à jour de la barre mobile flottante en bas (Style Beeper)
  const mSearch = $("mnav-search");
  const mFavs = $("mnav-favs");
  const mSettings = $("mnav-settings");

  if (mSearch) mSearch.classList.toggle("active", targetView === "search");
  if (mFavs) mFavs.classList.toggle("active", targetView === "favs");
  if (mSettings) mSettings.classList.toggle("active", targetView === "settings");

  if (targetView === "favs") {
    if (typeof renderFavsView === "function") renderFavsView();
  } else if (targetView === "settings") {
    if (typeof loadRecommendationsSettings === "function") {
      loadRecommendationsSettings();
      loadNotificationsSettings();
    }
  }

  saveFilterCache({ active_view: targetView });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function switchSearchScope(scope) {
  if (scope !== "crm" && scope !== "market") return;
  activeScope = scope;

  // 1. Boutons onglets sous la barre de recherche
  const tabCRM = $("scope-tab-crm");
  const tabMarket = $("scope-tab-market");
  if (tabCRM) tabCRM.classList.toggle("active", scope === "crm");
  if (tabMarket) tabMarket.classList.toggle("active", scope === "market");

  // 2. Contrôles harmonisés de tri et de filtres
  const crmSortWrap = $("crm-sort-wrap");
  const marketSortWrap = $("market-sort-wrap");
  if (crmSortWrap) crmSortWrap.style.display = scope === "crm" ? "inline-flex" : "none";
  if (marketSortWrap) marketSortWrap.style.display = scope === "market" ? "inline-flex" : "none";

  // Tiroirs de filtres : fermer l'autre tiroir
  const crmDrawer = $("crm-filter-drawer");
  const marketDrawer = $("market-filter-drawer");
  if (scope === "crm" && marketDrawer) marketDrawer.style.display = "none";
  if (scope === "market" && crmDrawer) crmDrawer.style.display = "none";

  const targetDrawer = scope === "crm" ? crmDrawer : marketDrawer;
  const isOpen = targetDrawer && targetDrawer.style.display !== "none";
  const toggleBtn = $("filter-toggle-btn");
  if (toggleBtn) {
    toggleBtn.classList.toggle("open", Boolean(isOpen));
    toggleBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
  }

  // 3. Panneaux de résultats
  const panelCRM = $("results-panel-crm");
  const panelMarket = $("results-panel-market");
  if (panelCRM) panelCRM.classList.toggle("active", scope === "crm");
  if (panelCRM) panelCRM.style.display = scope === "crm" ? "block" : "none";
  if (panelMarket) panelMarket.classList.toggle("active", scope === "market");
  if (panelMarket) panelMarket.style.display = scope === "market" ? "block" : "none";

  // 4. Badges de filtres et boutons de réinitialisation
  if (scope === "crm") {
    if (typeof updateCRMFilterBadge === "function") updateCRMFilterBadge();
  } else {
    if (typeof updateActiveFilterCount === "function" && typeof marketOffers !== "undefined") {
      updateActiveFilterCount(marketOffers.length);
    }
  }

  // 5. Rafraîchissement des données selon le scope
  if (scope === "crm") {
    if (typeof renderCRMResults === "function") renderCRMResults();
  } else {
    if (typeof renderMarketResults === "function") renderMarketResults(false);
  }

  saveFilterCache({ active_scope: scope });
}

function restoreAllFiltersFromCache() {
  const cache = getFilterCache();
  if (!cache || Object.keys(cache).length === 0) return;

  // 1. Recherche principale
  if (cache.search_q !== undefined && $("search-q")) {
    $("search-q").value = cache.search_q;
  }
  if (cache.search_location !== undefined && $("search-location")) {
    $("search-location").value = cache.search_location;
  }
  if (cache.search_radius !== undefined && $("search-radius")) {
    $("search-radius").value = cache.search_radius;
  }

  // 2. Scope actif (Entreprises ou Annonces sous la barre)
  if (cache.active_scope) {
    switchSearchScope(cache.active_scope);
  }

  // 3. Vue active principale
  if (cache.active_view && cache.active_view !== "search") {
    switchView(cache.active_view);
  }

  // 4. Filtres CRM
  if (cache.crm_type && $("crm-type")) $("crm-type").value = cache.crm_type;
  if (cache.crm_status && $("crm-status")) $("crm-status").value = cache.crm_status;
  if (cache.crm_size && $("crm-size")) $("crm-size").value = cache.crm_size;
  if (cache.crm_minscore && $("crm-minscore")) $("crm-minscore").value = cache.crm_minscore;
  if (cache.crm_email !== undefined && $("crm-email")) $("crm-email").checked = Boolean(cache.crm_email);
  if (cache.crm_sort && $("crm-sort")) {
    $("crm-sort").value = cache.crm_sort;
    if (typeof crmSortBy !== "undefined") crmSortBy = cache.crm_sort;
  }

  // 5. Filtres Marché
  if (cache.market_status && $("market-status-filter")) $("market-status-filter").value = cache.market_status;
  if (cache.market_freshness && $("market-freshness")) $("market-freshness").value = cache.market_freshness;
  if (cache.market_sort && $("market-sort")) $("market-sort").value = cache.market_sort;
  if (cache.market_salary && $("market-salary")) $("market-salary").value = cache.market_salary;
  if (cache.market_score_min !== undefined && $("market-score-slider")) {
    $("market-score-slider").value = cache.market_score_min;
    if ($("market-score-val")) $("market-score-val").textContent = `${cache.market_score_min}+`;
  }
  if (cache.market_tjm_min !== undefined && $("market-tjm-slider")) {
    $("market-tjm-slider").value = cache.market_tjm_min;
    if ($("market-tjm-val")) $("market-tjm-val").textContent = cache.market_tjm_min > 0 ? `${cache.market_tjm_min} €/j` : "Tous";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  // Navigation desktop principale
  MAIN_VIEWS.forEach(v => {
    const desktopTab = $(`tab-btn-${v}`);
    if (desktopTab) {
      desktopTab.addEventListener("click", () => switchView(v));
    }
  });

  // Sous-onglets Entreprises & Annonces sous la recherche
  const scopeCRM = $("scope-tab-crm");
  const scopeMarket = $("scope-tab-market");
  if (scopeCRM) scopeCRM.addEventListener("click", () => switchSearchScope("crm"));
  if (scopeMarket) scopeMarket.addEventListener("click", () => switchSearchScope("market"));

  // Navigation mobile flottante (Style Beeper : Recherche, Favoris, Paramètres)
  const mnavSearch = $("mnav-search");
  const mnavFavs = $("mnav-favs");
  const mnavSettings = $("mnav-settings");

  if (mnavSearch) mnavSearch.addEventListener("click", () => switchView("search"));
  if (mnavFavs) mnavFavs.addEventListener("click", () => switchView("favs"));
  if (mnavSettings) mnavSettings.addEventListener("click", () => switchView("settings"));

  // Bouton Filtres unifié (ouvre/ferme le tiroir du scope actif : CRM ou Market)
  const filterToggleBtn = $("filter-toggle-btn") || $("market-filter-toggle");
  if (filterToggleBtn) {
    filterToggleBtn.addEventListener("click", () => {
      const isCrm = activeScope === "crm";
      const targetDrawer = isCrm ? $("crm-filter-drawer") : $("market-filter-drawer");
      if (!targetDrawer) return;

      const willOpen = targetDrawer.style.display === "none";
      targetDrawer.style.display = willOpen ? "flex" : "none";
      filterToggleBtn.classList.toggle("open", willOpen);
      filterToggleBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
    });
  }

  // Bouton Effacer Filtres unifié
  const btnResetUnified = $("btn-reset-filters-unified");
  if (btnResetUnified) {
    btnResetUnified.addEventListener("click", () => {
      if (activeScope === "crm") {
        if (typeof resetCRMFilters === "function") resetCRMFilters();
      } else {
        if (typeof resetAllFilters === "function") resetAllFilters();
      }
    });
  }

  // Bouton de recherche rapide mobile (FAB au pouce)
  const mobileSearchTrigger = $("mobile-search-trigger");
  if (mobileSearchTrigger) {
    mobileSearchTrigger.addEventListener("click", () => {
      switchView("search");
      const input = $("search-q");
      if (input) {
        input.scrollIntoView({ behavior: "smooth", block: "center" });
        setTimeout(() => input.focus(), 250);
      }
    });
  }

  // Événements sur la barre de recherche unifiée
  const searchQ = $("search-q");
  const searchLoc = $("search-location");
  const searchRad = $("search-radius");
  const searchGo = $("search-go-btn");

  const handleSearchChange = debounce(() => {
    saveFilterCache({
      search_q: searchQ ? searchQ.value : "",
      search_location: searchLoc ? searchLoc.value : "Nice",
      search_radius: searchRad ? searchRad.value : "exact"
    });
    if (typeof debouncedLoadCRM === "function") debouncedLoadCRM();
    if (typeof renderMarketResults === "function") renderMarketResults(false);
  }, 180);

  if (searchQ) searchQ.addEventListener("input", handleSearchChange);
  if (searchLoc) {
    searchLoc.addEventListener("input", handleSearchChange);
    searchLoc.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        if (typeof loadCRMData === "function") loadCRMData();
        if (typeof renderMarketResults === "function") renderMarketResults(false);
      }
    });
  }
  if (searchRad) {
    searchRad.addEventListener("change", () => {
      saveFilterCache({ search_radius: searchRad.value });
      if (typeof loadCRMData === "function") loadCRMData();
      if (typeof renderMarketResults === "function") renderMarketResults(false);
    });
  }
  if (searchGo) {
    searchGo.addEventListener("click", () => {
      if (typeof loadCRMData === "function") loadCRMData();
      if (typeof renderMarketResults === "function") renderMarketResults(false);
    });
  }

  // Initialisation des modules
  initCRM();
  initMarket();
  if (typeof initFavs === "function") initFavs();
  if (typeof initSettings === "function") initSettings();

  // Restauration du cache de filtres utilisé dernièrement
  restoreAllFiltersFromCache();

  // Chargement des données au démarrage (0ms)
  loadCRMData();
  loadStoredOffers();
});
