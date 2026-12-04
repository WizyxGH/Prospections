var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/turso.ts
function encodeArg(val) {
  if (val === null || val === void 0) return { type: "null" };
  if (typeof val === "number") {
    return Number.isInteger(val) ? { type: "integer", value: String(val) } : { type: "float", value: val };
  }
  return { type: "text", value: String(val) };
}
__name(encodeArg, "encodeArg");
function decodeCell(cell) {
  if (cell.type === "null") return null;
  if (cell.type === "integer") return Number(cell.value ?? 0);
  if (cell.type === "float") return Number(cell.value ?? 0);
  return cell.value ?? null;
}
__name(decodeCell, "decodeCell");
var TursoClient = class {
  static {
    __name(this, "TursoClient");
  }
  endpoint;
  token;
  constructor(url, token) {
    const clean = url.trim().replace(/\/+$/, "");
    this.endpoint = (clean.startsWith("libsql://") ? `https://${clean.slice(8)}` : clean) + "/v2/pipeline";
    this.token = token.trim();
  }
  async execute(sql, params = []) {
    const resp = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        requests: [
          { type: "execute", stmt: { sql, args: params.map(encodeArg) } },
          { type: "close" }
        ]
      })
    });
    if (!resp.ok) {
      const txt = await resp.text();
      throw new Error(`Turso HTTP ${resp.status}: ${txt.slice(0, 200)}`);
    }
    const data = await resp.json();
    const first = data.results?.[0];
    if (!first) return [];
    if (first.type === "error") {
      throw new Error(first.error?.message || "Erreur SQL Turso");
    }
    const res = first.response?.result;
    if (!res) return [];
    const cols = (res.cols || []).map((c, i) => c.name || `col_${i}`);
    return (res.rows || []).map((row) => {
      const obj = {};
      cols.forEach((col, i) => {
        obj[col] = decodeCell(row[i]);
      });
      return obj;
    });
  }
};

// src/webpush.ts
function b64UrlEncode(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(b64UrlEncode, "b64UrlEncode");
function b64UrlDecode(str) {
  const norm = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm + "=".repeat((4 - norm.length % 4) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}
__name(b64UrlDecode, "b64UrlDecode");
function concatBytes(...chunks) {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}
__name(concatBytes, "concatBytes");
function parsePemToDer(pem) {
  const clean = pem.replace(/\\n/g, "\n").replace(/-----BEGIN [^-]+-----/g, "").replace(/-----END [^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(clean);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}
__name(parsePemToDer, "parsePemToDer");
async function importVapidPrivateKey(pem) {
  const der = parsePemToDer(pem);
  try {
    return await crypto.subtle.importKey(
      "pkcs8",
      der,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"]
    );
  } catch {
    const sec1 = new Uint8Array(der);
    let privOctet = null;
    for (let i = 0; i < sec1.length - 34; i += 1) {
      if (sec1[i] === 4 && sec1[i + 1] === 32) {
        privOctet = sec1.slice(i + 2, i + 34);
        break;
      }
    }
    if (!privOctet) throw new Error("Cl\xE9 priv\xE9e VAPID invalide");
    const pkcs8Header = new Uint8Array([
      48,
      65,
      2,
      1,
      0,
      48,
      19,
      6,
      7,
      42,
      134,
      72,
      206,
      61,
      2,
      1,
      6,
      8,
      42,
      134,
      72,
      206,
      61,
      3,
      1,
      7,
      4,
      39,
      48,
      37,
      2,
      1,
      1,
      4,
      32
    ]);
    const pkcs8 = concatBytes(pkcs8Header, privOctet);
    return await crypto.subtle.importKey(
      "pkcs8",
      pkcs8.buffer,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"]
    );
  }
}
__name(importVapidPrivateKey, "importVapidPrivateKey");
async function signVapidJwt(endpoint, privKey) {
  const aud = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1e3) + 12 * 3600;
  const header = b64UrlEncode(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = b64UrlEncode(
    new TextEncoder().encode(JSON.stringify({ aud, exp, sub: "mailto:notifications@localhost" }))
  );
  const unsigned = `${header}.${payload}`;
  const sigBuf = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privKey,
    new TextEncoder().encode(unsigned)
  );
  return `${unsigned}.${b64UrlEncode(new Uint8Array(sigBuf))}`;
}
__name(signVapidJwt, "signVapidJwt");
async function hkdf(salt, ikm, info, length) {
  const baseKey = await crypto.subtle.importKey("raw", ikm.buffer, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: salt.buffer, info: info.buffer },
    baseKey,
    length * 8
  );
  return new Uint8Array(bits);
}
__name(hkdf, "hkdf");
async function encryptWebPushPayload(sub, payloadBytes) {
  const clientPubBytes = b64UrlDecode(sub.keys.p256dh);
  const authSecret = b64UrlDecode(sub.keys.auth);
  const clientPubKey = await crypto.subtle.importKey(
    "raw",
    clientPubBytes.buffer,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const serverKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const serverPubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", serverKeys.publicKey));
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: clientPubKey },
      serverKeys.privateKey,
      256
    )
  );
  const keyInfo = concatBytes(
    new TextEncoder().encode("WebPush: info\0"),
    clientPubBytes,
    serverPubRaw
  );
  const ikm = await hkdf(authSecret, sharedSecret, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, new TextEncoder().encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, new TextEncoder().encode("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", cek.buffer, "AES-GCM", false, ["encrypt"]);
  const padded = concatBytes(payloadBytes, new Uint8Array([2]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce.buffer }, aesKey, padded.buffer)
  );
  const header = new Uint8Array(16 + 4 + 1 + serverPubRaw.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = serverPubRaw.length;
  header.set(serverPubRaw, 21);
  return concatBytes(header, ciphertext);
}
__name(encryptWebPushPayload, "encryptWebPushPayload");
async function sendWebPushBatch(subscriptions, payload, vapidPublicKey, vapidPrivatePem) {
  const privKey = await importVapidPrivateKey(vapidPrivatePem);
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  let sent = 0;
  let expired = 0;
  let failed = 0;
  const errors = [];
  const remaining = [];
  for (const sub of subscriptions) {
    try {
      const jwt = await signVapidJwt(sub.endpoint, privKey);
      const body = await encryptWebPushPayload(sub, payloadBytes);
      const resp = await fetch(sub.endpoint, {
        method: "POST",
        headers: {
          Authorization: `vapid t=${jwt}, k=${vapidPublicKey.trim()}`,
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: "86400"
        },
        body: body.buffer
      });
      if (resp.status === 201 || resp.status === 200 || resp.status === 202) {
        sent += 1;
        remaining.push(sub);
      } else if (resp.status === 404 || resp.status === 410) {
        expired += 1;
      } else {
        failed += 1;
        errors.push(`HTTP ${resp.status}`);
        remaining.push(sub);
      }
    } catch (err) {
      failed += 1;
      errors.push(err instanceof Error ? err.message : "Erreur push");
      remaining.push(sub);
    }
  }
  return { sent, expired, failed, errors, remaining };
}
__name(sendWebPushBatch, "sendWebPushBatch");

// ../config/requirements_rules.json
var requirements_rules_default = {
  education_levels: [
    {
      level: 5,
      label: "Bac+5 / Master",
      pattern: "\\b(?:bac\\s*\\+\\s*5|master(?:\\s*[12])?|niveau\\s+m2|mba|dscg|dec\\b.*comptab|(?:dipl[o\xF4]me|formation|[e\xE9]cole)\\s+d['\u2019]ing[e\xE9]nieur|[e\xE9]cole\\s+de\\s+(?:commerce|design|web))\\b|dipl[o\xF4]m[e\xE9]\\s+(?:du\\s+)?dec\\b"
    },
    {
      level: 4,
      label: "Bac+3 / Licence",
      pattern: "\\b(?:bac\\s*\\+\\s*[34]|licence|bachelor|niveau\\s+m1|dcg|but\\s+(?:mmi|tc|geii|gea|rt|gmp|qlio|info|gb)|dees|deeje|deass|decesf|cesf|cnc\\s*mjpm|mjpm|mandataire\\s+judiciaire)\\b|dipl[o\xF4]me\\s+d['\u2019](?:[e\xE9]tat\\s+d['\u2019])?[e\xE9]ducat(?:eur|rice)(?:\\(trice\\))?\\s+sp[e\xE9]cialis[e\xE9]"
    },
    {
      level: 3,
      label: "Bac+2 / BTS-DUT",
      pattern: "\\b(?:bac\\s*\\+\\s*2|bts|dut|deust)\\b"
    },
    {
      level: 2,
      label: "Bac",
      pattern: "\\b(?:baccalaur[e\xE9]at|bac\\s+pro(?:fessionnel)?|niveau\\s+bac|bac|assp)\\b"
    },
    {
      level: 1,
      label: "CAP / BEP",
      pattern: "\\b(?:cap(?:\\s+aepe)?|aepe|bep(?:\\s+css)?|bp\\s+coiffure|titre\\s+professionnel|dipl[o\xF4]me\\s+d['\u2019][e\xE9]tat|deavs|deaes|deas|deap|deamp|advf|cafad|bpjeps|dejeps)\\b"
    }
  ],
  certifications: [
    { key: "ccand", label: "CCAND", pattern: "\\bccand\\b" },
    { key: "acaced", label: "ACACED", pattern: "\\bacaced\\b" },
    { key: "cqp_asa", label: "CQP ASA", pattern: "\\bcqp\\s*asa\\b" },
    { key: "ssiap", label: "SSIAP", pattern: "\\bssiap\\s*[123]?\\b" },
    { key: "sst", label: "SST", pattern: "\\bsst\\b|\\bps[ce][12]\\b|\\bafgsu\\b|sauveteur\\s+secouriste" },
    { key: "habil_elec", label: "Habilitation \xE9lectrique", pattern: "\\bhabilitation\\s+[e\xE9]lectrique\\b|\\bh0b0\\b|\\bh0v\\b|\\bb[012][vr]\\b" },
    { key: "bafa", label: "BAFA", pattern: "\\bbafa\\b|\\bbnssa\\b|\\bbpjeps\\b|\\bdejeps\\b" },
    { key: "carte_pro", label: "Carte pro", pattern: "\\bcarte\\s+pro(?:fessionnelle)?\\b|\\bcnaps\\b" },
    { key: "stcw", label: "STCW", pattern: "\\bstcw\\b|\\beng1\\b" },
    { key: "caces", label: "CACES", pattern: "\\bcaces\\b" },
    { key: "haccp", label: "HACCP", pattern: "\\bhaccp\\b|hygi[e\xE8]ne\\s+alimentaire" },
    { key: "aipr", label: "AIPR", pattern: "\\baipr\\b" },
    { key: "other", label: "Autre certification / agr\xE9ment", pattern: "\\bcqp\\b(?!\\s*asa)|\\badr\\b|\\bcertiphyto\\b|\\bcertibiocide\\b|\\b(?:capm|pmp|prince2|itil)\\b|travail\\s+en\\s+hauteur|amiante\\s+ss[34]|casier\\s+judiciaire\\s+vierge|bulletin\\s+n[\xB0o]?\\s*3|(?:inscription|inscrit|inscriptible)\\s+(?:au|\xE0\\s+l['\u2019])?(?:conseil\\s+de\\s+l['\u2019])?ordre|num[e\xE9]ro\\s+rpps|\\badeli\\b" }
  ],
  benefits: [
    { label: "Tickets restaurant", pattern: "\\btickets?[- ]?restaurants?\\b|\\btitres?[- ]?restaurants?\\b" },
    { label: "Mutuelle", pattern: "\\bmutuelle\\b" },
    { label: "13e mois", pattern: "\\b13[e\xE8](?:me)?\\s*mois\\b|\\btreizi[e\xE8]me\\s*mois\\b" },
    { label: "V\xE9hicule de fonction", pattern: "v[e\xE9]hicule\\s+de\\s+(?:fonction|service)" },
    { label: "Primes", pattern: "\\bprimes?\\b" },
    { label: "Astreintes", pattern: "\\bastreintes?\\b" },
    { label: "Travail de nuit", pattern: "\\b(?:horaires?\\s+de\\s+nuit|travail\\s+de\\s+nuit|poste\\s+de\\s+nuit)\\b" },
    { label: "Week-end", pattern: "\\b(?:week[- ]?end|samedi|dimanche)\\b" }
  ],
  licenses: [
    { short: "ce", label: "Permis CE", pattern: "\\bpermis\\s*(?:ce|ec)\\b|super\\s*poids\\s*lourd" },
    { short: "c", label: "Permis C", pattern: "\\bpermis\\s*c1?\\b|\\bpermis\\s*(?:pl|poids\\s*lourds?)\\b" },
    { short: "de", label: "Permis DE", pattern: "\\bpermis\\s*de\\b" },
    { short: "d", label: "Permis D", pattern: "\\bpermis\\s*d1?\\b" },
    { short: "be", label: "Permis BE", pattern: "\\bpermis\\s*(?:be|eb)\\b" },
    { short: "a", label: "Permis A", pattern: "\\bpermis\\s*a[12]?\\b|\\bpermis\\s*moto\\b" },
    { short: "b", label: "Permis B", pattern: "\\bpermis\\s*b\\b|permis\\s+(?:de\\s+conduire|obligatoire|exig[e\xE9]|requis|indispensable|valide)|titulaire\\s+du\\s+permis|v[e\xE9]hicul[e\xE9]|v[e\xE9]hicule\\s+(?:de\\s+(?:fonction|service|soci[e\xE9]t[e\xE9])|fourni)|avantages\\s*:[^\\n]*\\bv[e\xE9]hicule\\b" },
    { short: "fimo", label: "FIMO / FCO", pattern: "\\bfimo\\b|\\bfco\\b" }
  ]
};

// src/index.ts
function extractRequirementsFromText(title, details) {
  const text = `${title || ""} ${details || ""}`;
  const edus = [];
  for (const r of requirements_rules_default.education_levels) {
    if (new RegExp(r.pattern, "i").test(text) && !edus.includes(r.label)) {
      edus.push(r.label);
    }
  }
  const certs = [];
  for (const r of requirements_rules_default.licenses) {
    if (new RegExp(r.pattern, "i").test(text) && !certs.includes(r.label)) {
      certs.push(r.label);
    }
  }
  for (const r of requirements_rules_default.certifications) {
    if (new RegExp(r.pattern, "i").test(text) && !certs.includes(r.label)) {
      certs.push(r.label);
    }
  }
  const cacesMatches = text.match(/\bcaces\s*(?:r\s*\d{3}|[1-9](?:\s*[,/&]\s*[1-9])*)/gi) || [];
  for (const cm of cacesMatches) {
    const lbl = cm.replace(/\s+/g, " ").trim().toUpperCase();
    if (!certs.includes(lbl)) certs.push(lbl);
  }
  const benefits = [];
  for (const r of requirements_rules_default.benefits || []) {
    if (new RegExp(r.pattern, "i").test(text) && !benefits.includes(r.label)) {
      benefits.push(r.label);
    }
  }
  return {
    education: edus.join(", "),
    certifications: certs.join(", "),
    benefits: benefits.join(", ")
  };
}
__name(extractRequirementsFromText, "extractRequirementsFromText");
var DEFAULT_SETTINGS = {
  notifications: {
    push_enabled: false,
    email_enabled: false,
    email_to: "",
    min_score: 70,
    alert_frequency: "instant",
    sound_enabled: true
  },
  profile: {
    education_level: "bac_3",
    diplomas: [],
    licenses: [],
    languages: ["Fran\xE7ais"],
    skills: [],
    certifications: [],
    has_portfolio: false,
    excluded_keywords: [],
    excluded_companies: [],
    exclude_companies_completely: false,
    experience_years: 0,
    experience_level: "mid",
    pitch: ""
  },
  alerts: []
};
var DEFAULT_RECS = {
  disliked_companies: [],
  disliked_keywords: [],
  rejected_offers: []
};
function corsHeaders(env, req) {
  const origin = req.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGIN || "*").trim();
  const allowOrigin = allowed === "*" || origin === allowed || origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:") ? origin || "*" : allowed;
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin"
  };
}
__name(corsHeaders, "corsHeaders");
function jsonResp(data, env, req, status = 200, cacheControl = "no-store") {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      ...corsHeaders(env, req)
    }
  });
}
__name(jsonResp, "jsonResp");
async function ensureAppState(db) {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)"
  );
}
__name(ensureAppState, "ensureAppState");
var _offersCleaned = false;
async function cleanupOffersInTurso(db) {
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
      "UPDATE offers SET contract = 'franchise' WHERE COALESCE(status,'nouveau') NOT IN ('expir\xE9','rejet\xE9') AND LOWER(COALESCE(contract,'')) IN ('cdi','freelance','independant') AND (lower(COALESCE(title,'')) LIKE '%franchis%' OR lower(COALESCE(company,'')) LIKE '%franchis%')"
    );
    await db.execute(
      "UPDATE offers SET contract = 'independant' WHERE COALESCE(status,'nouveau') NOT IN ('expir\xE9','rejet\xE9') AND LOWER(COALESCE(contract,'')) IN ('cdi','freelance') AND (lower(TRIM(COALESCE(company,''))) IN ('onestaff','brigad','capifrance','optimhome','iad','iad france','safti','efficity','bsk immobilier','megagence') OR (lower(COALESCE(title,'')) LIKE '%mandataire%' AND lower(COALESCE(title,'')) NOT LIKE '%judiciaire%') OR lower(COALESCE(title,'')) LIKE '%auto-entrepreneur%' OR lower(COALESCE(title,'')) LIKE '%auto entrepreneur%' OR lower(COALESCE(title,'')) LIKE '%ind\xE9pendant%' OR lower(COALESCE(title,'')) LIKE '%independant%' OR lower(COALESCE(title,'')) GLOB '*[ (]vdi[ ).]*' OR lower(COALESCE(title,'')) LIKE '%devenez votre propre patron%' OR lower(COALESCE(summary,'')) LIKE '%profession lib\xE9rale%' OR lower(COALESCE(summary,'')) LIKE '%profession liberale%' OR lower(COALESCE(summary,'')) LIKE '%emploi non salari\xE9%' OR lower(COALESCE(summary,'')) LIKE '%emploi non salarie%' OR lower(COALESCE(details_snippet,'')) LIKE '%profession lib\xE9rale%' OR lower(COALESCE(details_snippet,'')) LIKE '%emploi non salari\xE9%')"
    );
    await db.execute(
      "UPDATE offers SET contract = 'fonctionnaire' WHERE COALESCE(status,'nouveau') NOT IN ('expir\xE9','rejet\xE9') AND LOWER(COALESCE(contract,'')) = 'cdi' AND (lower(COALESCE(title,'')) LIKE '%fonctionnaire%' OR lower(COALESCE(title,'')) LIKE '%fonction publique%')"
    );
    await db.execute(
      "UPDATE offers SET contract = 'service_civique' WHERE COALESCE(status,'nouveau') NOT IN ('expir\xE9','rejet\xE9') AND LOWER(COALESCE(contract,'')) IN ('cdi','cdd','stage','freelance','independant') AND (lower(COALESCE(title,'')) LIKE '%service civique%' OR lower(COALESCE(summary,'')) LIKE '%service civique%')"
    );
    await db.execute(
      "UPDATE offers SET contract = 'benevolat' WHERE COALESCE(status,'nouveau') NOT IN ('expir\xE9','rejet\xE9') AND LOWER(COALESCE(contract,'')) IN ('cdi','cdd','stage','freelance','independant') AND (lower(COALESCE(title,'')) LIKE '%b\xE9n\xE9volat%' OR lower(COALESCE(title,'')) LIKE '%benevolat%' OR lower(COALESCE(title,'')) LIKE '%b\xE9n\xE9vole%' OR lower(COALESCE(title,'')) LIKE '%benevole%' OR lower(COALESCE(summary,'')) LIKE '%b\xE9n\xE9volat%' OR lower(COALESCE(summary,'')) LIKE '%benevolat%')"
    );
    await db.execute(
      "UPDATE offers SET company = TRIM(SUBSTR(TRIM(company), 1, LENGTH(TRIM(company)) - 4)) WHERE TRIM(COALESCE(company,'')) GLOB '* - [0-9][0-9]' OR TRIM(COALESCE(company,'')) GLOB '* - 2[ABab]'"
    );
    await db.execute(
      "UPDATE offers SET company = '' WHERE TRIM(COALESCE(company,'')) GLOB '[0-9][0-9]' OR TRIM(COALESCE(company,'')) GLOB '[0-9][0-9][0-9]' OR lower(TRIM(COALESCE(company,''))) IN ('2a','2b','entreprise','temps partiel','temps plein') OR lower(TRIM(COALESCE(company,''))) LIKE 'settings_%'"
    );
    await db.execute(
      "UPDATE offers SET certifications = 'Carte pro' WHERE COALESCE(TRIM(certifications),'') = '' AND (lower(COALESCE(details_snippet,'')) LIKE '%carte professionnelle%' OR lower(COALESCE(details_snippet,'')) LIKE '%cnaps%')"
    );
    await db.execute(
      "UPDATE offers SET certifications = CASE WHEN COALESCE(TRIM(certifications),'') = '' THEN 'Permis B' ELSE certifications || ', Permis B' END WHERE lower(COALESCE(certifications,'')) NOT LIKE '%permis%' AND (lower(COALESCE(details_snippet,'')) LIKE '%permis de conduire%' OR lower(COALESCE(details_snippet,'')) LIKE '%permis b%' OR lower(COALESCE(details_snippet,'')) LIKE '%v\xE9hicule de fonction%' OR lower(COALESCE(details_snippet,'')) LIKE '%v\xE9hicule de service%' OR lower(COALESCE(details_snippet,'')) LIKE '%avantages :%v\xE9hicule%')"
    );
    await db.execute(
      "UPDATE offers SET status = 'rejet\xE9' WHERE COALESCE(status,'nouveau') != 'rejet\xE9' AND (lower(COALESCE(company,'')) IN ('example ag','example gmbh','example inc','test company','demo company') OR lower(COALESCE(title,'')) LIKE '%initiativbewerbung%')"
    );
    await db.execute(
      "UPDATE offers SET status = 'rejet\xE9' WHERE source = 'EmploiBoulangerie' AND COALESCE(status,'nouveau') != 'rejet\xE9' AND lower(COALESCE(city,'')) = 'nice' AND ((lower(COALESCE(details_snippet,'')) GLOB '*([0-9][0-9])*' AND lower(COALESCE(details_snippet,'')) NOT LIKE '%(06)%' AND lower(COALESCE(details_snippet,'')) NOT LIKE '%nice%') OR (COALESCE(title,'') LIKE '%\u2014%' AND lower(COALESCE(title,'')) NOT LIKE '%nice%' AND lower(COALESCE(title,'')) NOT LIKE '%06%'))"
    );
    await db.execute(
      "UPDATE offers SET status = 'rejet\xE9' WHERE source = 'eDRH Sud' AND COALESCE(status,'nouveau') != 'rejet\xE9' AND lower(COALESCE(city,'')) = 'nice' AND lower(COALESCE(title,'')) LIKE '%bouches-du-rh%'"
    );
    await db.execute(
      "UPDATE offers SET location = 'Cannes-Mandelieu' WHERE source = 'A\xE9roports C\xF4te d''Azur' AND lower(COALESCE(location,'')) LIKE '%nice%' AND (lower(COALESCE(details_snippet,'')) LIKE '%cannes mandelieu%' OR lower(COALESCE(details_snippet,'')) LIKE '%cannes-mandelieu%')"
    );
    await db.execute(
      "UPDATE offers SET location = 'Saint-Tropez' WHERE source = 'A\xE9roports C\xF4te d''Azur' AND lower(COALESCE(location,'')) LIKE '%nice%' AND (lower(COALESCE(details_snippet,'')) LIKE '%saint-tropez%' OR lower(COALESCE(details_snippet,'')) LIKE '%golfe de saint-tropez%')"
    );
  } catch {
    _offersCleaned = false;
  }
}
__name(cleanupOffersInTurso, "cleanupOffersInTurso");
async function getState(db, key, fallback) {
  try {
    await ensureAppState(db);
    const rows = await db.execute("SELECT value FROM app_state WHERE key = ?", [key]);
    if (rows[0]?.value && typeof rows[0].value === "string") {
      return JSON.parse(rows[0].value);
    }
  } catch {
  }
  return structuredClone(fallback);
}
__name(getState, "getState");
async function setState(db, key, value) {
  await ensureAppState(db);
  await db.execute(
    "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    [key, JSON.stringify(value), (/* @__PURE__ */ new Date()).toISOString()]
  );
}
__name(setState, "setState");
async function readJsonBody(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}
__name(readJsonBody, "readJsonBody");
function normalizeCompanyKey(raw) {
  return String(raw || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(sasu?|sarl|sa|eurl|sci|ei|snc|groupe|group|france)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
}
__name(normalizeCompanyKey, "normalizeCompanyKey");
function cleanHtmlText(raw) {
  return raw.replace(/\\r\\n|\\n/g, "\n").replace(/\\t/g, " ").replace(/<\/?(?:br|p|li|h[1-6]|div)(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*)?>/gi, "\n").replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code))).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").replace(/Abonnez-vous\s+[àa]\s+notre\s+flux\s+RSS[\s\S]*?Pr[eé]f[eé]rences\s+de\s+cookies/gi, "").replace(/Nous\s+utilisons\s+des\s+cookies\s+(?:pour\s+des\s+t[aâ]ches\s+de\s+fond|pour\s+vous\s+apporter|afin\s+d['’]am[eé]liorer|et\s+des\s+technologies)[\s\S]*?(?:Politique\s+(?:relative\s+aux\s+|de\s+)?cookies|Tout\s+accepter|Tout\s+refuser|Pr[eé]f[eé]rences\s+de\s+cookies|En\s+savoir\s+plus\.?)/gi, "").replace(/Pr[eé]f[eé]rences\s+de\s+cookies/gi, "").trim();
}
__name(cleanHtmlText, "cleanHtmlText");
function isRedirectedToSearch(offerUrl, finalUrl) {
  const f = (finalUrl || offerUrl).replace(/\/+$/, "");
  const rules = [
    [offerUrl.includes("/emplois/"), f.includes("/emploi/recherche")],
    [offerUrl.includes("/offres/recherche/detail/"), !f.includes("/detail/")],
    [/meteojob\.com\/jobs\/\d+/i.test(offerUrl), !/meteojob\.com\/jobs\/\d+/i.test(f)],
    [offerUrl.includes("welcometothejungle.com/") && offerUrl.includes("/jobs/"), !f.includes("/jobs/")],
    [offerUrl.includes("crit-job.com/offres/"), f.endsWith("/offres")],
    [offerUrl.includes("profilculture.com/annonce/") && offerUrl.endsWith(".html"), !f.endsWith(".html")],
    [offerUrl.includes("indeed.") && offerUrl.includes("/viewjob"), !f.includes("/viewjob")],
    [offerUrl.includes("apec.fr/") && offerUrl.includes("/detail-offre/"), !f.includes("/detail-offre/")]
  ];
  return rules.some(([applies, redirected]) => applies && redirected);
}
__name(isRedirectedToSearch, "isRedirectedToSearch");
async function enrichFranceTravailOnWorker(offerUrl) {
  const m = offerUrl.match(/candidat\.francetravail\.fr\/offres\/recherche\/detail\/([A-Za-z0-9]+)/i);
  if (!m) return {};
  const apiUrl = `https://candidat.francetravail.fr/api-descriptifoffre/offre/${m[1]}`;
  try {
    const resp = await fetch(apiUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "application/json",
        Referer: offerUrl
      },
      redirect: "follow"
    });
    if (resp.status === 404 || resp.status === 410 || (resp.url || "").includes("/offres/recherche")) {
      return { expired: true };
    }
    if (!resp.ok) return {};
    const data = await resp.json();
    if (!data || typeof data !== "object") return {};
    const parts = [];
    if (typeof data.descriptif === "string" && data.descriptif.trim()) {
      parts.push(data.descriptif.trim());
    }
    if (typeof data.descriptionEntreprise === "string" && data.descriptionEntreprise.trim()) {
      parts.push(`\xC0 propos de l'entreprise :
${data.descriptionEntreprise.trim()}`);
    }
    if (typeof data.conditionTravailPoste === "string" && data.conditionTravailPoste.trim()) {
      parts.push(`Conditions de travail :
${data.conditionTravailPoste.trim()}`);
    }
    if (typeof data.syntheseHoraire === "string" && data.syntheseHoraire.trim()) {
      parts.push(`Horaires : ${data.syntheseHoraire.trim()}`);
    }
    if (typeof data.syntheseSecteurActivite === "string" && data.syntheseSecteurActivite.trim()) {
      parts.push(`Secteur : ${data.syntheseSecteurActivite.trim()}`);
    }
    if (Array.isArray(data.listeLangue) && data.listeLangue.length) {
      const langs = data.listeLangue.map((l) => l && typeof l === "object" ? String(l.libelle || "").trim() : "").filter(Boolean);
      if (langs.length) parts.push(`Langues : ${langs.join(", ")}`);
    }
    if (Array.isArray(data.listeAvantages) && data.listeAvantages.length) {
      const avgs = data.listeAvantages.map((a) => a && typeof a === "object" ? String(a.libelle || "").trim() : String(a || "").trim()).filter(Boolean);
      if (avgs.length) parts.push(`Avantages : ${avgs.slice(0, 6).join(", ")}`);
    }
    const text = parts.join("\n\n").trim();
    if (!text) return {};
    let skillsReq = "";
    if (Array.isArray(data.listeCompetence) && data.listeCompetence.length) {
      skillsReq = data.listeCompetence.map((c) => c && typeof c === "object" ? String(c.libelle || "").trim() : "").filter(Boolean).slice(0, 8).join(", ");
    }
    const expObj = data.experience && typeof data.experience === "object" ? data.experience : {};
    const expLabel = String(data.experienceProfil || expObj.syntheseExperience || "").trim().slice(0, 60);
    return {
      details_snippet: text.slice(0, 6e3),
      skills_req: skillsReq,
      experience_req: expLabel
    };
  } catch {
    return {};
  }
}
__name(enrichFranceTravailOnWorker, "enrichFranceTravailOnWorker");
async function enrichWttjOnWorker(offerUrl) {
  const m = offerUrl.match(/welcometothejungle\.com\/(?:[a-z]{2}\/)?companies\/([^/]+)\/jobs\/([^/?#]+)/i);
  if (!m) return {};
  const apiUrl = `https://api.welcometothejungle.com/api/v1/organizations/${encodeURIComponent(m[1])}/jobs/${encodeURIComponent(m[2])}`;
  try {
    const resp = await fetch(apiUrl, {
      headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" }
    });
    if (resp.status === 404 || resp.status === 410) return { expired: true };
    if (!resp.ok) return {};
    const json = await resp.json();
    const job = json?.job;
    if (!job) return {};
    if (job.archived_at || String(job.status || "").toLowerCase() === "archived") {
      return { expired: true };
    }
    const cleanField = /* @__PURE__ */ __name((v) => typeof v === "string" && v.trim() ? cleanHtmlText(v) : "", "cleanField");
    const sections = [];
    const compDesc = cleanField(job.company_description);
    if (compDesc) sections.push(`\xC0 propos de l'entreprise :
${compDesc}`);
    const summary = cleanField(job.summary);
    if (summary) sections.push(summary);
    const desc = cleanField(job.description);
    if (desc) sections.push(`Descriptif du poste :
${desc}`);
    const profile = cleanField(job.profile);
    if (profile) sections.push(`Profil recherch\xE9 :
${profile}`);
    const proc = cleanField(job.recruitment_process);
    if (proc) sections.push(`Processus de recrutement :
${proc}`);
    if (typeof job.start_date === "string" && job.start_date.trim()) {
      sections.push(`Prise de poste : ${job.start_date.trim().slice(0, 10)}`);
    }
    if (Array.isArray(job.benefits) && job.benefits.length) {
      const bNames = job.benefits.map((b2) => (typeof b2 === "object" && b2 && "name" in b2 ? String(b2.name || "") : String(b2 || "")).trim()).filter(Boolean);
      if (bNames.length) sections.push(`Avantages :
${bNames.join(", ")}`);
    }
    const office = job.office && typeof job.office === "object" ? job.office : {};
    const addrParts = [office.address, office.zip_code, office.city].map((x) => typeof x === "string" ? x.trim() : "").filter(Boolean);
    const loc = addrParts.join(", ");
    let rateVal = "";
    const sMin = Number(job.salary_min || 0);
    const sMax = Number(job.salary_max || 0);
    const a = sMin > 0 ? sMin : sMax;
    const b = sMax > 0 ? sMax : sMin;
    if (a > 0) {
      const period = String(job.salary_period || "");
      if (period === "yearly" || a >= 1e4) {
        const ka = Math.round(a / 1e3);
        const kb = Math.round(b / 1e3);
        rateVal = ka !== kb ? `${ka}\u2013${kb} k\u20AC/an` : `${ka} k\u20AC/an`;
      } else {
        const unit = period === "monthly" ? "\u20AC/mois" : period === "daily" ? "\u20AC/jour" : "\u20AC";
        rateVal = Math.round(a) !== Math.round(b) ? `${Math.round(a)}\u2013${Math.round(b)} ${unit}` : `${Math.round(a)} ${unit}`;
      }
    }
    const skills = Array.isArray(job.skills) ? job.skills.map((s) => (typeof s === "object" && s && "name" in s ? String(s.name || "") : String(s || "")).trim()).filter(Boolean).slice(0, 10).join(", ") : "";
    const snippet = sections.join("\n\n").slice(0, 12e3);
    return {
      details_snippet: snippet || void 0,
      skills_req: skills || void 0,
      location: loc || void 0,
      rate: rateVal || void 0
    };
  } catch {
    return {};
  }
}
__name(enrichWttjOnWorker, "enrichWttjOnWorker");
async function enrichOfferOnWorker(offerUrl) {
  if (!offerUrl.startsWith("http")) return {};
  if (/candidat\.francetravail\.fr\/offres\/recherche\/detail\//i.test(offerUrl)) {
    const ft = await enrichFranceTravailOnWorker(offerUrl);
    if (ft.expired || ft.details_snippet) return ft;
  }
  if (/welcometothejungle\.com\/(?:[a-z]{2}\/)?companies\/[^/]+\/jobs\//i.test(offerUrl)) {
    const wttj = await enrichWttjOnWorker(offerUrl);
    if (wttj.expired || wttj.details_snippet) return wttj;
  }
  try {
    const resp = await fetch(offerUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8"
      },
      redirect: "follow"
    });
    if (resp.status === 404 || resp.status === 410) {
      return { expired: true };
    }
    if (!resp.ok) return {};
    const html = await resp.text();
    if (/security \| glassdoor|just a moment\.\.\.|cf-browser-verification/i.test(html.slice(0, 4e3))) {
      return {};
    }
    if (isRedirectedToSearch(offerUrl, resp.url || offerUrl)) {
      return { expired: true };
    }
    const EXPIRED_HTML_RE = /n['’]est plus disponible|n['’]est plus en ligne|n['’]est plus ouverte|offre expir[ée]e|annonce expir[ée]e|offre pourvue|poste pourvu|offre a [ée]t[ée] pourvue|cette offre n['’]existe plus|no longer available|no longer accepting applications|job has expired|position has been filled/i;
    if (EXPIRED_HTML_RE.test(html.slice(0, 4e4))) {
      return { expired: true };
    }
    const ldScripts = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
    let bestDesc = "";
    let skillsReq = "";
    let experienceReq = "";
    let refinedLoc = "";
    let rateVal = "";
    for (const m of ldScripts) {
      try {
        const parsed = JSON.parse(m[1].trim());
        const stack = [parsed];
        while (stack.length > 0) {
          const node = stack.pop();
          if (Array.isArray(node)) {
            stack.push(...node);
          } else if (node && typeof node === "object") {
            const rec = node;
            const t = rec["@type"];
            if (t === "JobPosting" || Array.isArray(t) && t.includes("JobPosting")) {
              if (typeof rec.validThrough === "string" && rec.validThrough.trim()) {
                const vt = Date.parse(rec.validThrough.trim());
                if (!Number.isNaN(vt) && vt < Date.now()) {
                  return { expired: true };
                }
              }
              const parts = [];
              if (typeof rec.description === "string" && rec.description.trim()) {
                parts.push(cleanHtmlText(rec.description));
              }
              if (typeof rec.qualifications === "string" && rec.qualifications.trim()) {
                parts.push(`Profil recherch\xE9 :
${cleanHtmlText(rec.qualifications)}`);
              }
              if (typeof rec.educationRequirements === "string" && rec.educationRequirements.trim()) {
                parts.push(`Formation : ${cleanHtmlText(rec.educationRequirements)}`);
              } else if (rec.educationRequirements && typeof rec.educationRequirements === "object") {
                const cat = rec.educationRequirements.credentialCategory;
                if (typeof cat === "string" && cat.trim()) parts.push(`Formation : ${cat.trim()}`);
              }
              if (typeof rec.workHours === "string" && rec.workHours.trim()) {
                parts.push(`Horaires : ${rec.workHours.trim()}`);
              }
              bestDesc = parts.join("\n\n").trim();
              if (Array.isArray(rec.skills)) {
                skillsReq = rec.skills.filter((s) => typeof s === "string" && s.trim().length > 0).slice(0, 8).join(", ");
              } else if (typeof rec.skills === "string" && rec.skills.trim()) {
                skillsReq = rec.skills.trim().slice(0, 200);
              }
              const bs = rec.baseSalary;
              const bv = bs && typeof bs === "object" ? bs.value : void 0;
              if (bv && typeof bv === "object") {
                const minV = typeof bv.minValue === "number" ? bv.minValue : Number(bv.minValue || 0);
                const maxV = typeof bv.maxValue === "number" ? bv.maxValue : Number(bv.maxValue || 0);
                const val = typeof bv.value === "number" ? bv.value : Number(bv.value || 0);
                const unitRaw = String(bv.unitText || "").toUpperCase();
                const unit = unitRaw.includes("HOUR") ? "\u20AC/h" : unitRaw.includes("MONTH") ? "\u20AC/mois" : "\u20AC/an";
                if (minV > 0 && maxV > minV) rateVal = `${minV}\u2013${maxV} ${unit}`;
                else if (val > 0 || minV > 0 || maxV > 0) rateVal = `${val || minV || maxV} ${unit}`;
              }
              const exp = rec.experienceRequirements;
              if (exp && typeof exp.monthsOfExperience === "number") {
                const mo = exp.monthsOfExperience;
                experienceReq = mo <= 0 ? "Junior / D\xE9butant accept\xE9" : mo < 18 ? "1+ an d'exp." : `${Math.round(mo / 12)}+ ans d'exp.`;
              }
              const jl = rec.jobLocation;
              const jlObj = Array.isArray(jl) ? jl[0] : jl;
              const addr = jlObj && typeof jlObj === "object" ? jlObj.address : void 0;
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
      }
      if (bestDesc.length >= 120) break;
    }
    if (bestDesc.length >= 40) {
      if (!rateVal) {
        const rm = bestDesc.slice(0, 4e3).match(/(\d[\d\s.,]{1,8}\s*(?:k\s*)?€(?:\s*[-–à]\s*\d[\d\s.,]{1,8}\s*(?:k\s*)?€)?(?:\s*(?:brut|net))?(?:\s*(?:\/|\s*par\s*|\s*de\s*l['’]?)\s*(?:an|mois|jour|heure))?)/i);
        if (rm) rateVal = rm[1].replace(/\s+/g, " ").trim();
      }
      if (rateVal && !/\b(?:brut|net)\b/i.test(rateVal)) {
        const bnM = bestDesc.slice(0, 2500).match(/(?:salaire|r[eé]mun[eé]ration|€)[^.\n]{0,35}\b(brut|net)\b|\b(brut|net)\b[^.\n]{0,20}(?:par\s+(?:an|mois|heure)|\/\s*(?:an|mois|h))/i);
        const bn = (bnM?.[1] || bnM?.[2] || "").toLowerCase();
        if (bn) {
          rateVal = rateVal.includes("\u20AC") ? rateVal.replace(/€/, `\u20AC ${bn}`) : `${rateVal} ${bn}`;
        }
      }
      return {
        details_snippet: bestDesc.slice(0, 12e3),
        skills_req: skillsReq || void 0,
        experience_req: experienceReq || void 0,
        location: refinedLoc || void 0,
        rate: rateVal || void 0
      };
    }
    if (EXPIRED_HTML_RE.test(html.slice(0, 4e4))) {
      return { expired: true };
    }
    const strippedHtml = html.replace(/<(script|style|noscript|svg|nav|header|footer|button)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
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
        hwBlock = endIdx > 0 ? tail.slice(0, endIdx) : tail.slice(0, 2e4);
      }
    }
    const indeedBlock = /indeed\./i.test(offerUrl) ? strippedHtml.match(/<div[^>]*\bid=["']jobDescriptionText["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || "" : "";
    const hwMatch = !hwBlock && !indeedBlock ? strippedHtml.match(/data-truncate-text-target=["']content["'][^>]*>([\s\S]*?)<\/section>/i) || strippedHtml.match(/data-cy=["']jobDescription["'][^>]*>([\s\S]*?)<\/div>/i) : null;
    const mainMatch = hwMatch || strippedHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) || strippedHtml.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) || strippedHtml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    const domText = cleanHtmlText(hwBlock || indeedBlock || (mainMatch ? mainMatch[1] : strippedHtml)).replace(
      /Cr[eé]ez\s+votre\s+compte\s+Hellowork\s+et\s+activez\s+votre\s+alerte[\s\S]*?(?:Stage\s+de\s+lyc[eé]e(?:\s+Postuler)?|Postuler)\b/gi,
      ""
    ).replace(/\s{2,}/g, " ").trim();
    if (EXPIRED_HTML_RE.test(domText.slice(0, 4e3))) {
      return { expired: true };
    }
    if (domText.length >= 120) {
      return {
        details_snippet: domText.slice(0, 12e3)
      };
    }
  } catch {
  }
  return {};
}
__name(enrichOfferOnWorker, "enrichOfferOnWorker");
var index_default = {
  async fetch(req, env, ctx) {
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
          }
          try {
            const n = await db.execute("SELECT 1 FROM network LIMIT 1");
            hasNetwork = n.length > 0;
          } catch {
          }
          return jsonResp(
            {
              city: "Nice",
              metiers: [],
              types: ["freelance", "cdi", "cdd", "local"],
              has_prospects: hasProspects,
              has_network: hasNetwork
            },
            env,
            req
          );
        }
        if (path === "/api/offers") {
          ctx.waitUntil(cleanupOffersInTurso(db));
          const limitParam = url.searchParams.get("limit");
          const limit = limitParam && Number(limitParam) > 0 ? Math.max(Number(limitParam), 1) : 0;
          let offers = [];
          const counts = {
            nouveau: 0,
            sauvegard\u00E9: 0,
            postul\u00E9: 0,
            archiv\u00E9: 0,
            expir\u00E9: 0
          };
          try {
            const orderClause = "FROM offers WHERE COALESCE(status, 'nouveau') != 'rejet\xE9' ORDER BY CASE WHEN COALESCE(status, 'nouveau') = 'expir\xE9' THEN 1 ELSE 0 END ASC, first_seen_at DESC, score DESC" + (limit > 0 ? " LIMIT ?" : "");
            const args = limit > 0 ? [limit] : [];
            const colsWithGeo = "id, url, title, company, location, remote, contract, source, rate, score, summary, metier, city, published, first_seen_at, last_seen_at, status, notes, education, certifications, experience_req, skills_req, details_fetched, latitude, longitude, '' AS details_snippet";
            const colsNoGeo = "id, url, title, company, location, remote, contract, source, rate, score, summary, metier, city, published, first_seen_at, last_seen_at, status, notes, education, certifications, experience_req, skills_req, details_fetched, '' AS details_snippet";
            const [cntRows, offerRows, pRows] = await Promise.all([
              db.execute("SELECT COALESCE(status, 'nouveau') AS st, COUNT(*) AS cnt FROM offers GROUP BY st"),
              db.execute(`SELECT ${colsWithGeo} ${orderClause}`, args).catch(() => db.execute(`SELECT ${colsNoGeo} ${orderClause}`, args)),
              db.execute("SELECT siren, name, status, website, score, sector, size, decision_makers, address, city, latitude, longitude FROM prospects").catch(() => db.execute("SELECT siren, name, status, website, score, sector, size, decision_makers FROM prospects")).catch(() => [])
            ]);
            for (const r of cntRows) {
              const st = String(r.st || "nouveau");
              if (st in counts) counts[st] = Number(r.cnt || 0);
            }
            offers = offerRows;
            if (pRows.length > 0) {
              const byNorm = /* @__PURE__ */ new Map();
              for (const p of pRows) {
                const compact = {
                  siren: p.siren,
                  name: p.name,
                  status: p.status,
                  website: p.website,
                  score: p.score
                };
                if (p.sector) compact.sector = p.sector;
                if (p.size) compact.size = p.size;
                if (p.decision_makers) compact.decision_makers = p.decision_makers;
                if (p.address) compact.address = p.address;
                if (p.city) compact.city = p.city;
                if (p.latitude != null) compact.latitude = p.latitude;
                if (p.longitude != null) compact.longitude = p.longitude;
                const exact = String(p.name || "").trim().toLowerCase();
                if (exact && !byNorm.has(exact)) byNorm.set(exact, compact);
                const norm = normalizeCompanyKey(p.name);
                if (norm && !byNorm.has(norm)) byNorm.set(norm, compact);
              }
              for (const o of offers) {
                const exact = String(o.company || "").trim().toLowerCase();
                const norm = normalizeCompanyKey(o.company);
                const matched = (exact ? byNorm.get(exact) : void 0) || (norm ? byNorm.get(norm) : void 0);
                if (matched) {
                  o.prospect_match = matched;
                }
              }
            }
          } catch {
            offers = [];
          }
          return jsonResp({ offers, total: offers.length, counts }, env, req, 200, "private, max-age=30, stale-while-revalidate=60");
        }
        if (path === "/api/offers/detail") {
          const offerId = Number(url.searchParams.get("id") || 0);
          const offerUrl = (url.searchParams.get("url") || "").trim();
          if (!offerId && !offerUrl) return jsonResp({ error: "id ou url requis" }, env, req, 400);
          const rows = offerId > 0 ? await db.execute("SELECT * FROM offers WHERE id = ? LIMIT 1", [offerId]) : await db.execute("SELECT * FROM offers WHERE url = ? LIMIT 1", [offerUrl]);
          const row = rows[0];
          if (!row) return jsonResp({ error: "Offre introuvable" }, env, req, 404);
          const currSnippet = String(row.details_snippet || "").trim();
          const isPollutedSnippet = /^ajouter l['’]offre/i.test(currSnippet) || /^suivi de candidature\b/i.test(currSnippet) || currSnippet.includes("side-panel#") || currSnippet.includes("pagehide@window") || /nous utilisons des cookies|pr[eé]f[eé]rences de cookies|abonnez-vous [àa] notre flux rss/i.test(currSnippet) || /hellowork\.com/i.test(String(row.url || "")) && /\bvoir\s+plus\s*$/i.test(currSnippet);
          const needsEnrich = !row.details_fetched || currSnippet.length < 250 || isPollutedSnippet;
          const lastSeenMs = Date.parse(String(row.last_seen_at || ""));
          const freshnessAgeMs = /hellowork\.com/i.test(String(row.url || "")) ? 12 * 3600 * 1e3 : 24 * 3600 * 1e3;
          const needsFreshnessCheck = row.status !== "expir\xE9" && Boolean(row.details_fetched) && (Number.isNaN(lastSeenMs) || Date.now() - lastSeenMs > freshnessAgeMs);
          if (row.status !== "expir\xE9" && (needsEnrich || needsFreshnessCheck) && typeof row.url === "string") {
            const extra = await enrichOfferOnWorker(row.url);
            if (extra.expired) {
              row.status = "expir\xE9";
              row.score = 0;
              await db.execute("UPDATE offers SET status = 'expir\xE9', score = 0 WHERE url = ?", [row.url]);
            } else if (!needsEnrich && needsFreshnessCheck && extra.details_snippet) {
              const nowIso = (/* @__PURE__ */ new Date()).toISOString().slice(0, 19);
              row.last_seen_at = nowIso;
              if (extra.location && /\b\d{5}\b/.test(extra.location) && !/\b\d{5}\b/.test(String(row.location || ""))) {
                row.location = extra.location;
              }
              if (extra.rate && !/\b(?:brut|net)\b/i.test(String(row.rate || "")) && /\b(?:brut|net)\b/i.test(extra.rate)) {
                row.rate = extra.rate;
              }
              await db.execute(
                "UPDATE offers SET last_seen_at = ?, location = ?, rate = ? WHERE url = ?",
                [nowIso, String(row.location || ""), String(row.rate || ""), row.url]
              );
            } else if (extra.details_snippet) {
              const currLen = currSnippet.length;
              if (isPollutedSnippet || extra.details_snippet.length > currLen) {
                row.details_snippet = extra.details_snippet;
              }
              if (extra.skills_req && !String(row.skills_req || "").trim()) {
                row.skills_req = extra.skills_req;
              }
              if (extra.experience_req && !String(row.experience_req || "").trim()) {
                row.experience_req = extra.experience_req;
              }
              if (extra.location && !/\b\d{5}\b/.test(String(row.location || ""))) {
                row.location = extra.location;
              }
              const parsed = extractRequirementsFromText(String(row.title || ""), String(row.details_snippet || ""));
              if (parsed.education && !String(row.education || "").trim()) row.education = parsed.education;
              if (parsed.certifications && !String(row.certifications || "").trim()) row.certifications = parsed.certifications;
              if (extra.rate && !String(row.rate || "").trim()) row.rate = extra.rate;
              row.details_fetched = 1;
              await db.execute(
                "UPDATE offers SET details_snippet = ?, details_fetched = 1, skills_req = COALESCE(NULLIF(skills_req, ''), ?), experience_req = COALESCE(NULLIF(experience_req, ''), ?), education = COALESCE(NULLIF(education, ''), ?), certifications = COALESCE(NULLIF(certifications, ''), ?), rate = COALESCE(NULLIF(rate, ''), ?), location = ? WHERE url = ?",
                [String(row.details_snippet || ""), String(row.skills_req || ""), String(row.experience_req || ""), String(row.education || ""), String(row.certifications || ""), String(row.rate || ""), String(row.location || ""), row.url]
              );
            }
          } else if (row.status !== "expir\xE9" && row.details_fetched && currSnippet && (!String(row.education || "").trim() || !String(row.certifications || "").trim())) {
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
          return jsonResp({ offer: row, expired: row.status === "expir\xE9" }, env, req);
        }
        if (path === "/api/prospects") {
          const q = (url.searchParams.get("q") || "").trim().toLowerCase();
          const loc = (url.searchParams.get("loc") || "").trim().toLowerCase();
          const status = (url.searchParams.get("status") || "").trim();
          const minScore = Number(url.searchParams.get("min_score") || 0);
          const hasEmail = url.searchParams.get("has_email") === "1";
          const clauses = ["1=1"];
          const params = [];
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
          let prospects = [];
          try {
            prospects = await db.execute(
              `SELECT * FROM prospects WHERE ${clauses.join(" AND ")} ORDER BY score DESC LIMIT 5000`,
              params
            );
          } catch {
            prospects = [];
          }
          return jsonResp({ prospects }, env, req);
        }
        if (path === "/api/network") {
          const q = (url.searchParams.get("q") || "").trim().toLowerCase();
          const loc = (url.searchParams.get("loc") || "").trim().toLowerCase();
          const status = (url.searchParams.get("status") || "").trim();
          const clauses = ["1=1"];
          const params = [];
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
          let network = [];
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
          const urls = await getState(db, "viewed_offers", []);
          return jsonResp({ urls: Array.isArray(urls) ? urls : [] }, env, req);
        }
        if (path === "/api/push/public-key") {
          if (!env.VAPID_PUBLIC_KEY) {
            return jsonResp({ error: "Cl\xE9 push non configur\xE9e sur le Worker." }, env, req, 503);
          }
          return jsonResp({ publicKey: env.VAPID_PUBLIC_KEY }, env, req);
        }
        if (path === "/api/company-logo") {
          return new Response(null, { status: 404, headers: corsHeaders(env, req) });
        }
      }
      if (req.method === "POST") {
        const body = await readJsonBody(req);
        if (path === "/api/offers/update") {
          const offerUrl = String(body.url || "");
          if (!offerUrl) return jsonResp({ error: "url requise" }, env, req, 400);
          const sets = [];
          const params = [];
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
          await db.execute("UPDATE offers SET status = 'rejet\xE9' WHERE url = ?", [offerUrl]);
          const dismissedRows = await db.execute("SELECT title, company FROM offers WHERE url = ? LIMIT 1", [offerUrl]);
          const dTitle = String(dismissedRows[0]?.title || "").trim().toLowerCase();
          const dComp = String(dismissedRows[0]?.company || "").trim().toLowerCase();
          if (dTitle && dComp) {
            await db.execute(
              "UPDATE offers SET status = 'rejet\xE9' WHERE lower(trim(COALESCE(title,''))) = ? AND lower(trim(COALESCE(company,''))) = ? AND COALESCE(status,'nouveau') != 'rejet\xE9'",
              [dTitle, dComp]
            );
          } else if (dTitle) {
            await db.execute(
              "UPDATE offers SET status = 'rejet\xE9' WHERE lower(trim(COALESCE(title,''))) = ? AND COALESCE(status,'nouveau') != 'rejet\xE9'",
              [dTitle]
            );
          }
          const recs = await getState(db, "recommendations", DEFAULT_RECS);
          const company = String(body.company || "").trim();
          const keyword = String(body.keyword || "").trim();
          if (company && !recs.disliked_companies.includes(company)) {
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
            rejected_at: (/* @__PURE__ */ new Date()).toISOString()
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
          const body2 = await req.json().catch(() => ({}));
          const existing = await getState(db, "viewed_offers", []);
          const current = Array.isArray(existing) ? existing : [];
          const incoming = Array.isArray(body2.urls) ? body2.urls.filter((u) => typeof u === "string" && u.length > 0) : typeof body2.url === "string" && body2.url.length > 0 ? [body2.url] : [];
          const merged = Array.from(/* @__PURE__ */ new Set([...current, ...incoming])).slice(-5e3);
          await setState(db, "viewed_offers", merged);
          return jsonResp({ ok: true, urls: merged }, env, req);
        }
        if (path === "/api/settings/notifications" || path === "/api/settings/profile" || path === "/api/settings/alerts") {
          const settings = await getState(db, "user_settings", DEFAULT_SETTINGS);
          if (path === "/api/settings/notifications") {
            settings.notifications = { ...settings.notifications, ...body.notifications || body };
          } else if (path === "/api/settings/profile") {
            settings.profile = { ...settings.profile, ...body.profile || body };
          } else {
            settings.alerts = Array.isArray(body.alerts) ? body.alerts : settings.alerts;
          }
          await setState(db, "user_settings", settings);
          return jsonResp({ ok: true, settings }, env, req);
        }
        if (path === "/api/prospects/update") {
          const siren = String(body.siren || "");
          if (!siren) return jsonResp({ error: "siren requis" }, env, req, 400);
          const sets = [];
          const params = [];
          for (const k of ["status", "notes", "next_action_at", "relances"]) {
            if (body[k] !== void 0) {
              sets.push(`${k} = ?`);
              params.push(body[k]);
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
            "UPDATE prospects SET status = 'contact\xE9', relances = COALESCE(relances, 0) + 1 WHERE siren = ?",
            [siren]
          );
          const rows = await db.execute("SELECT * FROM prospects WHERE siren = ? LIMIT 1", [siren]);
          return jsonResp(rows[0] || { ok: true }, env, req);
        }
        if (path === "/api/network/update") {
          const linkedinUrl = String(body.linkedin_url || "");
          if (!linkedinUrl) return jsonResp({ error: "linkedin_url requis" }, env, req, 400);
          const sets = [];
          const params = [];
          for (const k of ["status", "notes"]) {
            if (body[k] !== void 0) {
              sets.push(`${k} = ?`);
              params.push(body[k]);
            }
          }
          if (sets.length) {
            params.push(linkedinUrl);
            await db.execute(`UPDATE network SET ${sets.join(", ")} WHERE linkedin_url = ?`, params);
          }
          return jsonResp({ ok: true }, env, req);
        }
        if (path === "/api/push/subscribe") {
          const subs = await getState(db, "push_subscriptions", []);
          const endpoint = String(body.endpoint || "");
          if (endpoint && !subs.some((s) => s.endpoint === endpoint)) {
            subs.push(body);
            await setState(db, "push_subscriptions", subs);
          }
          return jsonResp({ ok: true }, env, req);
        }
        if (path === "/api/push/unsubscribe") {
          const subs = await getState(db, "push_subscriptions", []);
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
            return jsonResp({ error: "Cl\xE9s VAPID non configur\xE9es sur le Worker." }, env, req, 503);
          }
          const subs = await getState(db, "push_subscriptions", []);
          if (subs.length === 0) {
            return jsonResp(
              { error: "Aucun appareil abonn\xE9. R\xE9activez les notifications sur ce navigateur.", sent: 0, failed: 0 },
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
              data: { url: siteUrl }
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
                error: "Aucun abonnement push n'a re\xE7u la notification.",
                sent: result.sent,
                failed: result.failed,
                errors: result.errors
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
            return jsonResp({ error: "EMAIL_API_KEY et EMAIL_FROM non configur\xE9s sur le Worker." }, env, req, 503);
          }
          const siteUrl = (env.SITE_URL || "https://wizyxgh.github.io/Prospections/").replace(/\/+$/, "/");
          const mailRes = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              from: emailFrom,
              to: [recipient],
              subject: "Prospections \xB7 E-mail de test",
              text: `Les alertes par e-mail de Prospections fonctionnent.

Ouvrir Prospections : ${siteUrl}`,
              html: `<p>Les alertes par e-mail de <strong>Prospections</strong> fonctionnent.</p><p><a href="${siteUrl}">Ouvrir Prospections</a></p>`
            })
          });
          if (!mailRes.ok) {
            const errTxt = await mailRes.text().catch(() => "");
            return jsonResp({ error: `Resend HTTP ${mailRes.status}: ${errTxt.slice(0, 200)}` }, env, req, 502);
          }
          const mailData = await mailRes.json().catch(() => ({}));
          return jsonResp({ sent: true, id: mailData.id || "" }, env, req);
        }
      }
      return jsonResp({ error: "Route introuvable" }, env, req, 404);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erreur interne";
      return jsonResp({ error: msg }, env, req, 500);
    }
  },
  async scheduled(_event, env, _ctx) {
    const token = (env.GITHUB_DISPATCH_TOKEN || "").trim();
    const repoId = (env.GITHUB_REPOSITORY_ID || "1384992925").trim();
    if (!token || !repoId) {
      console.log("scheduled: GITHUB_DISPATCH_TOKEN absent, r\xE9veil collecte ignor\xE9.");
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
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ ref: "master" })
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      console.error(`scheduled: dispatch collect.yml HTTP ${res.status}: ${txt.slice(0, 200)}`);
    } else {
      console.log("scheduled: dispatch collect.yml OK");
    }
  }
};
export {
  index_default as default
};
//# sourceMappingURL=index.js.map
