import type { Offer } from "@/types";
import { getOfferMode } from "./flags.ts";
import { normalizeForDedupe } from "./text.ts";

export function formatCity(city?: string): string {
  if (!city) return "France";
  const minor = new Set(["de", "des", "du", "la", "le", "les", "et", "en", "sur", "sous", "aux", "au", "d", "l"]);
  const words = city.trim().toLowerCase().split(/\s+/);
  return words
    .map((word, wIdx) => {
      if (word === "2a" || word === "2b") return word.toUpperCase();
      return word
        .split("-")
        .map((seg, sIdx) => {
          if (!seg) return "";
          if (/^(?:[dl])['’]/.test(seg)) {
            const p = seg.slice(0, 2);
            const r = seg.slice(2);
            return `${wIdx === 0 && sIdx === 0 ? p.toUpperCase() : p}${r ? r.charAt(0).toUpperCase() + r.slice(1) : ""}`;
          }
          if ((wIdx > 0 || sIdx > 0) && minor.has(seg)) return seg;
          return seg.charAt(0).toUpperCase() + seg.slice(1);
        })
        .join("-");
    })
    .join(" ");
}

export function formatDetailedAddress(raw?: string, defaultCity = "Nice"): string {
  if (!raw && !defaultCity) return "";
  const text = (raw || "").trim();
  if (!text) return formatCity(defaultCity);
  const minorWords = new Set(["de", "des", "du", "la", "le", "les", "et", "en", "sur", "sous", "aux", "au", "d'", "l'"]);
  return text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w, i) => {
      if (/^\d{5}$/.test(w)) return w;
      if (i > 0 && minorWords.has(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ");
}


export function getOfferAddress(offer: Offer): string {
  let rawLocInit = (offer.location || "")
    .trim()
    .replace(/^location\s*:\s*/i, "")
    .replace(/,\s*fr\s*,\s*(\d{4,5})\b/i, (_, cp) => `, ${cp.padStart(5, "0")}`)
    .replace(/^[hf]\s+(?=[a-zà-ÿ]{3,})/i, "");
  if (/ajouter\s+l['’]offre|voir\s+l['’]offre|suivi\s+de\s+candidature/i.test(rawLocInit)) {
    const hwCardLocM = rawLocInit.match(/(?:^|.*\s)([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'’\-]{1,30}(?:-[A-Za-zÀ-ÖØ-öø-ÿ'’]{1,20})*)\s*[-–]\s*(\d{2,3}|2[AB])\s+(?:CDI|CDD|Int[eé]rim|Alternance|Stage|Freelance)\b/i);
    if (hwCardLocM) {
      rawLocInit = `${hwCardLocM[1].trim()} - ${hwCardLocM[2].toUpperCase()}`;
    }
  }
  const loc = rawLocInit.trim();
  const city = (offer.city || "").trim();
  if ((loc.match(/\(\d{2,3}\)/g) || []).length >= 3 || loc.length > 130) {
    return city ? `${formatCity(city)} (multi-départements)` : "France entière";
  }

  const INSEE_TO_CP: Record<string, { cp: string; city: string }> = {
    "06088": { cp: "06000", city: "Nice" },
    "06029": { cp: "06400", city: "Cannes" },
    "06152": { cp: "06560", city: "Valbonne" },
    "06069": { cp: "06130", city: "Grasse" },
    "06004": { cp: "06600", city: "Antibes" },
    "06027": { cp: "06800", city: "Cagnes-sur-Mer" },
    "06123": { cp: "06700", city: "Saint-Laurent-du-Var" },
    "06083": { cp: "06500", city: "Menton" },
    "83137": { cp: "83000", city: "Toulon" },
    "17415": { cp: "17100", city: "Saintes" },
  };
  const inseeParenM = loc.match(/^([A-Za-zÀ-ÿ'’\-\s]{2,}?)\s*\((\d{5})\)\s*$/);
  if (inseeParenM) {
    const mapped = INSEE_TO_CP[inseeParenM[2]];
    if (mapped) return `${mapped.cp} ${mapped.city}`;
    return `${inseeParenM[2]} ${formatCity(inseeParenM[1])}`;
  }

  const full = `${loc} ${offer.summary || ""} ${offer.title || ""} ${offer.company || ""} ${(offer.details_snippet || "").slice(0, 1500)}`;

  if (/a[eé]roport(?:\s+nice)?(?:\s+c[oô]te d'azur)?/i.test(full) && !/cannes[- ]mandelieu|saint[- ]tropez|hy[eè]res|toulon/i.test(loc)) {
    if (/terminal\s*1/i.test(full)) return "Aéroport Nice Côte d'Azur - Terminal 1 (06200 Nice)";
    if (/terminal\s*2/i.test(full)) return "Aéroport Nice Côte d'Azur - Terminal 2 (06200 Nice)";
    return "Aéroport Nice Côte d'Azur (06200 Nice)";
  }
  if (/sophia[\s\-]?antipolis/i.test(full) && (!loc || /valbonne|biot|sophia|antibes|nice/i.test(loc))) {
    return "Sophia Antipolis (06560 Valbonne)";
  }
  if (/\bcap\s*3000\b/i.test(`${loc} ${offer.title || ""}`) && !/\b06[0-3]00\b/.test(loc) && !/saint[- ]?laurent|06700/i.test(loc)) {
    return "CAP 3000 (06700 Saint-Laurent-du-Var)";
  }
  const districtMatch = full.match(/\b(Ar[eé]nas|M[eé]ridia|Plaine du Var|Lingosti[eè]re|Riquier|Lib[eé]ration|Port de Nice|Promenade des Anglais|Cimiez|Pasteur|Saint-Roch|Carras|Nice Est|Nice Ouest|Nice Nord|Nice Centre|Vieux Nice|Garibaldi)\b/i);
  const district = districtMatch ? districtMatch[1] : null;
  const ADDRESS_NOISE_WORDS = new Set([
    "clients", "client", "collaborateurs", "collaborateur", "salaries", "salariés", "employes", "employés",
    "habitants", "personnes", "euros", "eur", "an", "ans", "km", "heures", "heure", "offres", "offre",
    "places", "place", "postes", "poste", "m2", "k", "ans", "mois", "jours",
  ]);
  const primaryGeo = `${loc} ${city} ${offer.title || ""}`;
  const snippetGeo = `${offer.summary || ""} ${(offer.details_snippet || "").slice(0, 1500)}`;
  const deptFromCity = (c: string): string => {
    const low = c.toLowerCase();
    const cpM = low.match(/\b(\d{2})\d{3}\b/);
    if (cpM) return cpM[1];
    if (/\b(?:nice|cannes|antibes|cagnes|grasse|menton|valbonne|biot|villeneuve|saint[- ]laurent|carros|monaco)\b/.test(low)) return "06";
    if (/\b(?:toulon|hy[eè]res|seyne|fr[eé]jus|draguignan|six[- ]fours)\b/.test(low)) return "83";
    if (/\b(?:saintes|pons|royan|rochefort|cognac|la\s+rochelle)\b/.test(low)) return "17";
    return "";
  };
  const expectedDept = deptFromCity(loc) || deptFromCity(city);
  const findPostalMatch = (src: string, strictMode = false) => {
    const rx = /\b((?:0[1-9]|[1-8]\d|9[0-8])\d{3})\b(?:\s+([A-Za-zÀ-ÿ\-]+))?/gi;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(src)) !== null) {
      if (strictMode) {
        const after = src.slice(m.index + m[1].length, m.index + m[1].length + 12).toLowerCase();
        if (/^\s*(?:€|eur|k€)/.test(after)) continue;
        if (expectedDept && m[1].slice(0, 2) !== expectedDept) continue;
      }
      const candidateCity = (m[2] || "").trim();
      const lowCity = candidateCity.toLowerCase();
      if (lowCity && ADDRESS_NOISE_WORDS.has(lowCity)) continue;
      if (lowCity === "€" || lowCity.startsWith("euro")) continue;
      return { cp: m[1], candidateCity };
    }
    return null;
  };
  const streetTypes = "rue|avenue|av\\.?|boulevard|bd\\.?|place|pl\\.?|all[eé]e|impasse|chemin|route|cours|quai|promenade|traverse|square|esplanade|mont[eé]e|faubourg|passage|galerie|centre\\s+commercial";
  const numberedStreetRe = new RegExp(`\\b\\d{1,4}(?:\\s*(?:bis|ter|quater))?\\s*,?\\s*(?:${streetTypes})\\s+[^.,\\n;()]{3,55}`, "i");
  const fieldStreetRe = new RegExp(`\\b(?:\\d{1,4}(?:\\s*(?:bis|ter|quater))?\\s*,?\\s*)?(?:${streetTypes})\\s+[^.,\\n;()]{3,55}`, "i");
  const extractStreetFrom = (src: string, requireNumber = false): string => {
    const cleaned = src.replace(/\s+/g, " ").replace(/\s*,\s*france$/i, "").trim();
    const m = cleaned.match(requireNumber ? numberedStreetRe : fieldStreetRe);
    if (!m) return "";
    let seg = m[0].trim();
    const cpCityCut = seg.match(/^(.+?\b\d{5}\s+[A-Za-zÀ-ÿ'’\-]+(?:\s+(?:sur|en|du|de|la|le|les|l['’]|saint|sainte|[A-Za-zÀ-ÿ'’\-]+)){0,2})(?=\s+(?:entre\s+\d|de\s+\d{1,2}h|conditions?\b|horaires?\b|travail\b|du\s+lundi|pour\b|avec\b|chez\b|dans\b|afin\b|&)|$)/i);
    if (cpCityCut) {
      seg = cpCityCut[1].trim();
    } else {
      seg = seg
        .replace(/\s+(?:entre\s+\d{1,2}h|conditions?\b|horaires?\b|salaire\b|r[eé]mun[eé]ration\b|profil\b|missions?\b|contrat\b|temps\s+(?:plein|partiel)|du\s+lundi).*$/i, "")
        .replace(/\s+[àa]\s+(?:nice|cannes|antibes|cagnes(?:-sur-mer)?|saint-laurent(?:-du-var)?|villeneuve-loubet|valbonne|grasse|menton|toulon|saintes|pons)\b.*$/i, "")
        .replace(/[\s&,\-–]+$/, "")
        .trim();
    }
    if (/^(?:en\s+centre|sur\s+place|en\s+place|mise\s+en\s+place|place\s+(?:de\s+la\s+salle|de\s+parking|disponible|pour)|cours\s+(?:de|d['’])|route\s+(?:vers|pour))/i.test(seg)) {
      return "";
    }
    if (requireNumber && expectedDept) {
      const ctx = cleaned.slice(m.index ?? 0, (m.index ?? 0) + seg.length + 45);
      const cpAfter = ctx.match(/\b(\d{2})\d{3}\b/);
      if (cpAfter && cpAfter[1] !== expectedDept) return "";
      if (expectedDept !== "69" && /\blyon\b/i.test(ctx)) return "";
      if (expectedDept !== "75" && /\bparis\b/i.test(ctx)) return "";
    }
    return seg;
  };
  const pmAddr = (offer.prospect_match?.address || "").trim();
  const pmCityNorm = (offer.prospect_match?.city || "").trim().toLowerCase();
  const locCityWord = loc.toLowerCase().replace(/^\d{5}\s+/, "").split(/[\s,(\-–]+/)[0] || "";
  const offerCityNorm = (locCityWord && !["france", "remote"].includes(locCityWord) ? locCityWord : city).trim().toLowerCase();
  const pmSameCity = Boolean(pmAddr && (!pmCityNorm || !offerCityNorm || offerCityNorm.includes(pmCityNorm) || pmCityNorm.includes(offerCityNorm)));
  const directStreet = extractStreetFrom(loc, false) || (pmSameCity ? extractStreetFrom(pmAddr, false) : "") || extractStreetFrom(snippetGeo, true);

  if (directStreet && /\b\d{5}\b/.test(directStreet)) {
    return formatFrenchAddress(directStreet);
  }
  const CITY_TO_CP: Record<string, string> = {
    "nice": "06000",
    "cannes": "06400",
    "valbonne": "06560",
    "grasse": "06130",
    "antibes": "06600",
    "cagnes-sur-mer": "06800",
    "saint-laurent-du-var": "06700",
    "menton": "06500",
    "villeneuve-loubet": "06270",
    "saint-jean-cap-ferrat": "06230",
    "villefranche-sur-mer": "06230",
    "beaulieu-sur-mer": "06310",
    "toulon": "83000",
    "saintes": "17100",
    "pons": "17800",
  };
  const cleanLocCityKey = loc.toLowerCase().replace(/\s*[-–(]\s*\d{2,5}\s*\)?\s*$/, "").trim();
  const explicitLocCp = CITY_TO_CP[cleanLocCityKey];
  const cpHit = findPostalMatch(loc) || (pmSameCity ? findPostalMatch(pmAddr) : null) || (!explicitLocCp ? (findPostalMatch(primaryGeo) || findPostalMatch(snippetGeo, true)) : null);
  if (explicitLocCp && !cpHit) {
    const fmtCity = formatCity(cleanLocCityKey);
    if (directStreet) {
      return formatFrenchAddress(`${directStreet}, ${explicitLocCp} ${fmtCity}`);
    }
    return `${explicitLocCp} ${fmtCity}`;
  }
  if (cpHit) {
    const inseeMapped = INSEE_TO_CP[cpHit.cp];
    const cp = inseeMapped ? inseeMapped.cp : cpHit.cp;
    const rawTown = cpHit.candidateCity && cpHit.candidateCity.length >= 2 ? cpHit.candidateCity : (inseeMapped?.city || city || loc || "Nice");
    const cityName = rawTown.split(/[\s·,;()]/)[0];
    const formattedTown = formatCity(cityName);
    if (directStreet) {
      return formatFrenchAddress(`${directStreet}, ${cp} ${formattedTown}`);
    }
    const showDistrict = district && !loc.toLowerCase().includes(district.toLowerCase()) && !formattedTown.toLowerCase().includes(district.toLowerCase());
    return showDistrict ? `${cp} ${formattedTown} (${district})` : `${cp} ${formattedTown}`;
  }
  if (directStreet) {
    const tailCity = locCityWord ? formatCity(locCityWord) : (city ? formatCity(city) : "Nice");
    return formatFrenchAddress(`${directStreet}, ${tailCity}`);
  }
  const cleanLoc = loc.replace(/\s+/g, " ").replace(/\s*,\s*france$/i, "").trim();
  const niceQuarterMatch = cleanLoc.match(
    /^Nice\s*[-–]\s*(Nice\s+(?:Ouest|Est|Nord|Centre)|Vieux[- ]Nice|Ar[eé]nas|M[eé]ridia|Riquier|Lib[eé]ration|Port\s+de\s+Nice|Promenade\s+des\s+Anglais|Cimiez|Pasteur|Saint[- ]Roch|Carras|Garibaldi|Lingosti[eè]re|Plaine\s+du\s+Var)$/i
  );
  if (niceQuarterMatch) {
    return `Quartier ${formatCity(niceQuarterMatch[1])}, Nice`;
  }
  const cityDeptMatch = cleanLoc.match(/^([A-Za-zÀ-ÿ'’\-\s]{2,}?)\s*[-–]\s*(\d{2}|2[AB])$/);
  if (cityDeptMatch) {
    return `${formatCity(cityDeptMatch[1].trim())} (${cityDeptMatch[2].toUpperCase()})`;
  }
  if (loc && !["france", "télétravail", "remote"].includes(loc.toLowerCase())) {
    return formatCity(cleanLoc);
  }
  return city ? (city.toLowerCase() === "nice" ? "06000 Nice" : formatCity(city)) : "06000 Nice";
}

export function formatFrenchAddress(raw?: string): string {
  const s = (raw || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  const lowerWords = new Set(["de", "du", "des", "la", "le", "les", "en", "au", "aux", "sur", "sous", "et", "à", "a", "bis", "ter", "quater"]);
  const titleFrench = (part: string) =>
    part
      .toLowerCase()
      .split(" ")
      .map((word, idx) => {
        if (!word) return "";
        if (/^(?:[dl]['’]|l['’])/.test(word)) {
          const prefix = word.slice(0, 2);
          const rest = word.slice(2);
          return `${idx === 0 ? prefix.toUpperCase() : prefix}${rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : ""}`;
        }
        if (idx > 0 && lowerWords.has(word)) return word;
        return word
          .split("-")
          .map((seg, sIdx) => (sIdx > 0 && lowerWords.has(seg) ? seg : seg.charAt(0).toUpperCase() + seg.slice(1)))
          .join("-");
      })
      .join(" ");

  // Ex: "NICE LA PLAINE 116 AVENUE SIMONE VEIL 06200 NICE" -> "116 Avenue Simone Veil, 06200 Nice (Nice La Plaine)"
  const fullM = s.match(
    /^(.*?)\b((?:\d{1,4}(?:\s*(?:bis|ter|quater))?\s+)?(?:rue|avenue|av\.?|boulevard|bd|all[eé]e|impasse|chemin|route|place|cours|quai|promenade|passage|square|traverse|lotissement|parc|zone)\s+.+?)\s*,?\s*\b((?:0[1-9]|[1-8]\d|9[0-8])\d{3})\s+([A-Za-zÀ-ÿ'’\-\s]{2,})$/i
  );
  if (fullM) {
    const prefix = fullM[1].replace(/[,\-–\s]+$/g, "").trim();
    const street = titleFrench(fullM[2].trim());
    const cp = fullM[3];
    const town = formatCity(fullM[4].trim());
    return prefix ? `${street}, ${cp} ${town} (${titleFrench(prefix)})` : `${street}, ${cp} ${town}`;
  }
  const withComma = s.replace(/\s+(?=(?:0[1-9]|[1-8]\d|9[0-8])\d{3}\b)/, ", ").replace(/,\s*,/g, ",");
  return withComma === withComma.toUpperCase() ? titleFrench(withComma) : withComma;
}

export function sanitizeAddressSegments(raw: string): string {
  const parts = String(raw || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return String(raw || "").trim();

  const foreignRe = /\b(?:royaume[- ]uni|united\s+kingdom|england|angleterre|londres|london|espagne|italie|allemagne|suisse|belgique)\b/i;
  const hasFrenchPart = parts.some((p) => !foreignRe.test(p) && (/\b\d{5}\b/.test(p) || /\bnice\b|\btoulon\b|\bsaintes\b|\bfrance\b/i.test(p)));
  const kept: string[] = [];
  for (const part of parts) {
    if (hasFrenchPart && foreignRe.test(part)) continue;
    const norm = part.toLowerCase().replace(/\s+/g, " ");
    const onlyCpCity = /^(?:0[1-9]|[1-8]\d|9[0-8])\d{3}\s+[a-zà-ÿ'’\-\s]+$/i.test(part);
    const cityOnly = part.replace(/^\d{5}\s+/, "").trim().toLowerCase();
    if (onlyCpCity && cityOnly && kept.some((k) => k.toLowerCase().includes(cityOnly))) {
      continue;
    }
    if (!kept.some((k) => k.toLowerCase().replace(/\s+/g, " ") === norm)) {
      kept.push(part);
    }
  }
  return (kept.length > 0 ? kept : parts).join(", ");
}

export function refineOfferAddress(offer: Offer, prospects: Array<{ name?: string; siren?: string; address?: string; city?: string; postal_code?: string; size?: string }> = []): { address: string; isSirene: boolean } {
  const baseAddress = sanitizeAddressSegments(getOfferAddress(offer));
  const hasExplicitStreet = /\b\d{1,4}(?:\s*(?:bis|ter|quater))?\s+(?:rue|avenue|av\.?|boulevard|bd|all[eé]e|impasse|chemin|route|place|cours|quai|promenade|passage|square|traverse|lotissement|parc|zone)\b/i.test(baseAddress);
  if (hasExplicitStreet) {
    return { address: baseAddress, isSirene: false };
  }

  const desc = `${offer.details_snippet || ""} ${offer.summary || ""}`;
  const offerCp = (baseAddress.match(/\b((?:0[1-9]|[1-8]\d|9[0-8])\d{3})\b/) || [])[1] || "";
  const offerDept = offerCp ? offerCp.slice(0, 2) : (/\bnice\b/i.test(baseAddress) ? "06" : /\btoulon\b/i.test(baseAddress) ? "83" : /\bsaintes\b/i.test(baseAddress) ? "17" : "");
  const streetM = desc.match(
    /\b(\d{1,4}(?:\s*(?:bis|ter))?\s+(?:rue|avenue|av\.?|boulevard|bd|all[eé]e|impasse|chemin|route|place|cours|quai|promenade|passage|square)\s+[^,\n.;]{3,55})/i
  );
  if (streetM) {
    const afterStreet = desc.slice((streetM.index ?? 0), (streetM.index ?? 0) + streetM[0].length + 45);
    const afterCp = afterStreet.match(/\b(\d{2})\d{3}\b/);
    const otherCityMismatch = Boolean(
      offerDept && (
        (afterCp && afterCp[1] !== offerDept) ||
        (offerDept !== "69" && /\blyon\b/i.test(afterStreet)) ||
        (offerDept !== "75" && /\bparis\b/i.test(afterStreet))
      )
    );
    if (!otherCityMismatch) {
      const cleanStreet = streetM[1]
        .replace(/\s+(?:ville|cp|code\s*postal|commune|d[eé]partement|secteur|t[eé]l(?:[eé]phone)?|e?-?mail|horaires?|contrat|salaire|r[eé]f(?:[eé]rence)?)\s*:[\s\S]*$/i, "")
        .replace(/\s+(?:entre\s+\d{1,2}\s*h(?:\d{2})?\s+et\s+\d{1,2}\s*h(?:\d{2})?|de\s+\d{1,2}\s*h(?:\d{2})?\s+[àa]\s+\d{1,2}\s*h(?:\d{2})?|du\s+lundi\s+au\s+\w+|sur\s+rendez[- ]vous)[\s\S]*$/i, "")
        .replace(/[\s,;:.-]+$/, "")
        .trim();
      const isForeignOrNoise = /\b(?:royaume[- ]uni|united\s+kingdom|england|angleterre|espagne|italie|allemagne|suisse|belgique)\b/i.test(cleanStreet);
      if (cleanStreet.length >= 6 && !isForeignOrNoise) {
        return { address: formatFrenchAddress(`${cleanStreet}${baseAddress ? `, ${baseAddress}` : ""}`), isSirene: false };
      }
    }
  }
  const termM = desc.match(/\b(terminal\s*[12](?:\s+de\s+l['’]a[eé]roport[^,\n.;]{0,30})?)/i);
  if (termM) {
    return { address: `${termM[1].trim()}${baseAddress ? `, ${baseAddress}` : ""}`, isSirene: false };
  }
  const mallM = `${offer.title || ""} ${desc}`.match(/\b(cap\s*3000|nice\s*[ée]toile|lingosti[eè]re|polygone\s*riviera|avenue\s*83|grand\s*var)\b/i);
  if (mallM) {
    return { address: `${mallM[1].trim()}${baseAddress ? `, ${baseAddress}` : ""}`, isSirene: false };
  }

  if (!prospects.length) return { address: baseAddress, isSirene: false };

  const compKey = normalizeForDedupe(offer.company || "").replace(/[^a-z0-9]/g, "");
  const siren = offer.prospect_match?.siren;
  const offerCity = normalizeForDedupe(offer.location || offer.city || "").split(/[^a-z]+/).filter((w) => w.length >= 3)[0] || "";
  const isMultiSiteBrand = /\b(?:carrefour|auchan|leclerc|monoprix|franprix|lidl|aldi|intermarche|systeme\s*u|super\s*u|mcdonald|burger\s*king|kfc|quick|starbucks|decathlon|sephora|fnac|boulanger|darty|castorama|leroy\s*merlin|kiabi|la\s*poste|sncf|edf|engie|orange|sfr|bouygues|bnp|societe\s*generale|credit\s*agricole|caisse\s*d['’]epargne|adecco|manpower|randstad|synergie|crit|proman|actual|sodexo|elior|accor|kangourou|kinougarde|o2)\b/i.test(
    normalizeForDedupe(offer.company || "")
  );

  const match = prospects.find((p) => {
    if (!p.address || !/\d/.test(p.address)) return false;
    const pCity = normalizeForDedupe(p.city || p.address || "");
    const pCp = (p.address.match(/\b((?:0[1-9]|[1-8]\d|9[0-8])\d{3})\b/) || [])[1] || "";
    if (offerDept && pCp && pCp.slice(0, 2) !== offerDept) return false;
    const isLarge = isMultiSiteBrand || /(?:500|1\s*000|2\s*000|5\s*000|10\s*000)\+/.test(p.size || "");
    if (isLarge && offerCp && pCp && offerCp !== pCp) return false;
    if (isLarge && !offerCp) return false;
    if (siren && p.siren === siren) {
      return !offerCity || pCity.includes(offerCity);
    }
    if (!compKey || compKey.length < 3) return false;
    const pKey = normalizeForDedupe(p.name || "").replace(/[^a-z0-9]/g, "");
    if (!pKey || (pKey !== compKey && !pKey.includes(compKey) && !compKey.includes(pKey))) return false;
    return !offerCity || pCity.includes(offerCity);
  });

  if (match?.address) {
    return { address: formatFrenchAddress(match.address), isSirene: true };
  }
  return { address: baseAddress, isSirene: false };
}


export function offerMatchesLocation(o: Offer, cityInput: string, radiusSelect: string): boolean {
  if (!cityInput || radiusSelect === "all") return true;

  const rawLoc = (o.location || "").trim();
  const rawAddr = (o.prospect_match?.address || "").trim();
  const isGenericLoc =
    !rawLoc ||
    /^(france|remote|t[eé]l[eé]travail|full remote|paca|provence[- ]alpes[- ]c[oô]te d'azur|alpes[- ]maritimes|c[oô]te d'azur|auvergne[- ]rh[oô]ne[- ]alpes.*)$/i.test(
      rawLoc
    );
  if (radiusSelect === "exact" && isGenericLoc && !rawAddr) {
    return false;
  }

  const primaryLoc = (isGenericLoc ? (rawAddr || o.city || rawLoc) : rawLoc).toLowerCase();
  const fullGeoText = `${primaryLoc} ${rawAddr} ${o.title || ""}`.toLowerCase();
  const geoTarget = radiusSelect === "exact" && primaryLoc ? primaryLoc : fullGeoText;

  if (cityInput === "nice" || cityInput === "06000") {
    if (radiusSelect === "exact") {
      const addrZips = rawAddr.match(/\b\d{5}\b/g);
      if (addrZips && addrZips.length > 0 && !addrZips.some((z) => /^06[0-3]00$/.test(z))) {
        return false;
      }
      const otherCitiesRe = /\b(cannes|antibes|valbonne|sophia[- ]antipolis|cagnes(?:-sur-mer)?|saint[- ]laurent(?:-du-var)?|monaco|monte[- ]carlo|menton|grasse|carros|villefranche(?:-sur-mer)?|beaulieu(?:-sur-mer)?|saint[- ]?jean[- ]?cap[- ]?ferrat|cap[- ]?ferrat|cap[- ]?d['’]ail|falicon|saint[- ]?andr[eé](?:[- ]?de[- ]?la[- ]?roche)?|contes|drap|colomars|gatti[eè]res|aspremont|castagniers|tourrette[- ]?levens|eze|la trinit[eé]|vence|vallauris|golfe[- ]juan|biot|mougins|mandelieu|villeneuve[- ]loubet|sainte[- ]maxime|fr[eé]jus|saint[- ]rapha[eë]l|hy[eè]res|draguignan|toulon|cassis|aix[- ]en[- ]provence|marseille|paris|lyon)\b/i;
      if (/\b(?:06[4-9]\d{2}|(?:0[1-57-9]|[1-9]\d)\d{3})\b/.test(rawLoc)) {
        return false;
      }
      const locDeptM = rawLoc.match(/[-–(]\s*(\d{2})\s*\)?\s*$/);
      if (locDeptM && locDeptM[1] !== "06") {
        return false;
      }
      if (rawAddr && otherCitiesRe.test(rawAddr) && !/\bnice\b|06[0-3]00/i.test(rawAddr)) {
        return false;
      }
      if (otherCitiesRe.test(rawLoc) && !/^\s*nice\b|06[0-3]00/i.test(rawLoc)) {
        return false;
      }
      if (/^\s*nice(?:\s*-\s*06)?\s*$/i.test(rawLoc) && (otherCitiesRe.test(o.title || "") || /\bcap\s*3000\b/i.test(o.title || ""))) {
        return false;
      }
      if (/\bcap\s*3000\b/i.test(`${rawLoc} ${o.title || ""}`) && !/\b06[0-3]00\b/.test(rawLoc)) {
        return false;
      }
    }
    const patterns: Record<string, RegExp> = {
      exact: /\bnice\b|06000|06100|06200|06300|a[eé]roport\s*nice/i,
      "10": /\bnice\b|saint[- ]laurent|cap\s*3000|cagnes|villefranche|beaulieu|\beze\b|carros|trinit[eé]|06000|06100|06200|06300/i,
      "25": /\bnice\b|cannes|antibes|grasse|monaco|menton|cagnes|saint[- ]laurent|cap\s*3000|valbonne|sophia|biot|mougins|villeneuve|vence|vallauris|06\d{3}/i,
      "50": /\bnice\b|cannes|antibes|grasse|monaco|menton|mandelieu|cagnes|cap\s*3000|valbonne|sophia|06\d{3}/i,
      "100": /\bnice\b|cannes|antibes|monaco|toulon|fr[eé]jus|draguignan|hy[eè]res|cap\s*3000|06\d{3}|83\d{3}/i,
    };
    return (patterns[radiusSelect] || patterns.exact).test(geoTarget);
  }
  if (cityInput === "toulon" || cityInput === "83000") {
    const patterns: Record<string, RegExp> = {
      exact: /\btoulon\b|83000|83100|83200/i,
      "10": /\btoulon\b|la seyne|valette|la garde|ollioules|six[- ]fours|pradet|revest|83000|83100|83200|83500|83130|83160/i,
      "25": /\btoulon\b|la seyne|valette|la garde|ollioules|six[- ]fours|pradet|hy[eè]res|sanary|bandol|la crau|solli[eè]s|cuers|carqueiranne|farl[eè]de|83\d{3}/i,
      "50": /\btoulon\b|hy[eè]res|la seyne|six[- ]fours|bandol|sanary|brignoles|saint[- ]cyr|la ciotat|aubagne|83\d{3}/i,
      "100": /\btoulon\b|hy[eè]res|fr[eé]jus|draguignan|marseille|aix|nice|83\d{3}|13\d{3}/i,
    };
    return (patterns[radiusSelect] || patterns.exact).test(geoTarget);
  }
  if (cityInput === "pons" || cityInput === "17800") {
    const ponsStandaloneRe =
      /(?<![a-zàâäéèêëïîôöùûüç-])(?<!\b(?:saint|sainte|st|ste|villars[- ]en|en|sur|sous|de|du|des|le|la|les|l[eè]s)\s+)pons(?![a-zàâäéèêëïîôöùûüç]|-(?![0-9]{2}\b))/i;
    if (radiusSelect === "exact") {
      const addrZips = rawAddr.match(/\b\d{5}\b/g);
      if (addrZips && addrZips.length > 0 && !addrZips.some((z) => z === "17800")) {
        return false;
      }
      if (/\b(?!17800\b)\d{5}\b/.test(rawLoc)) {
        return false;
      }
      const locDeptM = rawLoc.match(/[-–(]\s*(\d{2})\s*\)?\s*$/);
      if (locDeptM && locDeptM[1] !== "17") {
        return false;
      }
      if (/villars[- ]en[- ]pons|\b(?:saint|sainte|st|ste)[- ]+pons\b/i.test(geoTarget)) {
        return false;
      }
      return ponsStandaloneRe.test(geoTarget) || /\b17800\b/.test(geoTarget);
    }
    const radiusPatterns: Record<string, RegExp> = {
      "10": /17800|villars[- ]en[- ]pons|jazennes|bougneau|biron|marignac|mosnac|saint[- ]l[eé]ger|fl[eé]ac/i,
      "25": /17800|villars[- ]en[- ]pons|saintes|17100|cognac|16100|jonzac|17500|g[eé]mozac|17260|p[eé]rignac|archiac|ch[aâ]teaubernard/i,
      "50": /saintes|cognac|jonzac|royan|angoul[eê]me|rochefort|barbezieux|saujon|17\d{3}|16\d{3}/i,
      "100": /saintes|cognac|jonzac|royan|angoul[eê]me|rochefort|la rochelle|niort|bordeaux|17\d{3}|16\d{3}|33\d{3}|79\d{3}|charente/i,
    };
    const rPat = radiusPatterns[radiusSelect];
    return rPat ? (ponsStandaloneRe.test(geoTarget) || rPat.test(geoTarget)) : ponsStandaloneRe.test(geoTarget);
  }

  if (geoTarget.includes(cityInput)) return true;
  if (radiusSelect === "50" || radiusSelect === "100") {
    const deptMatch = cityInput.match(/^(\d{2})/);
    return Boolean(deptMatch && geoTarget.includes(deptMatch[1]));
  }
  return false;
}


const EXACT_STREET_RE =
  /(?:^\s*\d+\s+[a-zàâäéèêëïîôöùûüç]|\b(?:rue|avenue|av\.?|boulevard|bd\b|place|chemin|all[eé]e|impasse|cours|promenade|quai|route|voie|square|traverse|mont[eé]e|corniche|esplanade|zone\s+(?:industrielle|artisanale|activit[eé])|zi\b|za\b|zac\b|parc\s+d['’]activit[eé]|technopole)\b)/i;

export function hasExactOfferAddress(o: Offer): boolean {
  if (
    o.latitude == null ||
    o.longitude == null ||
    !Number.isFinite(Number(o.latitude)) ||
    !Number.isFinite(Number(o.longitude))
  ) {
    return false;
  }
  const loc = (o.location || "").trim();
  const prospectAddr = (o.prospect_match?.address || "").trim();
  return EXACT_STREET_RE.test(loc) || EXACT_STREET_RE.test(prospectAddr);
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateTransitRoundTripMinutes(
  o: Offer,
  profile?: { home_lat?: number | null; home_lng?: number | null } | null
): number | null {
  if (
    !profile ||
    profile.home_lat == null ||
    profile.home_lng == null ||
    !Number.isFinite(Number(profile.home_lat)) ||
    !Number.isFinite(Number(profile.home_lng))
  ) {
    return null;
  }
  if (!hasExactOfferAddress(o)) return null;
  const km = haversineKm(
    Number(profile.home_lat),
    Number(profile.home_lng),
    Number(o.latitude),
    Number(o.longitude)
  );
  // Estimation transports en commun urbains : ~10 min accès/attente + ~20 km/h (détour x1.3) par trajet
  const oneWay = Math.round(10 + km * 1.3 * 3);
  return oneWay * 2;
}

export function offerMatchesTransit(
  o: Offer,
  profile: { home_lat?: number | null; home_lng?: number | null } | null | undefined,
  maxDailyMinutes: number
): boolean {
  if (!maxDailyMinutes || maxDailyMinutes <= 0) return true;
  if (getOfferMode(o) === "remote") return true;
  const est = estimateTransitRoundTripMinutes(o, profile);
  if (est === null) return true; // Adresse exacte inconnue -> ne pas filtrer
  return est <= maxDailyMinutes;
}
