/**
 * RADAR — UNIVERS 1 : PROSPECTION CRM & GESTION DES CONTACTS
 */

let crmProspects = [];
let crmNetwork = [];
let crmTargetType = "all"; // 'all', 'clients', 'esn'
let crmSortBy = "score";   // 'score', 'recent', 'name'
let crmAbort = null;
let crmSelectedContracts = ["freelance", "cdi", "cdd"];

const CRM_STATUS_LIST = [
  "à contacter",
  "prise de contact",
  "email envoyé",
  "relance 1",
  "relance 2",
  "a répondu",
  "en discussion",
  "rendez-vous",
  "intéressé",
  "devis envoyé",
  "client",
  "en veille",
  "ne recrute pas",
  "pas intéressé",
  "blacklisté",
  "archivé"
];

async function loadCRMData() {
  if (crmAbort) crmAbort.abort();
  crmAbort = new AbortController();

  const searchInput = $("search-q") || $("crm-search") || { value: "" };
  const locInput = $("search-location") || $("crm-location") || { value: "Nice" };
  const radSelect = $("search-radius") || $("crm-radius") || { value: "exact" };

  const q = searchInput.value.trim();
  const loc = locInput.value.trim();
  const radius = radSelect.value;
  const status = $("crm-status") ? $("crm-status").value : "";
  const size = $("crm-size") ? $("crm-size").value : "";
  const minScore = $("crm-minscore") ? $("crm-minscore").value : "0";
  const hasEmail = ($("crm-email") && $("crm-email").checked) ? "1" : "0";

  const paramsP = new URLSearchParams({
    q, loc, radius, status, size, min_score: minScore, has_email: hasEmail
  });

  const paramsN = new URLSearchParams({
    q, loc, radius, status
  });

  try {
    const [resProspects, resNetwork] = await Promise.all([
      fetch(`/api/prospects?${paramsP}`, { signal: crmAbort.signal }),
      fetch(`/api/network?${paramsN}`, { signal: crmAbort.signal })
    ]);

    const dataP = await resProspects.json();
    const dataN = await resNetwork.json();

    crmProspects = dataP.prospects || [];
    crmNetwork = dataN.network || [];

    renderCRMResults();
    if (typeof updateFavsCounts === "function") updateFavsCounts();
  } catch (e) {
    if (e.name !== "AbortError") console.error("Erreur chargement CRM:", e);
  }
}

const debouncedLoadCRM = debounce(loadCRMData, 180);

function renderCRMResults() {
  const container = $("crm-results");
  container.replaceChildren();

  // Filtrage des prospects par contrat
  const matchingProspects = crmProspects.filter(item => {
    if (!crmSelectedContracts || crmSelectedContracts.length === 0 || crmSelectedContracts.length === 3) return true;
    const fit = getContractFit(item, true);
    if (fit.type === "hybride" || fit.label.includes("Poste")) {
      return crmSelectedContracts.includes("freelance") || crmSelectedContracts.includes("cdi");
    }
    return crmSelectedContracts.includes(fit.type);
  });

  // Filtrage du réseau ESN par contrat
  const matchingNetwork = crmNetwork.filter(item => {
    if (!crmSelectedContracts || crmSelectedContracts.length === 0 || crmSelectedContracts.length === 3) return true;
    const fit = getContractFit(item, false);
    return crmSelectedContracts.includes(fit.type);
  });

  // Dédoublonnage intelligent pour "all"
  const seen = new Set();
  const dedupedAll = [];
  for (const p of matchingProspects) {
    const key = (p.siren || p.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (key) seen.add(key);
    dedupedAll.push({ ...p, _kind: "client" });
  }
  for (const n of matchingNetwork) {
    const key = (n.siren || n.company || n.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!seen.has(key)) {
      if (key) seen.add(key);
      dedupedAll.push({ ...n, _kind: "esn" });
    }
  }

  // MISE À JOUR DYNAMIQUE DES COMPTEURS (les cibles blacklistées et archivées sont retirées du compte)
  const selectedStatus = ($("crm-status") ? $("crm-status").value : "").toLowerCase();
  const isExplicitArchiveFilter = selectedStatus.includes("blacklist") || selectedStatus.includes("archiv");
  const isNotMuted = (item) => {
    const s = (item.status || "").toLowerCase();
    return !s.includes("blacklist") && !s.includes("archiv");
  };

  const countProspects = isExplicitArchiveFilter ? matchingProspects.length : matchingProspects.filter(isNotMuted).length;
  const countNetwork = isExplicitArchiveFilter ? matchingNetwork.length : matchingNetwork.filter(isNotMuted).length;
  const countAll = isExplicitArchiveFilter ? dedupedAll.length : dedupedAll.filter(isNotMuted).length;

  if ($("count-clients")) $("count-clients").textContent = countProspects;
  if ($("count-esn")) $("count-esn").textContent = countNetwork;
  if ($("count-all")) $("count-all").textContent = countAll;
  if ($("b-total-targets")) $("b-total-targets").textContent = countAll;
  if ($("crm-opt-all")) $("crm-opt-all").textContent = `Toutes les cibles (${countAll})`;
  if ($("crm-opt-clients")) $("crm-opt-clients").textContent = `Entreprises directes (${countProspects})`;
  if ($("crm-opt-esn")) $("crm-opt-esn").textContent = `Réseau ESN & Cabinets (${countNetwork})`;

  let combined = [];
  if (crmTargetType === "clients") {
    combined = matchingProspects.map(p => ({ ...p, _kind: "client" }));
  } else if (crmTargetType === "esn") {
    combined = matchingNetwork.map(n => ({ ...n, _kind: "esn" }));
  } else {
    combined = dedupedAll;
  }

  // Tri harmonisé pour les entreprises (score, date de contact/action, alphabétique)
  combined.sort((a, b) => {
    const aMuted = !isNotMuted(a);
    const bMuted = !isNotMuted(b);
    if (aMuted !== bMuted) return aMuted ? 1 : -1;
    if (crmSortBy === "name") {
      return (a.name || "").localeCompare(b.name || "", "fr", { sensitivity: "base" });
    }
    if (crmSortBy === "recent") {
      const dateA = a.updated_at || a.first_seen_at || "";
      const dateB = b.updated_at || b.first_seen_at || "";
      return dateB.localeCompare(dateA);
    }
    return (b.score || 0) - (a.score || 0);
  });

  const activeCount = isExplicitArchiveFilter ? combined.length : combined.filter(isNotMuted).length;
  $("crm-results-count").textContent = activeCount;
  updateCRMFilterBadge();

  if (!combined.length) {
    container.append(el("div", { class: "placeholder-box" }, "Aucune cible ne correspond à ces critères."));
    return;
  }

  combined.forEach((item) => {
    const isClient = item._kind === "client";
    const statusText = (item.status || "à contacter").toLowerCase();
    const isBlacklisted = statusText.includes("blacklist");
    const isArchived = statusText.includes("archivé") || statusText.includes("archive");
    const isMuted = isBlacklisted || isArchived;

    const card = el("div", { class: `result-card ${isMuted ? "is-muted-target" : ""}` });

    let tagClass = "";
    if (statusText.includes("prise de contact")) tagClass = "contacting";
    else if (statusText.includes("envoyé")) tagClass = "sent";
    else if (statusText.includes("répondu") || statusText.includes("rendez-vous") || statusText.includes("client") || statusText.includes("intéressé") || statusText.includes("discussion")) tagClass = "good";
    else if (statusText.includes("blacklist")) tagClass = "blacklisted";
    else if (statusText.includes("ne recrute pas")) tagClass = "no-hire";
    else if (statusText.includes("veille")) tagClass = "standby";
    else if (statusText.includes("archivé")) tagClass = "archived";

    const liInfo = getLinkedInInfo(item, isClient);
    const fit = getContractFit(item, isClient);
    const careersAction = isClient ? getCareersAction(item) : null;
    const hasLiveOffer = Boolean(careersAction && careersAction.isLive);
    const preciseAddress = formatDetailedAddress(item.address, item.city);

    const summaryRow = el("div", { class: "card-summary-row" },
      el("div", { class: "card-left" },
        el("div", {
          class: `score-badge ${getScoreClass(item.score)}`,
          title: `Score d'adéquation : ${item.score || 0}/100`
        }, String(item.score || 0)),
        createAvatarNode(item, isClient),
        el("div", { class: "summary-main" },
          el("h3", {},
            isClient
              ? el("span", {}, formatCompanyName(item.name))
              : el("span", {}, item.company || "ESN"),
            hasLiveOffer ? el("span", {
              class: "tag-pill is-new",
              style: "background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; font-weight: 600;",
              title: "Offre d'emploi ou de mission active détectée sur leur site officiel"
            }, svgIcon("fire"), el("span", {}, "Offre en cours")) : null,
            el("span", { class: `tag-pill ${fit.tagClass}`, title: fit.hint }, fit.label),
            el("span", {
              class: `tag-pill ${tagClass}`,
              title: item.updated_at ? `Dernière action : ${item.updated_at}` : ""
            }, (item.status && item.status !== "à contacter" && item.updated_at)
              ? `${item.status} · ${formatTimeAgo(item.updated_at)}`
              : (item.status || "à contacter")
            )
          ),
          el("div", { class: "summary-meta" },
            isClient
              ? el("span", { style: "font-weight: 500;" }, item.sector || "Secteur non renseigné")
              : el("strong", { style: "color: #0284c7;" }, item.name + (item.title ? " · " + item.title : "")),
            el("span", {}, "·"),
            el("span", { class: "market-address-text", title: item.address ? `Adresse : ${preciseAddress}` : "Localisation" },
              svgIcon("mapPin"),
              document.createTextNode(" " + preciseAddress)
            ),
            isClient && item.size ? el("span", {
              style: (item.size.includes("1-2") || item.size.includes("seul"))
                ? "color: var(--text-faint); font-size: 11.5px;"
                : "color: var(--text-muted); font-weight: 500;"
            }, `· ${item.size}`) : null,
            (isClient && ((item.notes || "").toLowerCase().includes("designer") || (item.sector || "").toLowerCase().includes("studio de design"))) ? el("span", {
              class: "tag-pill",
              style: "background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; font-size: 11px; font-weight: 600;",
              title: "Équipe ou designer interne identifié : cible idéale pour renfort de sprint / overflow"
            }, svgIcon("users"), el("span", {}, "Équipe UX en place")) : null,
            item.website ? el("a", {
              href: item.website.startsWith("http") ? item.website : `https://${item.website}`,
              target: "_blank",
              rel: "noopener",
              style: "color: var(--text-faint); margin-left: 2px;",
              title: "Visiter le site officiel",
              onclick: (e) => e.stopPropagation()
            }, svgIcon("external")) : null
          )
        )
      ),
      el("div", { class: "card-right" },
        el("button", {
          class: `btn-fav-star ${(typeof isProspectStarred === "function" && isProspectStarred(item)) ? "active" : ""}`,
          style: "width: 32px; height: 32px; margin-right: 2px;",
          title: (typeof isProspectStarred === "function" && isProspectStarred(item)) ? "Retirer des favoris" : "Ajouter aux favoris",
          onclick: (e) => {
            e.stopPropagation();
            if (typeof toggleStarProspect === "function") toggleStarProspect(item);
          }
        }, svgIcon("star")),
        (item.status && item.status !== "à contacter" && item.updated_at)
          ? el("div", { style: "font-size: 11px; color: #b45309; font-weight: 500; white-space: nowrap;" }, `Contact : ${formatTimeAgo(item.updated_at)}`)
          : null,
        item.next_action_at ? el("div", { style: "font-size: 11.5px; color: var(--text-muted); white-space: nowrap;" }, `Relance : ${item.next_action_at}`) : null,
        el("span", { class: "chevron-indicator icon", title: "Ouvrir les messages & actions" }, svgIcon("chevron"))
      )
    );

    // Volet détaillé
    const fold = el("div", { class: "card-detail-fold" });

    // Annonce active sur le marché (si liée)
    if (item.active_offer && item.active_offer.url) {
      const offBox = el("div", {
        style: "display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 14px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px; font-size: 13px;"
      },
        el("div", { style: "display: flex; align-items: center; gap: 8px;" },
          el("span", { style: "color: #dc2626; display: flex;" }, svgIcon("fire")),
          el("div", {},
            el("strong", { style: "color: #991b1b;" }, "Offre active sur le marché : "),
            el("span", { style: "color: #1e293b; font-weight: 500;" }, item.active_offer.title),
            item.active_offer.contract ? el("span", { class: "tag-pill cdi", style: "margin-left: 8px; font-size: 11px;" }, item.active_offer.contract.toUpperCase()) : null,
            item.active_offer.source ? el("span", { style: "color: var(--text-faint); font-size: 11.5px; margin-left: 6px;" }, `· Source : ${item.active_offer.source}`) : null
          )
        ),
        el("a", {
          href: item.active_offer.url,
          target: "_blank",
          rel: "noopener",
          class: "btn-copy",
          style: "text-decoration: none; color: #dc2626; border-color: #fca5a5; background: #fff; font-weight: 600; font-size: 12px; white-space: nowrap;"
        }, svgIcon("external"), document.createTextNode(" Voir l'offre ↗"))
      );
      fold.append(offBox);
    }

    if (item.network_connections && item.network_connections.length > 0) {
      const netBox = el("div", {
        style: "display: flex; flex-direction: column; gap: 8px; padding: 10px 14px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; font-size: 13px;"
      },
        el("div", { style: "display: flex; align-items: center; justify-content: space-between;" },
          el("div", { style: "font-weight: 600; color: #166534; display: flex; align-items: center; gap: 6px;" },
            svgIcon("linkedin"),
            document.createTextNode(`Relation(s) LinkedIn dans cette entreprise (${item.network_connections.length})`)
          )
        ),
        ...item.network_connections.map(c => el("div", { style: "display: flex; justify-content: space-between; align-items: center; gap: 10px; color: #1e293b;" },
          el("div", {},
            el("strong", {}, c.name),
            document.createTextNode(` — ${c.title || "Poste non renseigné"}`),
            c.connected_on ? el("span", { style: "font-size: 11px; color: var(--text-faint); margin-left: 6px;" }, `(connecté le ${c.connected_on})`) : null
          ),
          c.linkedin_url ? el("a", { href: c.linkedin_url, target: "_blank", rel: "noopener", class: "btn-copy", style: "text-decoration: none;" }, svgIcon("external"), document.createTextNode(" Profil LinkedIn")) : null
        ))
      );
      fold.append(netBox);
    }

    const contactsBar = el("div", { class: "contacts-bar" },
      el("div", { class: "contact-col" },
        el("span", { class: "contact-label" }, isClient ? "Décideur" : "Rôle / Poste"),
        el("div", { style: "display: flex; align-items: center; gap: 6px; flex-wrap: wrap;" },
          el("span", { class: "contact-val", style: "font-weight: 500;" }, isClient ? (item.decision_makers || "—") : (item.title || "—")),
          (isClient && item.decision_makers && item.decision_makers !== "—") ? el("a", {
            href: getPersonLinkedInUrl(item.decision_makers, item.name),
            target: "_blank",
            rel: "noopener",
            class: "btn-copy",
            style: "text-decoration: none; font-size: 11px; padding: 0 6px; height: 22px; color: #0a66c2; border-color: #bae0fd; background: #f0f7ff;"
          }, svgIcon("linkedin"), document.createTextNode("Trouver sur LinkedIn ↗")) : null
        )
      ),
      el("div", { class: "contact-col" },
        el("span", { class: "contact-label" }, "Contact direct"),
        item.emails
          ? el("a", { href: `mailto:${item.emails}`, class: "contact-val" }, item.emails)
          : el("a", { href: liInfo.url, target: "_blank", rel: "noopener", class: "contact-val", style: "color: #0a66c2; display: inline-flex; align-items: center; gap: 4px;" }, svgIcon("linkedin"), document.createTextNode(liInfo.isDirect ? "Page LinkedIn" : "Recherche LinkedIn"))
      ),
      el("div", { class: "contact-col" },
        el("span", { class: "contact-label" }, isClient ? "Téléphone" : "Entreprise"),
        el("span", { class: "contact-val" }, isClient ? (item.phones || "—") : (item.company || "—"))
      ),
      el("div", { class: "contact-col" },
        el("span", { class: "contact-label" }, "Localisation"),
        el("span", {
          class: "contact-val",
          title: item.address || item.city || ""
        }, item.address ? formatAddress(item.address) : formatCity(item.city || "France"))
      )
    );

    // Actions & Statut complet (avec les nouveaux statuts de classement et d'archivage)
    const actionsBar = el("div", { class: "actions-toolbar" },
      el("div", { style: "display: flex; align-items: center; gap: 8px; font-size: 13px;" },
        el("span", { style: "color: var(--text-muted);" }, "Statut :"),
        (() => {
          const statusWrap = el("div", { style: "display: inline-flex; align-items: center; gap: 6px;" });
          const sel = el("select", { class: "filter-select" });
          CRM_STATUS_LIST.forEach((st) => {
            const opt = el("option", { value: st }, st);
            if ((item.status || "à contacter").toLowerCase() === st.toLowerCase()) opt.selected = true;
            sel.append(opt);
          });

          if (isMuted) {
            sel.disabled = true;
            sel.title = "Cible désactivée (" + item.status + "). Cliquez sur Modifier pour changer le statut.";
          }

          sel.addEventListener("change", async (e) => {
            e.stopPropagation();
            item.status = sel.value;
            const ep = isClient ? "/api/prospects/update" : "/api/network/update";
            const payload = isClient ? { siren: item.siren, status: sel.value } : { linkedin_url: item.linkedin_url, status: sel.value };
            await fetch(ep, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload)
            });
            showToast("Statut mis à jour : " + sel.value);
            renderCRMResults();
          });

          statusWrap.append(sel);

          if (isMuted) {
            const unlockBtn = el("button", {
              class: "btn-copy",
              type: "button",
              title: "Débloquer le menu pour changer le statut",
              style: "height: 28px; padding: 0 8px; font-size: 11.5px; color: var(--text-muted); cursor: pointer; display: inline-flex; align-items: center; gap: 4px;"
            }, svgIcon("unlock"), document.createTextNode(" Modifier"));
            unlockBtn.addEventListener("click", (e) => {
              e.stopPropagation();
              sel.disabled = false;
              sel.focus();
              unlockBtn.remove();
            });
            statusWrap.append(unlockBtn);
          }

          return statusWrap;
        })()
      ),
      el("div", { style: "display: flex; align-items: center; gap: 8px; flex-wrap: wrap;" },
        careersAction ? el("a", {
          href: careersAction.url,
          target: "_blank",
          rel: "noopener",
          class: "btn-copy",
          title: careersAction.title,
          style: careersAction.isLive
            ? "text-decoration: none; height: 32px; padding: 0 10px; display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: #dc2626; border-color: #fecaca; background: #fef2f2; font-weight: 600;"
            : (careersAction.isFallback
                ? "text-decoration: none; height: 32px; padding: 0 10px; display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: #0284c7; border-color: #bae6fd; background: #f0f9ff;"
                : "text-decoration: none; height: 32px; padding: 0 10px; display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: #7c3aed; border-color: #ddd6fe; background: #faf5ff;")
        }, svgIcon("external"), document.createTextNode(` ${careersAction.label}`)) : null,
        isClient ? el("a", {
          href: getDesignersLinkedInUrl(item.name),
          target: "_blank",
          rel: "noopener",
          class: "btn-copy",
          title: "Rechercher les UX/UI designers de cette entreprise pour proposer un renfort",
          style: "text-decoration: none; height: 32px; padding: 0 10px; display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: #0284c7; border-color: #bae6fd; background: #f0f9ff;"
        }, svgIcon("users"), document.createTextNode(" Chercher Designers UX/UI ↗")) : null,
        el("a", {
          href: liInfo.url,
          target: "_blank",
          rel: "noopener",
          class: "btn-linkedin-quick",
          style: "height: 32px; padding: 0 12px; font-size: 12.5px;"
        }, svgIcon("linkedin"), document.createTextNode(liInfo.isDirect ? "Ouvrir LinkedIn" : "Rechercher sur LinkedIn"))
      )
    );

    // Notes
    const notesArea = el("textarea", { class: "notes-input-area", placeholder: "Notes de cadrage, retours d'échange, raisons de classement..." });
    notesArea.value = item.notes || "";
    notesArea.addEventListener("blur", async () => {
      if (notesArea.value !== (item.notes || "")) {
        item.notes = notesArea.value;
        const ep = isClient ? "/api/prospects/update" : "/api/network/update";
        const payload = isClient ? { siren: item.siren, notes: notesArea.value } : { linkedin_url: item.linkedin_url, notes: notesArea.value };
        await fetch(ep, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
      }
    });
    notesArea.addEventListener("click", (e) => e.stopPropagation());

    // Messages pré-rédigés
    const msgBox = el("div", { class: "msg-block" });
    const msgTabs = el("div", { class: "msg-nav-tabs" });
    const msgContent = el("div", { class: "msg-body-pane" });

    const overflowMsg = `Bonjour,\n\nJ'ai vu que vous portiez le produit chez ${formatCompanyName(item.name)} avec une équipe interne.\n\nEn tant qu'UI/UX designer freelance senior basé sur la région, je sais que les roadmaps de refonte et les sprints Figma s'engorgent vite.\n\nSi jamais votre équipe fait face à des pics de charge ou a un besoin ponctuel de renfort opérationnel immédiat (Design System, audit UX, maquettes prêtes pour dev), je serais ravi d'échanger 10 minutes avec vous ou votre Lead Designer.\n\nAu plaisir d'échanger !`;

    const cdiMsg = `Bonjour,\n\nJe suis avec beaucoup d'attention le développement de vos solutions chez ${formatCompanyName(item.name)}.\n\nDesigner UI/UX & Product senior basé dans la région (${item.city || "Nice / Sophia"}), je conçois des interfaces logicielles intuitives et des Design Systems qui fluidifient la collaboration entre Product Owners et équipes techniques.\n\nSi vous prévoyez d'étoffer votre équipe interne ou d'ouvrir un poste en CDI (Product Designer / UI-UX) pour accompagner vos prochains cycles de release, je serais ravi d'échanger avec vous sur vos priorités actuelles.\n\nPortfolio et réalisations disponibles sur demande.\n\nBien cordialement,`;

    const socialMsg = `Bonjour,\n\nJe suis avec attention la communication et les projets de ${formatCompanyName(item.name)}.\n\nEn tant que spécialiste Social Media & Content Creator basé à Nice, j'accompagne des marques et agences sur leur stratégie de visibilité : création de formats courts engageants (vidéos, carrousels, visuels percutants), calendrier de publication et engagement de communauté.\n\nSi vous souhaitez dynamiser votre présence sur LinkedIn, Instagram ou TikTok, ou si vous avez besoin d'un renfort ponctuel sur vos campagnes, je serais ravi d'échanger avec vous.\n\nAu plaisir d'échanger !`;

    const esnPartnerMsg = `Bonjour,\n\nJe suis Product & UI/UX designer freelance basé sur la région de Nice / Sophia Antipolis.\n\nJe collabore avec des ESN et cabinets de conseil partenaires en renfort de staffing (sous-traitance freelance, mission régie ou forfait) sur des projets d'ergonomie logicielle, refontes de portails SaaS et création de Design Systems Figma.\n\nSi vous avez des opportunités de mission ou des besoins de renfort pour vos clients à Sophia Antipolis, Nice ou Monaco, je serais ravi de vous transmettre mon book et d'échanger avec vos équipes d'affaires.\n\nBien cordialement,`;

    const linkedinCdiMsg = `Bonjour ${item.decision_makers || ""}, je suis de près vos produits chez ${formatCompanyName(item.name)}. Designer UI/UX senior basé dans le 06, je serais ravi d'échanger avec vous si vous projetez d'intégrer un Product Designer dans votre équipe interne. Ravi de nous connecter !`;

    const msgList = isClient ? [
      { key: "email_freelance", label: "Mission Freelance", subject: item.email_subject || `Refonte UX & optimisation chez ${formatCompanyName(item.name)}`, body: item.email_1 },
      { key: "social_media", label: "Mission Social Media & CM", subject: `Stratégie social media & création de contenu pour ${formatCompanyName(item.name)}`, body: socialMsg },
      { key: "email_cdi", label: "Candidature Spontanée CDI", subject: `Candidature Spontanée : UI/UX & Product Designer chez ${formatCompanyName(item.name)}`, body: cdiMsg },
      { key: "overflow", label: "Renfort Équipe (Overflow)", subject: `Renfort UI/UX sur vos sprints / pics de charge ?`, body: overflowMsg },
      { key: "relance_1", label: "Relance J+4", subject: item.email_subject ? `Re: ${item.email_subject}` : "", body: item.relance_1 },
      { key: "linkedin_free", label: "LinkedIn Freelance", subject: null, body: item.linkedin_message },
      { key: "linkedin_cdi", label: "LinkedIn CDI", subject: null, body: linkedinCdiMsg }
    ] : [
      { key: "esn_msg", label: "Partenariat ESN (Sous-traitance)", subject: `Disponibilité UI/UX Designer Freelance (Régie / Forfait) - Côte d'Azur`, body: esnPartnerMsg }
    ];

    function showMsgTab(m) {
      [...msgTabs.children].forEach((b, i) => b.classList.toggle("active", msgList[i] === m));
      msgContent.replaceChildren();

      if (m.subject) {
        const copySubj = el("button", { class: "btn-copy" }, svgIcon("copy"), document.createTextNode(" Copier"));
        copySubj.addEventListener("click", (e) => { e.stopPropagation(); copyText(m.subject, copySubj); });
        msgContent.append(el("div", { class: "msg-subject-box" },
          el("span", {}, el("strong", { style: "color: var(--text-muted);" }, "Objet : "), m.subject),
          copySubj
        ));
      }

      const bodyPre = el("pre", { class: "msg-text-box" }, m.body || "(Aucun texte disponible)");
      const copyBody = el("button", { class: "btn-copy", style: "align-self: flex-start;" }, svgIcon("copy"), document.createTextNode(" Copier le message"));
      copyBody.addEventListener("click", (e) => { e.stopPropagation(); copyText(m.body || "", copyBody); });

      msgContent.append(bodyPre, copyBody);
    }

    msgList.forEach((m) => {
      const btnTab = el("button", { class: "msg-nav-tab" }, m.label);
      btnTab.addEventListener("click", (e) => { e.stopPropagation(); showMsgTab(m); });
      msgTabs.append(btnTab);
    });
    msgBox.append(msgTabs, msgContent);
    showMsgTab(msgList[0]);

    fold.append(contactsBar, actionsBar, notesArea, msgBox);
    card.append(summaryRow, fold);

    summaryRow.addEventListener("click", (e) => {
      if (e.target.closest("a, button, select, input, textarea")) return;
      card.classList.toggle("expanded");
    });

    container.append(card);
  });
}

function initCRM() {
  const crmSearch = $("crm-search");
  if (crmSearch) crmSearch.addEventListener("input", debouncedLoadCRM);
  const crmLoc = $("crm-location");
  if (crmLoc) crmLoc.addEventListener("input", debouncedLoadCRM);
  const crmRad = $("crm-radius");
  if (crmRad) crmRad.addEventListener("change", loadCRMData);
  const crmStatus = $("crm-status");
  if (crmStatus) crmStatus.addEventListener("change", () => {
    if (typeof saveFilterCache === "function") saveFilterCache({ crm_status: crmStatus.value });
    loadCRMData();
  });
  const crmSize = $("crm-size");
  if (crmSize) crmSize.addEventListener("change", () => {
    if (typeof saveFilterCache === "function") saveFilterCache({ crm_size: crmSize.value });
    loadCRMData();
  });
  const crmEmail = $("crm-email");
  if (crmEmail) crmEmail.addEventListener("change", () => {
    if (typeof saveFilterCache === "function") saveFilterCache({ crm_email: crmEmail.checked });
    loadCRMData();
  });
  const crmMinScore = $("crm-minscore");
  if (crmMinScore) {
    const handleScore = (e) => {
      if ($("crm-score-val")) $("crm-score-val").textContent = e.target.value;
      if (typeof saveFilterCache === "function") saveFilterCache({ crm_minscore: e.target.value });
      debouncedLoadCRM();
    };
    crmMinScore.addEventListener("input", handleScore);
    crmMinScore.addEventListener("change", handleScore);
  }
  const crmRefresh = $("crm-refresh-btn");
  if (crmRefresh) crmRefresh.addEventListener("click", loadCRMData);

  const crmContractBtn = $("crm-contract-btn");
  const crmContractContainer = $("crm-multiselect-contract");
  const crmContractLabel = $("crm-contract-label");
  const crmContractCheckboxes = document.querySelectorAll("#crm-contract-dropdown input[type='checkbox']");

  function updateCrmContractFilter() {
    crmSelectedContracts = Array.from(crmContractCheckboxes)
      .filter(cb => cb.checked)
      .map(cb => cb.value);

    if (crmSelectedContracts.length === 3) {
      crmContractLabel.textContent = "Objectifs : Tous (3)";
    } else if (crmSelectedContracts.length === 0) {
      crmContractLabel.textContent = "Objectifs : Aucun";
    } else {
      const names = { freelance: "Freelance", cdi: "CDI", cdd: "CDD" };
      crmContractLabel.textContent = "Objectifs : " + crmSelectedContracts.map(c => names[c] || c).join(", ");
    }
    if (typeof saveFilterCache === "function") saveFilterCache({ crm_contracts: crmSelectedContracts });
    renderCRMResults();
  }

  if (crmContractBtn) {
    crmContractBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      crmContractContainer.classList.toggle("open");
      crmContractBtn.setAttribute("aria-expanded", crmContractContainer.classList.contains("open"));
    });
  }

  crmContractCheckboxes.forEach(cb => {
    cb.addEventListener("change", updateCrmContractFilter);
  });

  document.addEventListener("click", (e) => {
    if (crmContractContainer && !crmContractContainer.contains(e.target)) {
      crmContractContainer.classList.remove("open");
      if (crmContractBtn) crmContractBtn.setAttribute("aria-expanded", "false");
    }
  });

  const crmTypeSelect = $("crm-type");
  if (crmTypeSelect) {
    crmTypeSelect.addEventListener("change", (e) => {
      crmTargetType = e.target.value;
      if (typeof saveFilterCache === "function") saveFilterCache({ crm_type: crmTargetType });
      updateCRMFilterBadge();
      renderCRMResults();
    });
  }

  const crmSortSelect = $("crm-sort");
  if (crmSortSelect) {
    crmSortSelect.addEventListener("change", (e) => {
      crmSortBy = e.target.value;
      if (typeof saveFilterCache === "function") saveFilterCache({ crm_sort: crmSortBy });
      renderCRMResults();
    });
  }

  updateCRMFilterBadge();
}

function updateCRMFilterBadge() {
  let count = 0;
  if ($("crm-type") && $("crm-type").value !== "all") count++;
  if ($("crm-status") && $("crm-status").value !== "") count++;
  if ($("crm-size") && $("crm-size").value !== "") count++;
  if (crmSelectedContracts && crmSelectedContracts.length < 3) count++;
  if ($("crm-email") && $("crm-email").checked) count++;
  if ($("crm-minscore") && $("crm-minscore").value !== "0") count++;

  const badge = $("crm-filter-badge");
  if (badge) {
    if (count > 0) {
      badge.textContent = String(count);
      badge.style.display = "inline-block";
    } else {
      badge.style.display = "none";
    }
  }

  if (typeof activeScope !== "undefined" && activeScope === "crm") {
    const btnReset = $("btn-reset-filters-unified");
    if (btnReset) btnReset.style.display = count > 0 ? "inline-flex" : "none";
  }
}

function resetCRMFilters() {
  if ($("crm-type")) $("crm-type").value = "all";
  crmTargetType = "all";
  if ($("crm-status")) $("crm-status").value = "";
  if ($("crm-size")) $("crm-size").value = "";
  if ($("crm-email")) $("crm-email").checked = false;
  if ($("crm-minscore")) $("crm-minscore").value = "0";
  if ($("crm-sort")) $("crm-sort").value = "score";
  crmSortBy = "score";

  crmSelectedContracts = ["freelance", "cdi", "cdd"];
  document.querySelectorAll("#crm-contract-dropdown input[type='checkbox']").forEach(cb => cb.checked = true);
  if ($("crm-contract-label")) $("crm-contract-label").textContent = "Objectifs : Tous (3)";

  if (typeof saveFilterCache === "function") {
    saveFilterCache({
      crm_type: "all",
      crm_status: "",
      crm_size: "",
      crm_email: false,
      crm_minscore: "0",
      crm_contracts: ["freelance", "cdi", "cdd"],
      crm_sort: "score"
    });
  }

  updateCRMFilterBadge();
  loadCRMData();
  showToast("Filtres Entreprises réinitialisés");
}
