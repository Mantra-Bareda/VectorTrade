const crypto = require("crypto");
const config = require("./config");

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signToken(payloadObj) {
  const json = JSON.stringify(payloadObj);
  const body = Buffer.from(json, "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", config.sessionSecret)
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const dotIdx = token.lastIndexOf(".");
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!body || !sig) return null;
  const expectedSig = crypto
    .createHmac("sha256", config.sessionSecret)
    .update(body)
    .digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (data && data.exp && Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function normalizeIp(rawIp) {
  let ip = String(rawIp || "").trim();
  if (!ip) return "127.0.0.1";
  if (ip.includes(",")) {
    ip = ip.split(",")[0].trim();
  }
  if (ip.startsWith("::ffff:")) {
    ip = ip.slice(7);
  }
  if (ip === "::1") return "127.0.0.1";
  return ip;
}

function getClientIp(req) {
  const headers = req.headers || {};
  const cfIp = headers["cf-connecting-ip"];
  if (cfIp) return normalizeIp(cfIp);
  const xff = headers["x-forwarded-for"];
  if (xff) return normalizeIp(xff);
  const realIp = headers["x-real-ip"];
  if (realIp) return normalizeIp(realIp);
  const socketIp = req.socket && req.socket.remoteAddress;
  return normalizeIp(socketIp);
}

function hashIp(ip) {
  return crypto.createHmac("sha256", config.sessionSecret).update(`ip:${ip}`).digest("hex").slice(0, 24);
}

function getIstDateString(nowMs = Date.now()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date(nowMs)); // YYYY-MM-DD
}

function getIstNextMidnightIso(nowMs = Date.now()) {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(nowMs + istOffsetMs);
  const nextMidnightUtcMs =
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + 1, 0, 0, 0) - istOffsetMs;
  return new Date(nextMidnightUtcMs).toISOString();
}

module.exports = {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  normalizeIp,
  getClientIp,
  hashIp,
  getIstDateString,
  getIstNextMidnightIso,
};
