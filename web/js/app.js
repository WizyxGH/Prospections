/**
 * RADAR — APPLICATION ENTRYPOINT
 */

document.addEventListener("DOMContentLoaded", () => {
  const tabCRM = $("tab-btn-crm");
  const tabMarket = $("tab-btn-market");
  const viewCRM = $("view-crm");
  const viewMarket = $("view-market");

  tabCRM.addEventListener("click", () => {
    tabCRM.classList.add("active");
    tabMarket.classList.remove("active");
    viewCRM.classList.add("active");
    viewMarket.classList.remove("active");
  });

  tabMarket.addEventListener("click", () => {
    tabMarket.classList.add("active");
    tabCRM.classList.remove("active");
    viewMarket.classList.add("active");
    viewCRM.classList.remove("active");
  });

  // Notifications push navigateur
  const notifBtn = $("btn-toggle-notifs");
  if (notifBtn) {
    updateNotifButtonState();
    notifBtn.addEventListener("click", () => {
      requestPushPermission();
    });
  }

  // Initialisation des modules
  initCRM();
  initMarket();

  // Chargement des données au démarrage (0ms)
  loadCRMData();
  loadStoredOffers();
});
