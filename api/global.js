const crypto = require("crypto");

// Vercel Serverless Encrypted Relay (ECDH P-256 + HKDF-SHA256 + AES-256-GCM)
// Secrets are read strictly from environment variables and NEVER hardcoded or sent to the client.

const HANDSHAKE_TTL_MS = 60 * 1000;
const TICKET_AAD = Buffer.from("vt-relay-ticket-v1", "utf8");
const HKDF_INFO = Buffer.from("vt-ecdh-aes256gcm-v1", "utf8");

function getTransportKey() {
  const secret = String(process.env.TRANSPORT_SECRET || process.env.ORACLE_API_KEY || "").trim();
  if (!secret) {
    throw new Error("TRANSPORT_SECRET or ORACLE_API_KEY must be configured in environment variables.");
  }
  return crypto.createHash("sha256").update(`vt-ticket-wrap::${secret}`, "utf8").digest();
}

function sealTicket(payloadObj) {
  const key = getTransportKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(TICKET_AAD);
  const pt = Buffer.from(JSON.stringify(payloadObj), "utf8");
  const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString("base64url");
}

function unsealTicket(ticketB64) {
  const raw = Buffer.from(String(ticketB64 || ""), "base64url");
  if (raw.length < 12 + 16 + 2) throw new Error("Invalid handshake ticket");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ct = raw.subarray(28);
  const key = getTransportKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(TICKET_AAD);
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return JSON.parse(pt.toString("utf8"));
}

function deriveSharedAesKey(serverPrivJwk, clientPubJwk, ticketStr) {
  const privKey = crypto.createPrivateKey({ key: serverPrivJwk, format: "jwk" });
  const pubKey = crypto.createPublicKey({ key: clientPubJwk, format: "jwk" });
  const sharedSecret = crypto.diffieHellman({ privateKey: privKey, publicKey: pubKey });
  const salt = crypto.createHash("sha256").update(String(ticketStr), "utf8").digest();
  const derived = crypto.hkdfSync("sha256", sharedSecret, salt, HKDF_INFO, 32);
  return Buffer.from(derived);
}

function aesGcmEncrypt(aesKey, obj, aadStr) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", aesKey, iv);
  if (aadStr) cipher.setAAD(Buffer.from(aadStr, "utf8"));
  const pt = Buffer.from(JSON.stringify(obj), "utf8");
  const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    ciphertext: Buffer.concat([ct, tag]).toString("base64"),
  };
}

function aesGcmDecrypt(aesKey, ivB64, ciphertextB64, aadStr) {
  const iv = Buffer.from(String(ivB64 || ""), "base64");
  const combined = Buffer.from(String(ciphertextB64 || ""), "base64");
  if (iv.length !== 12 || combined.length < 17) {
    throw new Error("Malformed encrypted envelope");
  }
  const ct = combined.subarray(0, combined.length - 16);
  const tag = combined.subarray(combined.length - 16);
  const decipher = crypto.createDecipheriv("aes-256-gcm", aesKey, iv);
  if (aadStr) decipher.setAAD(Buffer.from(aadStr, "utf8"));
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return JSON.parse(pt.toString("utf8"));
}

async function readJsonBody(req, maxBytes = 32768) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8").trim();
      resolve(text ? JSON.parse(text) : {});
    });
    req.on("error", reject);
  });
}

function sendJson(res, statusCode, obj) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.end(JSON.stringify(obj));
}

module.exports = async function handler(req, res) {
  const oracleBase = String(process.env.ORACLE_BASE_URL || "").trim().replace(/\/+$/, "");
  const oracleKey = String(process.env.ORACLE_API_KEY || "").trim();

  if (!oracleBase || !oracleKey) {
    return sendJson(res, 500, {
      status: "ERROR",
      message: "Inference relay is not configured. Set ORACLE_BASE_URL and ORACLE_API_KEY in environment variables.",
    });
  }

  // Step 1: Ephemeral ECDH P-256 Handshake
  if (req.method === "GET") {
    const isHandshake =
      (req.query && req.query.handshake === "1") ||
      (req.url && req.url.includes("handshake=1"));
    if (!isHandshake) {
      return sendJson(res, 400, {
        status: "ERROR",
        message: "Encrypted handshake or POST envelope required.",
      });
    }

    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    const serverPubJwk = publicKey.export({ format: "jwk" });
    const serverPrivJwk = privateKey.export({ format: "jwk" });
    const ticket = sealTicket({
      priv: serverPrivJwk,
      exp: Date.now() + HANDSHAKE_TTL_MS,
      nonce: crypto.randomBytes(12).toString("hex"),
    });

    return sendJson(res, 200, {
      status: "SUCCESS",
      alg: "ECDH-P256-HKDF-AES256GCM",
      serverPublicKey: serverPubJwk,
      ticket,
      expiresInMs: HANDSHAKE_TTL_MS,
    });
  }

  if (req.method !== "POST") {
    return sendJson(res, 405, { status: "ERROR", message: "Method not allowed" });
  }

  // Step 2: Decrypt ECDH + AES-256-GCM Request Envelope
  let envelope;
  try {
    envelope = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { status: "ERROR", message: "Invalid JSON envelope." });
  }

  const { clientPublicKey, ticket, iv, ciphertext } = envelope || {};
  if (!clientPublicKey || !ticket || !iv || !ciphertext) {
    return sendJson(res, 400, { status: "ERROR", message: "Missing encrypted request envelope fields." });
  }

  let sharedKey;
  let requestPayload;
  try {
    const sealed = unsealTicket(ticket);
    if (!sealed || !sealed.priv || !sealed.exp || Date.now() > sealed.exp) {
      return sendJson(res, 401, { status: "ERROR", message: "Expired encryption handshake. Please retry." });
    }
    sharedKey = deriveSharedAesKey(sealed.priv, clientPublicKey, ticket);
    requestPayload = aesGcmDecrypt(sharedKey, iv, ciphertext, `req:${ticket}`);
  } catch {
    return sendJson(res, 400, { status: "ERROR", message: "Failed to decrypt or authenticate request payload." });
  }

  const ts = Number(requestPayload && requestPayload.ts);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > HANDSHAKE_TTL_MS) {
    return sendJson(res, 401, { status: "ERROR", message: "Stale encrypted request timestamp." });
  }

  const rawSymbol = String((requestPayload && requestPayload.symbol) || "")
    .trim()
    .toUpperCase()
    .replace(/\.(NS|BO)$/, "");

  if (!rawSymbol || !/^[A-Z0-9&._-]{1,24}$/.test(rawSymbol)) {
    const errEnv = aesGcmEncrypt(sharedKey, { status: "ERROR", message: "Invalid stock symbol." }, `res:${ticket}`);
    return sendJson(res, 400, { status: "ERROR", encrypted: true, ...errEnv });
  }

  // Step 3: Forward server-to-server using ORACLE_API_KEY from environment ONLY
  const targetUrl = `${oracleBase}/strategies/api/global/${encodeURIComponent(rawSymbol)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  try {
    const upstream = await fetch(targetUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${oracleKey}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    const text = await upstream.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }

    const responseObj = parsed || { status: "ERROR", message: `Upstream returned ${upstream.status}` };
    const encryptedResponse = aesGcmEncrypt(sharedKey, responseObj, `res:${ticket}`);

    return sendJson(res, upstream.status, {
      encrypted: true,
      alg: "AES-256-GCM",
      ...encryptedResponse,
    });
  } catch {
    clearTimeout(timer);
    const encryptedErr = aesGcmEncrypt(
      sharedKey,
      { status: "ERROR", message: "Could not reach inference server." },
      `res:${ticket}`
    );
    return sendJson(res, 502, {
      encrypted: true,
      alg: "AES-256-GCM",
      ...encryptedErr,
    });
  }
};
