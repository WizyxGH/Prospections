/**
 * RADAR — UNIVERS 2 : RECHERCHE D'OFFRES DU MARCHÉ
 */

let marketOffers = [];
let marketSelectedContracts = ["freelance", "cdi", "cdd", "interim", "alternance", "stage"];
let marketSelectedMetiers = ["uiux", "product", "creatif", "ecom", "social", "copy", "nocode"];
let marketSelectedModes = ["remote", "hybrid", "onsite"];
let marketHourlyRateMin = 0;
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
let marketExperience = "all";
let marketWorkTime = "all";
let marketCompanyType = "all";
let marketTimerInterval = null;
let marketScanning = false;

async function searchMarket() {
  if (marketScanning) return;
  marketScanning = true;
  const city = $("market-city").value.trim() || "Nice";

  $("market-go").disabled = true;
  const previousOffers = [...marketOffers];
  const existingUrls = new Set(previousOffers.map(o => o.url));

  function mergeIncoming(newBatch) {
    if (!newBatch || !newBatch.length) return;
    const addedOffers = [];
    for (const o of newBatch) {
      if (!existingUrls.has(o.url)) {
        o.is_new_discovery = true;
        marketOffers.unshift(o);
        existingUrls.add(o.url);
        addedOffers.push(o);
      }
    }
    if (addedOffers.length > 0 && typeof sendPushNotification === "function") {
      const best = addedOffers.sort((a, b) => (b.score || 0) - (a.score || 0))[0];
      if (best && best.score >= 70) {
        sendPushNotification(
          `Nouvelle offre qualifiée : ${best.title}`,
          `${best.company || "Entreprise"} · Score ${best.score}/100`,
          best.url
        );
      }
    }
    renderMarketResults(true);
  }

  // Affichage dynamique immédiat avec skeleton cards si la liste était vide
  const container = $("market-results");
  if (!previousOffers.length) {
    container.replaceChildren();
    for (let i = 0; i < 4; i++) {
      container.append(el("div", { class: "skeleton-card" },
        el("div", { style: "display: flex; gap: 12px; align-items: center;" },
          el("div", { style: "width: 36px; height: 36px; border-radius: 6px; background: #e2e8f0; flex-shrink: 0;" }),
          el("div", { style: "flex: 1; display: flex; flex-direction: column; gap: 8px;" },
            el("div", { class: "skeleton-line title" }),
            el("div", { class: "skeleton-line meta" })
          )
        )
      ));
    }
  }

  const steps = [
    "Connexion aux flux Free-Work (missions freelance)...",
    "Scraping des opportunités Welcome to the Jungle & Indeed...",
    "Analyse sémantique UI/UX & calcul de scoring d'affinité...",
    "Finalisation de l'agrégation en direct..."
  ];
  let stepIdx = 0;
  const startTime = Date.now();

  function updateStatusText() {
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    const pulse = '<span class="pulse-indicator"></span>';
    $("market-status").innerHTML = `${pulse} <strong>${steps[stepIdx % steps.length]}</strong> <span style="color: var(--text-faint); margin-left: 6px;">(${elapsed}s)</span>`;
    stepIdx++;
  }
  updateStatusText();
  if (marketTimerInterval) clearInterval(marketTimerInterval);
  marketTimerInterval = setInterval(updateStatusText, 600);

  try {
    const remoteParam = (marketSelectedModes.length === 1 && marketSelectedModes[0] === "remote") ? "1" : "0";
    const reqFreelance = (!marketSelectedContracts.includes("freelance") && marketSelectedContracts.length > 0) ? Promise.resolve() : fetch(`/api/search?types=freelance&city=${encodeURIComponent(city)}&remote=${remoteParam}&force=1`)
      .then(res => res.json())
      .then(data => mergeIncoming(data.offers))
      .catch(() => {});

    const reqCdi = (!marketSelectedContracts.includes("cdi") && marketSelectedContracts.length > 0) ? Promise.resolve() : fetch(`/api/search?types=cdi&city=${encodeURIComponent(city)}&remote=${remoteParam}&force=1`)
      .then(res => res.json())
      .then(data => mergeIncoming(data.offers))
      .catch(() => {});

    const reqCdd = (!marketSelectedContracts.includes("cdd") && marketSelectedContracts.length > 0) ? Promise.resolve() : fetch(`/api/search?types=cdd&city=${encodeURIComponent(city)}&remote=${remoteParam}&force=1`)
      .then(res => res.json())
      .then(data => mergeIncoming(data.offers))
      .catch(() => {});

    const reqLocal = (remoteParam === "1" || (!marketSelectedContracts.includes("cdi") && !marketSelectedContracts.includes("cdd") && marketSelectedContracts.length > 0)) ? Promise.resolve() : fetch(`/api/search?types=local&city=${encodeURIComponent(city)}&remote=0&force=1`)
      .then(res => res.json())
      .then(data => mergeIncoming(data.offers))
      .catch(() => {});

    await Promise.allSettled([reqFreelance, reqCdi, reqCdd, reqLocal]);
    renderMarketResults(false);
  } catch (e) {
    $("market-status").textContent = "Erreur lors de la recherche d'offres.";
    container.replaceChildren(el("div", { class: "placeholder-box" }, "Impossible de récupérer les offres. Vérifie ta connexion."));
  } finally {
    marketScanning = false;
    if (marketTimerInterval) clearInterval(marketTimerInterval);
    $("market-go").disabled = false;
  }
}

async function loadStoredOffers() {
  try {
    const res = await (await fetch("/api/offers?limit=300")).json();
    if (res && res.offers && res.offers.length) {
      marketOffers = res.offers.map(o => ({
        ...o,
        offer_type: o.contract || o.offer_type || "cdi"
      }));
      if (res.counts) {
        if ($("count-market-all")) $("count-market-all").textContent = res.total || res.offers.length;
        if ($("count-market-new")) $("count-market-new").textContent = res.counts.nouveau || 0;
        if ($("count-market-fav")) $("count-market-fav").textContent = res.counts["sauvegardé"] || 0;
      }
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
  const currentVal = sel.value;
  const sourceCounts = {};
  marketOffers.forEach(o => {
    const src = o.source || "Autre";
    sourceCounts[src] = (sourceCounts[src] || 0) + 1;
  });

  const sortedSources = Object.keys(sourceCounts).sort((a, b) => sourceCounts[b] - sourceCounts[a]);
  sel.replaceChildren(el("option", { value: "all" }, `Toutes les plateformes (${marketOffers.length})`));
  sortedSources.forEach(src => {
    const opt = el("option", { value: src }, `${src} (${sourceCounts[src]})`);
    if (src.toLowerCase() === currentVal.toLowerCase()) opt.selected = true;
    sel.append(opt);
  });
}

async function updateOfferStatus(offer, newStatus) {
  const prev = offer.status;
  offer.status = offer.status === newStatus ? "nouveau" : newStatus;
  renderMarketResults(false);
  showToast(offer.status === "nouveau" ? "Statut réinitialisé" : (offer.status === "sauvegardé" ? "⭐ Enregistré dans vos favoris !" : `Offre marquée : ${offer.status}`));
  try {
    await fetch("/api/offers/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: offer.url, status: offer.status })
    });
  } catch (e) {
    offer.status = prev;
    renderMarketResults(false);
    showToast("Erreur lors de la mise à jour");
  }
}

function renderMarketResults(isLoading = false) {
  if (!isLoading && marketTimerInterval) clearInterval(marketTimerInterval);
  const container = $("market-results");
  container.replaceChildren();

  const q = $("market-q") ? $("market-q").value.toLowerCase().trim() : "";
  const minS = $("market-minscore") ? +$("market-minscore").value : 0;

  // Déduplication par URL
  const seen = new Set();
  const uniqueOffers = [];
  for (const o of marketOffers) {
    if (!seen.has(o.url)) {
      seen.add(o.url);
      uniqueOffers.push(o);
    }
  }

  // Mise à jour dynamique des compteurs de statut
  let cntAll = uniqueOffers.length;
  let cntNew = 0, cntFav = 0;
  uniqueOffers.forEach(o => {
    const st = (o.status || "nouveau").toLowerCase();
    if (st === "nouveau" || st === "") cntNew++;
    if (st === "sauvegardé") cntFav++;
  });
  if ($("count-market-all")) $("count-market-all").textContent = cntAll;
  if ($("count-market-new")) $("count-market-new").textContent = cntNew;
  if ($("count-market-fav")) $("count-market-fav").textContent = cntFav;
  if ($("opt-market-all")) $("opt-market-all").textContent = `Toutes les offres (${cntAll})`;
  if ($("opt-market-new")) $("opt-market-new").textContent = `⚡ Nouvelles opportunités (${cntNew})`;
  if ($("opt-market-fav")) $("opt-market-fav").textContent = `⭐ Favoris (${cntFav})`;

  const filtered = uniqueOffers.filter((o) => {
    if (o.score < minS) return false;

    // 1. Contrats (multi-sélection)
    const rawContract = (o.contract || o.offer_type || "").toLowerCase();
    const fullText = `${o.title || ""} ${o.summary || ""} ${rawContract}`.toLowerCase();
    let contractKey = "cdi";
    if (rawContract.includes("interim") || rawContract.includes("intérim") || /int[ée]rim/i.test(fullText)) {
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

    // 2. Modes (Sur site vs Hybride vs Télétravail total - multi-sélection)
    const mode = getOfferMode(o);
    if (marketSelectedModes.length > 0 && marketSelectedModes.length < 3) {
      if (!marketSelectedModes.includes(mode)) return false;
    }

    // 3. Métiers & Tags
    const tagsInfo = getOfferTags(o);
    if (marketSelectedMetiers.length > 0 && marketSelectedMetiers.length < 7) {
      const matchMetier = tagsInfo.metierTags.some(m => marketSelectedMetiers.includes(m.key));
      if (!matchMetier) return false;
    }

    // 4. Écran (Avec écran vs Sans écran)
    if (marketScreenType !== "all" && tagsInfo.screenTag.key !== marketScreenType) return false;

    // 5. Diplôme
    if (marketDiplomaType === "nobook" && tagsInfo.diplomaKey !== "nobook") return false;
    if (marketDiplomaType === "required" && tagsInfo.diplomaKey !== "required") return false;

    // 6. Langue
    if (marketLangType === "fr" && tagsInfo.langKey !== "fr") return false;
    if (marketLangType === "en" && tagsInfo.langKey !== "en") return false;

    // 7. Permis
    if (marketLicenseType === "no" && tagsInfo.licenseKey !== "no") return false;
    if (marketLicenseType === "required" && tagsInfo.licenseKey !== "required") return false;

    // 8. Horaires / Travail de nuit
    if (marketShiftType === "night" && !tagsInfo.isNight) return false;
    if (marketShiftType === "day" && tagsInfo.isNight) return false;

    // 9. Taux horaire / TJM
    const comp = parseCompensation(o.rate);
    if (marketHourlyRateMin === "with_rate") {
      if (!o.rate || !comp) return false;
    } else if (Number(marketHourlyRateMin) > 0) {
      const minH = Number(marketHourlyRateMin);
      if (!comp || !comp.hourly || comp.hourly < minH) return false;
    }

    // 10. Rémunération
    if (marketSalaryMin === "with_salary") {
      if (!o.rate || !comp) return false;
    } else if (Number(marketSalaryMin) > 0) {
      const minSal = Number(marketSalaryMin);
      if (!comp || !comp.annual || comp.annual < minSal) return false;
    }

    // 11. Plateforme / Source
    if (marketSourceFilter !== "all" && (o.source || "").toLowerCase() !== marketSourceFilter.toLowerCase()) return false;

    // 12. Statut
    const status = (o.status || "nouveau").toLowerCase();
    if (marketStatusFilter !== "all") {
      if (marketStatusFilter === "sauvegardé" && status !== "sauvegardé") return false;
      if (marketStatusFilter === "postulé" && status !== "postulé") return false;
      if (marketStatusFilter === "archivé" && status !== "archivé") return false;
      if (marketStatusFilter === "nouveau" && status !== "nouveau" && status !== "") return false;
    }

    // 13. Fraîcheur / Date de publication
    if (marketDatePosted !== "all") {
      const ageDays = getOfferAgeDays(o);
      if (ageDays !== null) {
        if (marketDatePosted === "24h" && ageDays > 1) return false;
        if (marketDatePosted === "3d" && ageDays > 3) return false;
        if (marketDatePosted === "7d" && ageDays > 7) return false;
        if (marketDatePosted === "14d" && ageDays > 14) return false;
        if (marketDatePosted === "30d" && ageDays > 30) return false;
      }
    }

    // 14. Niveau d'expérience / Séniorité
    if (marketExperience !== "all") {
      const exp = getOfferExperience(o);
      if (exp !== marketExperience && exp !== "all") return false;
    }

    // 15. Temps de travail (Temps plein vs Temps partiel)
    if (marketWorkTime !== "all") {
      const wt = getOfferWorkTime(o);
      if (wt !== marketWorkTime) return false;
    }

    // 16. Type de structure / Entreprise
    if (marketCompanyType !== "all") {
      const ct = getOfferCompanyType(o);
      if (ct !== marketCompanyType) return false;
    }

    // 17. Recherche textuelle
    if (q && !`${o.title} ${o.company} ${o.location} ${o.rate || ""} ${o.summary || ""}`.toLowerCase().includes(q)) return false;

    return true;
  });

  // Tri dynamique : pertinence (score), plus récent (découverte first_seen_at), ou rémunération
  if (marketSortBy === "recent") {
    filtered.sort((a, b) => {
      const dateA = a.first_seen_at || a.created_at || "";
      const dateB = b.first_seen_at || b.created_at || "";
      if (dateA && dateB) {
        const diff = new Date(dateB).getTime() - new Date(dateA).getTime();
        if (!isNaN(diff) && diff !== 0) return diff;
      } else if (dateB && !dateA) {
        return 1;
      } else if (dateA && !dateB) {
        return -1;
      }
      return (b.score || 0) - (a.score || 0);
    });
  } else if (marketSortBy === "rate") {
    filtered.sort((a, b) => {
      const compA = parseCompensation(a.rate);
      const compB = parseCompensation(b.rate);
      const valA = compA ? (compA.annual || (compA.hourly ? compA.hourly * 1820 : 0)) : 0;
      const valB = compB ? (compB.annual || (compB.hourly ? compB.hourly * 1820 : 0)) : 0;
      if (valB !== valA) return valB - valA;
      return (b.score || 0) - (a.score || 0);
    });
  } else {
    // Par défaut : pertinence (score décroissant)
    filtered.sort((a, b) => (b.score || 0) - (a.score || 0));
  }

  // Mise à jour du badge de filtres et du compteur drawer
  updateActiveFilterCount(filtered.length);

  if (isLoading) {
    $("market-status").innerHTML = `<span class="pulse-indicator"></span> <strong>Scan en direct des agrégateurs...</strong> ${filtered.length} opportunité(s) agrégée(s)`;
  } else {
    $("market-status").innerHTML = `<span style="color: var(--success); font-weight: 600;">${filtered.length} opportunité(s) qualifiée(s)</span> sur ${uniqueOffers.length} en base · réparties sur 16 agrégateurs`;
  }

  if (!filtered.length) {
    container.append(el("div", { class: "placeholder-box" }, isLoading ? "Chargement des opportunités en direct..." : "Aucune offre ne correspond à ces critères."));
    return;
  }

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
    let modeLabel = "🏢 Sur site";
    let modeClass = "tag-onsite";
    if (mode === "remote") {
      modeLabel = "🏠 Full Remote";
      modeClass = "tag-remote";
    } else if (mode === "hybrid") {
      modeLabel = "🔀 Hybride";
      modeClass = "tag-hybrid";
    }

    const tagsInfo = getOfferTags(o);
    const cleanCompany = cleanCompanyName(o.company || "");
    const companySearchUrl = `https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent((cleanCompany || "") + " " + (o.location || ""))}`;
    const recruiterSearchUrl = getRecruiterLinkedInUrl(cleanCompany);

    const isFav = o.status === "sauvegardé";
    const isApplied = o.status === "postulé";
    const isArchived = o.status === "archivé";
    const isFresh = Boolean(o.is_new_discovery || o.status === "nouveau") && !isFav && !isApplied && !isArchived;
    const timeAgo = o.first_seen_at ? formatTimeAgo(o.first_seen_at) : "";

    // Source style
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

    const card = el("div", { class: `market-offer-card ${isFav ? "highlight" : ""}` });

    // 1. TOP ROW: Identity (Logo + Meta + Title) & Direct Actions (Score + Fav)
    const topRow = el("div", { class: "market-card-top" },
      el("div", { class: "market-card-identity" },
        createAvatarNode({ name: cleanCompany || "Entreprise", company: cleanCompany }, true),
        el("div", { class: "market-card-info" },
          el("div", { class: "market-company-line" },
            el("span", { class: "market-company-name" }, cleanCompany || "Entreprise"),
            el("span", {}, "·"),
            el("span", {}, o.location || "Nice"),
            el("span", { class: `tag-source ${srcClass}` }, o.source || "Annonce"),
            timeAgo ? el("span", { style: "color: var(--text-faint); font-size: 11.5px;" }, `· Découverte ${timeAgo}`) : null,
            isFresh ? el("span", { class: "tag-pill is-new", style: "font-size: 11px; padding: 1px 7px;" }, "⚡ Nouveau") : null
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
          class: `btn-fav-star ${isFav ? "active" : ""}`,
          title: isFav ? "Retirer des favoris" : "Ajouter aux favoris",
          onclick: () => updateOfferStatus(o, "sauvegardé")
        }, svgIcon("star"))
      )
    );

    // 2. TAGS ROW : Zéro redondance, uniquement les données utiles
    const tagElements = [
      el("span", { class: `tag-pill ${contractClass}` }, contractLabel),
      el("span", { class: `tag-pill ${modeClass}` }, modeLabel)
    ];

    // Un seul métier principal dé-dupliqué
    if (tagsInfo.primaryMetierTag) {
      tagElements.push(el("span", { class: `tag-pill ${tagsInfo.primaryMetierTag.class}` }, tagsInfo.primaryMetierTag.label));
    }

    // Rémunération / TJM si présent
    if (o.rate) {
      tagElements.push(el("span", { class: "tag-pill", style: "background: #ecfdf5; color: #047857; border-color: #a7f3d0; font-weight: 600;" }, `💰 ${o.rate}`));
    }

    // Afficher « Sans écran » seulement si le poste est physique / hors écran
    if (tagsInfo.screenTag && tagsInfo.screenTag.key === "noscreen") {
      tagElements.push(el("span", { class: `tag-pill ${tagsInfo.screenTag.class}` }, tagsInfo.screenTag.label));
    }

    // Exigences discriminantes actives uniquement (Anglais requis, Permis B, Horaires décalés)
    if (tagsInfo.reqTags && tagsInfo.reqTags.length > 0) {
      tagsInfo.reqTags.forEach(r => {
        tagElements.push(el("span", { class: `tag-pill ${r.class}` }, r.label));
      });
    }

    const tagsRow = el("div", { class: "market-tags-row" }, ...tagElements);

    // 3. SNIPPET DE RESUME / DESCRIPTION (2 lignes max)
    const summaryBlock = o.summary ? el("div", { class: "market-summary-snippet", title: o.summary }, o.summary) : null;

    // 4. FOOTER / NETWORKING & ACTIONS CLAIRES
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
        }, svgIcon("linkedin"), el("span", {}, "👥 Décideurs & RH LinkedIn ↗")) : null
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
  if (marketSelectedMetiers.length > 0 && marketSelectedMetiers.length < 7) count++;
  if (marketScreenType !== "all") count++;
  if (marketHourlyRateMin !== 0 && marketHourlyRateMin !== "0") count++;
  if (marketSalaryMin !== 0 && marketSalaryMin !== "0") count++;
  if (marketShiftType !== "all") count++;
  if (marketDiplomaType !== "all") count++;
  if (marketLangType !== "all") count++;
  if (marketLicenseType !== "all") count++;
  if (marketSourceFilter !== "all") count++;
  if (marketStatusFilter !== "all") count++;
  if (marketDatePosted !== "all") count++;
  if (marketExperience !== "all") count++;
  if (marketWorkTime !== "all") count++;
  if (marketCompanyType !== "all") count++;

  const badge = $("market-filter-badge");
  if (badge) {
    if (count > 0) {
      badge.textContent = String(count);
      badge.style.display = "inline-block";
    } else {
      badge.style.display = "none";
    }
  }

  const btnResetQuick = $("btn-reset-filters-quick");
  if (btnResetQuick) {
    btnResetQuick.style.display = count > 0 ? "inline-flex" : "none";
  }

  const drawerCount = $("drawer-match-count");
  if (drawerCount) {
    drawerCount.textContent = `${filteredCount} opportunité(s) correspondent à vos critères`;
  }
}

function resetAllFilters() {
  marketSelectedContracts = ["freelance", "cdi", "cdd", "interim", "alternance", "stage"];
  marketSelectedMetiers = ["uiux", "product", "creatif", "ecom", "social", "copy", "nocode"];
  marketSelectedModes = ["remote", "hybrid", "onsite"];
  marketHourlyRateMin = 0;
  marketSalaryMin = 0;
  marketShiftType = "all";
  marketScreenType = "all";
  marketDiplomaType = "all";
  marketLangType = "all";
  marketLicenseType = "all";
  marketSourceFilter = "all";
  marketStatusFilter = "all";
  marketDatePosted = "all";
  marketExperience = "all";
  marketWorkTime = "all";
  marketCompanyType = "all";

  // Reset checkboxes
  document.querySelectorAll('#market-multiselect-contract input[type="checkbox"]').forEach(cb => cb.checked = true);
  document.querySelectorAll('#market-multiselect-metier input[type="checkbox"]').forEach(cb => cb.checked = true);
  document.querySelectorAll('#market-multiselect-mode input[type="checkbox"]').forEach(cb => cb.checked = true);
  if ($("market-contract-label")) $("market-contract-label").textContent = "Contrats : Tous (6)";
  if ($("market-metier-label")) $("market-metier-label").textContent = "Métiers : Tous (7)";
  if ($("market-mode-label")) $("market-mode-label").textContent = "Mode : Tous (3)";

  // Reset selects
  const resetSelect = (id, val) => { const s = $(id); if (s) s.value = val; };
  resetSelect("market-screen", "all");
  resetSelect("market-hourly-rate", "0");
  resetSelect("market-salary", "0");
  resetSelect("market-shift", "all");
  resetSelect("market-diploma", "all");
  resetSelect("market-lang", "all");
  resetSelect("market-license", "all");
  resetSelect("market-source", "all");
  resetSelect("market-status-filter", "all");
  resetSelect("market-freshness", "all");
  resetSelect("market-experience", "all");
  resetSelect("market-worktime", "all");
  resetSelect("market-company-type", "all");

  renderMarketResults(false);
  showToast("Filtres réinitialisés");
}

function initMarket() {
  const mGo = $("market-go");
  if (mGo) mGo.addEventListener("click", searchMarket);
  const mQ = $("market-q");
  if (mQ) mQ.addEventListener("input", () => renderMarketResults(false));
  const mMinScore = $("market-minscore");
  if (mMinScore) {
    mMinScore.addEventListener("change", () => renderMarketResults(false));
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

  setupMultiselect("market-multiselect-metier", "market-metier-label", "Métiers", (sel) => {
    marketSelectedMetiers = sel;
    renderMarketResults(false);
  });

  setupMultiselect("market-multiselect-mode", "market-mode-label", "Mode", (sel) => {
    marketSelectedModes = sel;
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
  bindSelect("market-hourly-rate", (v) => { marketHourlyRateMin = v; });
  bindSelect("market-salary", (v) => { marketSalaryMin = v; });
  bindSelect("market-shift", (v) => { marketShiftType = v; });
  bindSelect("market-diploma", (v) => { marketDiplomaType = v; });
  bindSelect("market-lang", (v) => { marketLangType = v; });
  bindSelect("market-license", (v) => { marketLicenseType = v; });
  bindSelect("market-source", (v) => { marketSourceFilter = v; });
  bindSelect("market-status-filter", (v) => { marketStatusFilter = v; });
  bindSelect("market-sort", (v) => { marketSortBy = v; });
  bindSelect("market-freshness", (v) => { marketDatePosted = v; });
  bindSelect("market-experience", (v) => { marketExperience = v; });
  bindSelect("market-worktime", (v) => { marketWorkTime = v; });
  bindSelect("market-company-type", (v) => { marketCompanyType = v; });
}
