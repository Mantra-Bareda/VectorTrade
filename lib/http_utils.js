const config = require("./config");
const { verifyToken, hashIp, getIstDateString } = require("./crypto_utils");

function parseCookies(req) {
  const header = (req.headers && req.headers.cookie) || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req) {
  const proto = (req.headers && req.headers["x-forwarded-proto"]) || "";
  if (String(proto).toLowerCase().includes("https")) return true;
  return Boolean(req.socket && req.socket.encrypted);
}

function serializeCookie(name, value, { maxAge, httpOnly = true, path = "/", sameSite = "Lax", secure = false } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `SameSite=${sameSite}`];
  if (typeof maxAge === "number") parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  if (httpOnly) parts.push("HttpOnly");
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function appendSetCookie(res, cookieStr) {
  const existing = res.getHeader("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", [cookieStr]);
  } else if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing, cookieStr]);
  } else {
    res.setHeader("Set-Cookie", [existing, cookieStr]);
  }
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v !== undefined && v !== null) res.setHeader(k, String(v));
  }
  res.end(body);
}

async function readJsonBody(req, maxBytes = 65536) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function getSessionUser(req) {
  const cookies = parseCookies(req);
  const raw = cookies[config.sessionCookieName];
  if (!raw) return null;
  const payload = verifyToken(raw);
  if (!payload || !payload.uid || !payload.username) return null;
  return {
    id: payload.uid,
    username: payload.username,
    name: payload.name || payload.username,
    email: payload.email || "",
  };
}

function getAnonCookieCount(req, ip) {
  const cookies = parseCookies(req);
  const raw = cookies[config.anonQuotaCookieName];
  if (!raw) return 0;
  const parsed = verifyToken(raw);
  if (!parsed) return 0;
  if (parsed.dateIst !== getIstDateString() || parsed.ipHash !== hashIp(ip)) return 0;
  return Number(parsed.count || 0);
}

module.exports = {
  parseCookies,
  isHttpsRequest,
  serializeCookie,
  appendSetCookie,
  sendJson,
  readJsonBody,
  getSessionUser,
  getAnonCookieCount,
};
