/**
 * RADAR — FONCTIONS UTILITAIRES & HELPERS DOM
 */

const $ = (id) => document.getElementById(id);

const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "class") {
      node.className = value;
    } else if (key.startsWith("on") && typeof value === "function") {
      node[key] = value;
    } else if (value !== undefined) {
      node.setAttribute(key, value);
    }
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
  archive: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/></svg>',
  eyeOff: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
  settings: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  trash: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  mapPin: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="12" r="3"/></svg>'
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

const IGNORED_FAVICON_HOSTS = [
  "linkedin.com", "google.com", "forms.gle", "francetravail.fr", "pole-emploi.fr",
  "indeed.com", "indeed.fr", "free-work.com", "welcometothejungle.com", "wttj.co",
  "hellowork.com", "meteojob.com", "glassdoor.com", "glassdoor.fr", "malt.fr",
  "malt.com", "apec.fr", "cadremploi.fr", "monster.fr", "notion.site", "typeform.com",
  "tally.so", "bit.ly", "tinyurl.com"
];

function isIgnoredFaviconHost(d) {
  if (!d) return true;
  const low = d.toLowerCase();
  return IGNORED_FAVICON_HOSTS.some(h => low === h || low.endsWith("." + h));
}

function getEntityDomain(item) {
  if (!item) return "";
  const rawUrl = item.website || "";
  if (rawUrl) {
    const d = extractDomain(rawUrl);
    if (d && !isIgnoredFaviconHost(d)) return d;
  }

  const comp = ((item.company || "") + " " + (item.name || "")).toLowerCase();
  const li = (item.linkedin || item.linkedin_url || "").toLowerCase();

  if (comp.includes("inetum") || li.includes("inetum")) return "inetum.com";
  if (comp.includes("nyou") || li.includes("nyou")) return "nyou.tech";
  if (comp.includes("symbiose") || li.includes("symbiose")) return "symbiose-emploi.com";
  if (comp.includes("castorama") || li.includes("castorama")) return "castorama.fr";
  if (comp.includes("leroy") || li.includes("leroy")) return "leroymerlin.fr";
  if (comp.includes("lacoste") || li.includes("lacoste")) return "lacoste.com";
  if (comp.includes("cabaia") || li.includes("cabaia")) return "cabaia.com";
  if (comp.includes("manpower") || li.includes("manpower")) return "manpower.fr";
  if (comp.includes("adecco") || li.includes("adecco")) return "adecco.fr";
  if (comp.includes("randstad") || li.includes("randstad")) return "randstad.fr";
  if (comp.includes("decathlon") || li.includes("decathlon")) return "decathlon.fr";
  if (comp.includes("monoprix") || li.includes("monoprix")) return "monoprix.fr";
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

  // Vrais logos d'entreprises distants (Unavatar / Google Favicons - zéro stockage local)
  const domain = getEntityDomain(item);
  if (domain) {
    const img = el("img", {
      src: `https://unavatar.io/${encodeURIComponent(domain)}?fallback=https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}%26sz=64`,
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

function getTeamLinkedInUrl(companyName, metier) {
  const clean = cleanCompanyName(companyName);
  if (!clean) return "";

  const m = (metier || "").toLowerCase();
  let roleQuery = "designer OR UX OR UI";
  if (m.includes("social") || m.includes("commun") || m.includes("media") || m.includes("média") || m.includes("com")) {
    roleQuery = '"social media" OR "community manager" OR communication';
  } else if (m.includes("copy") || m.includes("rédac") || m.includes("content") || m.includes("writ")) {
    roleQuery = 'copywriter OR "concepteur-rédacteur" OR content';
  } else if (m.includes("product") || m.includes("ux") || m.includes("ui")) {
    roleQuery = '"product designer" OR "ux designer" OR "ui designer"';
  }
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(clean + ' ' + roleQuery)}`;
}

function getRecruiterLinkedInUrl(companyName) {
  const clean = cleanCompanyName(companyName);
  if (!clean) return "";
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(clean + ' recruteur OR RH OR "talent acquisition"')}`;
}

function getDesignersLinkedInUrl(companyName) {
  return getTeamLinkedInUrl(companyName, "design");
}

function getLinkedInInfo(item, isClient) {
  const direct = (item.linkedin || item.linkedin_url || "").trim();

  // Profil individuel direct ou recherche directe
  if (direct && (direct.includes("/in/") || direct.includes("/search/"))) {
    const href = direct.startsWith("http") ? direct : `https://${direct}`;
    return { url: href, isDirect: true, title: "Ouvrir le profil LinkedIn", label: "LinkedIn ↗" };
  }

  // Page entreprise LinkedIn certifiée
  if (direct && direct.includes("linkedin.com/company/")) {
    const match = direct.match(/^https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/company\/([a-zA-Z0-9_\-]+)/);
    if (match && match[1] && !["unavailable", "about"].includes(match[1])) {
      const cleanUrl = `https://www.linkedin.com/company/${match[1]}/`;
      return { url: cleanUrl, isDirect: true, title: "Ouvrir la page LinkedIn officielle", label: "LinkedIn ↗" };
    }
  }

  if (isClient) {
    const rawName = (item.name || "").replace(/\s*\(.*?\)\s*/g, "").trim();
    return {
      url: `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(rawName)}`,
      isDirect: false,
      title: `Rechercher ${rawName} sur LinkedIn`,
      label: "LinkedIn ↗"
    };
  } else {
    const personName = (item.name || "").trim();
    const company = (item.company || "").trim();
    const query = [personName, company].filter(Boolean).join(" ");
    return {
      url: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(query)}`,
      isDirect: false,
      title: `Rechercher ${personName} sur LinkedIn`,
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

function formatTimeAgo(isoString) {
  if (!isoString) return "";
  try {
    const d = new Date(isoString.replace(" ", "T"));
    if (isNaN(d.getTime())) return "";
    const now = new Date();
    const diffMs = now - d;
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const day = d.getDate();
    const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    const monthStr = months[d.getMonth()] || "";
    
    if (diffDays <= 0) return `aujourd'hui (${day} ${monthStr})`;
    if (diffDays === 1) return `hier (${day} ${monthStr})`;
    return `il y a ${diffDays} j (${day} ${monthStr})`;
  } catch (e) {
    return "";
  }
}

function formatFrenchDate(dateStr) {
  if (!dateStr) return "";
  try {
    const s = String(dateStr).replace(" ", "T");
    const d = new Date(s);
    if (isNaN(d.getTime())) return dateStr;
    const day = d.getDate();
    const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    const month = months[d.getMonth()] || "";
    const year = d.getFullYear();
    return `${day} ${month} ${year}`;
  } catch (e) {
    return dateStr;
  }
}

function cleanOfferSummary(text) {
  if (!text) return "";
  // Nettoie et formate les dates "publiée le YYYY-MM-DD" en français propre "publiée le D mois YYYY"
  return text.replace(/publi[ée]e?\s*le\s*(\d{4})-(\d{2})-(\d{2})/gi, (match, y, m, d) => {
    const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    const monthIdx = parseInt(m, 10) - 1;
    const monthStr = months[monthIdx] || m;
    const dayNum = parseInt(d, 10);
    return `publiée le ${dayNum} ${monthStr} ${y}`;
  });
}

function parseCompensation(rateStr) {
  if (!rateStr) return null;
  const s = rateStr.toLowerCase().replace(/\s+/g, " ").replace(/\u202f|\u00a0/g, "");
  
  // TJM / Jour (ex: TJM 550 - 620, De 350 € à 500 € par jour, 450€/j)
  const tjmMatch = s.match(/(?:tjm\s*|de\s*)?(\d{2,4})\s*(?:[€e]|eur)?\s*(?:[–\-àa]\s*(\d{2,4}))?\s*(?:€|eur)?\s*(?:\/|\s*par\s*)?(?:j|jour)/i) 
    || s.match(/tjm\s*(\d{2,4})(?:\s*[–\-]\s*(\d{2,4}))?/i);
  if (tjmMatch) {
    const val = parseInt(tjmMatch[1], 10);
    return { type: "tjm", tjm: val, hourly: Math.round(val / 7), annual: Math.round(val * 218) };
  }

  // Heure / Horaire (ex: 14,00 € Par heure, 50 €/h)
  const hourMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:€|eur)?\s*(?:\/|\s*par\s*)?h(?:eure)?/i);
  if (hourMatch) {
    const val = parseFloat(hourMatch[1].replace(",", "."));
    return { type: "hourly", hourly: val, tjm: Math.round(val * 7), annual: Math.round(val * 1607) };
  }

  // Mensuel (ex: 2 500 € par mois)
  const monthMatch = s.match(/(\d[\d\s]*)\s*(?:€|eur)?\s*(?:\/|\s*par\s*)?mois/i);
  if (monthMatch) {
    const val = parseInt(monthMatch[1].replace(/\s/g, ""), 10);
    return { type: "monthly", monthly: val, annual: val * 12, hourly: Math.round(val / 151.67), tjm: Math.round(val / 21) };
  }

  // Annuel k€ ou € (ex: 38–48 k€/an, 35000 € par an)
  const kanMatch = s.match(/(\d{2,3})\s*(?:[–\-]\s*(\d{2,3}))?\s*k(?:€|eur)?(?:\/|\s*par\s*)?an/i);
  if (kanMatch) {
    const val = parseInt(kanMatch[1], 10) * 1000;
    return { type: "annual", annual: val, hourly: Math.round(val / 1607), tjm: Math.round(val / 218) };
  }
  const anMatch = s.match(/(\d{4,6})\s*(?:€|eur)?\s*(?:\/|\s*par\s*)?an/i);
  if (anMatch) {
    const val = parseInt(anMatch[1], 10);
    return { type: "annual", annual: val, hourly: Math.round(val / 1607), tjm: Math.round(val / 218) };
  }

  // Chiffre brut avec €
  const genericMatch = s.match(/(\d{2,4})\s*(?:€|eur)/i);
  if (genericMatch) {
    const val = parseInt(genericMatch[1], 10);
    if (val >= 200 && val <= 1800) {
      return { type: "tjm", tjm: val, hourly: Math.round(val / 7), annual: Math.round(val * 218) };
    }
  }

  return { type: "raw", text: rateStr };
}

function isNightOrShiftWork(offer) {
  const text = `${offer.title || ""} ${offer.summary || ""} ${offer.notes || ""}`.toLowerCase();
  return /travail de nuit|\bnuit\b|nocturne|nocturnes|horaires d[ée]cal[ée]s|soir[ée]e|astreinte|2x8|3x8|garde/i.test(text);
}

function getOfferMode(offer) {
  const remote = (offer.remote || "").toLowerCase();
  const text = `${offer.title || ""} ${offer.summary || ""} ${offer.location || ""}`.toLowerCase();
  
  if (remote === "full" || /full remote|100%\s*remote|t[ée]l[ée]travail total|100%\s*t[ée]l[ée]travail/i.test(text)) {
    return "remote"; // Télétravail total
  }
  if (remote === "partial" || /hybride|hybrid|mixte|t[ée]l[ée]travail partiel|[1-4]\s*jours? de t[ée]l[ée]travail|remote partiel/i.test(text)) {
    return "hybrid"; // Hybride
  }
  return "onsite"; // Sur site
}

function getOfferAddress(offer) {
  let loc = (offer.location || "").trim();
  const city = (offer.city || "").trim();
  const summary = offer.summary || "";
  const title = offer.title || "";
  const company = offer.company || "";
  const full = `${loc} ${summary} ${title} ${company}`;

  // 1. Détection zone Aéroport Nice Côte d'Azur
  if (/a[eé]roport(?:\s+nice)?(?:\s+c[oô]te d'azur)?/i.test(full)) {
    if (/terminal\s*1/i.test(full)) return "Aéroport Nice Côte d'Azur - Terminal 1 (06200 Nice)";
    if (/terminal\s*2/i.test(full)) return "Aéroport Nice Côte d'Azur - Terminal 2 (06200 Nice)";
    return "Aéroport Nice Côte d'Azur (06200 Nice)";
  }

  // 2. Détection Sophia Antipolis / Valbonne / Biot
  if (/sophia[\s\-]?antipolis/i.test(full)) {
    return "Sophia Antipolis (06560 Valbonne)";
  }

  // 3. Détection quartier niçois précis ou zone d'activité
  const districtMatch = full.match(/\b(Ar[eé]nas|M[eé]ridia|Plaine du Var|Lingosti[eè]re|Riquier|Lib[eé]ration|Port de Nice|Promenade des Anglais|Cimiez|Pasteur|Saint-Roch|Carras|Nice Est|Nice Ouest|Nice Nord|Nice Centre|Vieux Nice|Garibaldi)\b/i);
  const district = districtMatch ? districtMatch[1] : null;

  // 4. Code postal présent dans location ou summary
  const cpMatch = full.match(/\b(06\d{3}|83\d{3}|98000)\b(?:\s+([A-Za-zÀ-ÿ\- ]+))?/i);
  if (cpMatch) {
    const cp = cpMatch[1];
    let cityName = cpMatch[2] ? cpMatch[2].trim() : (city || "Nice");
    cityName = cityName.split(/[\s·,;]/)[0];
    const formattedTown = formatCity(cityName);
    if (district) {
      return `${cp} ${formattedTown} (${district})`;
    }
    return `${cp} ${formattedTown}`;
  }

  // 5. Cas Nice (06), Beaulieu-sur-Mer (06), Valbonne (06)
  const dptMatch = loc.match(/^([A-Za-zÀ-ÿ\- ]+)\s*\((06|83|98)\)$/i);
  if (dptMatch) {
    const cName = formatCity(dptMatch[1].trim());
    const cp = dptMatch[2] === "06" ? (cName.toLowerCase() === "nice" ? "06000" : "06") : dptMatch[2];
    if (district) return `${cp} ${cName} (${district})`;
    return cp === "06000" ? "06000 Nice" : `${cName} (${cp})`;
  }

  // 6. Quartier sans CP strict
  if (district && city) {
    const cName = formatCity(city);
    return `${cName.toLowerCase() === "nice" ? "06000 Nice" : cName} (${district})`;
  }

  // 7. Location textuelle propre
  if (loc && loc.toLowerCase() !== "france" && loc.toLowerCase() !== "télétravail" && loc.toLowerCase() !== "remote") {
    return formatCity(loc.replace(/\s+/g, " ").replace(/\s*,\s*france$/i, "").trim());
  }

  return city ? (city.toLowerCase() === "nice" ? "06000 Nice" : formatCity(city)) : "06000 Nice";
}

function formatDetailedAddress(raw, defaultCity = "Nice") {
  if (!raw && !defaultCity) return "";
  let text = (raw || "").trim();
  if (!text) return formatCity(defaultCity);

  function toNaturalCase(str) {
    const minorWords = new Set(["de", "des", "du", "la", "le", "les", "et", "en", "sur", "sous", "aux", "au", "d'", "l'"]);
    return str.toLowerCase().split(/(\s+|-|\/)/).map((w, idx) => {
      if (idx > 0 && minorWords.has(w)) return w;
      if (/^\d+[a-z]?$/i.test(w)) return w.toUpperCase();
      if (/^(sas|sarl|sa|bat|imm|za|zi|wtc|wtc2|bp)$/i.test(w)) return w.toUpperCase();
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join("");
  }

  text = text.replace(/,\s*France$/i, "").replace(/\s*-\s*France$/i, "").replace(/,\s*FR$/i, "").trim();

  const cpMatch = text.match(/\b(06\d{3}|83\d{3}|98000|\d{5})\b/);
  if (cpMatch) {
    const cp = cpMatch[1];
    const parts = text.split(cp);
    let street = parts[0].trim().replace(/,\s*$/, "").replace(/;\s*$/, "");
    let town = (parts[1] || "").trim().replace(/^,\s*/, "").replace(/^-\s*/, "");
    if (!town && defaultCity) town = defaultCity;

    if (street && town) {
      return `${toNaturalCase(street)}, ${cp} ${toNaturalCase(town)}`;
    } else if (town) {
      return `${cp} ${toNaturalCase(town)}`;
    }
  }

  return toNaturalCase(text);
}

const FILTER_STORAGE_KEY = "radar_filters_cache_v2";

function saveFilterCache(data) {
  try {
    const current = getFilterCache();
    const updated = { ...current, ...data, updated_at: Date.now() };
    localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn("Erreur sauvegarde cache filtres:", e);
  }
}

function getFilterCache() {
  try {
    const raw = localStorage.getItem(FILTER_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("Erreur lecture cache filtres:", e);
  }
  return {};
}

function clearFilterCache() {
  try {
    localStorage.removeItem(FILTER_STORAGE_KEY);
  } catch (e) {
    console.warn("Erreur nettoyage cache filtres:", e);
  }
}

const JOB_TAXONOMY = [
  {
    category: "design",
    categoryLabel: "Design & Produit",
    subs: [
      { key: "uiux", label: "UI/UX & Product Design", class: "tag-uiux", test: (t) => /ui[\/\s]?ux|ux[\/\s]?ui|\bux\b|\bui\b|product design|designer produit|design system|figma|wireframe|ergonom|maquett/i.test(t) },
      { key: "da", label: "Direction Artistique & Graphisme", class: "tag-creatif", test: (t) => /direction artistique|directeur artistique|directrice artistique|\bda\b|graphi|motion|brand design|identit[eé] visuelle|\b3d\b/i.test(t) }
    ]
  },
  {
    category: "marketing",
    categoryLabel: "Marketing & Communication",
    subs: [
      { key: "social", label: "Social Media & Influence", class: "tag-social", test: (t) => /social media|community manag|influence|tiktok|instagram|r[eé]seaux sociaux|\bugc\b|content creator|cr[eé]at(eur|rice) de contenu/i.test(t) },
      { key: "copy", label: "Copywriting & Rédaction", class: "tag-copy", test: (t) => /copywrit|ux writ|r[eé]dact|concepteur.r[eé]dacteur|storytelling|content manager|content design/i.test(t) },
      { key: "ecom", label: "E-Commerce & Acquisition", class: "tag-ecom", test: (t) => /shopify|e-commerce|ecommerce|conversion|\bcro\b|growth|acquisition|meta ads|google ads/i.test(t) }
    ]
  },
  {
    category: "tech",
    categoryLabel: "Tech & No-Code",
    subs: [
      { key: "nocode", label: "No-Code & Automatisation", class: "tag-nocode", test: (t) => /no-code|nocode|webflow|framer|bubble|make|zapier|airtable/i.test(t) },
      { key: "dev", label: "Développement Web & Mobile", class: "tag-nocode", test: (t) => /d[eé]veloppe(ur|use)|developer|front-?end|back-?end|fullstack|react|vue|node|python|javascript|typescript|flutter|ios|android/i.test(t) }
    ]
  },
  {
    category: "vente",
    categoryLabel: "Commerce & Vente",
    subs: [
      { key: "boutique", label: "Vente en boutique & Luxe", class: "tag-general", test: (t) => /conseill(er|ère)\s+(?:de\s+)?vente|vendeu(r|se)|boutique|showroom|vendeur\s*en\s*magasin|pr[eê]t-[aà]-porter/i.test(t) },
      { key: "commercial", label: "Commercial B2B & Terrain", class: "tag-general", test: (t) => /commercial|business develop|itin[eé]rant|n[eé]gociat(eur|rice)|\bvrp\b|prospection commerciale|charg[eé](e)? d'affaires/i.test(t) },
      { key: "distribution", label: "Caisse & Grande Distribution", class: "tag-general", test: (t) => /h[oô]te(?:sse)?\s*(?:d'accueil|de\s*caisse)|employ[eé]\s*commercial|rayon|eldph|caisse|mise en rayon/i.test(t) }
    ]
  },
  {
    category: "bouche",
    categoryLabel: "Restauration & Métiers de bouche",
    subs: [
      { key: "boulangerie", label: "Boulangerie & Pâtisserie", class: "tag-general", test: (t) => /boulanger(ie)?|p[aâ]tissier|p[aâ]tisserie|employ[eé]\s*polyvalent\s*en\s*boulangerie|tourier/i.test(t) },
      { key: "restauration", label: "Service & Hôtellerie", class: "tag-general", test: (t) => /serveu(r|se)|barman|barista|chef de rang|cuisine|cuisinier|commis|plongeur|h[oô]tell|r[eé]ceptionniste/i.test(t) }
    ]
  },
  {
    category: "aeroport",
    categoryLabel: "Aéroport, Transport & Logistique",
    subs: [
      { key: "aeroport", label: "Aéroport (Escale & Piste)", class: "tag-general", test: (t) => /a[eé]roport|agent d'escale|agent de piste|bagagiste|aviapartner|alyzia|swissport|handling/i.test(t) },
      { key: "surete", label: "Sûreté & Sécurité", class: "tag-general", test: (t) => /s[uû]ret[eé]\s*a[eé]roportuaire|cqp\s*asa|filtrage|agent de s[eé]curit[eé]|vigile/i.test(t) },
      { key: "transport", label: "Transport & Préparation de commandes", class: "tag-general", test: (t) => /chauffeur|livreu(r|se)|cariste|logistique|magasinier|pr[eé]parat(eur|rice) de commandes|manutention/i.test(t) }
    ]
  },
  {
    category: "sante_services",
    categoryLabel: "Santé, Soins & Services",
    subs: [
      { key: "medical", label: "Médical & Soins", class: "tag-general", test: (t) => /infirmi(er|ère)|m[eé]decin|aide-soignant|soignant|clinique|h[oô]pital|dentaire|pr[eé]vention/i.test(t) },
      { key: "esthetique", label: "Artisanat & Coiffure", class: "tag-general", test: (t) => /fleuriste|coiff(eur|euse)|esth[eé]ti(cien|cienne)|cosm[eé]tique/i.test(t) },
      { key: "services", label: "Services à la personne & Cours", class: "tag-general", test: (t) => /aide [aà] domicile|garde d'enfants|petite enfance|auxiliaire de vie|professeur|cours|animation|sport/i.test(t) }
    ]
  }
];

function getOfferTags(o) {
  const title = o.title || "";
  const summary = o.summary || "";
  const metier = o.metier || "";
  const contract = (o.contract || o.offer_type || "").toLowerCase();
  const remote = o.remote || "";
  const text = `${title} ${summary} ${metier} ${contract} ${remote}`.toLowerCase();

  // 1. Détection hiérarchique : Catégories et Sous-catégories
  const matchedCategories = new Set();
  const matchedSubs = [];

  for (const cat of JOB_TAXONOMY) {
    for (const sub of cat.subs) {
      if (sub.test(text)) {
        matchedCategories.add(cat.category);
        matchedSubs.push({
          key: sub.key,
          label: sub.label,
          category: cat.category,
          categoryLabel: cat.categoryLabel,
          class: sub.class
        });
      }
    }
  }

  // Fallback si aucun métier typé n'est reconnu
  if (matchedSubs.length === 0) {
    const lbl = metier || "Généraliste";
    matchedSubs.push({ key: "other", label: lbl, category: "autre", categoryLabel: "Autres opportunités", class: "tag-general" });
  }

  // 2. Écran (Avec écran vs Sans écran)
  // Métiers d'écran / digital : UI, UX, Product, Web, Graphisme, Motion, Video, Social media, UGC, Copywriting, E-com, No-code, Dev
  const isScreenWork = /ui[\/\s]?ux|ux[\/\s]?ui|\bux\b|\bui\b|product|designer?|figma|maquette|wireframe|web|digital|social|commun|m[eé]dia|content|cr[eé]at|ugc|video|vid[eé]o|motion|graphi|direction artistique|\bda\b|copy|r[eé]dac|seo|e-?commerce|shopify|no-?code|dev|app\b|logiciel|saas|front-?end|informatique/i.test(text);
  // Métiers physiques hors écran : vente boutique/magasin, logistique, manutention, terrain, restauration, accueil physique
  const isPhysicalWork = /\b(?:terrain|prospection terrain|magasin|boutique|showroom|point de vente|animateur\s*(?:commercial|des\s*ventes)|h[oô]te(?:sse)?\s*(?:d'accueil|de\s*caisse)|rayon|caisse|logistique|livreur|chauffeur|manutention|serveur|barman|restauration|boulangerie|m[ée]dical|soignant)\b/i.test(text);

  let screenTag;
  if (isPhysicalWork && !isScreenWork) {
    screenTag = { key: "noscreen", label: "Sans écran", class: "tag-noscreen" };
  } else if (isPhysicalWork && isScreenWork) {
    const isDigitalTitle = /design|cr[eé]ati|graphi|motion|web|social|video|vid[eé]o|content|ugc|ui|ux|copy|r[eé]dac/i.test(title);
    screenTag = isDigitalTitle
      ? { key: "screen", label: "Avec écran", class: "tag-screen" }
      : { key: "noscreen", label: "Sans écran", class: "tag-noscreen" };
  } else {
    screenTag = { key: "screen", label: "Avec écran", class: "tag-screen" };
  }

  // 3. Exigences discriminantes uniquement (Zéro bruit / Zéro étiquette passive par défaut, sans emojis)
  const reqTags = [];
  let diplomaKey = "neutral";
  if (/bac\s*\+\s*[345]|master|licence|dipl[oô]me|ing[eé]nieur|[eé]cole de (commerce|design|web)|formation sup[eé]rieure/i.test(text)) {
    diplomaKey = "required";
    reqTags.push({ key: "diploma_req", label: "Diplôme requis", class: "tag-req" });
  } else if (/portfolio|book/i.test(text)) {
    diplomaKey = "nobook";
    reqTags.push({ key: "diploma_book", label: "Book requis", class: "tag-req-free" });
  }

  let langKey = "fr";
  if (/anglais|english|fluent|bilingue|international|toeic|toefl|\bus\b|\buk\b|qu[eé]bec/i.test(text)) {
    langKey = "en";
    reqTags.push({ key: "lang_en", label: "Anglais requis", class: "tag-lang" });
  }

  let licenseKey = "no";
  if (/permis b|permis obligatoire|v[eé]hicul[eé]|d[eé]placements? (fr[eé]quents?|r[eé]guliers?|quotidiens?)/i.test(text)) {
    licenseKey = "required";
    reqTags.push({ key: "license_req", label: "Permis B requis", class: "tag-license" });
  }

  const isNight = isNightOrShiftWork(o);
  if (isNight) {
    reqTags.push({ key: "night", label: "Nuit / Décalé", class: "tag-night" });
  }

  // Tag principal le plus représentatif et ensemble des tags métiers / sous-catégories
  const metierTags = matchedSubs;
  const primaryMetierTag = matchedSubs[0] || null;

  return { metierTags, primaryMetierTag, matchedCategories: Array.from(matchedCategories), screenTag, reqTags, diplomaKey, langKey, licenseKey, isNight };
}

function getOfferExperience(o) {
  const text = `${o.title || ""} ${o.summary || ""}`.toLowerCase();
  if (/senior|lead|head of|directeur|directrice|expert|manager|principal|5\s*ans?\s*(?:d'exp|minimum)|\b5\+?\s*ans\b|\b[6-9]\s*ans\b|10\s*ans/i.test(text)) {
    return "senior";
  }
  if (/junior|d[ée]butant|premi[eè]re exp[ée]rience|0[\s–\-]+2\s*ans|1\s*an\s*d'exp|sans exp[ée]rience|stage|alternance|apprentissage|sortie d'[ée]cole/i.test(text)) {
    return "junior";
  }
  if (/confirm[ée]|interm[ée]diaire|2[\s–\-]+5\s*ans|[234]\s*ans\s*d'exp/i.test(text)) {
    return "mid";
  }
  return "all";
}

function getOfferWorkTime(o) {
  const text = `${o.title || ""} ${o.summary || ""}`.toLowerCase();
  if (/temps partiel|mi-temps|part-?time|partiel|\b17h|\b20h|\b24h|\b28h|mi temps/i.test(text)) {
    return "parttime";
  }
  return "fulltime";
}

function getOfferCompanyType(o) {
  const text = `${o.company || ""} ${o.title || ""} ${o.summary || ""} ${o.source || ""}`.toLowerCase();
  if (/startup|start-up|scale-up|scaleup|wttj|welcome to the jungle|station f/i.test(text)) {
    return "startup";
  }
  if (/agence|studio|conseil|agency|communication|digitale|consulting|cabinet/i.test(text)) {
    return "agence";
  }
  if (/grand groupe|groupe|multinationale|esn|ssii|cac\s*40|amadeus|thales|inetum|capgemini|alten|sopra|orange/i.test(text)) {
    return "grand_groupe";
  }
  return "pme";
}

function getOfferAgeDays(o) {
  const dateStr = o.first_seen_at || o.created_at || o.published;
  if (!dateStr) return null;
  try {
    const d = new Date(dateStr.replace(" ", "T"));
    if (isNaN(d.getTime())) return null;
    return (Date.now() - d.getTime()) / (1000 * 60 * 60 * 24);
  } catch (e) {
    return null;
  }
}

function setupMultiselect(containerId, labelId, allLabel, onSelectionChange) {
  const container = $(containerId);
  if (!container) return;
  const trigger = container.querySelector(".multiselect-trigger");
  const label = $(labelId);
  const dropdown = container.querySelector(".multiselect-dropdown");
  if (!trigger || !dropdown) return;

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    document.querySelectorAll(".multiselect-container.open").forEach(c => {
      if (c !== container) c.classList.remove("open");
    });
    container.classList.toggle("open");
  });

  dropdown.addEventListener("click", (e) => {
    e.stopPropagation();
  });

  const checkboxes = Array.from(dropdown.querySelectorAll('input[type="checkbox"]'));
  function update() {
    const checked = checkboxes.filter(cb => cb.checked).map(cb => cb.value);
    if (label) {
      if (checked.length === checkboxes.length) {
        label.textContent = `${allLabel} : Tous (${checkboxes.length})`;
      } else if (checked.length === 0) {
        label.textContent = `${allLabel} : Aucun (0)`;
      } else if (checked.length === 1) {
        const itemLabel = checkboxes.find(cb => cb.checked)?.parentElement?.textContent?.trim() || checked[0];
        label.textContent = `${allLabel} : ${itemLabel}`;
      } else {
        label.textContent = `${allLabel} : ${checked.length} sél.`;
      }
    }
    onSelectionChange(checked);
  }

  checkboxes.forEach(cb => {
    cb.addEventListener("change", update);
  });
}

// Global click-away listener for multiselects
document.addEventListener("click", () => {
  document.querySelectorAll(".multiselect-container.open").forEach(c => {
    c.classList.remove("open");
  });
});

// ==========================================
// NOTIFICATIONS PUSH & SERVICE WORKER NATIVES
// ==========================================

/**
 * Enregistrement du Service Worker conforme aux standards W3C
 * Indispensable pour l'affichage des notifications sur smartphones (Android, iOS PWA)
 */
function initServiceWorker() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => {
        console.warn("[SW] Enregistrement Service Worker ignoré ou échoué:", err);
      });
    });
  }
}
initServiceWorker();

/**
 * Demande de permission pour les notifications natives
 */
async function requestPushPermission() {
  if (!("Notification" in window)) {
    showToast("Ce navigateur ne supporte pas les notifications push", false);
    return false;
  }
  if (Notification.permission === "granted") {
    showToast("Notifications push déjà actives !");
    return true;
  }
  try {
    const res = await Notification.requestPermission();
    if (res === "granted") {
      showToast("🔔 Notifications push activées !");
      await sendSystemNotification("Prospections", {
        body: "Notifications push configurées avec succès ! Vous recevrez les alertes des nouvelles offres et relances.",
        data: { url: "/" }
      });
      updateNotifButtonState();
      return true;
    } else {
      showToast("Notifications refusées dans le navigateur", false);
      return false;
    }
  } catch (e) {
    console.warn("[Notifications] Erreur permission:", e);
    return false;
  }
}

/**
 * Envoi d'une notification système native (Desktop & Mobile)
 * Utilise ServiceWorkerRegistration.showNotification en priorité (requis sur smartphone),
 * avec repli gracieux sur l'API Notification standard pour desktop.
 */
async function sendSystemNotification(title, options = {}) {
  const mergedOptions = {
    icon: "/favicon.ico",
    badge: "/favicon.ico",
    tag: options.tag || "radar-notice",
    ...options
  };

  // 1. Priorité au Service Worker (obligatoire sur mobile Chrome / Safari iOS)
  if ("serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(title, mergedOptions);
        if ("vibrate" in navigator) {
          try { navigator.vibrate([80, 40, 80]); } catch (_) {}
        }
        return true;
      }
    } catch (swErr) {
      console.warn("[Notifications] Erreur SW showNotification:", swErr);
    }
  }

  // 2. Repli sur le constructeur standard Notification (desktop)
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      const notif = new Notification(title, mergedOptions);
      if (mergedOptions.data && mergedOptions.data.url) {
        notif.onclick = () => {
          window.focus();
          window.open(mergedOptions.data.url, "_blank");
          notif.close();
        };
      }
      return true;
    } catch (winErr) {
      console.warn("[Notifications] Constructeur Notification standard indisponible:", winErr);
    }
  }

  return false;
}

/**
 * Helper rétrocompatible pour l'envoi de push
 */
function sendPushNotification(title, body, url = "/") {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  sendSystemNotification(title, {
    body: body,
    data: { url: url }
  });
}

function updateNotifButtonState() {
  const btn = $("btn-toggle-notifs");
  if (!btn) return;
  if ("Notification" in window && Notification.permission === "granted") {
    btn.classList.add("active");
    btn.innerHTML = '🔔 <span class="notif-label">Notifs ON</span>';
    btn.title = "Notifications push du navigateur actives";
  } else {
    btn.classList.remove("active");
    btn.innerHTML = '🔕 <span class="notif-label">Activer notifs</span>';
    btn.title = "Cliquer pour activer les notifications push du navigateur";
  }
}



