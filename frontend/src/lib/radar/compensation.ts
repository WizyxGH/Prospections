import type { Offer } from "@/types";
import { getOfferScheduleInfo, parseOfferFlags } from "./flags.ts";

export function formatOfferRate(raw?: string): string {
  const s0 = (raw || "").replace(/\u202f|\u00a0/g, " ").replace(/\s+/g, " ").trim();
  if (!s0) return "";
  if (/^(?:0(?:\s*k)?\s*(?:€|eur|euros?)|non\s+communiqu[eé]|selon\s+profil)$/i.test(s0)) return "";

  let s = s0
    .replace(/\b(?:euros?|eur)\b/gi, "€")
    .replace(/€uros?/gi, "€")
    .replace(/\s*€\s*/g, " € ")
    .replace(/\s+/g, " ")
    .trim();

  // Detect brut / net
  let bn = "";
  const bnM = s.match(/\b(brut|net)\b/i);
  if (bnM) {
    bn = bnM[1].toLowerCase();
    s = s.replace(/\b(?:brut|net)\b/gi, " ").replace(/\s+/g, " ").trim();
  }

  // Detect periodicity -> /an, /mois, /h, /jour
  let period = "";
  if (/(?:\/\s*an\b|\bpar\s+an\b|\bannuel(?:le)?s?\b|\bk\s*€\s*\/\s*an\b|\bsur\s+1[23](?:[.,]5)?\s+mois\b)/i.test(s)) {
    period = "/an";
  } else if (/(?:\/\s*mois\b|\bpar\s+mois\b|\bmensuel(?:le)?s?\b)/i.test(s)) {
    period = "/mois";
  } else if (/(?:\/\s*h(?:eure)?\b|\bpar\s+heure\b|\bde\s+l['’]?heure\b|\bhoraires?\b)/i.test(s)) {
    period = "/h";
  } else if (/(?:\/\s*j(?:our)?\b|\bpar\s+jour\b|\bjournalier(?:e|s|es)?\b|\btjm\b)/i.test(s)) {
    period = "/jour";
  }
  if (period === "/h" && !/\bk\s*€/i.test(s)) {
    const firstNumM = s.match(/(\d[\d\s.,]*)/);
    const numVal = firstNumM ? parseFloat(firstNumM[1].replace(/\s/g, "").replace(",", ".")) : 0;
    if (numVal >= 400) period = numVal >= 8000 ? "/an" : "/mois";
  }

  const hasTjm = /\btjm\b/i.test(s);
  const isFrom = /^(?:[àa]\s+partir\s+de|d[eè]s)\b/i.test(s);
  const cleanNum = (txt: string): string => {
    const n = parseFloat(txt.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) return "";
    if (Math.abs(n - Math.round(n)) < 0.005) {
      return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    }
    const [intPart, decPart] = n.toFixed(2).split(".");
    return `${intPart.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${decPart}`;
  };

  // Range with optional k: "de 2200.00 € à 2500.00 €" or "12,51 € à 12,51 €" or "35–42 k€"
  const rangeM = s.match(
    /(\d[\d\s.,]{0,10})\s*(k)?\s*(?:€)?\s*(?:[–\-]|à|a|et)\s*(\d[\d\s.,]{0,10})\s*(k)?\s*€/i
  );
  if (rangeM) {
    const isK = Boolean(rangeM[2] || rangeM[4]);
    const a = cleanNum(rangeM[1]);
    const b = cleanNum(rangeM[3]);
    if (!a && !b) return "";
    if (a && (!b || a === b)) {
      const unit = isK ? "k€" : "€";
      return `${hasTjm ? "TJM " : ""}${a} ${unit}${bn ? ` ${bn}` : ""}${period || ""}`.trim();
    }
    const unit = isK ? "k€" : "€";
    return `${hasTjm ? "TJM " : ""}${a}–${b} ${unit}${bn ? ` ${bn}` : ""}${period || ""}`.trim();
  }

  const singleM = s.match(/(\d[\d\s.,]{0,10})\s*(k)?\s*€/i);
  if (singleM) {
    const isK = Boolean(singleM[2]);
    const a = cleanNum(singleM[1]);
    if (!a) return "";
    const unit = isK ? "k€" : "€";
    const fromPrefix = isFrom && !hasTjm ? "À partir de " : "";
    return `${hasTjm ? "TJM " : ""}${fromPrefix}${a} ${unit}${bn ? ` ${bn}` : ""}${period || ""}`.trim();
  }

  return s0;
}

export function parseCompensation(rateStr?: string, weeklyHours?: number, titleHint?: string) {
  if (!rateStr) return null;
  const s = rateStr.toLowerCase().replace(/\s+/g, " ").replace(/\u202f|\u00a0/g, "");
  const effectiveAnnualHours = weeklyHours && weeklyHours >= 5 && weeklyHours <= 60 ? Math.round(weeklyHours * 52) : 1607;
  const tjmMatch =
    s.match(/(?:tjm\s*|de\s*)?(\d{2,4})\s*(?:[€e]|eur)?\s*(?:[–\-àa]\s*(\d{2,4}))?\s*(?:€|eur)?\s*(?:brut|net)?(?:\s*\/\s*|\s+par\s+|\s+)?(?:j|jour)\b/i) ||
    s.match(/tjm\s*(\d{2,4})(?:\s*[–\-]\s*(\d{2,4}))?/i);
  if (tjmMatch) {
    const val = parseInt(tjmMatch[1], 10);
    return { type: "tjm", tjm: val, hourly: Math.round(val / 7), annual: Math.round(val * 218) };
  }
  const hourMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:[€e]|eur)?\s*(?:[–\-àa]\s*\d+(?:[.,]\d+)?)?\s*(?:€|eur)\s*(?:brut|net)?(?:\s*\/\s*|\s+par\s+|\s+de\s+l['’]?|\s*)h(?:eure)?\b/i);
  if (hourMatch) {
    const val = parseFloat(hourMatch[1].replace(",", "."));
    return { type: "hourly", hourly: val, tjm: Math.round(val * 7), annual: Math.round(val * effectiveAnnualHours) };
  }
  const monthMatch = s.match(/(\d[\d\s]{1,6})(?:\s*(?:[€e]|eur)?\s*[–\-àa]\s*\d[\d\s]{1,6})?\s*(?:€|eur)\s*(?:brut|net)?(?:\s*\/\s*|\s+par\s+|\s+)?mois\b/i);
  if (monthMatch) {
    const val = parseInt(monthMatch[1].replace(/\s/g, ""), 10);
    const isMedicalHigh = Boolean(titleHint && /m[eé]decin|chirurgien|dentiste|gyn[eé]cologue|dermatologue|p[eé]dodontiste|psychiatre|ophtalmo/i.test(titleHint));
    if (val >= 14000 && val <= 300000 && !isMedicalHigh) {
      return { type: "annual", annual: val, hourly: Number((val / effectiveAnnualHours).toFixed(2)), tjm: Math.round(val / 218) };
    }
    if (val >= 400 && val <= 25000) {
      return {
        type: "monthly",
        monthly: val,
        annual: val * 12,
        hourly: Number(((val * 12) / effectiveAnnualHours).toFixed(2)),
        tjm: Math.round(val / 21),
      };
    }
  }
  const kanMatch = s.match(/(\d{2,3})\s*(?:k\b)?\s*(?:[–\-àa]\s*(\d{2,3}))?\s*k(?:€|eur)?(?:\s*(?:brut|net))?(?:(?:\s*\/\s*|\s+par\s+|\s+)?an)?\b/i);
  if (kanMatch) {
    const val = parseInt(kanMatch[1], 10) * 1000;
    if (val >= 10000 && val <= 300000) {
      return { type: "annual", annual: val, hourly: Number((val / effectiveAnnualHours).toFixed(2)), tjm: Math.round(val / 218) };
    }
  }
  const anMatch = s.match(/(\d{4,6})(?:\s*(?:[€e]|eur)?\s*[–\-àa]\s*\d{4,6})?\s*(?:€|eur)\s*(?:brut|net)?(?:\s*\/\s*|\s+par\s+|\s+)?an\b/i);
  if (anMatch) {
    const val = parseInt(anMatch[1], 10);
    if (val >= 10000 && val <= 300000) {
      return { type: "annual", annual: val, hourly: Number((val / effectiveAnnualHours).toFixed(2)), tjm: Math.round(val / 218) };
    }
  }
  const genericMatch = s.match(/(\d{2,6})\s*(?:€|eur)/i);
  if (genericMatch) {
    const val = parseInt(genericMatch[1], 10);
    if (val >= 10000 && val <= 300000) {
      return { type: "annual", annual: val, hourly: Number((val / effectiveAnnualHours).toFixed(2)), tjm: Math.round(val / 218) };
    }
    if (val >= 200 && val <= 1800) {
      return { type: "tjm", tjm: val, hourly: Number((val / 7).toFixed(2)), annual: Math.round(val * 218) };
    }
  }
  return null;
}

export function getOfferCompensation(o: Offer) {
  const schedHours = getOfferScheduleInfo(o).hours ?? getOfferWeeklyHours(o) ?? undefined;
  return (
    parseCompensation(o.rate, schedHours, o.title) ||
    parseCompensation(`${o.summary || ""} ${(o.details_snippet || "").slice(0, 4000)}`, schedHours, o.title)
  );
}

export function getOfferEffectiveHourlyRate(o: Offer): number {
  const comp = getOfferCompensation(o);
  return comp?.hourly || 0;
}

export function getOfferDisplayRate(o: Offer): string {
  const direct = formatOfferRate(o.rate);
  if (direct) return direct;
  const comp = getOfferCompensation(o);
  if (!comp) return "";
  if (comp.type === "hourly" && comp.hourly) return `${String(comp.hourly).replace(".", ",")} €/h`;
  if (comp.type === "monthly" && comp.monthly) return `${comp.monthly.toLocaleString("fr-FR")} €/mois`;
  if (comp.type === "tjm" && comp.tjm) return `${comp.tjm} €/j`;
  if (comp.type === "annual" && comp.annual) return `${Math.round(comp.annual / 1000)} k€/an`;
  return "";
}


export function formatSalaryMinLabel(minSalary: number): string {
  return minSalary > 0 ? `≥ ${Math.round(minSalary / 1000)}k € / an` : "Tous";
}


export const WEEKLY_HOURS_MIN = 0;
export const WEEKLY_HOURS_MAX = 60;

export function parseWeeklyHoursRange(val?: string): [number, number] {
  if (!val || val === "all") return [WEEKLY_HOURS_MIN, WEEKLY_HOURS_MAX];
  if (val === "lte20") return [0, 20];
  if (val === "21_30") return [21, 30];
  if (val === "35") return [35, 35];
  if (val === "gte39") return [39, WEEKLY_HOURS_MAX];
  const m = val.match(/^(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const a = Math.max(WEEKLY_HOURS_MIN, Math.min(WEEKLY_HOURS_MAX, parseInt(m[1], 10)));
    const b = Math.max(WEEKLY_HOURS_MIN, Math.min(WEEKLY_HOURS_MAX, parseInt(m[2], 10)));
    return [Math.min(a, b), Math.max(a, b)];
  }
  return [WEEKLY_HOURS_MIN, WEEKLY_HOURS_MAX];
}

export function serializeWeeklyHoursRange(minH: number, maxH: number): string {
  if (minH <= WEEKLY_HOURS_MIN && maxH >= WEEKLY_HOURS_MAX) return "all";
  return `${minH}-${maxH}`;
}

export function formatWeeklyHoursLabel(minH: number, maxH: number): string {
  if (minH <= WEEKLY_HOURS_MIN && maxH >= WEEKLY_HOURS_MAX) return "Toutes";
  if (minH === maxH) return `${minH}h / sem`;
  if (minH > WEEKLY_HOURS_MIN && maxH >= WEEKLY_HOURS_MAX) return `≥ ${minH}h / sem`;
  if (minH <= WEEKLY_HOURS_MIN) return `≤ ${maxH}h / sem`;
  return `${minH}h – ${maxH}h / sem`;
}

export function getOfferWeeklyHours(o: Offer): number | null {
  const raw = `${o.title || ""} ${o.summary || ""} ${(o.details_snippet || "").slice(0, 6000)}`.toLowerCase();
  const text = raw
    .replace(/\d+(?:[.,]\d+)?\s*(?:€|euros?|eur)\s*(?:\/\s*|par\s+|de\s+l['’]?)\s*h(?:eures?)?\b/gi, " ")
    .replace(/(?:^|\s)(?:[àa]|de|entre|jusqu['’]?[àa]|d[eè]s)\s+\d{1,2}\s*h(?:\s*\d{2})?\b/gi, " ")
    .replace(/\b\d{1,2}\s*h(?:\s*\d{2})?\s*(?:[-–àa]|au)\s*\d{1,2}\s*h(?:\s*\d{2})?\b/gi, " ");
  const explicitMatch =
    text.match(/\b(\d{1,2})(?:[.,]\d{1,2}|h\d{2})?\s*(?:h|heures?)\s*(?:hebdo(?:madaires?)?|(?:\/|\s*par\s*)?sem(?:aine)?)\b/i) ||
    text.match(/(?:dur[eé]e\s+hebdomadaire|temps\s+de\s+travail|horaires?)\s*:?\s*(\d{1,2})(?:[.,]\d{1,2}|h\d{2})?\s*h(?:eures?)?\b/i) ||
    text.match(/\bbase\s*(\d{1,2})\s*(?:h|heures?)\b/i) ||
    text.match(/\b(\d{1,2})(?:h\d{2}|\s*h(?:eures?)?)\b/i);
  if (explicitMatch) {
    const h = parseInt(explicitMatch[1], 10);
    if (h >= 5 && h <= 60) return h;
  }
  const monthlyM = text.match(/\b(1[0-9]{2}(?:[.,]\d{1,2})?)\s*h(?:eures?)?\s*(?:\/|\s*par\s*)?mois\b|\b151[.,]67\s*h\b/i);
  if (monthlyM) {
    if (!monthlyM[1]) return 35;
    const mh = parseFloat(monthlyM[1].replace(",", "."));
    if (mh >= 60 && mh <= 200) return Math.round((mh * 12) / 52);
  }
  if (/temps plein|full[- ]?time/i.test(text)) return 35;
  if (/mi-temps|mi temps/i.test(text)) return 18;
  const flagHrs = !o.details_snippet ? parseOfferFlags(o).hrs : undefined;
  return typeof flagHrs === "number" ? flagHrs : null;
}

export function getOfferDurationMonths(o: Offer): { minMonths: number; maxMonths: number } | null {
  const rawText = `${o.title || ""} ${o.contract || ""} ${o.summary || ""} ${o.details_snippet || ""}`;
  if (!rawText.trim()) return null;
  const text = rawText
    .replace(/\b(?:sur|en|pay[eé]e?s?|vers[eé]e?s?|r[eé]mun[eé]r[eé]e?s?|salaire|brut|net|€|k€|euros?)\s*(?:sur\s*)?(?:12|13|13[.,]5|14)\s*mois\b/gi, " ")
    .replace(/\b(?:12|13|14)\s*mois\s*(?:de\s*salaire|brut|net)\b/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*mois\s+d['’]exp[eé]rience\b|\b(?:p[eé]riode\s+d['’]essai|pr[eé]avis)\s*(?:de\s*)?\d+(?:[.,]\d+)?\s*(?:mois|semaines?|jours?)\b|\b(?:cong[eé]\s+(?:maternit[eé]|paternit[eé]|adoption)[^.\n]{0,80}?|pay[eé]e?s?[^.\n]{0,30}?)\bpendant\s+\d+\s*(?:semaines?|jours?|mois)\b/gi, " ");

  const parseNum = (s: string) => parseFloat(s.replace(",", "."));

  // 1. Mois (ex: "3 à 6 mois", "Durée minimum : 1 mois ... Durée maximum : 6 mois", "6 mois")
  const mMinMax = text.match(
    /dur[eé]e\s+min(?:imum|i)?\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*mois[\s\S]{0,80}?dur[eé]e\s+max(?:imum|i)?\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*mois/i
  );
  if (mMinMax) {
    const a = parseNum(mMinMax[1]);
    const b = parseNum(mMinMax[2]);
    if (a > 0 && b >= a && b <= 60) return { minMonths: a, maxMonths: b };
  }
  const mRange = text.match(/\b(\d+(?:[.,]\d+)?)\s*(?:[àa]|-|–)\s*(\d+(?:[.,]\d+)?)\s*mois\b/i);
  if (mRange) {
    const a = parseNum(mRange[1]);
    const b = parseNum(mRange[2]);
    if (a > 0 && b >= a && b <= 60) return { minMonths: a, maxMonths: b };
  }
  const mSingle = text.match(/(?:dur[eé]e|contrat|mission|cdd|int[eé]rim|stage|alternance|remplacement|pendant|pour)?\s*(?:de\s*|d['’]\s*|:\s*)?\b(\d+(?:[.,]\d+)?)\s*mois\b/i);
  if (mSingle) {
    const v = parseNum(mSingle[1]);
    if (v > 0 && v <= 60) return { minMonths: v, maxMonths: v };
  }

  // 2. Semaines (ex: "2 semaines", "1 à 4 semaines")
  const wRange = text.match(/\b(\d+)\s*(?:[àa]|-|–)\s*(\d+)\s*semaines?\b/i);
  if (wRange) {
    const a = Number(wRange[1]) / 4.33;
    const b = Number(wRange[2]) / 4.33;
    if (a > 0 && b >= a && b <= 60) return { minMonths: a, maxMonths: b };
  }
  const wSingle = text.match(/\b(\d+)\s*semaines?\b/i);
  if (wSingle) {
    const v = Number(wSingle[1]) / 4.33;
    if (v > 0 && v <= 60) return { minMonths: v, maxMonths: v };
  }

  // 3. Jours en contexte de mission/contrat
  const dRange = text.match(/(?:dur[eé]e|mission|contrat|cdd|int[eé]rim|stage|remplacement|pendant|pour)\s*(?:de\s*|d['’]\s*|:\s*)?(\d+)\s*(?:[àa]|-|–)\s*(\d+)\s*jours?\b/i);
  if (dRange) {
    const a = Number(dRange[1]) / 30;
    const b = Number(dRange[2]) / 30;
    if (a > 0 && b >= a && b <= 60) return { minMonths: a, maxMonths: b };
  }
  const dSingle = text.match(/(?:dur[eé]e|mission|contrat|cdd|int[eé]rim|stage|remplacement|pendant|pour)\s*(?:de\s*|d['’]\s*|:\s*)?(\d+)\s*jours?\b/i);
  if (dSingle) {
    const v = Number(dSingle[1]) / 30;
    if (v > 0 && v <= 60) return { minMonths: v, maxMonths: v };
  }

  // 3b. Plages de dates en français (ex: "DU 19 NOVEMBRE AU 24 DECEMBRE", "du 01/12 au 15/12")
  const frMonths: Record<string, number> = {
    janvier: 0, janv: 0, fevrier: 1, fev: 1, mars: 2, avril: 3, avr: 3, mai: 4, juin: 5,
    juillet: 6, juil: 6, aout: 7, septembre: 8, sept: 8, octobre: 9, oct: 9, novembre: 10, nov: 10, decembre: 11, dec: 11,
  };
  const normDateTxt = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const drWordM = normDateTxt.match(/\bdu\s+(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?\s+au\s+(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?\b/);
  if (drWordM && drWordM[2] in frMonths && drWordM[5] in frMonths) {
    const nowY = new Date().getFullYear();
    const y1 = drWordM[3] ? parseInt(drWordM[3], 10) : nowY;
    const m1 = frMonths[drWordM[2]];
    const d1 = parseInt(drWordM[1], 10);
    const m2 = frMonths[drWordM[5]];
    const y2 = drWordM[6] ? parseInt(drWordM[6], 10) : (m2 < m1 ? y1 + 1 : y1);
    const d2 = parseInt(drWordM[4], 10);
    const t1 = Date.UTC(y1, m1, d1);
    const t2 = Date.UTC(y2, m2, d2);
    const days = Math.round((t2 - t1) / 86400000) + 1;
    if (days >= 1 && days <= 1825) return { minMonths: days / 30, maxMonths: days / 30 };
  }

  // 4. Années en contexte de contrat/durée
  const ySingle = text.match(/(?:dur[eé]e|contrat|cdd|alternance|apprentissage|mission|pendant|pour)\s*(?:de\s*|d['’]\s*|:\s*)?(\d+(?:[.,]\d+)?)\s*ans?\b|\b(\d+(?:[.,]\d+)?)\s*ans?\s*(?:d['’]alternance|d['’]apprentissage|de\s*cdd|de\s*contrat)/i);
  if (ySingle) {
    const v = parseNum(ySingle[1] || ySingle[2]) * 12;
    if (v > 0 && v <= 60) return { minMonths: v, maxMonths: v };
  }

  return null;
}

export function getOfferDurationLabel(o: Offer): string | null {
  const text = `${o.title || ""} ${o.summary || ""} ${o.details_snippet || ""}`;
  if (!text.trim()) return null;

  const frMonths: Record<string, number> = {
    janvier: 0, janv: 0, fevrier: 1, fev: 1, mars: 2, avril: 3, avr: 3, mai: 4, juin: 5,
    juillet: 6, juil: 6, aout: 7, septembre: 8, sept: 8, octobre: 9, oct: 9, novembre: 10, nov: 10, decembre: 11, dec: 11,
  };
  const monthNames = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const normDateTxt = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const drWordM = normDateTxt.match(/\bdu\s+(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?\s+au\s+(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?\b/);
  if (drWordM && drWordM[2] in frMonths && drWordM[5] in frMonths) {
    const nowY = new Date().getFullYear();
    const y1 = drWordM[3] ? parseInt(drWordM[3], 10) : nowY;
    const m1 = frMonths[drWordM[2]];
    const d1 = parseInt(drWordM[1], 10);
    const m2 = frMonths[drWordM[5]];
    const y2 = drWordM[6] ? parseInt(drWordM[6], 10) : (m2 < m1 ? y1 + 1 : y1);
    const d2 = parseInt(drWordM[4], 10);
    const days = Math.round((Date.UTC(y2, m2, d2) - Date.UTC(y1, m1, d1)) / 86400000) + 1;
    if (days >= 1 && days <= 1825) {
      return `Du ${d1} ${monthNames[m1]} au ${d2} ${monthNames[m2]} (${days} j)`;
    }
  }

  const dateListM = normDateTxt.match(
    /(?:\bdates?\s*:\s*|\bles?\s+)((?:\d{1,2}\s*(?:,|et|&)\s*){1,30}\d{1,2})\s+(janvier|janv|fevrier|mars|avril|avr|mai|juin|juillet|juil|aout|septembre|sept|octobre|oct|novembre|nov|decembre)\b/
  );
  if (dateListM) {
    const daysSet = new Set(
      (dateListM[1].match(/\d{1,2}/g) || [])
        .map((n) => parseInt(n, 10))
        .filter((d) => d >= 1 && d <= 31)
    );
    if (daysSet.size >= 2) {
      return `${daysSet.size} jours`;
    }
  }

  const d = getOfferDurationMonths(o);
  if (!d) return null;
  const fmt = (m: number) => (m < 1 ? `${Math.max(1, Math.round(m * 30))} j` : `${Number.isInteger(m) ? m : m.toFixed(1).replace(".", ",")} mois`);
  return Math.abs(d.minMonths - d.maxMonths) < 0.05 ? fmt(d.minMonths) : `${fmt(d.minMonths)} – ${fmt(d.maxMonths)}`;
}

export const DURATION_MIN = 0;
export const DURATION_MAX = 25;

export function parseDurationRange(val?: string): [number, number] {
  if (!val || val === "all") return [DURATION_MIN, DURATION_MAX];
  const legacy: Record<string, [number, number]> = {
    lt1w: [0, 0],
    "1_4w": [0, 1],
    "1m": [1, 1],
    "2m": [2, 2],
    "3m": [3, 3],
    "4_5m": [4, 5],
    "6m": [6, 6],
    "7_11m": [7, 11],
    "12m": [12, 12],
    "18m": [13, 18],
    "24m": [19, 24],
    gt24m: [25, 25],
    lt1: [0, 0],
    "1_3": [1, 3],
    "3_6": [3, 6],
    "6_12": [6, 12],
    gt12: [12, 25],
  };
  if (legacy[val]) return legacy[val];
  const m = val.match(/^(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const a = Math.max(DURATION_MIN, Math.min(DURATION_MAX, parseInt(m[1], 10)));
    const b = Math.max(DURATION_MIN, Math.min(DURATION_MAX, parseInt(m[2], 10)));
    return [Math.min(a, b), Math.max(a, b)];
  }
  return [DURATION_MIN, DURATION_MAX];
}

export function serializeDurationRange(minM: number, maxM: number): string {
  if (minM <= DURATION_MIN && maxM >= DURATION_MAX) return "all";
  return `${Math.max(DURATION_MIN, minM)}-${Math.min(DURATION_MAX, maxM)}`;
}

export function formatDurationLabel(minM: number, maxM: number): string {
  if (minM <= DURATION_MIN && maxM >= DURATION_MAX) return "Toutes";
  if (minM <= DURATION_MIN && maxM <= DURATION_MIN) return "< 1 mois";
  if (minM === maxM) return maxM >= DURATION_MAX ? "> 24 mois" : `${minM} mois`;
  if (minM > DURATION_MIN && maxM >= DURATION_MAX) return `≥ ${minM} mois`;
  if (minM <= DURATION_MIN) return `≤ ${maxM} mois`;
  return `${minM} – ${maxM} mois`;
}

export const DURATION_OPTIONS: { value: string; label: string }[] = [
  { value: "all", label: "Toutes durées" },
  { value: "lt1w", label: "≤ 7 jours (quelques jours)" },
  { value: "1_4w", label: "1 à 4 semaines" },
  { value: "1m", label: "1 mois" },
  { value: "2m", label: "2 mois" },
  { value: "3m", label: "3 mois" },
  { value: "4_5m", label: "4 à 5 mois" },
  { value: "6m", label: "6 mois" },
  { value: "7_11m", label: "7 à 11 mois" },
  { value: "12m", label: "12 mois (1 an)" },
  { value: "18m", label: "13 à 18 mois" },
  { value: "24m", label: "19 à 24 mois (2 ans)" },
  { value: "gt24m", label: "Plus de 24 mois (> 2 ans)" },
];

export function offerMatchesDuration(o: Offer, durationKey: string): boolean {
  if (!durationKey || durationKey === "all") return true;
  const [minM, maxM] = parseDurationRange(durationKey);
  if (minM <= DURATION_MIN && maxM >= DURATION_MAX) return true;
  const d = getOfferDurationMonths(o);
  if (!d) return false;
  if (minM > DURATION_MIN && d.maxMonths < minM - 0.15) return false;
  if (maxM <= DURATION_MIN && d.minMonths >= 0.9) return false;
  if (maxM > DURATION_MIN && maxM < DURATION_MAX && d.minMonths > maxM + 0.15) return false;
  return true;
}

