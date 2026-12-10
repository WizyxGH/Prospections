import type { Offer } from "@/types";
import type { CrmItem } from "@/components/CrmCard";

export const DEFAULT_MAP_CENTER: readonly [number, number] = [43.7102, 7.262];

const DISTRICT_COORDS: [RegExp, readonly [number, number]][] = [
  [/a[eé]roport|terminal\s*[12]|c[oô]te d'azur/i, [43.6584, 7.2159]],
  [/ar[eé]nas/i, [43.6685, 7.2215]],
  [/m[eé]ridia|plaine du var/i, [43.6815, 7.1972]],
  [/lingosti[eè]re/i, [43.7138, 7.1966]],
  [/riquier/i, [43.7042, 7.2896]],
  [/lib[eé]ration/i, [43.7117, 7.2624]],
  [/port de nice/i, [43.6948, 7.2856]],
  [/promenade des anglais/i, [43.6928, 7.2489]],
  [/cimiez/i, [43.7196, 7.2756]],
  [/pasteur/i, [43.7235, 7.2833]],
  [/saint[- ]roch/i, [43.7124, 7.2916]],
  [/carras/i, [43.6812, 7.2286]],
  [/nice\s*nord/i, [43.7275, 7.2564]],
  [/nice\s*est/i, [43.7072, 7.2952]],
  [/nice\s*ouest/i, [43.6805, 7.2208]],
  [/vieux\s*nice|garibaldi/i, [43.6982, 7.2775]],
  [/nice\s*centre/i, [43.7018, 7.2655]],
  [/sophia[\s\-]?antipolis/i, [43.6164, 7.0552]],
];

const CITY_COORDS: Record<string, readonly [number, number]> = {
  nice: [43.7102, 7.262],
  "saint laurent du var": [43.6681, 7.1881],
  "cagnes sur mer": [43.6644, 7.1489],
  "villeneuve loubet": [43.6584, 7.1213],
  antibes: [43.5804, 7.1251],
  "juan les pins": [43.5681, 7.1103],
  valbonne: [43.6414, 7.0088],
  biot: [43.6285, 7.0956],
  vallauris: [43.5798, 7.0537],
  cannes: [43.5528, 7.0174],
  mougins: [43.5999, 6.995],
  "le cannet": [43.5761, 7.0191],
  mandelieu: [43.5461, 6.9372],
  grasse: [43.6584, 6.9224],
  vence: [43.7226, 7.1119],
  carros: [43.7924, 7.1874],
  villefranche: [43.704, 7.3118],
  beaulieu: [43.707, 7.3315],
  eze: [43.7278, 7.3616],
  monaco: [43.7384, 7.4246],
  menton: [43.7745, 7.4975],
  toulon: [43.1242, 5.928],
  "la seyne sur mer": [43.0987, 5.8781],
  hyeres: [43.1204, 6.1286],
  frejus: [43.4332, 6.737],
  "saint raphael": [43.4251, 6.768],
  draguignan: [43.5366, 6.4648],
  marseille: [43.2965, 5.3698],
  "aix en provence": [43.5297, 5.4474],
  pons: [45.5786, -0.5484],
  saintes: [45.7463, -0.6335],
  cognac: [45.6958, -0.3287],
  royan: [45.6285, -1.0281],
  "la rochelle": [46.1603, -1.1511],
  bordeaux: [44.8378, -0.5792],
  paris: [48.8566, 2.3522],
  nanterre: [48.8924, 2.2153],
  "boulogne billancourt": [48.8397, 2.2399],
  "levallois perret": [48.8932, 2.2879],
  courbevoie: [48.8973, 2.2522],
  lyon: [45.764, 4.8357],
  toulouse: [43.6047, 1.4442],
  nantes: [47.2184, -1.5536],
  lille: [50.6292, 3.0573],
  strasbourg: [48.5734, 7.7521],
  montpellier: [43.6108, 3.8767],
  rennes: [48.1173, -1.6778],
  grenoble: [45.1885, 5.7245],
};

const DEPT_COORDS: Record<string, readonly [number, number]> = {
  "06": [43.7102, 7.262],
  "83": [43.1242, 5.928],
  "13": [43.2965, 5.3698],
  "17": [45.7463, -0.6335],
  "75": [48.8566, 2.3522],
  "92": [48.8924, 2.2153],
  "69": [45.764, 4.8357],
  "31": [43.6047, 1.4442],
  "33": [44.8378, -0.5792],
};

function normGeo(s: string): string {
  return (s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cityWordMatch(rawText: string, cityKey: string): boolean {
  const normKey = normGeo(cityKey);
  if (!normKey) return false;
  const rawNorm = (rawText || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, " ")
    .trim();
  if (!rawNorm) return false;
  const escaped = normKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s-]+");
  const isCompound = /[\s-]/.test(normKey);
  const rx = new RegExp(
    `${isCompound ? "" : "(?<!\\b(?:saint|sainte|st|ste)[\\s-]+)"}(?<![a-z0-9-])${escaped}(?![a-z0-9-])`,
    "i"
  );
  return rx.test(rawNorm);
}

export function resolveTextCoordinates(text: string): readonly [number, number] | null {
  const raw = text || "";
  for (const [rx, coords] of DISTRICT_COORDS) {
    if (rx.test(raw)) return coords;
  }
  const clean = normGeo(raw);
  if (!clean) return null;
  const sortedEntries = Object.entries(CITY_COORDS).sort((a, b) => b[0].length - a[0].length);
  for (const [cityKey, coords] of sortedEntries) {
    if (cityWordMatch(raw, cityKey)) return coords;
  }
  const deptMatch = clean.match(/\b(\d{2})\d{3}\b/);
  if (deptMatch && DEPT_COORDS[deptMatch[1]]) {
    return DEPT_COORDS[deptMatch[1]];
  }
  return null;
}

export function resolveOfferCoordinates(offer: Offer): readonly [number, number] | null {
  const hasStreetInLoc = /\b\d{1,4}\s+(?:rue|avenue|av\.?|boulevard|bd|all[eé]e|impasse|chemin|route|place|cours|quai|promenade|passage|square|traverse)\b/i.test(offer.location || "");
  const pm = offer.prospect_match;
  if (!hasStreetInLoc && pm && typeof pm.latitude === "number" && typeof pm.longitude === "number") {
    const offerLoc = normGeo(`${offer.location || ""} ${offer.city || ""}`);
    const pmCity = normGeo(pm.city || "");
    if (!offerLoc || !pmCity || cityWordMatch(offerLoc, pmCity) || cityWordMatch(pmCity, offerLoc)) {
      return [pm.latitude, pm.longitude];
    }
  }
  if (typeof offer.latitude === "number" && typeof offer.longitude === "number") {
    return [offer.latitude, offer.longitude];
  }
  if (pm && typeof pm.latitude === "number" && typeof pm.longitude === "number") {
    const offerLoc = normGeo(`${offer.location || ""} ${offer.city || ""}`);
    const pmCity = normGeo(pm.city || "");
    if (!offerLoc || !pmCity || cityWordMatch(offerLoc, pmCity) || cityWordMatch(pmCity, offerLoc)) {
      return [pm.latitude, pm.longitude];
    }
  }
  const offerPrimary = [offer.location, offer.city, offer.title].filter(Boolean).join(" ");
  const fromOffer = resolveTextCoordinates(offerPrimary);
  if (fromOffer) return fromOffer;
  const fromPm = [pm?.address, pm?.city].filter(Boolean).join(" ");
  return fromPm ? resolveTextCoordinates(fromPm) : null;
}

export function resolveCrmCoordinates(item: CrmItem): readonly [number, number] | null {
  if (item._kind === "client" && typeof item.latitude === "number" && typeof item.longitude === "number") {
    return [item.latitude, item.longitude];
  }
  const parts =
    item._kind === "client"
      ? [item.address, item.city, item.departement ? `${item.departement}000` : ""]
      : [item.city];
  return resolveTextCoordinates(parts.filter(Boolean).join(" "));
}
