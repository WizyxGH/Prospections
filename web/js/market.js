/**
 * RADAR — UNIVERS 2 : RECHERCHE D'ANNONCES DU MARCHÉ
 * 
 * Gestion de l'affichage, du filtrage granulaire instantané (multi-sélections,
 * échelles/sliders), exclusion stricte des annonces expirées et déduplication.
 */

let marketOffers = [];
let marketSelectedContracts = ["freelance", "cdi", "cdd", "interim", "alternance", "stage"];
let marketSelectedModes = ["remote", "hybrid", "onsite"];
let marketSelectedMetiers = [
  "uiux", "da", "social", "copy", "ecom", "nocode", "dev",
  "boutique", "commercial", "distribution", "boulangerie", "restauration",
  "aeroport", "surete", "transport", "medical", "esthetique", "services"
];
let marketSelectedExperience = ["junior", "mid", "senior"];
let marketSelectedCompanyTypes = ["startup", "agence", "grand_groupe", "pme"];

let marketScoreMin = 0;
let marketTjmMin = 0;
let marketSalaryMin = 0;
let marketShiftType = "all";
let marketScreenType = "all";
let marketDiplomaType = "all";
let marketLangType = "all";
let marketLicenseType = "all";
let marketSourceFilter = "all";
let marketStatusFilter = "all";
let marketSortBy = "score";
let marketDatePosted = "all";
let marketWorkTime = "all";

async function searchMarket() {
  const statusEl = $("market-status");
  if (statusEl) {
    statusEl.textContent = "Filtrage instantané des opportunités en base...";
  }

  // Si les offres ne sont pas encore chargées, on les charge depuis l'API locale
  if (!marketOffers || marketOffers.length < 50) {
    await loadStoredOffers();
  } else {
    renderMarketResults(false);
  }

  if (statusEl) {
    statusEl.textContent = "Prêt. Filtrage en temps réel.";
  }
}

async function loadStoredOffers() {
  try {
    const res = await (await fetch("/api/offers?limit=1000")).json();
    if (res && res.offers && res.offers.length) {
      marketOffers = res.offers.map(o => ({
        ...o,
        offer_type: o.contract || o.offer_type || "cdi"
      }));
      const totalActive = res.counts ? ((res.counts.nouveau || 0) + (res.counts.sauvegardé || 0) + (res.counts.postulé || 0)) : (res.total || res.offers.length);
      if ($("b-total-offers")) $("b-total-offers").textContent = totalActive || res.offers.length;
      if ($("count-market-all")) $("count-market-all").textContent = totalActive || res.offers.length;
      if ($("count-market-new")) $("count-market-new").textContent = res.counts ? (res.counts.nouveau || 0) : 0;
      if ($("count-market-fav")) $("count-market-fav").textContent = res.counts ? (res.counts["sauvegardé"] || 0) : 0;
      populateSourceDropdown();
      renderMarketResults(false);
    }
  } catch (e) {
    console.warn("Impossible de charger les offres stockées", e);
  }
}

function populateSourceDropdown() {
  const sel = $("market-source");
  if (!sel) return;
  const sources = new Set();
  marketOffers.forEach(o => {
    if (o.source) sources.add(o.source);
  });
  const current = sel.value;
  sel.replaceChildren();
  sel.append(el("option", { value: "all" }, "Toutes les plateformes"));
  Array.from(sources).sort().forEach(src => {
    const opt = el("option", { value: src.toLowerCase() }, src);
    if (src.toLowerCase() === current) opt.selected = true;
    sel.append(opt);
  });
}

async function updateOfferStatus(offer, newStatus) {
  const prev = offer.status;
  offer.status = (offer.status === newStatus) ? "nouveau" : newStatus;
  renderMarketResults(false);
  if (typeof updateFavsCounts === "function") updateFavsCounts();

  try {
    await fetch("/api/offers/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: offer.url, status: offer.status })
    });
  } catch (e) {
    offer.status = prev;
    renderMarketResults(false);
    if (typeof updateFavsCounts === "function") updateFavsCounts();
    showToast("Erreur lors de la mise à jour");
  }
}

async function dismissOffer(offer, event) {
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }

  // 1. Retrait immédiat de la collection active
  marketOffers = marketOffers.filter(o => o.url !== offer.url && o !== offer);
  offer.status = "rejeté";

  // 2. Ajustement dynamique du scoring pour les offres similaires de la même entreprise
  const dismissedCompany = (offer.company || "").trim().toLowerCase();
  let similarPenalized = 0;
  if (dismissedCompany && dismissedCompany !== "entreprise" && dismissedCompany !== "confidentiel") {
    marketOffers.forEach(o => {
      const c = (o.company || "").trim().toLowerCase();
      if (c === dismissedCompany || (c && (c.includes(dismissedCompany) || dismissedCompany.includes(c)))) {
        o.score = Math.max(0, (o.score || 0) - 45);
        similarPenalized++;
      }
    });
  }

  // 3. Re-tri par score si le tri actif est 'score'
  if (marketSortBy === "score") {
    marketOffers.sort((a, b) => (b.score || 0) - (a.score || 0));
  }

  renderMarketResults(false);
  if (typeof updateFavsCounts === "function") updateFavsCounts();

  const msg = similarPenalized > 0
    ? `Offre écartée. Scoring réajusté (-45 pts pour ${similarPenalized} annonce(s) de ${offer.company})`
    : `Offre écartée. Entreprise "${offer.company || "cible"}" pénalisée dans l'algorithme.`;
  showToast(msg);

  try {
    await fetch("/api/offers/dismiss", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: offer.url,
        title: offer.title,
        company: offer.company,
        category: offer.metier || "",
        keyword: ""
      })
    });
  } catch (e) {
    console.error("Erreur exclusion offre:", e);
  }
}

function renderMarketResults(isLoading = false) {
  const container = $("market-results");
  container.replaceChildren();

  const searchInput = $("search-q") || $("market-q") || { value: "" };
  const locInput = $("search-location") || $("market-city") || { value: "nice" };
  const radSelect = $("search-radius") || $("market-radius") || { value: "exact" };

  const q = searchInput.value.toLowerCase().trim();
  const cityInput = locInput.value.toLowerCase().trim();
  const radiusSelect = radSelect.value;

  // Déduplication par URL & Empreinte Titre + Entreprise
  const seenUrls = new Set();
  const seenFp = new Set();
  const uniqueOffers = [];

  for (const o of marketOffers) {
    if (seenUrls.has(o.url)) continue;
    seenUrls.add(o.url);

    const fp = `${(o.title || "").toLowerCase().replace(/[^a-z0-9]/g, "")}|${(o.company || "").toLowerCase().replace(/[^a-z0-9]/g, "")}`;
    if (fp.length > 5 && seenFp.has(fp)) continue;
    if (fp.length > 5) seenFp.add(fp);

    uniqueOffers.push(o);
  }

  // Filtrage granulaire
  const filtered = uniqueOffers.filter((o) => {
    const status = (o.status || "nouveau").toLowerCase();

    // 1. GESTION STRICTE DES ANNONCES EXPIRÉES
    // Par défaut, toute annonce expirée (plus de 45 jours ou marquée 'expiré') est masquée,
    // sauf si l'utilisateur choisit explicitement le filtre "Expirées / Archivées".
    const isExplicitlyExpired = status === "expiré" || status === "archivé";
    const ageDays = getOfferAgeDays(o);
    const isAgeExpired = ageDays !== null && ageDays > 45;

    if (marketStatusFilter === "expiré") {
      if (!isExplicitlyExpired && !isAgeExpired) return false;
    } else {
      if (isExplicitlyExpired || isAgeExpired) return false;
      if (marketStatusFilter !== "all" && status !== marketStatusFilter) return false;
    }

    // 2. Localisation & Rayon (Ville exacte par défaut)
    const mode = getOfferMode(o);
    const locText = `${o.location || ""} ${o.city || ""} ${o.summary || ""}`.toLowerCase();

    if (cityInput) {
      if (radiusSelect === "exact") {
        if (cityInput === "nice") {
          const isNice = /nice|06000|06100|06200|06300|a[eé]roport/i.test(locText);
          const isRemote = mode === "remote";
          // Rejette les villes éloignées (Angoulême, Paris, Bordeaux...) sauf si remote total
          if (!isNice && !isRemote) return false;
        } else {
          const matchLoc = locText.includes(cityInput) || mode === "remote";
          if (!matchLoc) return false;
        }
      } else if (radiusSelect === "25") {
        if (cityInput === "nice") {
          const isBassin06 = /nice|cannes|antibes|grasse|monaco|menton|cagnes|saint-laurent|valbonne|sophia|biot|mougins|villeneuve/i.test(locText);
          if (!isBassin06 && mode !== "remote") return false;
        } else {
          if (!locText.includes(cityInput) && mode !== "remote") return false;
        }
      }
      // radiusSelect === "all" : toute la France acceptée
    }

    // 3. Score d'affinité min (Scale 0-100)
    if ((o.score || 0) < marketScoreMin) return false;

    // 4. Contrats (multi-sélection)
    const rawContract = (o.contract || o.offer_type || "").toLowerCase();
    const fullContractText = `${o.title || ""} ${o.summary || ""} ${rawContract}`.toLowerCase();
    let contractKey = "cdi";
    if (rawContract.includes("interim") || rawContract.includes("intérim") || /int[ée]rim/i.test(fullContractText)) {
      contractKey = "interim";
    } else if (rawContract.includes("freelance")) {
      contractKey = "freelance";
    } else if (rawContract.includes("alternan") || rawContract.includes("apprenti")) {
      contractKey = "alternance";
    } else if (rawContract.includes("stage") || rawContract.includes("stagiaire") || rawContract.includes("intern")) {
      contractKey = "stage";
    } else if (rawContract.includes("cdd") || rawContract.includes("temporaire")) {
      contractKey = "cdd";
    }

    if (marketSelectedContracts.length > 0 && marketSelectedContracts.length < 6) {
      if (!marketSelectedContracts.includes(contractKey)) return false;
    }

    // 5. Modes de présence (multi-sélection)
    if (marketSelectedModes.length > 0 && marketSelectedModes.length < 3) {
      if (!marketSelectedModes.includes(mode)) return false;
    }

    // 6. Métiers & Sous-catégories (multi-sélection hiérarchique)
    const tagsInfo = getOfferTags(o);
    if (marketSelectedMetiers.length > 0 && marketSelectedMetiers.length < 18) {
      const matchMetier = tagsInfo.metierTags.some(m => marketSelectedMetiers.includes(m.key));
      if (!matchMetier) return false;
    }

    // 7. Expérience / Séniorité (multi-sélection)
    if (marketSelectedExperience.length > 0 && marketSelectedExperience.length < 3) {
      const exp = getOfferExperience(o);
      if (exp !== "all" && !marketSelectedExperience.includes(exp)) return false;
    }

    // 8. Type d'organisation / Structure (multi-sélection)
    if (marketSelectedCompanyTypes.length > 0 && marketSelectedCompanyTypes.length < 4) {
      const ct = getOfferCompanyType(o);
      if (!marketSelectedCompanyTypes.includes(ct)) return false;
    }

    // 9. Écran (Avec écran vs Sans écran)
    if (marketScreenType !== "all" && tagsInfo.screenTag.key !== marketScreenType) return false;

    // 10. Rémunération / TJM (Scale slider)
    const comp = parseCompensation(o.rate);
    if (marketTjmMin > 0) {
      if (!comp) return false;
      const tjmVal = comp.tjm || (comp.hourly ? comp.hourly * 7 : 0) || (comp.annual ? Math.round(comp.annual / 218) : 0);
      if (tjmVal < marketTjmMin) return false;
    }

    if (marketSalaryMin === "with_salary") {
      if (!o.rate || !comp) return false;
    } else if (Number(marketSalaryMin) > 0) {
      const minSal = Number(marketSalaryMin);
      if (!comp || !comp.annual || comp.annual < minSal) return false;
    }

    // 11. Horaires
    if (marketShiftType === "night" && !tagsInfo.isNight) return false;
    if (marketShiftType === "day" && tagsInfo.isNight) return false;

    // 12. Diplôme, Langue, Permis
    if (marketDiplomaType === "nobook" && tagsInfo.diplomaKey !== "nobook") return false;
    if (marketDiplomaType === "required" && tagsInfo.diplomaKey !== "required") return false;
    if (marketLangType === "fr" && tagsInfo.langKey !== "fr") return false;
    if (marketLangType === "en" && tagsInfo.langKey !== "en") return false;
    if (marketLicenseType === "no" && tagsInfo.licenseKey !== "no") return false;
    if (marketLicenseType === "required" && tagsInfo.licenseKey !== "required") return false;

    // 13. Temps de travail
    if (marketWorkTime !== "all") {
      const wt = getOfferWorkTime(o);
      if (wt !== marketWorkTime) return false;
    }

    // 14. Fraîcheur
    if (marketDatePosted !== "all") {
      if (ageDays !== null) {
        if (marketDatePosted === "24h" && ageDays > 1) return false;
        if (marketDatePosted === "3d" && ageDays > 3) return false;
        if (marketDatePosted === "7d" && ageDays > 7) return false;
        if (marketDatePosted === "14d" && ageDays > 14) return false;
        if (marketDatePosted === "30d" && ageDays > 30) return false;
      }
    }

    // 15. Plateforme / Source
    if (marketSourceFilter !== "all" && (o.source || "").toLowerCase() !== marketSourceFilter.toLowerCase()) return false;

    // 16. Recherche textuelle
    if (q && !`${o.title} ${o.company} ${o.location} ${o.rate || ""} ${o.summary || ""}`.toLowerCase().includes(q)) return false;

    return true;
  });

  // Tri dynamique
  if (marketSortBy === "recent") {
    filtered.sort((a, b) => {
      const dateA = a.published || a.first_seen_at || "";
      const dateB = b.published || b.first_seen_at || "";
      if (dateA && dateB) {
        const diff = new Date(dateB).getTime() - new Date(dateA).getTime();
        if (!isNaN(diff) && diff !== 0) return diff;
      }
      return (b.score || 0) - (a.score || 0);
    });
  } else if (marketSortBy === "rate") {
    filtered.sort((a, b) => {
      const compA = parseCompensation(a.rate);
      const compB = parseCompensation(b.rate);
      const valA = compA ? (compA.annual || (compA.hourly ? compA.hourly * 1820 : 0)) : 0;
      const valB = compB ? (compB.annual || (compB.hourly ? compB.hourly * 1820 : 0)) : 0;
      return valB - valA;
    });
  } else if (marketSortBy === "name") {
    filtered.sort((a, b) => (a.company || "").localeCompare(b.company || "", "fr", { sensitivity: "base" }));
  } else {
    // Par défaut : score d'affinité
    filtered.sort((a, b) => (b.score || 0) - (a.score || 0));
  }

  updateActiveFilterCount(filtered.length);
  if ($("b-total-offers")) $("b-total-offers").textContent = filtered.length;

  // Rendu de l'état vide
  if (!filtered.length) {
    container.append(el("div", { class: "placeholder-box" },
      el("p", { style: "font-weight: 600; color: var(--text); font-size: 15px;" }, "Aucune offre ne correspond à ces critères."),
      el("p", { style: "color: var(--text-muted); font-size: 13px; margin-top: 6px;" },
        "Conseil : élargissez le rayon géographique, réinitialisez les filtres ou assouplissez le score min."
      ),
      el("button", {
        class: "btn-sm-primary",
        style: "margin-top: 12px; height: 32px;",
        onclick: resetAllFilters
      }, "Réinitialiser les critères")
    ));
    return;
  }

  // Rendu des cartes annonces
  filtered.forEach((o) => {
    const rawContract = (o.contract || o.offer_type || "").toLowerCase();
    const fullText = `${o.title || ""} ${o.summary || ""} ${rawContract}`.toLowerCase();
    let contractLabel = "CDI";
    let contractClass = "cdi";
    if (rawContract.includes("interim") || rawContract.includes("intérim") || /int[ée]rim/i.test(fullText)) {
      contractLabel = "Intérim";
      contractClass = "interim";
    } else if (rawContract.includes("freelance")) {
      contractLabel = "Freelance";
      contractClass = "freelance";
    } else if (rawContract.includes("alternan") || rawContract.includes("apprenti")) {
      contractLabel = "Alternance";
      contractClass = "alternance";
    } else if (rawContract.includes("stage") || rawContract.includes("stagiaire") || rawContract.includes("intern")) {
      contractLabel = "Stage";
      contractClass = "stage";
    } else if (rawContract.includes("cdd") || rawContract.includes("temporaire")) {
      contractLabel = "CDD";
      contractClass = "cdd";
    }

    const mode = getOfferMode(o);
    let modeLabel = "Sur site";
    let modeClass = "tag-onsite";
    if (mode === "remote") {
      modeLabel = "Full Remote";
      modeClass = "tag-remote";
    } else if (mode === "hybrid") {
      modeLabel = "Hybride";
      modeClass = "tag-hybrid";
    }

    const tagsInfo = getOfferTags(o);
    const cleanCompany = cleanCompanyName(o.company || "");
    const companySearchUrl = `https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent((cleanCompany || "") + " " + (o.location || ""))}`;
    const recruiterSearchUrl = getRecruiterLinkedInUrl(cleanCompany);

    const isFav = o.status === "sauvegardé";
    const isApplied = o.status === "postulé";
    const isArchived = o.status === "archivé" || o.status === "expiré";
    const isFresh = Boolean(o.is_new_discovery || o.status === "nouveau") && !isFav && !isApplied && !isArchived;
    const timeAgo = o.first_seen_at ? formatTimeAgo(o.first_seen_at) : (o.published ? formatTimeAgo(o.published) : "");

    // Style de la source
    const srcLow = (o.source || "").toLowerCase();
    let srcClass = "";
    if (srcLow.includes("jungle") || srcLow.includes("wttj")) srcClass = "wttj";
    else if (srcLow.includes("free-work")) srcClass = "freework";
    else if (srcLow.includes("linkedin")) srcClass = "linkedin";
    else if (srcLow.includes("indeed")) srcClass = "indeed";
    else if (srcLow.includes("hellowork")) srcClass = "hellowork";
    else if (srcLow.includes("collective")) srcClass = "collective";
    else if (srcLow.includes("france travail")) srcClass = "francetravail";
    else if (srcLow.includes("symbiose")) srcClass = "symbiose";

    const address = getOfferAddress(o);
    const card = el("div", { class: `market-offer-card ${isFav ? "highlight" : ""}` });

    // 1. TOP ROW : Identité & Actions directes (Score + Dismiss + Fav)
    const topRow = el("div", { class: "market-card-top" },
      el("div", { class: "market-card-identity" },
        createAvatarNode({ name: (o.prospect_match && o.prospect_match.name) ? o.prospect_match.name : (cleanCompany || "Entreprise"), company: cleanCompany }, true),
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
            (o.prospect_match && o.prospect_match.sector) ? el("span", { style: "color: var(--text-muted); font-size: 12px;" }, `· ${o.prospect_match.sector}`) : null,
            (o.prospect_match && o.prospect_match.size) ? el("span", { style: "color: var(--text-faint); font-size: 11.5px;" }, `· ${o.prospect_match.size}`) : null,
            el("span", {}, "·"),
            mode !== "remote"
              ? el("span", { class: "market-address-text", title: "Lieu de travail physique" },
                  svgIcon("mapPin"),
                  document.createTextNode(" " + address)
                )
              : el("span", {}, o.location || "Full Remote"),
            el("span", { class: `tag-source ${srcClass}` }, o.source || "Annonce"),
            timeAgo ? el("span", { style: "color: var(--text-faint); font-size: 11.5px;" }, `· Découverte ${timeAgo}`) : null,
            isFresh ? el("span", { class: "tag-pill is-new", style: "font-size: 11px; padding: 1px 7px;" }, "Nouveau") : null
          ),
          el("h3", { class: "market-card-title" },
            el("a", { href: o.url, target: "_blank", rel: "noopener" }, o.title)
          )
        )
      ),
      el("div", { class: "market-card-top-actions" },
        el("div", {
          class: `score-badge ${getScoreClass(o.score)}`,
          style: "width: 38px; height: 38px; font-size: 13px; border-radius: 8px;",
          title: `Score d'affinité offre : ${o.score || 0}/100`
        }, String(o.score || 0)),

        el("button", {
          class: "btn-dismiss-offer",
          title: "Je ne suis pas intéressé (écarter l'offre et pénaliser ce profil dans le scoring)",
          onclick: (e) => dismissOffer(o, e)
        }, svgIcon("eyeOff")),

        el("button", {
          class: `btn-fav-star ${isFav ? "active" : ""}`,
          title: isFav ? "Retirer des favoris" : "Ajouter aux favoris",
          onclick: (e) => {
            if (e) e.stopPropagation();
            updateOfferStatus(o, "sauvegardé");
          }
        }, svgIcon("star"))
      )
    );

    // 2. TAGS ROW : Zéro emoji, données précises et utiles
    const tagElements = [
      el("span", { class: `tag-pill ${contractClass}` }, contractLabel),
      el("span", { class: `tag-pill ${modeClass}` }, modeLabel)
    ];

    if (o.prospect_match) {
      tagElements.push(el("span", {
        class: "tag-pill tag-crm-match",
        style: "background: #f0fdf4; color: #15803d; border-color: #bbf7d0; font-weight: 600; display: inline-flex; align-items: center; gap: 4px;",
        title: `Entreprise répertoriée dans votre CRM : ${o.prospect_match.name} · Statut : ${o.prospect_match.status || 'à contacter'}`
      }, svgIcon("users"), document.createTextNode(` CRM : ${o.prospect_match.status || 'À contacter'}`)));

      if (o.prospect_match.decision_makers && o.prospect_match.decision_makers !== "—") {
        tagElements.push(el("span", {
          class: "tag-pill",
          style: "background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; font-size: 11.5px;",
          title: `Contact / Décideur CRM : ${o.prospect_match.decision_makers}`
        }, svgIcon("users"), document.createTextNode(` ${o.prospect_match.decision_makers}`)));
      }
    }

    if (mode !== "remote" && address) {
      tagElements.push(el("span", {
        class: "tag-pill tag-location",
        title: "Adresse ou localisation du poste sur site"
      }, svgIcon("mapPin"), document.createTextNode(" " + address)));
    }

    if (tagsInfo.primaryMetierTag) {
      tagElements.push(el("span", { class: `tag-pill ${tagsInfo.primaryMetierTag.class}` }, tagsInfo.primaryMetierTag.label));
    }

    if (o.rate) {
      tagElements.push(el("span", { class: "tag-pill", style: "background: #ecfdf5; color: #047857; border-color: #a7f3d0; font-weight: 600;" }, o.rate));
    }

    if (tagsInfo.screenTag && tagsInfo.screenTag.key === "noscreen") {
      tagElements.push(el("span", { class: `tag-pill ${tagsInfo.screenTag.class}` }, tagsInfo.screenTag.label));
    }

    if (tagsInfo.reqTags && tagsInfo.reqTags.length > 0) {
      tagsInfo.reqTags.forEach(r => {
        tagElements.push(el("span", { class: `tag-pill ${r.class}` }, r.label));
      });
    }

    const tagsRow = el("div", { class: "market-tags-row" }, ...tagElements);

    // 3. SNIPPET DE RESUME (Nettoyé avec dates françaises)
    const cleanedSummary = cleanOfferSummary(o.summary || "");
    const summaryBlock = cleanedSummary ? el("div", { class: "market-summary-snippet", title: cleanedSummary }, cleanedSummary) : null;

    // 4. FOOTER / NETWORKING & ACTIONS
    const networkSearchUrl = recruiterSearchUrl || companySearchUrl;
    const footer = el("div", { class: "market-card-footer" },
      el("div", { class: "market-footer-left" },
        cleanCompany ? el("a", {
          href: networkSearchUrl,
          target: "_blank",
          rel: "noopener",
          class: "btn-linkedin-quick",
          style: "height: 28px; padding: 0 10px; font-size: 11.5px;",
          title: `Rechercher les décideurs et recruteurs de ${cleanCompany} sur LinkedIn`
        }, svgIcon("linkedin"), el("span", {}, "Décideurs & RH LinkedIn ↗")) : null
      ),
      el("div", { class: "market-footer-right" },
        el("button", {
          class: `btn-copy ${isApplied ? "active" : ""}`,
          title: isApplied ? "Marqué comme postulé" : "Marquer comme postulé",
          style: (isApplied ? "background: #dcfce7; color: #15803d; border-color: #bbf7d0; font-weight: 600;" : "") + " height: 30px; padding: 0 10px; font-size: 12px; display: inline-flex; align-items: center; gap: 5px;",
          onclick: () => updateOfferStatus(o, "postulé")
        }, svgIcon("check"), document.createTextNode(isApplied ? " Postulé" : " Postuler")),

        el("a", {
          href: o.url,
          target: "_blank",
          rel: "noopener",
          class: "btn-sm-primary",
          style: "text-decoration: none; height: 30px; padding: 0 12px; font-size: 12px; white-space: nowrap;"
        }, document.createTextNode("Voir l'offre "), svgIcon("external"))
      )
    );

    card.append(topRow, tagsRow);
    if (summaryBlock) card.append(summaryBlock);
    card.append(footer);
    container.append(card);
  });
}

function updateActiveFilterCount(filteredCount) {
  let count = 0;
  if (marketSelectedContracts.length > 0 && marketSelectedContracts.length < 6) count++;
  if (marketSelectedModes.length > 0 && marketSelectedModes.length < 3) count++;
  if (marketSelectedMetiers.length > 0 && marketSelectedMetiers.length < 18) count++;
  if (marketSelectedExperience.length > 0 && marketSelectedExperience.length < 3) count++;
  if (marketSelectedCompanyTypes.length > 0 && marketSelectedCompanyTypes.length < 4) count++;
  if (marketScoreMin > 0) count++;
  if (marketTjmMin > 0) count++;
  if (marketScreenType !== "all") count++;
  if (marketSalaryMin !== 0 && marketSalaryMin !== "0") count++;
  if (marketShiftType !== "all") count++;
  if (marketDiplomaType !== "all") count++;
  if (marketLangType !== "all") count++;
  if (marketLicenseType !== "all") count++;
  if (marketSourceFilter !== "all") count++;
  if (marketStatusFilter !== "all") count++;
  if (marketDatePosted !== "all") count++;
  if (marketWorkTime !== "all") count++;

  const badge = $("market-filter-badge");
  if (badge) {
    if (count > 0) {
      badge.textContent = String(count);
      badge.style.display = "inline-block";
    } else {
      badge.style.display = "none";
    }
  }

  const btnResetQuick = $("btn-reset-filters-quick") || $("btn-reset-filters-unified");
  if (btnResetQuick) {
    if (typeof activeScope === "undefined" || activeScope === "market") {
      btnResetQuick.style.display = count > 0 ? "inline-flex" : "none";
    }
  }

  const drawerCount = $("drawer-match-count");
  if (drawerCount) {
    drawerCount.textContent = `${filteredCount} opportunité(s) correspondent à vos critères`;
  }
}

function resetAllFilters() {
  // 1. Réinitialiser la barre principale
  if ($("market-q")) $("market-q").value = "";
  if ($("market-city")) $("market-city").value = "Nice";
  if ($("market-radius")) $("market-radius").value = "exact";
  if ($("market-sort")) $("market-sort").value = "score";
  marketSortBy = "score";

  // 2. Réinitialiser les multi-sélections
  marketSelectedContracts = ["freelance", "cdi", "cdd", "interim", "alternance", "stage"];
  marketSelectedModes = ["remote", "hybrid", "onsite"];
  marketSelectedMetiers = [
    "uiux", "da", "social", "copy", "ecom", "nocode", "dev",
    "boutique", "commercial", "distribution", "boulangerie", "restauration",
    "aeroport", "surete", "transport", "medical", "esthetique", "services"
  ];
  marketSelectedExperience = ["junior", "mid", "senior"];
  marketSelectedCompanyTypes = ["startup", "agence", "grand_groupe", "pme"];

  document.querySelectorAll('#market-multiselect-contract input[type="checkbox"]').forEach(cb => cb.checked = true);
  document.querySelectorAll('#market-multiselect-mode input[type="checkbox"]').forEach(cb => cb.checked = true);
  document.querySelectorAll('#market-multiselect-metier input[type="checkbox"]').forEach(cb => cb.checked = true);
  document.querySelectorAll('#market-multiselect-experience input[type="checkbox"]').forEach(cb => cb.checked = true);
  document.querySelectorAll('#market-multiselect-company-type input[type="checkbox"]').forEach(cb => cb.checked = true);

  if ($("market-contract-label")) $("market-contract-label").textContent = "Contrats : Tous (6)";
  if ($("market-mode-label")) $("market-mode-label").textContent = "Mode : Tous (3)";
  if ($("market-metier-label")) $("market-metier-label").textContent = "Métiers : Tous (16)";
  if ($("market-experience-label")) $("market-experience-label").textContent = "Expérience : Tous (3)";
  if ($("market-company-type-label")) $("market-company-type-label").textContent = "Structures : Toutes (4)";

  // 3. Réinitialiser les curseurs / sliders
  marketScoreMin = 0;
  if ($("market-score-slider")) $("market-score-slider").value = 0;
  if ($("market-score-val")) $("market-score-val").textContent = "0+";

  marketTjmMin = 0;
  if ($("market-tjm-slider")) $("market-tjm-slider").value = 0;
  if ($("market-tjm-val")) $("market-tjm-val").textContent = "Tous";

  // 4. Réinitialiser les selects
  const resetSelect = (id, val) => { const s = $(id); if (s) s.value = val; };
  marketSalaryMin = 0;
  resetSelect("market-salary", "0");
  marketShiftType = "all";
  resetSelect("market-shift", "all");
  marketScreenType = "all";
  resetSelect("market-screen", "all");
  marketDiplomaType = "all";
  resetSelect("market-diploma", "all");
  marketLangType = "all";
  resetSelect("market-lang", "all");
  marketLicenseType = "all";
  resetSelect("market-license", "all");
  marketSourceFilter = "all";
  resetSelect("market-source", "all");
  marketStatusFilter = "all";
  resetSelect("market-status-filter", "all");
  marketDatePosted = "all";
  resetSelect("market-freshness", "all");
  marketWorkTime = "all";
  resetSelect("market-worktime", "all");

  renderMarketResults(false);
  if (typeof clearFilterCache === "function") clearFilterCache();
  showToast("Filtres réinitialisés");
}

function initMarket() {
  const mGo = $("market-go");
  if (mGo) mGo.addEventListener("click", searchMarket);

  const mQ = $("market-q");
  if (mQ) mQ.addEventListener("input", debounce(() => renderMarketResults(false), 200));

  const mCity = $("market-city");
  if (mCity) {
    mCity.addEventListener("input", debounce(() => renderMarketResults(false), 250));
    mCity.addEventListener("keydown", (e) => { if (e.key === "Enter") renderMarketResults(false); });
  }

  const mRad = $("market-radius");
  if (mRad) mRad.addEventListener("change", () => renderMarketResults(false));

  const mSort = $("market-sort");
  if (mSort) {
    mSort.addEventListener("change", (e) => {
      marketSortBy = e.target.value;
      if (typeof saveFilterCache === "function") saveFilterCache({ market_sort: marketSortBy });
      renderMarketResults(false);
    });
  }

  // Curseur Score min
  const scoreSlider = $("market-score-slider");
  const scoreVal = $("market-score-val");
  if (scoreSlider) {
    scoreSlider.addEventListener("input", (e) => {
      marketScoreMin = parseInt(e.target.value, 10);
      if (scoreVal) scoreVal.textContent = `${marketScoreMin}+`;
      if (typeof saveFilterCache === "function") saveFilterCache({ market_score_min: marketScoreMin });
      renderMarketResults(false);
    });
  }

  // Curseur TJM min
  const tjmSlider = $("market-tjm-slider");
  const tjmVal = $("market-tjm-val");
  if (tjmSlider) {
    tjmSlider.addEventListener("input", (e) => {
      marketTjmMin = parseInt(e.target.value, 10);
      if (tjmVal) tjmVal.textContent = marketTjmMin > 0 ? `${marketTjmMin} €/j` : "Tous";
      if (typeof saveFilterCache === "function") saveFilterCache({ market_tjm_min: marketTjmMin });
      renderMarketResults(false);
    });
  }

  const statusFilterSelect = $("market-status-filter");
  if (statusFilterSelect) {
    statusFilterSelect.addEventListener("change", (e) => {
      marketStatusFilter = e.target.value;
      if (typeof saveFilterCache === "function") saveFilterCache({ market_status: marketStatusFilter });
      renderMarketResults(false);
    });
  }

  const freshSelect = $("market-freshness");
  if (freshSelect) {
    freshSelect.addEventListener("change", (e) => {
      marketDatePosted = e.target.value;
      if (typeof saveFilterCache === "function") saveFilterCache({ market_freshness: marketDatePosted });
      renderMarketResults(false);
    });
  }

  const salarySelect = $("market-salary");
  if (salarySelect) {
    salarySelect.addEventListener("change", (e) => {
      marketSalaryMin = e.target.value === "with_salary" ? "with_salary" : Number(e.target.value);
      if (typeof saveFilterCache === "function") saveFilterCache({ market_salary: marketSalaryMin });
      renderMarketResults(false);
    });
  }

  // Toggle du tiroir de filtres
  const btnToggle = $("market-filter-toggle");
  const drawer = $("market-filter-drawer");
  if (btnToggle && drawer) {
    btnToggle.addEventListener("click", () => {
      const isOpen = drawer.style.display !== "none";
      drawer.style.display = isOpen ? "none" : "flex";
      btnToggle.classList.toggle("open", !isOpen);
      btnToggle.setAttribute("aria-expanded", String(!isOpen));
    });
  }

  const btnCloseDrawer = $("btn-close-filters");
  if (btnCloseDrawer && drawer && btnToggle) {
    btnCloseDrawer.addEventListener("click", () => {
      drawer.style.display = "none";
      btnToggle.classList.remove("open");
      btnToggle.setAttribute("aria-expanded", "false");
    });
  }

  // Boutons de réinitialisation
  const btnReset = $("btn-reset-filters");
  if (btnReset) btnReset.addEventListener("click", resetAllFilters);
  const btnResetQuick = $("btn-reset-filters-quick");
  if (btnResetQuick) btnResetQuick.addEventListener("click", resetAllFilters);

  // Initialisation des multi-sélections
  setupMultiselect("market-multiselect-contract", "market-contract-label", "Contrats", (sel) => {
    marketSelectedContracts = sel;
    renderMarketResults(false);
  });

  setupMultiselect("market-multiselect-mode", "market-mode-label", "Mode", (sel) => {
    marketSelectedModes = sel;
    renderMarketResults(false);
  });

  setupMultiselect("market-multiselect-metier", "market-metier-label", "Métiers", (sel) => {
    marketSelectedMetiers = sel;
    renderMarketResults(false);
  });

  setupMultiselect("market-multiselect-experience", "market-experience-label", "Expérience", (sel) => {
    marketSelectedExperience = sel;
    renderMarketResults(false);
  });

  setupMultiselect("market-multiselect-company-type", "market-company-type-label", "Structures", (sel) => {
    marketSelectedCompanyTypes = sel;
    renderMarketResults(false);
  });

  // Filtres selects simples
  const bindSelect = (id, setter) => {
    const sel = $(id);
    if (sel) {
      sel.addEventListener("change", (e) => {
        setter(e.target.value);
        renderMarketResults(false);
      });
    }
  };

  bindSelect("market-screen", (v) => { marketScreenType = v; });
  bindSelect("market-salary", (v) => { marketSalaryMin = v; });
  bindSelect("market-shift", (v) => { marketShiftType = v; });
  bindSelect("market-diploma", (v) => { marketDiplomaType = v; });
  bindSelect("market-lang", (v) => { marketLangType = v; });
  bindSelect("market-license", (v) => { marketLicenseType = v; });
  bindSelect("market-source", (v) => { marketSourceFilter = v; });
  bindSelect("market-status-filter", (v) => { marketStatusFilter = v; });
  bindSelect("market-freshness", (v) => { marketDatePosted = v; });
  bindSelect("market-worktime", (v) => { marketWorkTime = v; });
}
