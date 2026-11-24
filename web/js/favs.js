/**
 * RADAR — GESTION DES FAVORIS (ANNONCES & ENTREPRISES)
 */

let favsActiveSubfilter = "all"; // 'all', 'offers', 'crm'

function getStarredProspectsSet() {
  try {
    const raw = localStorage.getItem("radar_starred_prospects");
    if (raw) return new Set(JSON.parse(raw));
  } catch (e) {
    console.warn("Erreur lecture favoris CRM:", e);
  }
  return new Set();
}

function saveStarredProspectsSet(set) {
  try {
    localStorage.setItem("radar_starred_prospects", JSON.stringify(Array.from(set)));
  } catch (e) {
    console.warn("Erreur sauvegarde favoris CRM:", e);
  }
}

function isProspectStarred(siren, itemStatus = "") {
  if (!siren) return false;
  const set = getStarredProspectsSet();
  if (set.has(String(siren))) return true;
  const s = (itemStatus || "").toLowerCase();
  return s === "intéressé" || s === "client";
}

function toggleStarProspect(siren, item = null) {
  if (!siren) return;
  const set = getStarredProspectsSet();
  const sSiren = String(siren);
  let nowStarred = false;
  if (set.has(sSiren)) {
    set.delete(sSiren);
    nowStarred = false;
    showToast("Entreprise retirée des favoris");
  } else {
    set.add(sSiren);
    nowStarred = true;
    showToast("Entreprise ajoutée aux favoris ★");
  }
  saveStarredProspectsSet(set);
  updateFavsCounts();
  if (typeof renderCRMResults === "function") renderCRMResults();
  if (typeof renderFavsView === "function") renderFavsView();
}

function updateFavsCounts() {
  const savedOffers = (typeof marketOffers !== "undefined" && Array.isArray(marketOffers))
    ? marketOffers.filter(o => o.status === "sauvegardé")
    : [];

  const starredSet = getStarredProspectsSet();
  const starredCrm = (typeof crmProspects !== "undefined" && Array.isArray(crmProspects))
    ? crmProspects.filter(p => isProspectStarred(p.siren, p.status))
    : [];

  const totalOffers = savedOffers.length;
  const totalCrm = starredCrm.length;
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

  const starredCrm = (typeof crmProspects !== "undefined" && Array.isArray(crmProspects))
    ? crmProspects.filter(p => isProspectStarred(p.siren, p.status))
    : [];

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
                el("span", { class: "market-company-name" }, cleanCompany || "Entreprise"),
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
          el("span", { style: "font-weight: 600; font-size: 14px; color: var(--text);" }, `Entreprises favorites du CRM (${starredCrm.length})`)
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
                el("span", { class: "company-title" }, p.name),
                el("span", { class: "tag-pill good" }, p.status || "En favori")
              ),
              el("div", { class: "summary-meta" },
                el("span", {}, p.sector || "Secteur"),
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
                toggleStarProspect(p.siren, p);
              }
            }, svgIcon("star"))
          )
        )
      );
      container.append(card);
    });
  }
}
