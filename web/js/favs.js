/**
 * RADAR — GESTION DES FAVORIS (ANNONCES & ENTREPRISES)
 * Architecture robuste et maintenable : identifiant universel pour entreprises cibles et réseau ESN.
 */

let favsActiveSubfilter = "all"; // 'all', 'offers', 'crm'

/**
 * Extrait une clé unique et pérenne pour tout type de prospect ou contact réseau.
 * Fonctionne avec siren (entreprises cibles), linkedin_url (contacts ESN), id, ou nom formaté.
 */
function getProspectKey(itemOrKey) {
  if (!itemOrKey) return "";
  if (typeof itemOrKey === "string" || typeof itemOrKey === "number") {
    return String(itemOrKey).trim();
  }
  if (typeof itemOrKey === "object" && itemOrKey !== null) {
    const raw = itemOrKey.siren || itemOrKey.id || itemOrKey.linkedin_url || (itemOrKey.name ? itemOrKey.name.toLowerCase().trim() : "");
    return String(raw).trim();
  }
  return "";
}

/**
 * Récupère le dictionnaire des entreprises favorites stockées localement.
 * Conserve un snapshot des métadonnées pour affichage instantané même hors recherche.
 */
function getStarredProspectsMap() {
  try {
    const raw = localStorage.getItem("radar_starred_prospects_map");
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("Erreur lecture favoris CRM:", e);
  }

  // Rétrocompatibilité : migration transparente de l'ancien format Set/Array
  try {
    const oldRaw = localStorage.getItem("radar_starred_prospects");
    if (oldRaw) {
      const arr = JSON.parse(oldRaw);
      const map = {};
      if (Array.isArray(arr)) {
        arr.forEach(k => { if (k) map[String(k)] = { key: String(k) }; });
        return map;
      }
    }
  } catch (_) {}

  return {};
}

/**
 * Sauvegarde le dictionnaire et maintient la clé rétrocompatible
 */
function saveStarredProspectsMap(map) {
  try {
    localStorage.setItem("radar_starred_prospects_map", JSON.stringify(map));
    localStorage.setItem("radar_starred_prospects", JSON.stringify(Object.keys(map)));
  } catch (e) {
    console.warn("Erreur sauvegarde favoris CRM:", e);
  }
}

/**
 * Vérifie si un prospect est favori (étoilé ou statut actif)
 */
function isProspectStarred(itemOrKey, itemStatus = "") {
  const key = getProspectKey(itemOrKey);
  if (!key) return false;

  const map = getStarredProspectsMap();
  if (map[key]) return true;

  const s = (typeof itemOrKey === "object" && itemOrKey !== null)
    ? (itemOrKey.status || itemStatus || "")
    : itemStatus;
  const statusLower = String(s).toLowerCase();
  return statusLower === "intéressé" || statusLower === "client";
}

/**
 * Ajoute ou retire un prospect des favoris avec persistance locale et rafraîchissement UI
 */
function toggleStarProspect(itemOrKey, itemObj = null) {
  const item = (typeof itemOrKey === "object" && itemOrKey !== null)
    ? itemOrKey
    : (itemObj || { siren: itemOrKey, name: "Entreprise" });

  const key = getProspectKey(item);
  if (!key) return;

  const map = getStarredProspectsMap();

  if (map[key]) {
    delete map[key];
    showToast("Entreprise retirée des favoris");
  } else {
    map[key] = {
      key: key,
      siren: item.siren || "",
      name: item.name || "Entreprise",
      sector: item.sector || "",
      city: item.city || "",
      address: item.address || "",
      website: item.website || "",
      status: item.status || "En favori",
      _kind: item._kind || "client"
    };
    showToast("Entreprise ajoutée aux favoris ★");
  }

  saveStarredProspectsMap(map);
  updateFavsCounts();
  if (typeof renderCRMResults === "function") renderCRMResults();
  if (typeof renderFavsView === "function") renderFavsView();
}

/**
 * Met à jour tous les badges et compteurs de favoris de l'interface
 */
function updateFavsCounts() {
  const savedOffers = (typeof marketOffers !== "undefined" && Array.isArray(marketOffers))
    ? marketOffers.filter(o => o.status === "sauvegardé")
    : [];

  const map = getStarredProspectsMap();
  const totalCrm = Object.keys(map).length;
  const totalOffers = savedOffers.length;
  const totalFavs = totalOffers + totalCrm;

  const bTotal = $("b-total-favs");
  if (bTotal) bTotal.textContent = totalFavs;

  const mTotal = $("m-total-favs");
  if (mTotal) {
    mTotal.textContent = totalFavs;
    mTotal.style.display = totalFavs > 0 ? "inline-flex" : "none";
  }

  const cOffers = $("favs-count-offers");
  if (cOffers) cOffers.textContent = totalOffers;

  const cCrm = $("favs-count-crm");
  if (cCrm) cCrm.textContent = totalCrm;

  const cAll = $("favs-count-all");
  if (cAll) cAll.textContent = totalFavs;
}

function initFavs() {
  const btnAll = $("favs-subfilter-all");
  const btnOffers = $("favs-subfilter-offers");
  const btnCrm = $("favs-subfilter-crm");

  if (btnAll) btnAll.addEventListener("click", () => setFavsSubfilter("all"));
  if (btnOffers) btnOffers.addEventListener("click", () => setFavsSubfilter("offers"));
  if (btnCrm) btnCrm.addEventListener("click", () => setFavsSubfilter("crm"));

  updateFavsCounts();
}

function setFavsSubfilter(filter) {
  favsActiveSubfilter = filter;
  ["all", "offers", "crm"].forEach(f => {
    const btn = $(`favs-subfilter-${f}`);
    if (btn) btn.classList.toggle("active", f === filter);
  });
  renderFavsView();
}

function renderFavsView() {
  const container = $("favs-results");
  if (!container) return;
  container.replaceChildren();

  const savedOffers = (typeof marketOffers !== "undefined" && Array.isArray(marketOffers))
    ? marketOffers.filter(o => o.status === "sauvegardé")
    : [];

  const map = getStarredProspectsMap();
  const starredKeys = Object.keys(map);

  // Recherche des fiches complètes dans crmProspects ou crmNetwork, sinon repli sur le snapshot sauvegardé
  const starredCrm = starredKeys.map(key => {
    if (typeof crmProspects !== "undefined" && Array.isArray(crmProspects)) {
      const foundP = crmProspects.find(p => getProspectKey(p) === key);
      if (foundP) return foundP;
    }
    if (typeof crmNetwork !== "undefined" && Array.isArray(crmNetwork)) {
      const foundN = crmNetwork.find(n => getProspectKey(n) === key);
      if (foundN) return foundN;
    }
    return map[key];
  });

  updateFavsCounts();

  let showOffers = favsActiveSubfilter === "all" || favsActiveSubfilter === "offers";
  let showCrm = favsActiveSubfilter === "all" || favsActiveSubfilter === "crm";

  const totalVisible = (showOffers ? savedOffers.length : 0) + (showCrm ? starredCrm.length : 0);

  if (totalVisible === 0) {
    container.append(
      el("div", { class: "placeholder-box", style: "padding: 40px 20px; text-align: center;" },
        el("div", { style: "font-size: 28px; margin-bottom: 8px; color: #f59e0b;" }, "★"),
        el("p", { style: "font-weight: 600; color: var(--text); font-size: 15px;" }, "Aucun favori enregistré pour le moment"),
        el("p", { style: "color: var(--text-muted); font-size: 13px; margin-top: 6px; max-width: 480px; margin-left: auto; margin-right: auto;" },
          "Pour retrouver rapidement des opportunités, cliquez sur l'étoile ★ présente sur les annonces ou sur les fiches entreprises du CRM."
        )
      )
    );
    return;
  }

  // 1. ANNONCES SAUVEGARDÉES
  if (showOffers && savedOffers.length > 0) {
    if (favsActiveSubfilter === "all") {
      container.append(
        el("div", { class: "favs-section-header" },
          el("span", { style: "font-weight: 600; font-size: 14px; color: var(--text);" }, `Annonces d'emploi sauvegardées (${savedOffers.length})`)
        )
      );
    }

    savedOffers.forEach(o => {
      const cleanCompany = cleanCompanyName(o.company || "");
      const card = el("div", { class: "market-offer-card highlight" },
        el("div", { class: "market-card-top" },
          el("div", { class: "market-card-identity" },
            createAvatarNode({ name: cleanCompany || "Entreprise", company: cleanCompany }, true),
            el("div", { class: "market-card-info" },
              el("div", { class: "market-company-line" },
                el("span", { class: "market-company-name" }, (o.prospect_match && o.prospect_match.name) ? o.prospect_match.name : (cleanCompany || "Entreprise")),
                (o.prospect_match && o.prospect_match.website) ? el("a", {
                  href: o.prospect_match.website.startsWith("http") ? o.prospect_match.website : `https://${o.prospect_match.website}`,
                  target: "_blank",
                  rel: "noopener",
                  style: "color: var(--text-faint); margin-left: 3px; display: inline-flex; align-items: center;",
                  title: `Site web officiel : ${o.prospect_match.website}`,
                  onclick: (e) => e.stopPropagation()
                }, svgIcon("external")) : null,
                el("span", {}, "·"),
                el("span", {}, o.location || "Nice"),
                el("span", { class: "tag-source" }, o.source || "Annonce")
              ),
              el("h3", { class: "market-card-title" },
                el("a", { href: o.url, target: "_blank", rel: "noopener" }, o.title)
              )
            )
          ),
          el("div", { class: "market-card-top-actions" },
            el("div", {
              class: `score-badge ${getScoreClass(o.score)}`,
              style: "width: 36px; height: 36px; font-size: 13px; border-radius: 8px;",
              title: `Score d'affinité : ${o.score || 0}/100`
            }, String(o.score || 0)),
            el("button", {
              class: "btn-fav-star active",
              title: "Retirer des favoris",
              onclick: () => {
                updateOfferStatus(o, "sauvegardé");
                renderFavsView();
              }
            }, svgIcon("star"))
          )
        ),
        el("div", { class: "market-card-footer", style: "margin-top: 10px;" },
          el("div", { class: "market-footer-left" },
            o.prospect_match ? el("span", {
              class: "tag-pill tag-crm-match",
              style: "background: #f0fdf4; color: #15803d; border-color: #bbf7d0; font-weight: 600;",
              title: `CRM : ${o.prospect_match.name} · Statut : ${o.prospect_match.status || 'à contacter'}`
            }, `CRM : ${o.prospect_match.status || 'À contacter'}`) : null,
            o.rate ? el("span", { class: "tag-pill", style: "background: #ecfdf5; color: #047857; font-weight: 600;" }, o.rate) : null,
            el("span", { class: "tag-pill cdi" }, o.contract || "CDI")
          ),
          el("div", { class: "market-footer-right" },
            el("a", { href: o.url, target: "_blank", rel: "noopener", class: "btn-action-primary", style: "height: 30px; padding: 0 12px; font-size: 12px;" },
              document.createTextNode("Consulter l'offre"),
              svgIcon("external")
            )
          )
        )
      );
      container.append(card);
    });
  }

  // 2. ENTREPRISES CIBLES SAUVEGARDÉES (CRM)
  if (showCrm && starredCrm.length > 0) {
    if (favsActiveSubfilter === "all") {
      container.append(
        el("div", { class: "favs-section-header", style: "margin-top: 20px;" },
          el("span", { style: "font-weight: 600; font-size: 14px; color: var(--text);" }, `Entreprises favorites (${starredCrm.length})`)
        )
      );
    }

    starredCrm.forEach(p => {
      const card = el("div", { class: "result-card" },
        el("div", { class: "card-summary-row", style: "padding: 12px 16px;" },
          el("div", { class: "card-left" },
            createAvatarNode(p, false),
            el("div", { class: "summary-main" },
              el("div", { class: "summary-title-row" },
                el("span", { class: "company-title" }, p.name || "Entreprise"),
                p.active_offer ? el("span", {
                  class: "tag-pill is-new",
                  style: "background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; font-weight: 600;",
                  title: `Offre active : ${p.active_offer.title}`
                }, svgIcon("fire"), el("span", {}, "Offre en cours")) : null,
                el("span", { class: "tag-pill good" }, p.status || "En favori")
              ),
              el("div", { class: "summary-meta" },
                el("span", {}, p.sector || "Secteur non renseigné"),
                el("span", {}, "·"),
                el("span", {}, p.city ? formatCity(p.city) : "France"),
                p.website ? el("a", {
                  href: p.website.startsWith("http") ? p.website : `https://${p.website}`,
                  target: "_blank",
                  rel: "noopener",
                  style: "color: var(--text-faint); margin-left: 2px;",
                  title: "Site web",
                  onclick: (e) => e.stopPropagation()
                }, svgIcon("external")) : null
              )
            )
          ),
          el("div", { class: "card-right" },
            el("button", {
              class: "btn-fav-star active",
              title: "Retirer des favoris",
              onclick: (e) => {
                e.stopPropagation();
                toggleStarProspect(p);
              }
            }, svgIcon("star"))
          )
        )
      );
      container.append(card);
    });
  }
}
