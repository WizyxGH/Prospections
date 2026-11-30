export interface PushSubscriptionRecord {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

function b64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64UrlDecode(str: string): Uint8Array {
  const norm = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm + "=".repeat((4 - (norm.length % 4)) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function parsePemToDer(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  const bin = atob(clean);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

async function importVapidPrivateKey(pem: string): Promise<CryptoKey> {
  // PKCS8 or SEC1 EC private key -> try pkcs8 first (py_vapid outputs PKCS8 or SEC1; handle SEC1 by wrapping if needed)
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
    // Wrap SEC1 P-256 EC private key (if py_vapid wrote SEC1) into PKCS8
    const sec1 = new Uint8Array(der);
    let privOctet: Uint8Array | null = null;
    for (let i = 0; i < sec1.length - 34; i += 1) {
      if (sec1[i] === 0x04 && sec1[i + 1] === 0x20) {
        privOctet = sec1.slice(i + 2, i + 34);
        break;
      }
    }
    if (!privOctet) throw new Error("Clé privée VAPID invalide");
    // Minimal PKCS8 P-256 wrapper (RFC 5915 -> PKCS8)
    const pkcs8Header = new Uint8Array([
      0x30, 0x41, 0x02, 0x01, 0x00, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
      0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x04, 0x27, 0x30, 0x25, 0x02, 0x01,
      0x01, 0x04, 0x20,
    ]);
    const pkcs8 = concatBytes(pkcs8Header, privOctet);
    return await crypto.subtle.importKey(
      "pkcs8",
      pkcs8.buffer as ArrayBuffer,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"]
    );
  }
}

async function signVapidJwt(endpoint: string, privKey: CryptoKey): Promise<string> {
  const aud = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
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

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey("raw", ikm.buffer as ArrayBuffer, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: salt.buffer as ArrayBuffer, info: info.buffer as ArrayBuffer },
    baseKey,
    length * 8
  );
  return new Uint8Array(bits);
}

async function encryptWebPushPayload(sub: PushSubscriptionRecord, payloadBytes: Uint8Array): Promise<Uint8Array> {
  const clientPubBytes = b64UrlDecode(sub.keys.p256dh);
  const authSecret = b64UrlDecode(sub.keys.auth);

  const clientPubKey = await crypto.subtle.importKey(
    "raw",
    clientPubBytes.buffer as ArrayBuffer,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const serverKeys = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  )) as CryptoKeyPair;
  const serverPubRaw = new Uint8Array((await crypto.subtle.exportKey("raw", serverKeys.publicKey)) as ArrayBuffer);
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: clientPubKey } as unknown as Parameters<typeof crypto.subtle.deriveBits>[0],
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

  const aesKey = await crypto.subtle.importKey("raw", cek.buffer as ArrayBuffer, "AES-GCM", false, ["encrypt"]);
  const padded = concatBytes(payloadBytes, new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce.buffer as ArrayBuffer }, aesKey, padded.buffer as ArrayBuffer)
  );

  // RFC 8291 header: salt (16) + rs (4, 4096) + idlen (1, 65) + serverPubRaw (65)
  const header = new Uint8Array(16 + 4 + 1 + serverPubRaw.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = serverPubRaw.length;
  header.set(serverPubRaw, 21);

  return concatBytes(header, ciphertext);
}

export async function sendWebPushBatch(
  subscriptions: PushSubscriptionRecord[],
  payload: Record<string, unknown>,
  vapidPublicKey: string,
  vapidPrivatePem: string
): Promise<{ sent: number; expired: number; failed: number; errors: string[]; remaining: PushSubscriptionRecord[] }> {
  const privKey = await importVapidPrivateKey(vapidPrivatePem);
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  let sent = 0;
  let expired = 0;
  let failed = 0;
  const errors: string[] = [];
  const remaining: PushSubscriptionRecord[] = [];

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
          TTL: "86400",
        },
        body: body.buffer as ArrayBuffer,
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
