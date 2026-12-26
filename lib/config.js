const fs = require("fs");
const path = require("path");

function loadDotEnv() {
  const envPath = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const config = {
  port: Number(process.env.PORT || 3000),
  oracleBaseUrl: String(process.env.ORACLE_BASE_URL || "http://130.210.73.64:8080").replace(/\/+$/, ""),
  oracleApiKey: String(process.env.ORACLE_API_KEY || "").trim(),
  sessionSecret: String(process.env.SESSION_SECRET || "vectortrade-dev-session-secret-change-in-prod").trim(),
  upstashUrl: String(process.env.UPSTASH_REDIS_REST_URL || "").trim().replace(/\/+$/, ""),
  upstashToken: String(process.env.UPSTASH_REDIS_REST_TOKEN || "").trim(),
  anonymousDailyLimit: 1,
  userMinuteLimit: 3,
  userWindowMs: 60 * 1000,
  sessionCookieName: "vt_public_session",
  anonQuotaCookieName: "vt_anon_quota",
  sessionMaxAgeSec: 60 * 60 * 24 * 7, // 7 days
};

module.exports = config;
