/**
 * RADAR — FONCTIONS UTILITAIRES & HELPERS DOM
 */

const $ = (id) => document.getElementById(id);

const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "class") node.className = value;
    else if (value !== undefined) node.setAttribute(key, value);
  }
  for (const child of children) {
    if (child !== null && child !== undefined && child !== "") node.append(child);
  }
  return node;
};

const icons = {
  mail: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>',
  external: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
  send: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
  copy: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  chevron: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
  linkedin: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/></svg>',
  search: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  users: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  briefcase: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
  lock: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  unlock: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>',
  edit: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
  star: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  fire: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 17c1.38 0 2.5-1.12 2.5-2.5 0-1.63-1.04-2.8-2.07-3.95C10.5 9.5 10 8.5 10 7a6 6 0 0 1 8.27 5.56A6 6 0 1 1 6 13c0 .8.2 1.55.5 2.22"/></svg>',
  archive: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/></svg>'
};

function svgIcon(name) {
  const span = document.createElement("span");
  span.className = "icon";
  span.innerHTML = icons[name] || "";
  return span;
}

function debounce(fn, delay = 180) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), delay);
  };
}

function showToast(text, isGood = true) {
  let container = $("toast-container");
  if (!container) {
    container = el("div", { id: "toast-container", class: "toast-container" });
    document.body.append(container);
  }
  const toast = el("div", { class: "toast-pill" },
    svgIcon(isGood ? "check" : "mail"),
    document.createTextNode(text)
  );
  container.append(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(8px)";
    setTimeout(() => toast.remove(), 250);
  }, 2200);
}

function copyText(text, btn) {
  navigator.clipboard.writeText(text).then(() => {
    const prevHtml = btn.innerHTML;
    btn.classList.add("copied");
    btn.replaceChildren(svgIcon("check"), document.createTextNode(" Copié"));
    showToast("Copié dans le presse-papier !");
    setTimeout(() => {
      btn.classList.remove("copied");
      btn.innerHTML = prevHtml;
    }, 1500);
  });
}

function formatCompanyName(raw) {
  if (!raw) return "Entreprise";
  let clean = raw.replace(/(\([^)]*\))(\s*\1)+/g, "$1").trim();
  function naturalCase(str) {
    return str.split(/(\s+|[-/])/).map(w => {
      if (/^(sas|sarl|sa|sasu|eurl|sci)$/i.test(w)) return w.toUpperCase();
      if (w.includes(".")) return w.toLowerCase();
      if (w.length <= 1) return w.toUpperCase();
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    }).join("");
  }
  const match = clean.match(/^(.*?)\s*\((.*?)\)(.*)$/);
  if (match) {
    const legal = match[1].trim();
    const commercial = match[2].trim();
    if (commercial && legal && commercial.toLowerCase() !== legal.toLowerCase()) {
      return `${naturalCase(commercial)} (${naturalCase(legal)})`;
    }
    return naturalCase(commercial || legal);
  }
  return naturalCase(clean);
}

function cleanCompanyName(name) {
  if (!name) return "";
  let s = name.replace(/\s*\(.*?\)\s*/g, "").trim();
  s = s.replace(/\b(SAS|SASU|SARL|EURL|SA|SNC|GIE|INC|LTD|CORP|GROUP|GROUPE)\b/gi, "").trim();
  return s.replace(/\s+/g, " ");
}

function extractDomain(url) {
  if (!url) return "";
  try {
    const u = new URL(url.startsWith("http") ? url : "https://" + url);
    return u.hostname.replace(/^www\./, "");
  } catch (e) {
    return "";
  }
}

function getEntityDomain(item) {
  if (!item) return "";
  const rawUrl = item.website || item.url || "";
  if (rawUrl) {
    const d = extractDomain(rawUrl);
    if (d && !d.includes("linkedin.com") && !d.includes("google.com")) return d;
  }

  const comp = ((item.company || "") + " " + (item.name || "")).toLowerCase();
  const li = (item.linkedin || item.linkedin_url || "").toLowerCase();

  if (comp.includes("inetum") || li.includes("inetum")) return "inetum.com";
  if (comp.includes("nyou") || li.includes("nyou")) return "nyou.tech";
  if (comp.includes("shakebiz") || li.includes("shakebiz")) return "shakebiz.fr";
  if (comp.includes("tendances") || li.includes("tendances")) return "tendances.group";
  if (comp.includes("nice-matin") || comp.includes("nice matin") || li.includes("nice-matin")) return "nicematin.com";
  if (comp.includes("amadeus") || li.includes("amadeus")) return "amadeus.com";
  if (comp.includes("alten") || li.includes("alten")) return "alten.com";
  if (comp.includes("capgemini") || li.includes("capgemini")) return "capgemini.com";
  if (comp.includes("sopra") || li.includes("sopra")) return "soprasteria.com";
  if (comp.includes("davidson") || li.includes("davidson")) return "davidson.fr";
  if (comp.includes("extia") || li.includes("extia")) return "extia.fr";
  if (comp.includes("avisto") || li.includes("avisto")) return "avisto.com";
  if (comp.includes("exalt") || li.includes("exalt")) return "exalt-company.com";
  if (comp.includes("smile") || li.includes("smile")) return "smile.eu";
  if (comp.includes("klanik") || li.includes("klanik")) return "klanik.com";
  if (comp.includes("squad") || li.includes("squad")) return "squad.fr";
  if (comp.includes("softeam") || li.includes("softeam")) return "softeam.fr";
  if (comp.includes("youstock") || li.includes("youstock")) return "youstock.fr";
  if (comp.includes("bodyguard") || li.includes("bodyguard")) return "bodyguard.ai";
  if (comp.includes("trainsweateat") || li.includes("trainsweateat")) return "trainsweateat.com";
  if (comp.includes("epicnpoc") || li.includes("epicnpoc")) return "epicnpoc.com";
  if (comp.includes("harissa") || li.includes("harissa")) return "harissastudio.com";

  return "";
}

function formatCity(city) {
  if (!city) return "France";
  return city.toLowerCase().replace(/(^|[\s\-])([a-zà-ÿ])/g, (m, sep, char) => sep + char.toUpperCase());
}

function formatAddress(addr) {
  if (!addr) return "";
  const cleaned = addr.replace(/\s+/g, " ").trim();
  return cleaned.toLowerCase()
    .replace(/(^|[\s\-])([a-zà-ÿ])/g, (m, sep, char) => sep + char.toUpperCase())
    .replace(/\b(\d{5})\b/g, (m) => m)
    .replace(/\b(sas|sasu|sarl|sci|eurl|sa|bp|wtc2?|zi|za)\b/gi, (m) => m.toUpperCase());
}

const AVATAR_PALETTES = [
  { bg: "#eff6ff", text: "#1d4ed8", border: "#bfdbfe" },
  { bg: "#f0fdf4", text: "#15803d", border: "#bbf7d0" },
  { bg: "#fdf4ff", text: "#7e22ce", border: "#f5d0fe" },
  { bg: "#fff7ed", text: "#c2410c", border: "#fed7aa" },
  { bg: "#f0fdfa", text: "#0f766e", border: "#99f6e4" },
  { bg: "#fef2f2", text: "#b91c1c", border: "#fecaca" },
  { bg: "#f8fafc", text: "#334155", border: "#cbd5e1" },
];

function getAvatarColors(name) {
  let hash = 0;
  for (let i = 0; i < (name || "").length; i++) {
    hash = (hash << 5) - hash + name.charCodeAt(i);
    hash |= 0;
  }
  return AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];
}

function createMonogramNode(initials, nameStr, isClient) {
  const pal = getAvatarColors(nameStr);
  return el("div", {
    class: `entity-avatar-fallback ${isClient ? "" : "person"}`,
    style: `background: ${pal.bg}; color: ${pal.text}; border-color: ${pal.border}; font-weight: 600; font-size: 12.5px;`
  }, initials);
}

function createAvatarNode(item, isClient) {
  const wrap = el("div", { class: "entity-avatar-box" });
  const nameStr = isClient ? formatCompanyName(item.name) : (item.name || item.company || "Contact");
  const words = nameStr.replace(/[^a-zA-Z0-9\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  let initials = "EN";
  if (words.length >= 2) {
    initials = (words[0][0] + words[1][0]).toUpperCase();
  } else if (words.length === 1 && words[0].length >= 2) {
    initials = words[0].substring(0, 2).toUpperCase();
  } else if (words.length === 1) {
    initials = words[0][0].toUpperCase();
  }

  // Photo réelle pour les profils individuels LinkedIn s'ils en ont une
  if (!isClient && (item.photo_url || item.avatar_url)) {
    const img = el("img", {
      src: item.photo_url || item.avatar_url,
      alt: nameStr,
      class: "entity-avatar-img person",
      loading: "lazy"
    });
    img.onerror = () => {
      img.remove();
      wrap.append(createMonogramNode(initials, nameStr, isClient));
    };
    wrap.append(img);
    return wrap;
  }

  // Vrais logos / Favicons restaurés pour les entreprises & ESN
  const domain = getEntityDomain(item);
  if (domain) {
    const img = el("img", {
      src: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`,
      alt: nameStr,
      class: "entity-avatar-img",
      loading: "lazy"
    });
    img.onerror = () => {
      img.remove();
      wrap.append(createMonogramNode(initials, nameStr, isClient));
    };
    wrap.append(img);
    return wrap;
  }

  wrap.append(createMonogramNode(initials, nameStr, isClient));
  return wrap;
}

function getPersonLinkedInUrl(personName, companyName) {
  const cleanComp = cleanCompanyName(companyName);
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(personName + (cleanComp ? ' "' + cleanComp + '"' : ''))}`;
}

function getTeamLinkedInUrl(companyName, metier, companyLinkedin) {
  const clean = cleanCompanyName(companyName);
  if (!clean && !companyLinkedin) return "";

  if (companyLinkedin && companyLinkedin.includes("linkedin.com/company/")) {
    const base = companyLinkedin.replace(/\/+$/, "");
    const m = (metier || "").toLowerCase();
    let kw = "designer";
    if (m.includes("social") || m.includes("commun") || m.includes("media") || m.includes("média") || m.includes("com")) {
      kw = "communication";
    } else if (m.includes("copy") || m.includes("rédac") || m.includes("content") || m.includes("writ")) {
      kw = "content";
    }
    return `${base}/people/?keywords=${encodeURIComponent(kw)}`;
  }

  const m = (metier || "").toLowerCase();
  let titleQuery = 'UX OR UI OR Designer OR "Product Designer"';
  if (m.includes("social") || m.includes("commun") || m.includes("media") || m.includes("média") || m.includes("com")) {
    titleQuery = '"Social Media" OR "Community Manager" OR "Communication" OR Marketing';
  } else if (m.includes("copy") || m.includes("rédac") || m.includes("content") || m.includes("writ")) {
    titleQuery = 'Copywriter OR "Concepteur-rédacteur" OR Content OR "Rédacteur"';
  }
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(clean)}&titleFreeText=${encodeURIComponent(titleQuery)}`;
}

function getRecruiterLinkedInUrl(companyName, companyLinkedin) {
  const clean = cleanCompanyName(companyName);
  if (!clean && !companyLinkedin) return "";

  if (companyLinkedin && companyLinkedin.includes("linkedin.com/company/")) {
    const base = companyLinkedin.replace(/\/+$/, "");
    return `${base}/people/?keywords=${encodeURIComponent("recruteur")}`;
  }

  const titleQuery = 'Recruteur OR Recruiter OR "Talent Acquisition" OR RH OR "Ressources Humaines"';
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(clean)}&titleFreeText=${encodeURIComponent(titleQuery)}`;
}

function getDesignersLinkedInUrl(companyName, companyLinkedin) {
  return getTeamLinkedInUrl(companyName, "design", companyLinkedin);
}

function getLinkedInInfo(item, isClient) {
  const direct = (item.linkedin || item.linkedin_url || "").trim();
  if (direct) {
    const href = direct.startsWith("http") ? direct : `https://${direct}`;
    return { url: href, isDirect: true, title: "Ouvrir la page LinkedIn officielle", label: "LinkedIn ↗" };
  }
  if (isClient) {
    const rawName = (item.name || "").replace(/\s*\(.*?\)\s*/g, "").trim();
    const query = [rawName, item.city].filter(Boolean).join(" ");
    return {
      url: `https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent(query)}`,
      isDirect: false,
      title: `Rechercher ${rawName} sur LinkedIn`,
      label: "LinkedIn ↗"
    };
  } else {
    const query = [item.name, item.company].filter(Boolean).join(" ");
    return {
      url: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(query)}`,
      isDirect: false,
      title: `Rechercher ${item.name} sur LinkedIn`,
      label: "LinkedIn ↗"
    };
  }
}

function getScoreClass(score) {
  const s = Number(score) || 0;
  if (s >= 80) return "score-hot";       // >= 80 : Vert émeraude (Top opportunité)
  if (s >= 65) return "score-high";      // 65-79 : Bleu accent (Très pertinent)
  if (s >= 50) return "score-medium";    // 50-64 : Ambre / Orangé (Moyen)
  return "score-low";                    // < 50 : Gris neutre (Secondaire)
}

function getContractFit(item, isClient) {
  if (!isClient) {
    return {
      type: "freelance",
      label: "Freelance",
      tagClass: "freelance",
      hint: "ESN / Réseau : missions de sous-traitance régie/forfait"
    };
  }
  const naf = (item.naf || "").trim();
  const size = (item.size || "").toLowerCase().trim();
  const sector = (item.sector || "").toLowerCase().trim();

  // Agence ou studio avec page carrière ou offre ouverte -> Freelance & Poste
  if (item.careers_url && (naf.startsWith("73.11") || naf.startsWith("74.10") || naf.startsWith("70.21") || sector.includes("agence") || sector.includes("publicit") || sector.includes("design"))) {
    return {
      type: "freelance",
      label: "Freelance & Poste",
      tagClass: "freelance",
      hint: "Agence ouverte aux missions freelance ET ayant un poste ouvert"
    };
  }

  // Agences web / com / pub / design -> Freelance
  if (naf.startsWith("73.11") || naf.startsWith("74.10") || naf.startsWith("70.21") || sector.includes("agence") || sector.includes("publicit") || sector.includes("design")) {
    return {
      type: "freelance",
      label: "Freelance",
      tagClass: "freelance",
      hint: "Agence / Studio : renfort de production sur projets clients"
    };
  }

  // Grandes PME / ETI / Scale-ups (20+ salariés) ou espace carrière actif -> CDI
  if (item.careers_url || size.includes("20 à") || size.includes("50+") || size.includes("50 à 99") || size.includes("100+") || size === "eti") {
    return {
      type: "cdi",
      label: "CDI",
      tagClass: "cdi",
      hint: "Entreprise / Scale-up : recrutement CDI & équipe interne"
    };
  }

  // Micro / TPE (1 à 19 salariés) -> Freelance
  return {
    type: "freelance",
    label: "Freelance",
    tagClass: "freelance",
    hint: "TPE / Startup : mission ponctuelle, MVP ou renfort agile"
  };
}

function getCareersAction(item) {
  if (!item) return null;

  // 1. Offre active associée dans la base
  if (item.active_offer && item.active_offer.url) {
    const rawTitle = item.active_offer.title || "";
    const cleanTitle = rawTitle.replace(/^⚡\s*Post\s*LinkedIn\s*:\s*/i, "").slice(0, 24);
    return {
      url: item.active_offer.url,
      label: `Voir l'offre en cours (${cleanTitle}) ↗`,
      title: `Consulter l'offre active : ${rawTitle}`,
      isLive: true
    };
  }

  // 2. Offre d'emploi précise dans careers_url (ex: Shakebiz)
  const cur = (item.careers_url || "").trim();
  if (cur && (cur.includes("/job/") || cur.includes("/jobs/"))) {
    return {
      url: cur,
      label: "Voir l'offre en cours ↗",
      title: "Consulter l'offre active sur leur portail officiel",
      isLive: true
    };
  }

  // 3. Espace carrières vérifié ou ATS (Welcome to the Jungle, Teamtailor, /recrutement...)
  const website = (item.website || "").trim().replace(/\/+$/, "").toLowerCase();
  const curClean = cur.replace(/\/+$/, "").toLowerCase();
  if (cur && cur.startsWith("http") && curClean !== website) {
    return {
      url: cur,
      label: "Voir leurs offres / Carrières ↗",
      title: "Consulter leur espace recrutement officiel ou Welcome to the Jungle",
      isLive: false
    };
  }

  // 4. Fallback intelligent sur LinkedIn Jobs (fiable à 100%, ne produit jamais de 404)
  const rawName = formatCompanyName(item.name || "").replace(/\s*\(.*?\)\s*/g, "").trim();
  if (rawName) {
    return {
      url: `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(rawName)}`,
      label: "Rechercher offres (LinkedIn) ↗",
      title: `Rechercher les offres d'emploi ouvertes de ${rawName} sur LinkedIn`,
      isLive: false,
      isFallback: true
    };
  }

  return null;
}

