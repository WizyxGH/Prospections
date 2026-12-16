import { TursoClient, type SqlValue } from "./turso";
import { sendWebPushBatch, type PushSubscriptionRecord } from "./webpush";
import reqRules from "../../config/requirements_rules.json";
import companyGroups from "../../config/company_groups.json";

const normGroupToken = (raw: string): string =>
  (raw || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(?:\s*[-–]\s*|\s+)(?:h\s*\/\s*f(?:\s*\/\s*x)?|f\s*\/\s*h(?:\s*\/\s*x)?|h\s*\/\s*f\s*\/\s*nb)\s*[-–]?\s*$/i, "")
    .replace(/\b(?:sasu?|sarl|eurl|sa|sci|snc|gie|inc|ltd|corp|group|groupe|france)\b/g, " ")
    .replace(/[^a-z0-9]/g, "");

const ALIAS_TO_GROUP = new Map<string, { id: string; label: string }>();
for (const [gid, g] of Object.entries(companyGroups as Record<string, { label: string; aliases: string[] }>)) {
  for (const alias of g.aliases || []) {
    const tk = normGroupToken(alias);
    if (tk.length >= 3 && !ALIAS_TO_GROUP.has(tk)) {
      ALIAS_TO_GROUP.set(tk, { id: gid, label: g.label });
    }
  }
}
const ALIAS_ENTRIES = Array.from(ALIAS_TO_GROUP.entries());
const GROUP_LOOKUP_CACHE = new Map<string, { id: string; label: string } | null>();

function findGroupForCompany(raw: string): { id: string; label: string } | null {
  const key = (raw || "").trim().toLowerCase();
  if (!key) return null;
  if (GROUP_LOOKUP_CACHE.has(key)) return GROUP_LOOKUP_CACHE.get(key) ?? null;
  const tk = normGroupToken(key);
  let res: { id: string; label: string } | null = tk.length >= 3 ? ALIAS_TO_GROUP.get(tk) ?? null : null;
  if (!res && tk.length >= 3) {
    const words = new Set(key.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").split(" "));
    for (let i = 0; i < ALIAS_ENTRIES.length; i++) {
      const [aliasTk, info] = ALIAS_ENTRIES[i];
      if ((aliasTk.length >= 8 && tk.includes(aliasTk)) || (aliasTk.length >= 4 && words.has(aliasTk))) {
        res = info;
        break;
      }
    }
  }
  if (GROUP_LOOKUP_CACHE.size < 4000) GROUP_LOOKUP_CACHE.set(key, res);
  return res;
}

function extractRequirementsFromText(title: string, details: string): { education: string; certifications: string; benefits: string } {
  const text = `${title || ""} ${details || ""}`;
  const eduText = text.replace(
    /\b(?:sans|aucun|pas\s+de)\s+dipl[oô]me\b|\bdipl[oô]me\s+non\s+(?:exig[eé]|requis|obligatoire)\b|[^\n.,;]{0,90}\(\s*(?:optionnel(?:le)?|facultatif)\s*\)/gi,
    " "
  );
  const edus: string[] = [];
  for (const r of reqRules.education_levels) {
    if (new RegExp(r.pattern, "i").test(eduText) && !edus.includes(r.label)) {
      edus.push(r.label);
    }
  }
  const certs: string[] = [];
  for (const r of reqRules.licenses) {
    if (new RegExp(r.pattern, "i").test(text) && !certs.includes(r.label)) {
      certs.push(r.label);
    }
  }
  for (const r of reqRules.certifications) {
    if (new RegExp(r.pattern, "i").test(text) && !certs.includes(r.label)) {
      certs.push(r.label);
    }
  }
  const cacesMatches = text.match(/\bcaces\s*(?:r\s*\d{3}|[1-9](?:\s*[,/&]\s*[1-9])*)/gi) || [];
  for (const cm of cacesMatches) {
    const lbl = cm.replace(/\s+/g, " ").trim().toUpperCase();
    if (!certs.includes(lbl)) certs.push(lbl);
  }
  const benefits: string[] = [];
  for (const r of (reqRules as { benefits?: { label: string; pattern: string }[] }).benefits || []) {
    if (new RegExp(r.pattern, "i").test(text) && !benefits.includes(r.label)) {
      benefits.push(r.label);
    }
  }
  return {
    education: edus.join(", "),
    certifications: certs.join(", "),
    benefits: benefits.join(", "),
  };
}

export interface Env {
  TURSO_DATABASE_URL: string;
  TURSO_AUTH_TOKEN: string;
  ALLOWED_ORIGIN?: string;
  SITE_URL?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  GITHUB_REPOSITORY_ID?: string;
  GITHUB_DISPATCH_TOKEN?: string;
}

const DEFAULT_SETTINGS = {
  notifications: {
    push_enabled: false,
    email_enabled: false,
    email_to: "",
    min_score: 70,
    alert_frequency: "instant",
    sound_enabled: true,
    favorite_expired_enabled: true,
  },
  profile: {
    education_level: "bac_3",
    diplomas: [],
    licenses: [],
    languages: ["Français"],
    skills: [],
    certifications: [],
    has_portfolio: false,
    excluded_keywords: [],
    excluded_companies: [],
    exclude_companies_completely: false,
    experience_years: 0,
    experience_level: "mid",
    pitch: "",
  },
  alerts: [],
};

const DEFAULT_RECS = {
  disliked_companies: [] as string[],
  disliked_keywords: [] as string[],
  rejected_offers: [] as Record<string, unknown>[],
};

function corsHeaders(env: Env, req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGIN || "*").trim();
  const allowedList = allowed.split(",").map((s) => s.trim()).filter(Boolean);
  const isAllowed =
    allowed === "*" ||
    allowedList.includes(origin) ||
    origin.startsWith("http://localhost:") ||
    origin.startsWith("http://127.0.0.1:");
  const allowOrigin = isAllowed ? origin || "*" : allowedList[0] || "*";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}

function jsonResp(data: unknown, env: Env, req: Request, status = 200, cacheControl = "no-store"): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      ...corsHeaders(env, req),
    },
  });
}

async function ensureAppState(db: TursoClient): Promise<void> {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)"
  );
}

let _offersCleaned = false;

async function cleanupOffersInTurso(db: TursoClient): Promise<void> {
  if (_offersCleaned) return;
  _offersCleaned = true;
  try {
    await db.execute("CREATE INDEX IF NOT EXISTS idx_offers_first_seen ON offers(first_seen_at DESC, score DESC)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_offers_last_seen ON offers(last_seen_at DESC)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_offers_source ON offers(source)");
    await db.execute("CREATE INDEX IF NOT EXISTS idx_offers_city ON offers(city)");
    await db.execute(
      "UPDATE offers SET experience_req = '' WHERE experience_req LIKE '%[object Object]%'"
    );
    await db.execute(
      "UPDATE offers SET contract = 'franchise' " +
        "WHERE COALESCE(status,'nouveau') NOT IN ('expiré','rejeté') AND LOWER(COALESCE(contract,'')) IN ('cdi','freelance','independant') " +
        "AND (lower(COALESCE(title,'')) LIKE '%franchis%' OR lower(COALESCE(company,'')) LIKE '%franchis%')"
    );
    await db.execute(
      "UPDATE offers SET contract = 'independant' " +
        "WHERE COALESCE(status,'nouveau') NOT IN ('expiré','rejeté') AND LOWER(COALESCE(contract,'')) IN ('cdi','freelance') " +
        "AND (lower(TRIM(COALESCE(company,''))) IN ('onestaff','brigad','capifrance','optimhome','iad','iad france','safti','efficity','bsk immobilier','megagence') " +
        "OR (lower(COALESCE(title,'')) LIKE '%mandataire%' AND lower(COALESCE(title,'')) NOT LIKE '%judiciaire%') " +
        "OR lower(COALESCE(title,'')) LIKE '%auto-entrepreneur%' OR lower(COALESCE(title,'')) LIKE '%auto entrepreneur%' " +
        "OR lower(COALESCE(title,'')) LIKE '%indépendant%' OR lower(COALESCE(title,'')) LIKE '%independant%' " +
        "OR lower(COALESCE(title,'')) GLOB '*[ (]vdi[ ).]*' OR lower(COALESCE(title,'')) LIKE '%devenez votre propre patron%' " +
        "OR lower(COALESCE(summary,'')) LIKE '%profession libérale%' OR lower(COALESCE(summary,'')) LIKE '%profession liberale%' " +
        "OR lower(COALESCE(summary,'')) LIKE '%emploi non salarié%' OR lower(COALESCE(summary,'')) LIKE '%emploi non salarie%' " +
        "OR lower(COALESCE(details_snippet,'')) LIKE '%profession libérale%' OR lower(COALESCE(details_snippet,'')) LIKE '%emploi non salarié%')"
    );
    await db.execute(
      "UPDATE offers SET contract = 'fonctionnaire' " +
        "WHERE COALESCE(status,'nouveau') NOT IN ('expiré','rejeté') AND LOWER(COALESCE(contract,'')) = 'cdi' " +
        "AND (lower(COALESCE(title,'')) LIKE '%fonctionnaire%' OR lower(COALESCE(title,'')) LIKE '%fonction publique%')"
    );
    await db.execute(
      "UPDATE offers SET contract = 'service_civique' " +
        "WHERE COALESCE(status,'nouveau') NOT IN ('expiré','rejeté') AND LOWER(COALESCE(contract,'')) IN ('cdi','cdd','stage','freelance','independant') " +
        "AND (lower(COALESCE(title,'')) LIKE '%service civique%' OR lower(COALESCE(summary,'')) LIKE '%service civique%')"
    );
    await db.execute(
      "UPDATE offers SET contract = 'benevolat' " +
        "WHERE COALESCE(status,'nouveau') NOT IN ('expiré','rejeté') AND LOWER(COALESCE(contract,'')) IN ('cdi','cdd','stage','freelance','independant') " +
        "AND (lower(COALESCE(title,'')) LIKE '%bénévolat%' OR lower(COALESCE(title,'')) LIKE '%benevolat%' " +
        "OR lower(COALESCE(title,'')) LIKE '%bénévole%' OR lower(COALESCE(title,'')) LIKE '%benevole%' " +
        "OR lower(COALESCE(summary,'')) LIKE '%bénévolat%' OR lower(COALESCE(summary,'')) LIKE '%benevolat%')"
    );
    await db.execute(
      "UPDATE offers SET company = TRIM(SUBSTR(TRIM(company), 1, LENGTH(TRIM(company)) - 4)) " +
        "WHERE TRIM(COALESCE(company,'')) GLOB '* - [0-9][0-9]' OR TRIM(COALESCE(company,'')) GLOB '* - 2[ABab]'"
    );
    await db.execute(
      "UPDATE offers SET company = '' " +
        "WHERE TRIM(COALESCE(company,'')) GLOB '[0-9][0-9]' " +
        "OR TRIM(COALESCE(company,'')) GLOB '[0-9][0-9][0-9]' " +
        "OR lower(TRIM(COALESCE(company,''))) IN ('2a','2b','entreprise','temps partiel','temps plein') " +
        "OR lower(TRIM(COALESCE(company,''))) LIKE 'settings_%'"
    );
    await db.execute(
      "UPDATE offers SET certifications = 'Carte pro' " +
        "WHERE COALESCE(TRIM(certifications),'') = '' " +
        "AND (lower(COALESCE(details_snippet,'')) LIKE '%carte professionnelle%' OR lower(COALESCE(details_snippet,'')) LIKE '%cnaps%')"
    );
    await db.execute(
      "UPDATE offers SET certifications = CASE WHEN COALESCE(TRIM(certifications),'') = '' THEN 'Permis B' ELSE certifications || ', Permis B' END " +
        "WHERE lower(COALESCE(certifications,'')) NOT LIKE '%permis%' " +
        "AND (lower(COALESCE(details_snippet,'')) LIKE '%permis de conduire%' " +
        "OR lower(COALESCE(details_snippet,'')) LIKE '%permis b%' " +
        "OR lower(COALESCE(details_snippet,'')) LIKE '%véhicule de fonction%' " +
        "OR lower(COALESCE(details_snippet,'')) LIKE '%véhicule de service%' " +
        "OR lower(COALESCE(details_snippet,'')) LIKE '%avantages :%véhicule%')"
    );
    await db.execute(
      "UPDATE offers SET status = 'rejeté' " +
        "WHERE COALESCE(status,'nouveau') != 'rejeté' " +
        "AND (lower(COALESCE(company,'')) IN ('example ag','example gmbh','example inc','test company','demo company') " +
        "OR lower(COALESCE(title,'')) LIKE '%initiativbewerbung%')"
    );
    await db.execute(
      "UPDATE offers SET status = 'rejeté' " +
        "WHERE source = 'EmploiBoulangerie' AND COALESCE(status,'nouveau') != 'rejeté' " +
        "AND lower(COALESCE(city,'')) = 'nice' " +
        "AND ((lower(COALESCE(details_snippet,'')) GLOB '*([0-9][0-9])*' " +
        "AND lower(COALESCE(details_snippet,'')) NOT LIKE '%(06)%' " +
        "AND lower(COALESCE(details_snippet,'')) NOT LIKE '%nice%') " +
        "OR (COALESCE(title,'') LIKE '%—%' AND lower(COALESCE(title,'')) NOT LIKE '%nice%' AND lower(COALESCE(title,'')) NOT LIKE '%06%'))"
    );
    await db.execute(
      "UPDATE offers SET status = 'rejeté' " +
        "WHERE source = 'eDRH Sud' AND COALESCE(status,'nouveau') != 'rejeté' " +
        "AND lower(COALESCE(city,'')) = 'nice' " +
        "AND lower(COALESCE(title,'')) LIKE '%bouches-du-rh%'"
    );
    await db.execute(
      "UPDATE offers SET location = 'Cannes-Mandelieu' " +
        "WHERE source = 'Aéroports Côte d''Azur' AND lower(COALESCE(location,'')) LIKE '%nice%' " +
        "AND (lower(COALESCE(details_snippet,'')) LIKE '%cannes mandelieu%' OR lower(COALESCE(details_snippet,'')) LIKE '%cannes-mandelieu%')"
    );
    await db.execute(
      "UPDATE offers SET location = 'Saint-Tropez' " +
        "WHERE source = 'Aéroports Côte d''Azur' AND lower(COALESCE(location,'')) LIKE '%nice%' " +
        "AND (lower(COALESCE(details_snippet,'')) LIKE '%saint-tropez%' OR lower(COALESCE(details_snippet,'')) LIKE '%golfe de saint-tropez%')"
    );
    await db.execute(
      "UPDATE offers SET skills_req = '', details_fetched = 0 " +
        "WHERE COALESCE(skills_req,'') LIKE '%[object Object]%' OR COALESCE(details_snippet,'') LIKE '%[object Object]%'"
    );
    await db.execute(
      "UPDATE prospects SET website = '' WHERE lower(COALESCE(website,'')) LIKE '%thesun.co.uk%'"
    );
    try {
      const cleanProspectKey = (raw: unknown) =>
        String(raw || "")
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/\(\s*\d{2,5}\s*\)\s*$/g, "")
          .replace(/\s*[-–]\s*(?:\d{2,3}|2[ab]|nice|toulon|cannes|antibes|monaco|france)\s*$/gi, "")
          .replace(/\b(?:sasu?|sarl|eurl|sa|sci)\b/g, " ")
          .replace(/[^a-z0-9]+/g, " ")
          .trim();
      const realProspects = await db.execute("SELECT siren, name FROM prospects WHERE siren NOT LIKE 'EXT-%'");
      const realKeys = new Set(realProspects.map((r) => cleanProspectKey(r.name)).filter(Boolean));
      const extProspects = await db.execute("SELECT siren, name, city, status, score FROM prospects WHERE siren LIKE 'EXT-%'");
      const seenExt = new Map<string, { siren: string; rank: number }>();
      const extDeletes: string[] = [];
      for (const r of extProspects) {
        const s = String(r.siren || "");
        const nk = cleanProspectKey(r.name);
        if (!s || !nk) continue;
        if (realKeys.has(nk)) {
          extDeletes.push(s);
          continue;
        }
        const ck = cleanProspectKey(r.city);
        const key = `${nk}::${ck}`;
        const hasCleanName = !/\s*[-–]\s*(?:\d{2,3}|2[ab])\s*$/i.test(String(r.name || ""));
        const rank = (r.status && r.status !== "à contacter" ? 10000 : 0) + (hasCleanName ? 1000 : 0) + Number(r.score || 0);
        const prev = seenExt.get(key);
        if (prev) {
          if (rank > prev.rank) {
            extDeletes.push(prev.siren);
            seenExt.set(key, { siren: s, rank });
          } else {
            extDeletes.push(s);
          }
        } else {
          seenExt.set(key, { siren: s, rank });
        }
      }
      for (let i = 0; i < extDeletes.length; i += 20) {
        await Promise.all(extDeletes.slice(i, i + 20).map((s) => db.execute("DELETE FROM prospects WHERE siren = ?", [s])));
      }
    } catch {
      // ignore if prospects table absent
    }
    try {
      await db.execute("ALTER TABLE offers ADD COLUMN offer_flags TEXT DEFAULT ''");
    } catch {
      // column already exists
    }
    const missingFlags = await db.execute(
      "SELECT id, title, company, summary, details_snippet, rate, experience_req, certifications FROM offers WHERE COALESCE(offer_flags, '') = '' LIMIT 200"
    );
    if (missingFlags.length > 0) {
      for (let i = 0; i < missingFlags.length; i += 20) {
        await Promise.all(
          missingFlags.slice(i, i + 20).map((r) =>
            db.execute("UPDATE offers SET offer_flags = ? WHERE id = ?", [computeOfferFlags(r), Number(r.id)])
          )
        );
      }
    }
  } catch {
    _offersCleaned = false;
  }
}

async function getState<T>(db: TursoClient, key: string, fallback: T): Promise<T> {
  try {
    await ensureAppState(db);
    const rows = await db.execute("SELECT value FROM app_state WHERE key = ?", [key]);
    if (rows[0]?.value && typeof rows[0].value === "string") {
      return JSON.parse(rows[0].value) as T;
    }
  } catch {
    // ignore missing state
  }
  return structuredClone(fallback);
}

async function setState(db: TursoClient, key: string, value: unknown): Promise<void> {
  await ensureAppState(db);
  await db.execute(
    "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    [key, JSON.stringify(value), new Date().toISOString()]
  );
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function computeOfferFlags(row: Record<string, SqlValue>): string {
  const title = String(row.title || "");
  const company = String(row.company || "");
  const summary = String(row.summary || "");
  const snippet = String(row.details_snippet || "").slice(0, 4000);
  const rate = String(row.rate || "");
  const expReq = String(row.experience_req || "");
  const certs = String(row.certifications || "");
  const raw = `${title} ${company} ${summary} ${snippet}`;
  const norm = raw.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const flags: Record<string, unknown> = {};
  if (
    /\bentreprises?\s+adaptees?\b|\besat\b|\bafpjr\b/.test(norm) ||
    /reconnues?\s+travailleurs?\s+handicapes?/.test(norm) ||
    /(?:poste|offre|emploi)\s+(?:reserve|dedie)[e]?\s+[^.\n]{0,40}(?:rqth|handicap)/.test(norm) ||
    /\b(?:rqth|boeth)\s*(?:obligatoire|exigee?|requise?|indispensable)\b/.test(norm)
  ) {
    flags.rqth = 1;
  }
  const titleLow = title.toLowerCase();
  const partTimeRe = /temps partiel|mi-temps|mi temps|part-?time|\b(?:[1-9]|[12]\d|3[0-2])\s*h(?:eures?)?(?:\s*(?:\/|\s*par\s*)?sem(?:aine)?|\s*hebdo)\b|\b(?:1[5-9]|2\d|3[0-2])\s*h(?:eures?)?(?:\s*[-–|,]|\s*$)/i;
  const fullTimeRe = /\b(?:temps\s+plein|temps\s+complet|full[- ]?time|forfait\s+jours?|forfait\s+cadre|21[468]\s+jours?)\b/i;
  if (partTimeRe.test(titleLow) || (!/\b(?:temps plein|full-?time|35\s*h|37\s*h|38\s*h|39\s*h)\b/i.test(titleLow) && partTimeRe.test(`${summary} ${snippet}`.toLowerCase()))) {
    flags.wt = "parttime";
  } else if (fullTimeRe.test(`${titleLow} ${summary} ${snippet}`.toLowerCase())) {
    flags.wt = "fulltime";
  }
  const hrsText = `${title} ${summary} ${rate} ${snippet}`.toLowerCase();
  const hrsM =
    hrsText.match(/\b(\d{1,2})\s*(?:h|heures?)\s*(?:hebdo(?:madaire)?|(?:\/|\s*par\s*)?sem(?:aine)?)\b/i) ||
    hrsText.match(/\bbase\s*(\d{1,2})\s*(?:h|heures?)\b/i) ||
    hrsText.match(/(?:horaires?|dur[eé]e(?:\s+du\s+travail)?|temps\s+de\s+travail)\s*[:\-]?\s*(\d{1,2})\s*h\b/i) ||
    hrsText.match(/\btemps\s+partiel\s*\(?\s*(\d{1,2})(?:[.,]\d+)?\s*h\b/i) ||
    hrsText.match(/(?:^|[^\dàa\-–])\b(2\d|3[0-9]|4[0-2])\s*h(?:eures?)?\b(?!\s*\d|\s*(?:à|a|-|–|au)\s*\d)/i);
  if (hrsM) {
    const h = parseInt(hrsM[1], 10);
    if (h >= 5 && h <= 60) {
      flags.hrs = h;
      if (!flags.wt) flags.wt = h < 33 ? "parttime" : "fulltime";
    }
  } else if (/temps plein|temps complet|full[- ]?time/i.test(hrsText)) {
    flags.hrs = 35;
  } else if (/mi-temps|mi temps/i.test(hrsText)) {
    flags.hrs = 18;
  }
  if (/travail de nuit|\bnuit\b|nocturne|nocturnes|horaires d[ée]cal[ée]s|soir[ée]e|astreinte|2x8|3x8|\b(?:de\s+garde|garde\s+de\s+nuit)\b/i.test(raw)) {
    flags.night = 1;
  }
  const wkndCleaned = raw
    .toLowerCase()
    .replace(/(?:pas\s+de\s+travail|jamais|sans|hors|repos(?:\s+hebdomadaire)?)\s+(?:le\s+|les\s+|en\s+)?(?:week[- ]?ends?|samedi(?:s)?(?:\s+et\s+dimanche(?:s)?)?|dimanche(?:s)?(?:\s+et\s+(?:jours?\s+)?f[eé]ri[eé]s?)?|jours?\s+f[eé]ri[eé]s?)/gi, " ")
    .replace(/(?:week[- ]?ends?|samedi\s+et\s+dimanche)\s+(?:de\s+repos|off|libres?)/gi, " ");
  if (/\b(?:week[- ]?ends?(?:\s+et\s+jours?\s+f[eé]ri[eé]s?)?|samedi\s+et\s+dimanche|dimanches?\s+et\s+(?:jours?\s+)?f[eé]ri[eé]s?|jours?\s+f[eé]ri[eé]s?|travail(?:ler|lez)?\s+(?:le\s+|les\s+)?(?:week[- ]?end|samedi|dimanche)|7\s*j\s*\/\s*7|6\s*j\s*\/\s*7)\b/i.test(wkndCleaned)) {
    flags.wknd = 1;
  }
  const expText = `${expReq} ${title} ${summary} ${snippet}`.toLowerCase();
  if (/d[eé]butant|sans\s+exp[eé]rience|aucune\s+exp[eé]rience|0\s*[àa–\-]\s*2\s*ans?|\bjunior\b|stage|alternance/i.test(expText)) {
    flags.exp = 0;
  } else {
    const rm = expText.match(/(\d{1,2})\s*(?:à|a|–|-)\s*(\d{1,2})\s*ans?/i) || expText.match(/(?:exp[eé]rience[^.\n]{0,30}?|minimum\s+|au\s+moins\s+)(\d{1,2})\s*\+?\s*an/i);
    if (rm) flags.exp = parseInt(rm[1], 10);
    else if (/senior|s[eé]nior|lead|expert|principal/i.test(expText)) flags.exp = 5;
    else if (/confirm[eé]|interm[eé]diaire/i.test(expText)) flags.exp = 2;
    else if (/justifiez\s+d['’]une\s+exp[eé]rience|exp[eé]rience\s+(?:r[eé]ussie|significative|solide|confirm[eé]e|exig[eé]e|demand[eé]e|requise|similaire)/i.test(expText)) flags.exp = 1;
  }
  const licSource = `${certs} ${norm}`;
  const lics: string[] = [];
  const licRules: [RegExp, string][] = [
    [/\bpermis\s*(?:ce|ec)\b|super\s*poids\s*lourd/i, "ce"],
    [/\bpermis\s*c1?\b|\bpermis\s*(?:pl|poids\s*lourds?)\b/i, "c"],
    [/\bpermis\s*de\b/i, "de"],
    [/\bpermis\s*d1?\b/i, "d"],
    [/\bpermis\s*(?:be|eb)\b/i, "be"],
    [/\bpermis\s*a[12]?\b|\bpermis\s*moto\b/i, "a"],
    [/\bpermis\s*b\b|permis\s+(?:de\s+conduire|obligatoire|exige|requis|indispensable|valide)|titulaire\s+du\s+permis|vehicule\s+(?:de\s+(?:fonction|service|societe)|fourni)/i, "b"],
    [/\bcaces\b/i, "caces"],
    [/\bfimo\b|\bfco\b/i, "fimo"],
  ];
  for (const [rx, code] of licRules) if (rx.test(licSource)) lics.push(code);
  if (lics.length) flags.lic = lics;
  const langs: string[] = [];
  const langRules: [RegExp, string][] = [
    [/\b(?:anglais|english|fluent|bilingue|toeic|toefl)\b/i, "en"],
    [/\b(?:espagnol|spanish|castillan)\b/i, "es"],
    [/\b(?:italien|italian)\b/i, "it"],
    [/\b(?:allemand|german)\b/i, "de"],
  ];
  for (const [rx, code] of langRules) if (rx.test(norm)) langs.push(code);
  if (langs.length) flags.lang = langs;
  return JSON.stringify(flags);
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  eacute: "é", Eacute: "É", egrave: "è", Egrave: "È", ecirc: "ê", Ecirc: "Ê", euml: "ë", Euml: "Ë",
  agrave: "à", Agrave: "À", acirc: "â", Acirc: "Â", auml: "ä", Auml: "Ä",
  icirc: "î", Icirc: "Î", iuml: "ï", Iuml: "Ï",
  ocirc: "ô", Ocirc: "Ô", ouml: "ö", Ouml: "Ö", oelig: "œ", OElig: "Œ",
  ugrave: "ù", Ugrave: "Ù", ucirc: "û", Ucirc: "Û", uuml: "ü", Uuml: "Ü",
  ccedil: "ç", Ccedil: "Ç", rsquo: "’", lsquo: "‘", ldquo: "«", rdquo: "»",
  laquo: "«", raquo: "»", ndash: "–", mdash: "—", hellip: "…", bull: "•",
  euro: "€", deg: "°", times: "×", middot: "·", copy: "©", reg: "®",
};

function cleanHtmlText(raw: string): string {
  return raw
    .replace(/\\r\\n|\\n/g, "\n")
    .replace(/\\t/g, " ")
    .replace(/<li(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*)?>/gi, "\n- ")
    .replace(/<\/(?:li|p|h[1-6]|div|ul|ol|section|article|tr)>/gi, "\n")
    .replace(/<\/?(?:br|p|h[1-6]|div|section|article)(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*)?>/gi, "\n")
    .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&([a-zA-Z]{2,10});/g, (m, name) => NAMED_HTML_ENTITIES[name] ?? NAMED_HTML_ENTITIES[name.toLowerCase()] ?? m)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/Abonnez-vous\s+[àa]\s+notre\s+flux\s+RSS[\s\S]*?Pr[eé]f[eé]rences\s+de\s+cookies/gi, "")
    .replace(/Nous\s+utilisons\s+des\s+cookies\s+(?:pour\s+des\s+t[aâ]ches\s+de\s+fond|pour\s+vous\s+apporter|afin\s+d['’]am[eé]liorer|et\s+des\s+technologies)[\s\S]*?(?:Politique\s+(?:relative\s+aux\s+|de\s+)?cookies|Tout\s+accepter|Tout\s+refuser|Pr[eé]f[eé]rences\s+de\s+cookies|En\s+savoir\s+plus\.?)/gi, "")
    .replace(/Pr[eé]f[eé]rences\s+de\s+cookies/gi, "")
    .replace(/^Emploi\s+eDRH[\s\S]*?DESCRIPTIF\s+DU\s+POSTE\s*/i, "")
    .replace(/\s*La\s+plateforme\s+Accueil\s+Actualit[eé]s[\s\S]*$/i, "")
    .replace(/\{'libelleLieuTravail':[^}]+\}/g, "")
    .trim();
}

function isRedirectedToSearch(offerUrl: string, finalUrl: string): boolean {
  const f = (finalUrl || offerUrl).replace(/\/+$/, "");
  const rules: Array<[boolean, boolean]> = [
    [offerUrl.includes("/emplois/"), f.includes("/emploi/recherche")],
    [offerUrl.includes("/offres/recherche/detail/"), !f.includes("/detail/")],
    [/meteojob\.com\/jobs\/\d+/i.test(offerUrl), !/meteojob\.com\/jobs\/\d+/i.test(f)],
    [offerUrl.includes("welcometothejungle.com/") && offerUrl.includes("/jobs/"), !f.includes("/jobs/")],
    [offerUrl.includes("crit-job.com/offres/"), f.endsWith("/offres")],
    [offerUrl.includes("profilculture.com/annonce/") && offerUrl.endsWith(".html"), !f.endsWith(".html")],
    [offerUrl.includes("indeed.") && offerUrl.includes("/viewjob"), !f.includes("/viewjob")],
    [offerUrl.includes("apec.fr/") && offerUrl.includes("/detail-offre/"), !f.includes("/detail-offre/")],
  ];
  return rules.some(([applies, redirected]) => applies && redirected);
}

const EXPIRED_HTML_RE =
  /n['’]est\s+plus\s+(?:disponible|en\s+ligne|ouverte|publi[eé]e)|offre\s+expir[ée]e|offre\s+a\s+expir[eé]|annonce\s+expir[ée]e|annonce\s+a\s+expir[eé]|expir[eé]e?\s+sur\s+indeed|l['’]employeur\s+n['’]accepte\s+pas\s+les\s+candidatures|offre\s+(?:est\s+)?pourvue|poste\s+(?:est\s+)?pourvu|offre\s+a\s+[ée]t[ée]\s+pourvue|offre\s+cl[oô]tur[eé]e|recrutement\s+(?:cl[oô]tur[eé]|termin[eé])|cette\s+offre\s+n['’]existe\s+plus|no longer available|no longer accepting applications|job has expired|position has been filled/i;

async function enrichFranceTravailOnWorker(
  offerUrl: string
): Promise<{ details_snippet?: string; skills_req?: string; experience_req?: string; location?: string; rate?: string; published?: string; expired?: boolean }> {
  const m = offerUrl.match(/candidat\.francetravail\.fr\/offres\/recherche\/detail\/([A-Za-z0-9]+)/i);
  if (!m) return {};
  const apiUrl = `https://candidat.francetravail.fr/api-descriptifoffre/offre/${m[1]}`;
  try {
    const [pubResp, resp] = await Promise.all([
      fetch(offerUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          "Accept-Language": "fr-FR,fr;q=0.9",
        },
        redirect: "follow",
      }).catch(() => null),
      fetch(apiUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Accept: "application/json",
          Referer: offerUrl,
        },
        redirect: "follow",
      }),
    ]);
    if (pubResp) {
      const pubFinal = (pubResp.url || "").toLowerCase();
      if (pubResp.status === 404 || pubResp.status === 410 || (pubFinal.includes("/offres/recherche") && !pubFinal.includes("/detail/"))) {
        return { expired: true };
      }
      if (pubResp.ok) {
        const pubHtml = await pubResp.text().catch(() => "");
        if (pubHtml && EXPIRED_HTML_RE.test(pubHtml.slice(0, 40000))) {
          return { expired: true };
        }
      }
    }
    if (resp.status === 404 || resp.status === 410 || (resp.url || "").includes("/offres/recherche")) {
      return { expired: true };
    }
    if (!resp.ok) return {};
    const data = (await resp.json()) as Record<string, unknown>;
    if (!data || typeof data !== "object") return {};
    if (
      data.estPourvue === true ||
      data.offrePourvue === true ||
      /^(?:pourvue?|cl[oô]tur[eé]e?|expir[eé]e?|supprim[eé]e?|annul[eé]e?|archiv[eé]e?)$/i.test(String(data.statut || data.etat || "").trim())
    ) {
      return { expired: true };
    }
    const parts: string[] = [];
    if (typeof data.descriptif === "string" && data.descriptif.trim()) {
      parts.push(data.descriptif.trim());
    }
    if (typeof data.descriptionEntreprise === "string" && data.descriptionEntreprise.trim()) {
      parts.push(`À propos de l'entreprise :\n${data.descriptionEntreprise.trim()}`);
    }
    if (typeof data.conditionTravailPoste === "string" && data.conditionTravailPoste.trim()) {
      parts.push(`Conditions de travail :\n${data.conditionTravailPoste.trim()}`);
    } else if (data.conditionTravailPoste && typeof data.conditionTravailPoste === "object") {
      const ctp = data.conditionTravailPoste as Record<string, unknown>;
      const condItems: string[] = [];
      if (typeof ctp.libelleConditionTravail === "string" && ctp.libelleConditionTravail.trim()) {
        condItems.push(ctp.libelleConditionTravail.trim());
      }
      if (Array.isArray(ctp.listeLibelleTypeHoraire)) {
        for (const h of ctp.listeLibelleTypeHoraire) {
          if (typeof h === "string" && h.trim()) condItems.push(h.trim());
        }
      }
      if (typeof ctp.commentaireConditionTravail === "string" && ctp.commentaireConditionTravail.trim()) {
        condItems.push(ctp.commentaireConditionTravail.trim());
      }
      if (condItems.length) {
        parts.push(`Conditions & Horaires :\n${condItems.join(" · ")}`);
      }
    }
    if (typeof data.syntheseHoraire === "string" && data.syntheseHoraire.trim() && !/^non\s+(?:disponible|renseign[eé])/i.test(data.syntheseHoraire.trim())) {
      parts.push(`Horaires : ${data.syntheseHoraire.trim()}`);
    }
    if (typeof data.qualification === "string" && data.qualification.trim()) {
      parts.push(`Qualification : ${data.qualification.trim()}`);
    }
    if (typeof data.syntheseSecteurActivite === "string" && data.syntheseSecteurActivite.trim()) {
      parts.push(`Secteur : ${data.syntheseSecteurActivite.trim()}`);
    }
    if (Array.isArray(data.listeLangue) && data.listeLangue.length) {
      const langs = data.listeLangue
        .map((l) => (l && typeof l === "object" ? String((l as Record<string, unknown>).libelle || "").trim() : ""))
        .filter(Boolean);
      if (langs.length) parts.push(`Langues : ${langs.join(", ")}`);
    }
    if (Array.isArray(data.listeAvantages) && data.listeAvantages.length) {
      const avgs = data.listeAvantages
        .map((a) => (a && typeof a === "object" ? String((a as Record<string, unknown>).libelle || "").trim() : String(a || "").trim()))
        .filter(Boolean);
      if (avgs.length) parts.push(`Avantages : ${avgs.slice(0, 6).join(", ")}`);
    }
    const text = parts.join("\n\n").trim();
    if (!text) return {};
    let skillsReq = "";
    if (Array.isArray(data.listeCompetence) && data.listeCompetence.length) {
      skillsReq = data.listeCompetence
        .map((c) => (c && typeof c === "object" ? String((c as Record<string, unknown>).libelle || "").trim() : ""))
        .filter(Boolean)
        .slice(0, 8)
        .join(", ");
    }
    const expObj = data.experience && typeof data.experience === "object" ? (data.experience as Record<string, unknown>) : {};
    const rawExpProfil = data.experienceProfil;
    const rawExpStr =
      rawExpProfil && typeof rawExpProfil === "object"
        ? String((rawExpProfil as Record<string, unknown>).experience || (rawExpProfil as Record<string, unknown>).libelle || (rawExpProfil as Record<string, unknown>).syntheseExperience || "")
        : typeof rawExpProfil === "string"
          ? rawExpProfil
          : "";
    const expLabel = String(rawExpStr || expObj.syntheseExperience || "").trim().slice(0, 60);
    const rateStr = typeof data.salaire === "string" ? data.salaire.trim() : "";
    const pubRaw = typeof data.dateCreation === "string" ? data.dateCreation : typeof data.dateDerniereModification === "string" ? data.dateDerniereModification : "";
    const pubDate = pubRaw ? pubRaw.trim().slice(0, 10) : "";
    return {
      details_snippet: text.slice(0, 6000),
      skills_req: skillsReq,
      experience_req: expLabel,
      rate: rateStr || undefined,
      published: /^\d{4}-\d{2}-\d{2}$/.test(pubDate) ? pubDate : undefined,
    };
  } catch {
    return {};
  }
}

async function enrichWttjOnWorker(
  offerUrl: string
): Promise<{ details_snippet?: string; skills_req?: string; experience_req?: string; location?: string; rate?: string; expired?: boolean }> {
  const m = offerUrl.match(/welcometothejungle\.com\/(?:[a-z]{2}\/)?companies\/([^/]+)\/jobs\/([^/?#]+)/i);
  if (!m) return {};
  const apiUrl = `https://api.welcometothejungle.com/api/v1/organizations/${encodeURIComponent(m[1])}/jobs/${encodeURIComponent(m[2])}`;
  try {
    const resp = await fetch(apiUrl, {
      headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
    });
    if (resp.status === 404 || resp.status === 410) return { expired: true };
    if (!resp.ok) return {};
    const json = (await resp.json()) as { job?: Record<string, unknown> };
    const job = json?.job;
    if (!job) return {};
    if (job.archived_at || String(job.status || "").toLowerCase() === "archived") {
      return { expired: true };
    }
    const cleanField = (v: unknown) =>
      typeof v === "string" && v.trim()
        ? cleanHtmlText(v)
        : "";
    const sections: string[] = [];
    const compDesc = cleanField(job.company_description);
    if (compDesc) sections.push(`À propos de l'entreprise :\n${compDesc}`);
    const summary = cleanField(job.summary);
    if (summary) sections.push(summary);
    const desc = cleanField(job.description);
    if (desc) sections.push(`Descriptif du poste :\n${desc}`);
    const profile = cleanField(job.profile);
    if (profile) sections.push(`Profil recherché :\n${profile}`);
    const proc = cleanField(job.recruitment_process);
    if (proc) sections.push(`Processus de recrutement :\n${proc}`);
    if (typeof job.start_date === "string" && job.start_date.trim()) {
      sections.push(`Prise de poste : ${job.start_date.trim().slice(0, 10)}`);
    }
    const extractWttjLabel = (item: unknown): string => {
      if (typeof item === "string") return item.trim();
      if (!item || typeof item !== "object") return "";
      const rec = item as Record<string, unknown>;
      const rawName = rec.name ?? rec.label ?? rec.title ?? rec.fr ?? rec.en;
      if (typeof rawName === "string") return rawName.trim();
      if (rawName && typeof rawName === "object") {
        const langObj = rawName as Record<string, unknown>;
        const picked = langObj.fr ?? langObj.en ?? Object.values(langObj).find((v) => typeof v === "string");
        if (typeof picked === "string") return picked.trim();
      }
      return "";
    };
    if (Array.isArray(job.benefits) && job.benefits.length) {
      const bNames = job.benefits.map(extractWttjLabel).filter(Boolean);
      if (bNames.length) sections.push(`Avantages :\n${bNames.join(", ")}`);
    }
    const office = (job.office && typeof job.office === "object" ? job.office : {}) as Record<string, unknown>;
    const addrParts = [office.address, office.zip_code, office.city]
      .map((x) => (typeof x === "string" ? x.trim() : ""))
      .filter(Boolean);
    const loc = addrParts.join(", ");
    let rateVal = "";
    const sMin = Number(job.salary_min || 0);
    const sMax = Number(job.salary_max || 0);
    const a = sMin > 0 ? sMin : sMax;
    const b = sMax > 0 ? sMax : sMin;
    if (a > 0) {
      const period = String(job.salary_period || "");
      if (period === "yearly" || a >= 10000) {
        const ka = Math.round(a / 1000);
        const kb = Math.round(b / 1000);
        rateVal = ka !== kb ? `${ka}–${kb} k€/an` : `${ka} k€/an`;
      } else {
        const unit = period === "monthly" ? "€/mois" : period === "daily" ? "€/jour" : "€";
        rateVal = Math.round(a) !== Math.round(b) ? `${Math.round(a)}–${Math.round(b)} ${unit}` : `${Math.round(a)} ${unit}`;
      }
    }
    const skills = Array.isArray(job.skills)
      ? job.skills.map(extractWttjLabel).filter(Boolean).slice(0, 10).join(", ")
      : "";
    const snippet = sections.join("\n\n").slice(0, 12000);
    return {
      details_snippet: snippet || undefined,
      skills_req: skills || undefined,
      location: loc || undefined,
      rate: rateVal || undefined,
    };
  } catch {
    return {};
  }
}

async function enrichLinkedInOnWorker(
  offerUrl: string
): Promise<{ details_snippet?: string; expired?: boolean }> {
  const m = offerUrl.match(/linkedin\.com\/jobs\/view\/(?:[^/?#]*-)?(\d{6,})/i) || offerUrl.match(/currentJobId=(\d{6,})/i);
  if (!m) return {};
  try {
    const resp = await fetch(`https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${m[1]}`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
      },
    });
    if (resp.status === 404 || resp.status === 410) return { expired: true };
    if (!resp.ok) return {};
    const html = await resp.text();
    if (EXPIRED_HTML_RE.test(html.slice(0, 20000))) return { expired: true };
    const descM =
      html.match(/<div[^>]+class=["'][^"']*show-more-less-html__markup[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
      html.match(/<section[^>]+class=["'][^"']*description[^"']*["'][^>]*>([\s\S]*?)<\/section>/i);
    if (!descM) return {};
    const text = cleanHtmlText(descM[1]).trim();
    return text.length >= 60 ? { details_snippet: text.slice(0, 12000) } : {};
  } catch {
    return {};
  }
}

async function enrichOfferOnWorker(
  offerUrl: string
): Promise<{ details_snippet?: string; skills_req?: string; experience_req?: string; location?: string; rate?: string; published?: string; expired?: boolean }> {
  if (!offerUrl.startsWith("http")) return {};
  if (/candidat\.francetravail\.fr\/offres\/recherche\/detail\//i.test(offerUrl)) {
    const ft = await enrichFranceTravailOnWorker(offerUrl);
    if (ft.expired || ft.details_snippet) return ft;
  }
  if (/welcometothejungle\.com\/(?:[a-z]{2}\/)?companies\/[^/]+\/jobs\//i.test(offerUrl)) {
    const wttj = await enrichWttjOnWorker(offerUrl);
    if (wttj.expired || wttj.details_snippet) return wttj;
  }
  if (/linkedin\.com\/jobs\/view\//i.test(offerUrl)) {
    const li = await enrichLinkedInOnWorker(offerUrl);
    if (li.expired || li.details_snippet) return li;
  }
  try {
    const resp = await fetch(offerUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
      },
      redirect: "follow",
    });
    if (resp.status === 404 || resp.status === 410) {
      return { expired: true };
    }
    if (!resp.ok) return {};
    const html = await resp.text();
    if (/security \| glassdoor|just a moment\.\.\.|cf-browser-verification/i.test(html.slice(0, 4000))) {
      return {};
    }
    if (isRedirectedToSearch(offerUrl, resp.url || offerUrl)) {
      return { expired: true };
    }
    if (EXPIRED_HTML_RE.test(html.slice(0, 40000))) {
      return { expired: true };
    }
    const ldScripts = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
    let bestDesc = "";
    let skillsReq = "";
    let experienceReq = "";
    let refinedLoc = "";
    let rateVal = "";
    let publishedVal = "";
    for (const m of ldScripts) {
      try {
        const parsed = JSON.parse(m[1].trim());
        const stack: unknown[] = [parsed];
        while (stack.length > 0) {
          const node = stack.pop();
          if (Array.isArray(node)) {
            stack.push(...node);
          } else if (node && typeof node === "object") {
            const rec = node as Record<string, unknown>;
            const t = rec["@type"];
            if (t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"))) {
              if (typeof rec.validThrough === "string" && rec.validThrough.trim()) {
                const vt = Date.parse(rec.validThrough.trim());
                if (!Number.isNaN(vt) && vt < Date.now()) {
                  return { expired: true };
                }
              }
              if (!publishedVal && typeof rec.datePosted === "string" && rec.datePosted.trim()) {
                const dp = rec.datePosted.trim().slice(0, 10);
                if (/^\d{4}-\d{2}-\d{2}$/.test(dp)) publishedVal = dp;
              }
              const parts: string[] = [];
              if (typeof rec.description === "string" && rec.description.trim()) {
                parts.push(cleanHtmlText(rec.description));
              }
              if (typeof rec.qualifications === "string" && rec.qualifications.trim()) {
                parts.push(`Profil recherché :\n${cleanHtmlText(rec.qualifications)}`);
              }
              if (typeof rec.educationRequirements === "string" && rec.educationRequirements.trim()) {
                parts.push(`Formation : ${cleanHtmlText(rec.educationRequirements)}`);
              } else if (rec.educationRequirements && typeof rec.educationRequirements === "object") {
                const cat = (rec.educationRequirements as Record<string, unknown>).credentialCategory;
                if (typeof cat === "string" && cat.trim()) parts.push(`Formation : ${cat.trim()}`);
              }
              if (typeof rec.workHours === "string" && rec.workHours.trim()) {
                parts.push(`Horaires : ${rec.workHours.trim()}`);
              }
              bestDesc = parts.join("\n\n").trim();
              if (Array.isArray(rec.skills)) {
                skillsReq = rec.skills.filter((s): s is string => typeof s === "string" && s.trim().length > 0).slice(0, 8).join(", ");
              } else if (typeof rec.skills === "string" && rec.skills.trim()) {
                skillsReq = rec.skills.trim().slice(0, 200);
              }
              const bs = rec.baseSalary as Record<string, unknown> | undefined;
              const bv = bs && typeof bs === "object" ? (bs.value as Record<string, unknown> | undefined) : undefined;
              if (bv && typeof bv === "object") {
                const minV = typeof bv.minValue === "number" ? bv.minValue : Number(bv.minValue || 0);
                const maxV = typeof bv.maxValue === "number" ? bv.maxValue : Number(bv.maxValue || 0);
                const val = typeof bv.value === "number" ? bv.value : Number(bv.value || 0);
                const unitRaw = String(bv.unitText || "").toUpperCase();
                const unit = unitRaw.includes("HOUR") ? "€/h" : unitRaw.includes("MONTH") ? "€/mois" : "€/an";
                if (minV > 0 && maxV > minV) rateVal = `${minV}–${maxV} ${unit}`;
                else if (val > 0 || minV > 0 || maxV > 0) rateVal = `${val || minV || maxV} ${unit}`;
              }
              const exp = rec.experienceRequirements as Record<string, unknown> | undefined;
              if (exp && typeof exp.monthsOfExperience === "number") {
                const mo = exp.monthsOfExperience;
                experienceReq = mo <= 0 ? "Junior / Débutant accepté" : mo < 18 ? "1+ an d'exp." : `${Math.round(mo / 12)}+ ans d'exp.`;
              }
              const jl = rec.jobLocation as Record<string, unknown> | Array<Record<string, unknown>> | undefined;
              const jlObj = Array.isArray(jl) ? jl[0] : jl;
              const addr = jlObj && typeof jlObj === "object" ? (jlObj.address as Record<string, unknown> | undefined) : undefined;
              if (addr && typeof addr === "object") {
                const street = typeof addr.streetAddress === "string" ? addr.streetAddress.trim() : "";
                const cp = typeof addr.postalCode === "string" ? addr.postalCode.trim() : "";
                const town = typeof addr.addressLocality === "string" ? addr.addressLocality.trim() : "";
                refinedLoc = [street, [cp, town].filter(Boolean).join(" ")].filter(Boolean).join(", ");
              }
              break;
            }
            for (const v of Object.values(rec)) stack.push(v);
          }
        }
      } catch {
        // ignore invalid JSON-LD
      }
      if (bestDesc.length >= 120) break;
    }
    if (bestDesc.length >= 40) {
      if (!rateVal) {
        const rm = bestDesc
          .slice(0, 4000)
          .match(/(\d[\d\s.,]{1,8}\s*(?:k\s*)?€(?:\s*[-–à]\s*\d[\d\s.,]{1,8}\s*(?:k\s*)?€)?(?:\s*(?:brut|net))?(?:\s*(?:\/|\s*par\s*|\s*de\s*l['’]?)\s*(?:an|mois|jour|heure))?)/i);
        if (rm) rateVal = rm[1].replace(/\s+/g, " ").trim();
      }
      if (rateVal && !/\b(?:brut|net)\b/i.test(rateVal)) {
        const bnM = bestDesc
          .slice(0, 2500)
          .match(/(?:salaire|r[eé]mun[eé]ration|€)[^.\n]{0,35}\b(brut|net)\b|\b(brut|net)\b[^.\n]{0,20}(?:par\s+(?:an|mois|heure)|\/\s*(?:an|mois|h))/i);
        const bn = (bnM?.[1] || bnM?.[2] || "").toLowerCase();
        if (bn) {
          rateVal = rateVal.includes("€") ? rateVal.replace(/€/, `€ ${bn}`) : `${rateVal} ${bn}`;
        }
      }
      return {
        details_snippet: bestDesc.slice(0, 12000),
        skills_req: skillsReq || undefined,
        experience_req: experienceReq || undefined,
        location: refinedLoc || undefined,
        rate: rateVal || undefined,
        published: publishedVal || undefined,
      };
    }
    if (EXPIRED_HTML_RE.test(html.slice(0, 40000))) {
      return { expired: true };
    }
    const strippedHtml = html
      .replace(/<(script|style|noscript|svg|nav|header|footer|button)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
    let hwBlock = "";
    if (/hellowork\.com/i.test(offerUrl)) {
      const truncIdx = strippedHtml.search(/data-truncate-text-target=["']content["']/i);
      if (truncIdx >= 0) {
        const prefix = strippedHtml.slice(Math.max(0, truncIdx - 500), truncIdx);
        const secStart = prefix.lastIndexOf("<section");
        const h2Start = prefix.lastIndexOf("<h2");
        const relStart = secStart >= 0 ? secStart : h2Start;
        const startIdx = relStart >= 0 ? Math.max(0, truncIdx - 500) + relStart : strippedHtml.indexOf(">", truncIdx) + 1;
        const tail = strippedHtml.slice(startIdx);
        const endIdx = tail.search(/Envoyez votre candidature|Ces offres pourraient aussi vous int/i);
        hwBlock = endIdx > 0 ? tail.slice(0, endIdx) : tail.slice(0, 20000);
      }
    }
    const indeedBlock = /indeed\./i.test(offerUrl)
      ? strippedHtml.match(/<div[^>]*\bid=["']jobDescriptionText["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || ""
      : "";
    const hwMatch =
      !hwBlock && !indeedBlock
        ? strippedHtml.match(/data-truncate-text-target=["']content["'][^>]*>([\s\S]*?)<\/section>/i) ||
          strippedHtml.match(/data-cy=["']jobDescription["'][^>]*>([\s\S]*?)<\/div>/i)
        : null;
    const mainMatch =
      hwMatch ||
      strippedHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) ||
      strippedHtml.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
      strippedHtml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    const domText = cleanHtmlText(hwBlock || indeedBlock || (mainMatch ? mainMatch[1] : strippedHtml))
      .replace(
        /Cr[eé]ez\s+votre\s+compte\s+Hellowork\s+et\s+activez\s+votre\s+alerte[\s\S]*?(?:Stage\s+de\s+lyc[eé]e(?:\s+Postuler)?|Postuler)\b/gi,
        ""
      )
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (EXPIRED_HTML_RE.test(domText.slice(0, 4000))) {
      return { expired: true };
    }
    if (domText.length >= 120) {
      return {
        details_snippet: domText.slice(0, 12000),
        published: publishedVal || undefined,
      };
    }
  } catch {
    // ignore fetch failures
  }
  return {};
}

export default {
  async fetch(req: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(env, req) });
    }

    if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) {
      return jsonResp({ error: "TURSO_DATABASE_URL / TURSO_AUTH_TOKEN manquants" }, env, req, 503);
    }

    const db = new TursoClient(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN);
    const url = new URL(req.url);
    const path = url.pathname;

    try {
      if (req.method === "GET") {
        if (path === "/api/config") {
          let hasProspects = false;
          let hasNetwork = false;
          try {
            const p = await db.execute("SELECT 1 FROM prospects LIMIT 1");
            hasProspects = p.length > 0;
          } catch {
            // table may not exist yet
          }
          try {
            const n = await db.execute("SELECT 1 FROM network LIMIT 1");
            hasNetwork = n.length > 0;
          } catch {
            // table may not exist yet
          }
          return jsonResp(
            {
              city: "Nice",
              metiers: [],
              types: ["freelance", "cdi", "cdd", "local"],
              has_prospects: hasProspects,
              has_network: hasNetwork,
            },
            env,
            req
          );
        }

        if (path === "/api/offers") {
          const limitParam = url.searchParams.get("limit");
          const offsetParam = url.searchParams.get("offset");
          const statusParam = (url.searchParams.get("status") || "").trim();
          const limit = limitParam && Number(limitParam) > 0 ? Math.max(Number(limitParam), 1) : 3500;
          const offset = offsetParam && Number(offsetParam) > 0 ? Math.max(Number(offsetParam), 0) : 0;
          let offers: Record<string, SqlValue>[] = [];
          const counts: Record<string, number> = {
            nouveau: 0,
            sauvegardé: 0,
            postulé: 0,
            archivé: 0,
            expiré: 0,
          };
          try {
            const whereClause = statusParam
              ? "WHERE COALESCE(status, 'nouveau') = ?"
              : "WHERE COALESCE(status, 'nouveau') NOT IN ('expiré', 'rejeté', 'archivé', 'refusé')";
            const orderClause =
              `FROM offers ${whereClause} ORDER BY first_seen_at DESC, score DESC LIMIT ?` +
              (offset > 0 ? " OFFSET ?" : "");
            const args: SqlValue[] = [];
            if (statusParam) args.push(statusParam);
            args.push(limit);
            if (offset > 0) args.push(offset);
            const colsWithGeo =
              "id, url, title, company, location, remote, contract, source, rate, score, summary, metier, city, published, first_seen_at, last_seen_at, status, notes, education, certifications, experience_req, skills_req, details_fetched, offer_flags, latitude, longitude, '' AS details_snippet";
            const colsNoGeo =
              "id, url, title, company, location, remote, contract, source, rate, score, summary, metier, city, published, first_seen_at, last_seen_at, status, notes, education, certifications, experience_req, skills_req, details_fetched, '' AS details_snippet";

            const [cntRows, offerRows, pRows, mergedRows] = await Promise.all([
              db.execute("SELECT COALESCE(status, 'nouveau') AS st, COUNT(*) AS cnt FROM offers GROUP BY st"),
              db.execute(`SELECT ${colsWithGeo} ${orderClause}`, args).catch(() => db.execute(`SELECT ${colsNoGeo} ${orderClause}`, args)),
              statusParam
                ? Promise.resolve([] as Record<string, SqlValue>[])
                : db
                    .execute("SELECT siren, name, status, website, score, decision_makers, address, city, departement, latitude, longitude FROM prospects")
                    .catch(() => [] as Record<string, SqlValue>[]),
              db.execute("SELECT drop_url FROM offer_merges").catch(() => [] as Record<string, SqlValue>[]),
            ]);

            const mergedDropUrls = new Set(mergedRows.map((r) => String(r.drop_url || "")).filter(Boolean));
            for (const r of cntRows) {
              const st = String(r.st || "nouveau");
              if (st in counts) counts[st] = Number(r.cnt || 0);
            }
            offers = mergedDropUrls.size ? offerRows.filter((o) => !mergedDropUrls.has(String(o.url || ""))) : offerRows;

            if (pRows.length > 0) {
              const STOP_WORDS = new Set([
                "groupe", "group", "societe", "entreprise", "association", "centre", "institut",
                "fondation", "agence", "cabinet", "atelier", "maison", "compagnie", "union",
                "federation", "les", "des", "aux", "pour", "avec", "france", "azur", "sud",
                "nice", "toulon", "saintes", "paris", "lyon", "marseille", "cannes", "antibes",
              ]);
              const sigWord = (s: string) =>
                s.replace(/[^a-z0-9]+/g, " ").trim().split(" ").find((w) => w.length >= 4 && !STOP_WORDS.has(w)) || "";
              const byExact = new Map<string, Record<string, SqlValue>>();
              const byNorm = new Map<string, Record<string, SqlValue>>();
              const byFirstWord = new Map<string, Record<string, SqlValue>>();
              const byGroup = new Map<string, Record<string, SqlValue>>();
              for (const p of pRows) {
                const exact = String(p.name || "").trim().toLowerCase();
                if (!exact) continue;
                const compact: Record<string, SqlValue> = {
                  siren: p.siren,
                  name: p.name,
                  status: p.status,
                  website: p.website,
                  score: p.score,
                };
                if (p.decision_makers) compact.decision_makers = p.decision_makers;
                if (p.address) compact.address = p.address;
                if (p.city) compact.city = p.city;
                if (p.departement) compact.departement = p.departement;
                if (p.latitude != null) compact.latitude = p.latitude;
                if (p.longitude != null) compact.longitude = p.longitude;
                if (!byExact.has(exact)) byExact.set(exact, compact);
                const nk = normGroupToken(exact);
                if (nk.length >= 3 && !byNorm.has(nk)) byNorm.set(nk, compact);
                const firstW = sigWord(exact);
                if (firstW && !byFirstWord.has(firstW)) byFirstWord.set(firstW, compact);
                const grp = findGroupForCompany(exact);
                if (grp) {
                  compact.parent_group = grp.label;
                  const prev = byGroup.get(grp.id);
                  if (!prev || Number(compact.score || 0) > Number(prev.score || 0)) {
                    byGroup.set(grp.id, compact);
                  }
                }
              }
              const resolvedCache = new Map<string, Record<string, SqlValue> | null>();
              for (const o of offers) {
                const exact = String(o.company || "").trim().toLowerCase();
                if (!exact) continue;
                let matched = resolvedCache.get(exact);
                if (matched === undefined) {
                  matched = byExact.get(exact) ?? null;
                  if (!matched) {
                    const nk = normGroupToken(exact);
                    if (nk.length >= 3) {
                      matched = byNorm.get(nk) ?? null;
                      if (!matched) {
                        const strippedCity = normGroupToken(exact.replace(/\s*[-–]?\s*(?:nice|toulon|saintes|cannes|antibes|06|83|17)\s*$/i, ""));
                        if (strippedCity.length >= 3) matched = byNorm.get(strippedCity) ?? null;
                      }
                    }
                  }
                  if (!matched) {
                    const grp = findGroupForCompany(exact);
                    if (grp) matched = byGroup.get(grp.id) ?? null;
                  }
                  if (!matched) {
                    const firstW = sigWord(exact);
                    if (firstW) {
                      matched = byFirstWord.get(firstW) ?? null;
                    }
                  }
                  if (!matched && /[\/|]/.test(exact)) {
                    for (const part of exact.split(/[\/|]+/)) {
                      const pClean = part.trim();
                      if (pClean.length < 3) continue;
                      const pNorm = normGroupToken(pClean);
                      matched = byExact.get(pClean) ?? (pNorm.length >= 3 ? byNorm.get(pNorm) : undefined) ?? null;
                      if (!matched) {
                        const pGrp = findGroupForCompany(pClean);
                        if (pGrp) matched = byGroup.get(pGrp.id) ?? null;
                      }
                      if (matched) break;
                    }
                  }
                  resolvedCache.set(exact, matched);
                }
                if (matched) {
                  (o as Record<string, unknown>).prospect_match = matched;
                }
              }
            }
          } catch {
            offers = [];
          }
          return jsonResp({ offers, total: offers.length, counts }, env, req, 200, "private, max-age=60, stale-while-revalidate=300");
        }

        if (path === "/api/offers/detail") {
          const offerId = Number(url.searchParams.get("id") || 0);
          const offerUrl = (url.searchParams.get("url") || "").trim();
          if (!offerId && !offerUrl) return jsonResp({ error: "id ou url requis" }, env, req, 400);
          const rows = offerId > 0
            ? await db.execute("SELECT * FROM offers WHERE id = ? LIMIT 1", [offerId])
            : await db.execute("SELECT * FROM offers WHERE url = ? LIMIT 1", [offerUrl]);
          const row = rows[0];
          if (!row) return jsonResp({ error: "Offre introuvable" }, env, req, 404);
          const currSnippet = String(row.details_snippet || "").trim();
          const isPollutedSnippet =
            /^ajouter l['’]offre/i.test(currSnippet) ||
            /^suivi de candidature\b/i.test(currSnippet) ||
            currSnippet.includes("side-panel#") ||
            currSnippet.includes("pagehide@window") ||
            /nous utilisons des cookies|pr[eé]f[eé]rences de cookies|abonnez-vous [àa] notre flux rss|\[object Object\]|&(?:eacute|egrave|agrave|ccedil|rsquo|ndash|mdash|oelig|euro);|^Emploi\s+eDRH\b|\{'libelleLieuTravail':/i.test(currSnippet) ||
            String(row.skills_req || "").includes("[object Object]") ||
            String(row.experience_req || "").includes("[object Object]") ||
            (/hellowork\.com/i.test(String(row.url || "")) && /\bvoir\s+plus\s*$/i.test(currSnippet));
          const needsEnrich = !row.details_fetched || currSnippet.length < 250 || isPollutedSnippet;
          const lastSeenMs = Date.parse(String(row.last_seen_at || ""));
          const freshnessAgeMs = /hellowork\.com/i.test(String(row.url || "")) ? 12 * 3600 * 1000 : 24 * 3600 * 1000;
          const needsFreshnessCheck =
            row.status !== "expiré" &&
            Boolean(row.details_fetched) &&
            (Number.isNaN(lastSeenMs) || Date.now() - lastSeenMs > freshnessAgeMs);
          if (row.status !== "expiré" && currSnippet && EXPIRED_HTML_RE.test(currSnippet)) {
            row.status = "expiré";
            row.score = 0;
            await db.execute("UPDATE offers SET status = 'expiré', score = 0 WHERE url = ?", [row.url]);
          } else if (row.status !== "expiré" && (needsEnrich || needsFreshnessCheck) && typeof row.url === "string") {
            const extra = await enrichOfferOnWorker(row.url);
            if (extra.expired) {
              row.status = "expiré";
              row.score = 0;
              await db.execute("UPDATE offers SET status = 'expiré', score = 0 WHERE url = ?", [row.url]);
            } else if (!needsEnrich && needsFreshnessCheck && extra.details_snippet) {
              const nowIso = new Date().toISOString().slice(0, 19);
              row.last_seen_at = nowIso;
              if (extra.location && /\b\d{5}\b/.test(extra.location) && !/\b\d{5}\b/.test(String(row.location || ""))) {
                row.location = extra.location;
              }
              if (extra.rate && !/\b(?:brut|net)\b/i.test(String(row.rate || "")) && /\b(?:brut|net)\b/i.test(extra.rate)) {
                row.rate = extra.rate;
              }
              if (extra.experience_req && (!String(row.experience_req || "").trim() || String(row.experience_req || "").includes("[object Object]"))) {
                row.experience_req = extra.experience_req;
              } else if (String(row.experience_req || "").includes("[object Object]")) {
                row.experience_req = "";
              }
              await db.execute(
                "UPDATE offers SET last_seen_at = ?, location = ?, rate = ?, experience_req = CASE WHEN COALESCE(experience_req, '') LIKE '%[object Object]%' THEN ? ELSE COALESCE(NULLIF(experience_req, ''), ?) END WHERE url = ?",
                [nowIso, String(row.location || ""), String(row.rate || ""), String(row.experience_req || ""), String(row.experience_req || ""), row.url]
              );
            } else if (extra.details_snippet) {
              const currLen = currSnippet.length;
              if (isPollutedSnippet || extra.details_snippet.length > currLen) {
                row.details_snippet = extra.details_snippet;
              }
              if (extra.skills_req && (!String(row.skills_req || "").trim() || String(row.skills_req || "").includes("[object Object]"))) {
                row.skills_req = extra.skills_req;
              }
              if (extra.experience_req && (!String(row.experience_req || "").trim() || String(row.experience_req || "").includes("[object Object]"))) {
                row.experience_req = extra.experience_req;
              } else if (String(row.experience_req || "").includes("[object Object]")) {
                row.experience_req = "";
              }
              if (extra.location && !/\b\d{5}\b/.test(String(row.location || ""))) {
                row.location = extra.location;
              }
              const parsed = extractRequirementsFromText(String(row.title || ""), String(row.details_snippet || ""));
              if (parsed.education && !String(row.education || "").trim()) row.education = parsed.education;
              if (parsed.certifications && !String(row.certifications || "").trim()) row.certifications = parsed.certifications;
              if (extra.rate && !String(row.rate || "").trim()) row.rate = extra.rate;
              if (extra.published && !String(row.published || "").trim()) row.published = extra.published;
              row.details_fetched = 1;
              const nextFlags = computeOfferFlags(row);
              row.offer_flags = nextFlags;
              await db.execute(
                "UPDATE offers SET details_snippet = ?, details_fetched = 1, offer_flags = ?, published = COALESCE(NULLIF(published, ''), ?), skills_req = CASE WHEN COALESCE(skills_req, '') LIKE '%[object Object]%' THEN ? ELSE COALESCE(NULLIF(skills_req, ''), ?) END, experience_req = CASE WHEN COALESCE(experience_req, '') LIKE '%[object Object]%' THEN ? ELSE COALESCE(NULLIF(experience_req, ''), ?) END, education = COALESCE(NULLIF(education, ''), ?), certifications = COALESCE(NULLIF(certifications, ''), ?), rate = COALESCE(NULLIF(rate, ''), ?), location = ? WHERE url = ?",
                [String(row.details_snippet || ""), nextFlags, String(row.published || ""), String(row.skills_req || ""), String(row.skills_req || ""), String(row.experience_req || ""), String(row.experience_req || ""), String(row.education || ""), String(row.certifications || ""), String(row.rate || ""), String(row.location || ""), row.url]
              ).catch(() =>
                db.execute(
                  "UPDATE offers SET details_snippet = ?, details_fetched = 1, skills_req = CASE WHEN COALESCE(skills_req, '') LIKE '%[object Object]%' THEN ? ELSE COALESCE(NULLIF(skills_req, ''), ?) END, experience_req = CASE WHEN COALESCE(experience_req, '') LIKE '%[object Object]%' THEN ? ELSE COALESCE(NULLIF(experience_req, ''), ?) END, education = COALESCE(NULLIF(education, ''), ?), certifications = COALESCE(NULLIF(certifications, ''), ?), rate = COALESCE(NULLIF(rate, ''), ?), location = ? WHERE url = ?",
                  [String(row.details_snippet || ""), String(row.skills_req || ""), String(row.skills_req || ""), String(row.experience_req || ""), String(row.experience_req || ""), String(row.education || ""), String(row.certifications || ""), String(row.rate || ""), String(row.location || ""), row.url]
                )
              );
            }
          } else if (row.status !== "expiré" && row.details_fetched && currSnippet && (!String(row.education || "").trim() || !String(row.certifications || "").trim())) {
            const parsed = extractRequirementsFromText(String(row.title || ""), currSnippet);
            const nextEdu = String(row.education || "").trim() || parsed.education;
            const nextCert = String(row.certifications || "").trim() || parsed.certifications;
            if (nextEdu !== String(row.education || "").trim() || nextCert !== String(row.certifications || "").trim()) {
              row.education = nextEdu;
              row.certifications = nextCert;
              await db.execute(
                "UPDATE offers SET education = COALESCE(NULLIF(education, ''), ?), certifications = COALESCE(NULLIF(certifications, ''), ?) WHERE url = ?",
                [nextEdu, nextCert, row.url]
              );
            }
          }
          return jsonResp({ offer: row, expired: row.status === "expiré" }, env, req);
        }

        if (path === "/api/company") {
          const cname = (url.searchParams.get("name") || "").trim();
          const csiren = (url.searchParams.get("siren") || "").trim();
          let prospect: Record<string, SqlValue> | null = null;
          try {
            if (csiren) {
              const rows = await db.execute("SELECT * FROM prospects WHERE siren = ? LIMIT 1", [csiren]);
              if (rows.length > 0) prospect = rows[0];
            }
            if (!prospect && cname) {
              const rows = await db.execute("SELECT * FROM prospects WHERE LOWER(name) = LOWER(?) LIMIT 1", [cname]);
              if (rows.length > 0) {
                prospect = rows[0];
              } else {
                const probe = normGroupToken(cname) || cname.toLowerCase();
                if (probe.length >= 3) {
                  const likeRows = await db.execute(
                    "SELECT * FROM prospects WHERE LOWER(name) LIKE ? ORDER BY score DESC LIMIT 1",
                    [`%${probe}%`]
                  );
                  if (likeRows.length > 0) prospect = likeRows[0];
                }
              }
            }
          } catch {
            prospect = null;
          }

          let matchObj: Record<string, SqlValue> | null = null;
          if (prospect) {
            const rawLocs = prospect.locations;
            let parsedLocs: unknown = [];
            if (typeof rawLocs === "string" && rawLocs.trim().startsWith("[")) {
              try {
                parsedLocs = JSON.parse(rawLocs);
              } catch {
                parsedLocs = [];
              }
            } else if (Array.isArray(rawLocs)) {
              parsedLocs = rawLocs;
            }
            (prospect as Record<string, unknown>).locations = parsedLocs;
            matchObj = {
              siren: prospect.siren || "",
              name: prospect.name || "",
              status: prospect.status || "",
              website: prospect.website || "",
              score: prospect.score || 0,
              address: prospect.address || "",
              city: prospect.city || "",
            };
            if (prospect.hq_address) matchObj.hq_address = prospect.hq_address;
            if (Array.isArray(parsedLocs) && parsedLocs.length) matchObj.locations = parsedLocs as unknown as SqlValue;
            if (prospect.sector) matchObj.sector = prospect.sector;
            if (prospect.size) matchObj.size = prospect.size;
            if (prospect.decision_makers) matchObj.decision_makers = prospect.decision_makers;
          }

          const terms: string[] = [];
          for (const rawT of [cname, String(prospect?.name || "")]) {
            const t = rawT.trim();
            if (t && !terms.some((x) => x.toLowerCase() === t.toLowerCase())) terms.push(t);
            const norm = normGroupToken(t);
            if (norm.length >= 4 && !terms.some((x) => x.toLowerCase() === norm)) terms.push(norm);
          }

          let offers: Record<string, SqlValue>[] = [];
          if (terms.length > 0) {
            const colsWithGeo =
              "id, url, title, company, location, remote, contract, source, rate, score, summary, metier, city, published, first_seen_at, last_seen_at, status, notes, education, certifications, experience_req, skills_req, details_fetched, offer_flags, latitude, longitude, '' AS details_snippet";
            const likeClauses = terms.map(() => "LOWER(COALESCE(company, '')) LIKE ?").join(" OR ");
            const params = terms.map((t) => `%${t.toLowerCase()}%`);
            try {
              const rows = await db.execute(
                `SELECT ${colsWithGeo} FROM offers WHERE COALESCE(status, 'nouveau') NOT IN ('expiré', 'rejeté') AND (${likeClauses}) ORDER BY score DESC, last_seen_at DESC LIMIT 250`,
                params
              );
              offers = rows.map((o) => (matchObj ? { ...o, prospect_match: matchObj as unknown as SqlValue } : o));
            } catch {
              offers = [];
            }
          }

          return jsonResp({ prospect, offers }, env, req);
        }

        if (path === "/api/prospects") {
          const q = (url.searchParams.get("q") || "").trim().toLowerCase();
          const loc = (url.searchParams.get("loc") || "").trim().toLowerCase();
          const status = (url.searchParams.get("status") || "").trim();
          const minScore = Number(url.searchParams.get("min_score") || 0);
          const hasEmail = url.searchParams.get("has_email") === "1";

          const clauses: string[] = ["1=1"];
          const params: SqlValue[] = [];
          if (status) {
            clauses.push("status = ?");
            params.push(status);
          }
          if (minScore > 0) {
            clauses.push("score >= ?");
            params.push(minScore);
          }
          if (hasEmail) {
            clauses.push("emails IS NOT NULL AND TRIM(emails) != ''");
          }
          if (loc) {
            clauses.push("(LOWER(COALESCE(city, '')) LIKE ? OR LOWER(COALESCE(address, '')) LIKE ?)");
            params.push(`%${loc}%`, `%${loc}%`);
          }
          if (q) {
            clauses.push("(LOWER(COALESCE(name, '')) LIKE ? OR LOWER(COALESCE(sector, '')) LIKE ? OR LOWER(COALESCE(decision_makers, '')) LIKE ?)");
            params.push(`%${q}%`, `%${q}%`, `%${q}%`);
          }
          let prospects: Record<string, SqlValue>[] = [];
          try {
            const rows = await db.execute(
              `SELECT * FROM prospects WHERE ${clauses.join(" AND ")} ORDER BY score DESC LIMIT 5000`,
              params
            );
            prospects = rows.map((p) => {
              const rawLocs = p.locations;
              if (typeof rawLocs === "string" && rawLocs.trim().startsWith("[")) {
                try {
                  return { ...p, locations: JSON.parse(rawLocs) };
                } catch {
                  return { ...p, locations: [] as unknown as SqlValue };
                }
              }
              return p;
            });
          } catch {
            prospects = [];
          }
          return jsonResp({ prospects }, env, req);
        }

        if (path === "/api/network") {
          const q = (url.searchParams.get("q") || "").trim().toLowerCase();
          const loc = (url.searchParams.get("loc") || "").trim().toLowerCase();
          const status = (url.searchParams.get("status") || "").trim();

          const clauses: string[] = ["1=1"];
          const params: SqlValue[] = [];
          if (status) {
            clauses.push("status = ?");
            params.push(status);
          }
          if (loc) {
            clauses.push("LOWER(COALESCE(city, '')) LIKE ?");
            params.push(`%${loc}%`);
          }
          if (q) {
            clauses.push("(LOWER(COALESCE(name, '')) LIKE ? OR LOWER(COALESCE(company, '')) LIKE ? OR LOWER(COALESCE(title, '')) LIKE ?)");
            params.push(`%${q}%`, `%${q}%`, `%${q}%`);
          }
          let network: Record<string, SqlValue>[] = [];
          try {
            network = await db.execute(
              `SELECT * FROM network WHERE ${clauses.join(" AND ")} ORDER BY score DESC LIMIT 500`,
              params
            );
          } catch {
            network = [];
          }
          return jsonResp({ network }, env, req);
        }

        if (path === "/api/company-aliases") {
          const aliases: Record<string, string> = {};
          const rows = await db
            .execute("SELECT alias_key, canonical_key FROM learned_company_aliases")
            .catch(() => [] as Record<string, SqlValue>[]);
          for (const r of rows) {
            const ak = String(r.alias_key || "");
            const ck = String(r.canonical_key || "");
            if (ak && ck) aliases[ak] = ck;
          }
          return jsonResp({ aliases }, env, req);
        }

        if (path === "/api/recommendations") {
          return jsonResp(await getState(db, "recommendations", DEFAULT_RECS), env, req);
        }

        if (path === "/api/settings") {
          return jsonResp(await getState(db, "user_settings", DEFAULT_SETTINGS), env, req);
        }

        if (path === "/api/sources/health") {
          return jsonResp({ sources: await getState(db, "sources_health", {}) }, env, req);
        }

        if (path === "/api/viewed") {
          const urls = await getState<string[]>(db, "viewed_offers", []);
          return jsonResp({ urls: Array.isArray(urls) ? urls : [] }, env, req);
        }

        if (path === "/api/push/public-key") {
          if (!env.VAPID_PUBLIC_KEY) {
            return jsonResp({ error: "Clé push non configurée sur le Worker." }, env, req, 503);
          }
          return jsonResp({ publicKey: env.VAPID_PUBLIC_KEY }, env, req);
        }

        if (path === "/api/company-logo") {
          return new Response(null, { status: 404, headers: corsHeaders(env, req) });
        }
      }

      if (req.method === "POST") {
        const body = await readJsonBody(req);

        if (path === "/api/offers/merge") {
          const keepUrl = String(body.keep_url || "").trim();
          const dropUrl = String(body.drop_url || "").trim();
          if (!keepUrl || !dropUrl || keepUrl === dropUrl) {
            return jsonResp({ error: "keep_url et drop_url distincts requis" }, env, req, 400);
          }
          await Promise.all([
            db.execute(`
              CREATE TABLE IF NOT EXISTS offer_merges (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                keep_url TEXT NOT NULL,
                drop_url TEXT UNIQUE NOT NULL,
                keep_company TEXT DEFAULT '',
                drop_company TEXT DEFAULT '',
                keep_title TEXT DEFAULT '',
                drop_title TEXT DEFAULT '',
                created_at TEXT
              )
            `),
            db.execute(`
              CREATE TABLE IF NOT EXISTS learned_company_aliases (
                alias_key TEXT PRIMARY KEY,
                canonical_key TEXT NOT NULL,
                alias_raw TEXT DEFAULT '',
                canonical_raw TEXT DEFAULT '',
                created_at TEXT
              )
            `),
          ]);
          const [keepRows, dropRows] = await Promise.all([
            db.execute("SELECT url, title, company, notes, details_snippet, rate, location FROM offers WHERE url = ? LIMIT 1", [keepUrl]),
            db.execute("SELECT url, title, company, notes, details_snippet, rate, location FROM offers WHERE url = ? LIMIT 1", [dropUrl]),
          ]);
          const keepRow = keepRows[0];
          const dropRow = dropRows[0];
          const nowIso = new Date().toISOString().slice(0, 19);
          const keepComp = String(keepRow?.company || body.keep_company || "").trim();
          const dropComp = String(dropRow?.company || body.drop_company || "").trim();
          const keepTitle = String(keepRow?.title || body.keep_title || "").trim();
          const dropTitle = String(dropRow?.title || body.drop_title || "").trim();
          await db.execute(
            `INSERT INTO offer_merges (keep_url, drop_url, keep_company, drop_company, keep_title, drop_title, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(drop_url) DO UPDATE SET
               keep_url = excluded.keep_url,
               keep_company = excluded.keep_company,
               drop_company = excluded.drop_company,
               keep_title = excluded.keep_title,
               drop_title = excluded.drop_title,
               created_at = excluded.created_at`,
            [keepUrl, dropUrl, keepComp, dropComp, keepTitle, dropTitle, nowIso],
          );
          if (keepRow && dropRow) {
            const mergedNotes = [String(keepRow.notes || "").trim(), String(dropRow.notes || "").trim()].filter(Boolean).join("\n");
            const mergedSnippet = String(keepRow.details_snippet || dropRow.details_snippet || "");
            const mergedRate = String(keepRow.rate || dropRow.rate || "");
            const kLoc = String(keepRow.location || "");
            const dLoc = String(dropRow.location || "");
            const mergedLoc = kLoc.length >= dLoc.length ? kLoc : dLoc;
            await db.execute(
              "UPDATE offers SET notes = ?, details_snippet = ?, rate = ?, location = ? WHERE url = ?",
              [mergedNotes, mergedSnippet, mergedRate, mergedLoc, keepUrl],
            );
          }
          await db.execute("UPDATE offers SET status = 'rejeté' WHERE url = ?", [dropUrl]);
          const normAliasKey = (raw: string) =>
            raw
              .normalize("NFKD")
              .replace(/[\u0300-\u036f]/g, "")
              .toLowerCase()
              .replace(/\b(?:sasu?|sarl|eurl|sa|sci|snc|gie|inc|ltd|corp|group|groupe|france|recrutement)\b/g, " ")
              .replace(/[^a-z0-9]+/g, "");
          const aliasK = normAliasKey(dropComp);
          const canonK = normAliasKey(keepComp);
          let learnedAlias: { alias: string; canonical: string } | null = null;
          if (aliasK.length >= 3 && canonK.length >= 3 && aliasK !== canonK) {
            await db.execute(
              `INSERT INTO learned_company_aliases (alias_key, canonical_key, alias_raw, canonical_raw, created_at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(alias_key) DO UPDATE SET
                 canonical_key = excluded.canonical_key,
                 alias_raw = excluded.alias_raw,
                 canonical_raw = excluded.canonical_raw,
                 created_at = excluded.created_at`,
              [aliasK, canonK, dropComp, keepComp, nowIso],
            );
            learnedAlias = { alias: aliasK, canonical: canonK };
          }
          return jsonResp({ ok: true, learned_alias: learnedAlias }, env, req);
        }

        if (path === "/api/offers/update") {
          const offerUrl = String(body.url || "");
          if (!offerUrl) return jsonResp({ error: "url requise" }, env, req, 400);
          const sets: string[] = [];
          const params: SqlValue[] = [];
          if (typeof body.status === "string") {
            sets.push("status = ?");
            params.push(body.status);
          }
          if (typeof body.notes === "string") {
            sets.push("notes = ?");
            params.push(body.notes);
          }
          if (sets.length) {
            params.push(offerUrl);
            await db.execute(`UPDATE offers SET ${sets.join(", ")} WHERE url = ?`, params);
          }
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/offers/dismiss") {
          const offerUrl = String(body.url || "");
          if (!offerUrl) return jsonResp({ error: "url requise" }, env, req, 400);
          let dTitle = String(body.title || "").trim().toLowerCase();
          let dComp = String(body.company || "").trim().toLowerCase();
          if (!dTitle) {
            const dismissedRows = await db.execute("SELECT title, company FROM offers WHERE url = ? LIMIT 1", [offerUrl]);
            dTitle = String(dismissedRows[0]?.title || "").trim().toLowerCase();
            dComp = String(dismissedRows[0]?.company || "").trim().toLowerCase();
          }
          const updates: Promise<unknown>[] = [
            db.execute("UPDATE offers SET status = 'rejeté' WHERE url = ?", [offerUrl]),
          ];
          if (dTitle && dComp) {
            updates.push(
              db.execute(
                "UPDATE offers SET status = 'rejeté' WHERE lower(trim(COALESCE(title,''))) = ? AND lower(trim(COALESCE(company,''))) = ? AND COALESCE(status,'nouveau') != 'rejeté'",
                [dTitle, dComp]
              )
            );
          } else if (dTitle) {
            updates.push(
              db.execute(
                "UPDATE offers SET status = 'rejeté' WHERE lower(trim(COALESCE(title,''))) = ? AND COALESCE(status,'nouveau') != 'rejeté'",
                [dTitle]
              )
            );
          }
          const [recsRaw] = await Promise.all([
            getState(db, "recommendations", DEFAULT_RECS),
            ...updates,
          ]);
          const recs = {
            ...DEFAULT_RECS,
            ...(recsRaw && typeof recsRaw === "object" ? recsRaw : {}),
            disliked_companies: Array.isArray(recsRaw?.disliked_companies) ? [...recsRaw.disliked_companies] : [],
            disliked_keywords: Array.isArray(recsRaw?.disliked_keywords) ? [...recsRaw.disliked_keywords] : [],
            rejected_offers: Array.isArray(recsRaw?.rejected_offers) ? [...recsRaw.rejected_offers] : [],
          };
          const company = String(body.company || "").trim();
          const keyword = String(body.keyword || "").trim();
          const reason = String(body.reason || "").trim();
          const reasonDetail = String(body.reason_detail || "").trim().slice(0, 300);
          const blockCompany = Boolean(body.block_company) || reason === "company_not_interested";
          if (blockCompany && company && !recs.disliked_companies.includes(company)) {
            recs.disliked_companies.push(company);
          }
          if (keyword && !recs.disliked_keywords.includes(keyword)) {
            recs.disliked_keywords.push(keyword);
          }
          recs.rejected_offers.unshift({
            url: offerUrl,
            title: String(body.title || ""),
            company,
            category: String(body.category || ""),
            reason: reason || undefined,
            reason_detail: reasonDetail || undefined,
            rejected_at: new Date().toISOString(),
          });
          recs.rejected_offers = recs.rejected_offers.slice(0, 200);
          await setState(db, "recommendations", recs);
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/recommendations/unblock-company") {
          const company = String(body.company || "").trim();
          const recs = await getState(db, "recommendations", DEFAULT_RECS);
          recs.disliked_companies = recs.disliked_companies.filter((c) => c !== company);
          await setState(db, "recommendations", recs);
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/recommendations/unblock-keyword") {
          const kw = String(body.keyword || "").trim();
          const recs = await getState(db, "recommendations", DEFAULT_RECS);
          recs.disliked_keywords = recs.disliked_keywords.filter((k) => k !== kw);
          await setState(db, "recommendations", recs);
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/recommendations/restore") {
          const offerUrl = String(body.url || "").trim();
          if (offerUrl) {
            await db.execute("UPDATE offers SET status = 'nouveau' WHERE url = ?", [offerUrl]);
          }
          const recs = await getState(db, "recommendations", DEFAULT_RECS);
          recs.rejected_offers = recs.rejected_offers.filter((o) => o.url !== offerUrl);
          await setState(db, "recommendations", recs);
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/recommendations/reset") {
          await setState(db, "recommendations", DEFAULT_RECS);
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/viewed") {
          const existing = await getState<string[]>(db, "viewed_offers", []);
          const current = Array.isArray(existing) ? existing : [];
          const incoming = Array.isArray(body.urls)
            ? body.urls.filter((u): u is string => typeof u === "string" && u.length > 0)
            : typeof body.url === "string" && body.url.length > 0
              ? [body.url]
              : [];
          const merged = Array.from(new Set([...current, ...incoming])).slice(-5000);
          await setState(db, "viewed_offers", merged);
          return jsonResp({ ok: true, urls: merged }, env, req);
        }

        if (path === "/api/settings/notifications" || path === "/api/settings/profile" || path === "/api/settings/alerts") {
          const settings = await getState(db, "user_settings", DEFAULT_SETTINGS);
          if (path === "/api/settings/notifications") {
            settings.notifications = { ...settings.notifications, ...(body.notifications as object || body) };
          } else if (path === "/api/settings/profile") {
            settings.profile = { ...settings.profile, ...(body.profile as object || body) };
          } else {
            settings.alerts = Array.isArray(body.alerts) ? (body.alerts as never[]) : settings.alerts;
          }
          await setState(db, "user_settings", settings);
          return jsonResp({ ok: true, settings }, env, req);
        }

        if (path === "/api/prospects/update") {
          const siren = String(body.siren || "");
          if (!siren) return jsonResp({ error: "siren requis" }, env, req, 400);
          const sets: string[] = [];
          const params: SqlValue[] = [];
          for (const k of ["status", "notes", "next_action_at", "relances"] as const) {
            if (body[k] !== undefined) {
              sets.push(`${k} = ?`);
              params.push(body[k] as SqlValue);
            }
          }
          if (sets.length) {
            params.push(siren);
            await db.execute(`UPDATE prospects SET ${sets.join(", ")} WHERE siren = ?`, params);
          }
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/prospects/sent") {
          const siren = String(body.siren || "");
          if (!siren) return jsonResp({ error: "siren requis" }, env, req, 400);
          await db.execute(
            "UPDATE prospects SET status = 'contacté', relances = COALESCE(relances, 0) + 1 WHERE siren = ?",
            [siren]
          );
          const rows = await db.execute("SELECT * FROM prospects WHERE siren = ? LIMIT 1", [siren]);
          return jsonResp(rows[0] || { ok: true }, env, req);
        }

        if (path === "/api/network/update") {
          const linkedinUrl = String(body.linkedin_url || "");
          if (!linkedinUrl) return jsonResp({ error: "linkedin_url requis" }, env, req, 400);
          const sets: string[] = [];
          const params: SqlValue[] = [];
          for (const k of ["status", "notes"] as const) {
            if (body[k] !== undefined) {
              sets.push(`${k} = ?`);
              params.push(body[k] as SqlValue);
            }
          }
          if (sets.length) {
            params.push(linkedinUrl);
            await db.execute(`UPDATE network SET ${sets.join(", ")} WHERE linkedin_url = ?`, params);
          }
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/push/subscribe") {
          const subs = await getState<Record<string, unknown>[]>(db, "push_subscriptions", []);
          const endpoint = String(body.endpoint || "");
          if (endpoint && !subs.some((s) => s.endpoint === endpoint)) {
            subs.push(body);
            await setState(db, "push_subscriptions", subs);
          }
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/push/unsubscribe") {
          const subs = await getState<Record<string, unknown>[]>(db, "push_subscriptions", []);
          const endpoint = String(body.endpoint || "");
          await setState(db, "push_subscriptions", subs.filter((s) => s.endpoint !== endpoint));
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/push/test") {
          const settings = await getState(db, "user_settings", DEFAULT_SETTINGS);
          if (!settings.notifications?.push_enabled) {
            return jsonResp({ error: "Activez et enregistrez d'abord les notifications push." }, env, req, 409);
          }
          if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
            return jsonResp({ error: "Clés VAPID non configurées sur le Worker." }, env, req, 503);
          }
          const subs = await getState<PushSubscriptionRecord[]>(db, "push_subscriptions", []);
          if (subs.length === 0) {
            return jsonResp(
              { error: "Aucun appareil abonné. Réactivez les notifications sur ce navigateur.", sent: 0, failed: 0 },
              env,
              req,
              409
            );
          }
          const siteUrl = (env.SITE_URL || "https://wizyxgh.github.io/Prospections/").replace(/\/+$/, "/");
          const result = await sendWebPushBatch(
            subs,
            {
              title: "Notification push de test",
              body: "Les notifications push de Prospections fonctionnent.",
              icon: `${siteUrl}favicon.svg`,
              badge: `${siteUrl}favicon.svg`,
              tag: "radar-push-test",
              data: { url: siteUrl },
            },
            env.VAPID_PUBLIC_KEY,
            env.VAPID_PRIVATE_KEY
          );
          if (result.expired > 0) {
            await setState(db, "push_subscriptions", result.remaining);
          }
          if (result.sent === 0) {
            return jsonResp(
              {
                error: "Aucun abonnement push n'a reçu la notification.",
                sent: result.sent,
                failed: result.failed,
                errors: result.errors,
              },
              env,
              req,
              result.failed ? 502 : 409
            );
          }
          return jsonResp({ sent: result.sent, expired: result.expired, failed: result.failed, errors: result.errors }, env, req);
        }

        if (path === "/api/email/test") {
          const settings = await getState(db, "user_settings", DEFAULT_SETTINGS);
          const recipient = String(body.email_to || settings.notifications?.email_to || "").trim();
          if (!recipient || !recipient.includes("@")) {
            return jsonResp({ error: "Renseignez d'abord une adresse e-mail valide." }, env, req, 409);
          }
          const apiKey = (env.EMAIL_API_KEY || "").trim();
          const emailFrom = (env.EMAIL_FROM || "").trim();
          if (!apiKey || !emailFrom) {
            return jsonResp({ error: "EMAIL_API_KEY et EMAIL_FROM non configurés sur le Worker." }, env, req, 503);
          }
          const siteUrl = (env.SITE_URL || "https://wizyxgh.github.io/Prospections/").replace(/\/+$/, "/");
          const mailRes = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: emailFrom,
              to: [recipient],
              subject: "Prospections · E-mail de test",
              text: `Les alertes par e-mail de Prospections fonctionnent.\n\nOuvrir Prospections : ${siteUrl}`,
              html: `<p>Les alertes par e-mail de <strong>Prospections</strong> fonctionnent.</p><p><a href="${siteUrl}">Ouvrir Prospections</a></p>`,
            }),
          });
          if (!mailRes.ok) {
            const errTxt = await mailRes.text().catch(() => "");
            return jsonResp({ error: `Resend HTTP ${mailRes.status}: ${errTxt.slice(0, 200)}` }, env, req, 502);
          }
          const mailData = (await mailRes.json().catch(() => ({}))) as { id?: string };
          return jsonResp({ sent: true, id: mailData.id || "" }, env, req);
        }
      }

      return jsonResp({ error: "Route introuvable" }, env, req, 404);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erreur interne";
      return jsonResp({ error: msg }, env, req, 500);
    }
  },

  async scheduled(_event: ScheduledEvent, env: Env, _ctx: ExecutionContext): Promise<void> {
    const token = (env.GITHUB_DISPATCH_TOKEN || "").trim();
    const repoId = (env.GITHUB_REPOSITORY_ID || "1384992925").trim();
    if (!token || !repoId) {
      console.log("scheduled: GITHUB_DISPATCH_TOKEN absent, réveil collecte ignoré.");
      return;
    }
    const url = `https://api.github.com/repositories/${encodeURIComponent(repoId)}/actions/workflows/collect.yml/dispatches`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "prospections-api-worker",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref: "master" }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      console.error(`scheduled: dispatch collect.yml HTTP ${res.status}: ${txt.slice(0, 200)}`);
    } else {
      console.log("scheduled: dispatch collect.yml OK");
    }
  },
};
