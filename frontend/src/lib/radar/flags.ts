import type { Offer } from "@/types";

export interface ParsedOfferFlags {
  rqth?: number;
  wt?: "parttime" | "fulltime";
  hrs?: number;
  slot?: string;
  shift?: "jour" | "soir" | "nuit" | "decale" | "coupure" | "continu";
  days?: "lun_sam" | "lun_ven";
  night?: number;
  wknd?: number;
  start?: string;
  exp?: number;
  lic?: string[];
  lang?: string[];
  cert?: string[];
  logo?: string;
}

const _flagsCache = new WeakMap<Offer, ParsedOfferFlags>();

export function parseOfferFlags(o: Offer): ParsedOfferFlags {
  const cached = _flagsCache.get(o);
  if (cached) return cached;
  let parsed: ParsedOfferFlags = {};
  if (o.offer_flags && o.offer_flags.startsWith("{")) {
    try {
      const obj = JSON.parse(o.offer_flags);
      if (obj && typeof obj === "object") parsed = obj as ParsedOfferFlags;
    } catch {
      parsed = {};
    }
  }
  _flagsCache.set(o, parsed);
  return parsed;
}

export function getOfferScheduleInfo(offer: Offer): {
  workTime?: "fulltime" | "parttime";
  hours?: number;
  slot?: string;
  shift?: "jour" | "soir" | "nuit" | "decale" | "coupure" | "continu";
  summaryLabel: string;
} {
  const flags = parseOfferFlags(offer);
  const text = `${offer.title || ""} ${offer.summary || ""} ${(offer.details_snippet || "").slice(0, 3500)}`;
  const low = text.toLowerCase();

  let hoursRange = "";
  let hours = typeof flags.hrs === "number" && flags.hrs >= 5 && flags.hrs <= 60 ? flags.hrs : undefined;
  const hrRangeM = low.match(/\b([1-9]|[12]\d|3[0-5])\s*h?\s*(?:à|a|-|–)\s*([1-9]|[12]\d|3[0-9]|4[0-2])\s*(?:h|heures?)(?:\s*(?:\/|\s*par\s*)?\s*sem(?:aine)?|\s*hebdo)?\b/);
  if (hrRangeM) {
    const h1 = parseInt(hrRangeM[1], 10);
    const h2 = parseInt(hrRangeM[2], 10);
    if (h1 < h2 && (h2 <= 20 || /sem|hebdo|h\s*(?:à|a|-|–)/.test(hrRangeM[0]))) {
      hours = Math.round((h1 + h2) / 2);
      hoursRange = `${h1}–${h2}h / sem.`;
    }
  }
  if (!hours) {
    const hm =
      low.match(/\b(\d{1,2})\s*(?:h|heures?)\s*(?:hebdo(?:madaire)?|(?:\/|\s*par\s*)?sem(?:aine)?)\b/) ||
      low.match(/\bbase\s*(\d{1,2})\s*(?:h|heures?)\b/) ||
      low.match(/(?:horaires?|dur[eé]e(?:\s+du\s+travail)?|temps\s+de\s+travail)\s*[:\-]?\s*(\d{1,2})\s*h\b/) ||
      low.match(/\btemps\s+partiel\s*\(?\s*(\d{1,2})(?:[.,]\d+)?\s*h\b/) ||
      low.match(/(?:^|[^\dàa\-–])\b(2\d|3[0-9]|4[0-2])\s*h(?:eures?)?\b(?!\s*\d|\s*(?:à|a|-|–|au)\s*\d)/);
    if (hm) {
      const h = parseInt(hm[1], 10);
      if (h >= 5 && h <= 60) hours = h;
    }
  }

  let workTime: "fulltime" | "parttime" | undefined = flags.wt;
  if (!workTime) {
    if (/\b(?:temps\s+partiel|mi[- ]temps|part[- ]?time)\b/i.test(low) || (hours && hours < 33)) {
      workTime = "parttime";
    } else if (/\b(?:temps\s+plein|temps\s+complet|full[- ]?time|forfait\s+jours?|forfait\s+cadre|21[468]\s+jours?)\b/i.test(low) || (hours && hours >= 34)) {
      workTime = "fulltime";
    }
  }

  let slot = flags.slot || "";
  if (!slot) {
    const sm = low.match(
      /(?:\bde\s+)?(?:([01]?\d|2[0-3])\s*h\s*([0-5]\d)?|(minuit(?:\s+et\s+demi)?|midi(?:\s+et\s+demi)?))\s*(?:à|a|-|–|au|jusqu['’]?[àa])\s*(?:([01]?\d|2[0-3])\s*h\s*([0-5]\d)?|(minuit(?:\s+et\s+demi)?|midi(?:\s+et\s+demi)?))\b/i
    );
    if (sm) {
      const parsePart = (hg?: string, mg?: string, wg?: string): [number, string] => {
        if (wg) {
          const wl = wg.toLowerCase();
          return [wl.includes("minuit") ? 0 : 12, wl.includes("demi") ? "30" : "00"];
        }
        return [parseInt(hg || "0", 10), mg || ""];
      };
      const [h1, m1] = parsePart(sm[1], sm[2], sm[3]);
      const [h2, m2] = parsePart(sm[4], sm[5], sm[6]);
      if (h1 !== h2 && (h2 === 0 || Math.abs(h2 - h1) >= 2)) {
        slot = `${h1}h${m1}–${h2 === 0 ? "00" : h2}h${m2}`;
      }
    }
  }

  let shift = flags.shift;
  if (!shift) {
    if (/\b(?:travail\s+de\s+nuit|poste\s+de\s+nuit|horaires?\s+de\s+nuit|nocturne|veilleur\s+de\s+nuit)\b/i.test(low)) {
      shift = "nuit";
    } else if (/\b(?:sans\s+coupure|journ[eé]e\s+continue|en\s+continu)\b/i.test(low)) {
      shift = "continu";
    } else if (/\b(?:avec\s+coupure|horaires?\s+(?:de|en)\s+coupure|service\s+midi\s+et\s+soir)\b/i.test(low)) {
      shift = "coupure";
    } else if (/\b(?:2x8|3x8|horaires?\s+d[eé]cal[eé]s|astreinte)\b/i.test(low)) {
      shift = "decale";
    } else if (/\b(?:en\s+soir[eé]e|travail\s+le\s+soir|horaires?\s+de\s+soir[eé]e)\b/i.test(low)) {
      shift = "soir";
    } else if (/\b(?:travail\s+de\s+jour|horaires?\s+de\s+journ[eé]e|en\s+journ[eé]e)\b/i.test(low)) {
      shift = "jour";
    }
  }

  let days = flags.days;
  if (!days) {
    if (/\b(?:du\s+lundi\s+au\s+samedi|lundi\s+(?:au|[-–])\s*samedi)\b/i.test(low)) days = "lun_sam";
    else if (/\b(?:du\s+lundi\s+au\s+vendredi|lundi\s+(?:au|[-–])\s*vendredi)\b/i.test(low)) days = "lun_ven";
  }

  const parts: string[] = [];
  if (workTime === "parttime") parts.push(hoursRange ? `Temps partiel · ${hoursRange}` : (hours ? `Temps partiel · ${hours}h` : "Temps partiel"));
  else if (workTime === "fulltime") parts.push(hoursRange ? `Temps plein · ${hoursRange}` : (hours ? `Temps plein · ${hours}h` : "Temps plein"));
  else if (hoursRange) parts.push(hoursRange);
  else if (hours) parts.push(`${hours}h / sem.`);
  if (slot) parts.push(slot);
  if (days === "lun_sam") parts.push("Lun–Sam");

  return { workTime, hours, slot: slot || undefined, shift, summaryLabel: parts.join(" · ") };
}

export function isNightOrShiftWork(offer: Offer): boolean {
  if (parseOfferFlags(offer).night) return true;
  const text = `${offer.title || ""} ${offer.summary || ""} ${offer.notes || ""}`.toLowerCase();
  return /travail de nuit|\bnuit\b|nocturne|nocturnes|horaires d[ée]cal[ée]s|soir[ée]e|astreinte|2x8|3x8|garde/i.test(text);
}

export function isWeekendOrHolidayWork(offer: Offer): boolean {
  const raw = `${offer.title || ""} ${offer.summary || ""} ${offer.notes || ""} ${(offer.details_snippet || "").slice(0, 4000)}`;
  const cleaned = raw
    .toLowerCase()
    .replace(/(?:pas\s+de\s+travail|jamais|sans|hors|repos(?:\s+hebdomadaire)?)\s+(?:le\s+|les\s+|en\s+)?(?:week[- ]?ends?|samedi(?:s)?(?:\s+et\s+dimanche(?:s)?)?|dimanche(?:s)?(?:\s+et\s+(?:jours?\s+)?f[eé]ri[eé]s?)?|jours?\s+f[eé]ri[eé]s?)/gi, " ")
    .replace(/(?:week[- ]?ends?|samedi\s+et\s+dimanche)\s+(?:de\s+repos|off|libres?)/gi, " ");
  if (/\b(?:week[- ]?ends?(?:\s+et\s+jours?\s+f[eé]ri[eé]s?)?|samedi\s+et\s+dimanche|du\s+lundi\s+au\s+samedi|lundi\s+(?:au|[-–])\s*samedi|dimanches?\s+et\s+(?:jours?\s+)?f[eé]ri[eé]s?|jours?\s+f[eé]ri[eé]s?|travail(?:ler|lez)?\s+(?:le\s+|les\s+)?(?:week[- ]?end|samedi|dimanche)|(?:\+\s*)?\d*\s*dimanches?\s*(?:par\s+mois|\/\s*mois)?|7\s*j\s*\/\s*7|6\s*j\s*\/\s*7)\b/i.test(cleaned)) {
    return true;
  }
  return !offer.details_snippet && Boolean(parseOfferFlags(offer).wknd);
}

export function getOfferMode(offer: Offer): "remote" | "hybrid" | "onsite" {
  const remote = (offer.remote || "").toLowerCase();
  const text = `${offer.title || ""} ${offer.summary || ""} ${offer.location || ""}`.toLowerCase();
  if (remote === "full" || /full remote|100%\s*remote|t[ée]l[ée]travail total|100%\s*t[ée]l[ée]travail/i.test(text)) {
    return "remote";
  }
  if (remote === "partial" || /hybride|hybrid|mixte|t[ée]l[ée]travail partiel|[1-4]\s*jours? de t[ée]l[ée]travail|remote partiel/i.test(text)) {
    return "hybrid";
  }
  return "onsite";
}

