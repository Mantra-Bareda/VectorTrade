const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const config = require("./config");
const {
  hashPassword,
  verifyPassword,
  hashIp,
  getIstDateString,
  getIstNextMidnightIso,
} = require("./crypto_utils");

const STORE_FILE = path.join(process.cwd(), "data", "runtime_store.json");

function getMemoryFallback() {
  if (!globalThis.__vtRuntimeStore) {
    globalThis.__vtRuntimeStore = {
      users: {}, // username -> userRecord
      emails: {}, // email -> username
      ipDaily: {}, // `${ipHash}:${dateIst}` -> { count, updatedAt }
      userMinute: {}, // userId -> [timestamps]
    };
  }
  return globalThis.__vtRuntimeStore;
}

function canUseFileStore() {
  return process.env.VERCEL !== "1" && !process.env.AWS_LAMBDA_FUNCTION_NAME;
}

function readFileStore() {
  const fallback = getMemoryFallback();
  if (!canUseFileStore()) return fallback;
  try {
    if (!fs.existsSync(STORE_FILE)) {
      fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
      fs.writeFileSync(STORE_FILE, JSON.stringify(fallback, null, 2), "utf8");
      return fallback;
    }
    const raw = fs.readFileSync(STORE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return {
      users: parsed.users || {},
      emails: parsed.emails || {},
      ipDaily: parsed.ipDaily || {},
      userMinute: parsed.userMinute || {},
    };
  } catch {
    return fallback;
  }
}

function writeFileStore(state) {
  globalThis.__vtRuntimeStore = state;
  if (!canUseFileStore()) return;
  try {
    fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
    const tmp = `${STORE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmp, STORE_FILE);
  } catch {
    // Keep memory store up to date even if disk is read-only
  }
}

async function upstashCmd(args) {
  const res = await fetch(config.upstashUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.upstashToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  if (!res.ok) {
    throw new Error(`Upstash HTTP ${res.status}`);
  }
  const data = await res.json();
  return data.result;
}

function hasUpstash() {
  return Boolean(config.upstashUrl && config.upstashToken);
}

// ============================================================================
// USER AUTHENTICATION STORE
// ============================================================================

function sanitizeUser(record) {
  if (!record) return null;
  return {
    id: record.id,
    name: record.name,
    username: record.username,
    email: record.email,
    createdAt: record.createdAt,
  };
}

async function registerUser({ name, username, email, password }) {
  const cleanName = String(name || "").trim();
  const cleanUsername = String(username || "").trim().toLowerCase();
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPass = String(password || "");

  if (cleanName.length < 2 || cleanName.length > 60) {
    return { ok: false, status: 400, message: "Full name must be between 2 and 60 characters." };
  }
  if (!/^[a-z0-9_.-]{3,24}$/.test(cleanUsername)) {
    return {
      ok: false,
      status: 400,
      message: "Username must be 3-24 characters using letters, numbers, '.', '_', or '-'.",
    };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, status: 400, message: "Please enter a valid email address." };
  }
  if (cleanPass.length < 6 || cleanPass.length > 128) {
    return { ok: false, status: 400, message: "Password must be at least 6 characters long." };
  }

  const record = {
    id: `usr_${crypto.randomBytes(8).toString("hex")}`,
    name: cleanName,
    username: cleanUsername,
    email: cleanEmail,
    passwordHash: hashPassword(cleanPass),
    createdAt: new Date().toISOString(),
  };

  if (hasUpstash()) {
    const existingU = await upstashCmd(["GET", `vt:user:u:${cleanUsername}`]);
    if (existingU) return { ok: false, status: 409, message: "That username is already taken." };
    const existingE = await upstashCmd(["GET", `vt:user:e:${cleanEmail}`]);
    if (existingE) return { ok: false, status: 409, message: "An account with this email already exists." };
    await upstashCmd(["SET", `vt:user:u:${cleanUsername}`, JSON.stringify(record)]);
    await upstashCmd(["SET", `vt:user:e:${cleanEmail}`, cleanUsername]);
    return { ok: true, user: sanitizeUser(record) };
  }

  const store = readFileStore();
  if (store.users[cleanUsername]) {
    return { ok: false, status: 409, message: "That username is already taken." };
  }
  if (store.emails[cleanEmail]) {
    return { ok: false, status: 409, message: "An account with this email already exists." };
  }
  store.users[cleanUsername] = record;
  store.emails[cleanEmail] = cleanUsername;
  writeFileStore(store);
  return { ok: true, user: sanitizeUser(record) };
}

async function authenticateUser({ identifier, password }) {
  const cleanId = String(identifier || "").trim().toLowerCase();
  const cleanPass = String(password || "");
  if (!cleanId || !cleanPass) return null;

  if (hasUpstash()) {
    let uname = cleanId;
    if (cleanId.includes("@")) {
      const mapped = await upstashCmd(["GET", `vt:user:e:${cleanId}`]);
      if (!mapped) return null;
      uname = mapped;
    }
    const raw = await upstashCmd(["GET", `vt:user:u:${uname}`]);
    if (!raw) return null;
    const record = JSON.parse(raw);
    if (!verifyPassword(cleanPass, record.passwordHash)) return null;
    return sanitizeUser(record);
  }

  const store = readFileStore();
  let uname = cleanId;
  if (cleanId.includes("@")) {
    uname = store.emails[cleanId];
    if (!uname) return null;
  }
  const record = store.users[uname];
  if (!record || !verifyPassword(cleanPass, record.passwordHash)) return null;
  return sanitizeUser(record);
}

// ============================================================================
// IP DAILY RATE LIMITER (ANONYMOUS: 1 STOCK / DAY PER IP)
// ============================================================================

async function getIpQuota(ip, cookieUsedCount = 0) {
  const dateIst = getIstDateString();
  const key = `${hashIp(ip)}:${dateIst}`;
  const limit = config.anonymousDailyLimit;
  let storeCount = 0;

  if (hasUpstash()) {
    const val = await upstashCmd(["GET", `vt:ip:${key}`]);
    storeCount = Number(val || 0);
  } else {
    const store = readFileStore();
    storeCount = Number((store.ipDaily[key] && store.ipDaily[key].count) || 0);
  }

  const used = Math.max(storeCount, Number(cookieUsedCount || 0));
  return {
    tier: "anonymous",
    limit,
    used: Math.min(used, limit),
    remaining: Math.max(0, limit - used),
    windowLabel: "per day (per IP)",
    dateIst,
    resetAt: getIstNextMidnightIso(),
  };
}

async function consumeIpQuota(ip, cookieUsedCount = 0) {
  const current = await getIpQuota(ip, cookieUsedCount);
  if (current.remaining <= 0) {
    return { allowed: false, ...current };
  }

  const key = `${hashIp(ip)}:${current.dateIst}`;
  const nextUsed = current.used + 1;

  if (hasUpstash()) {
    const newCount = Number(await upstashCmd(["INCR", `vt:ip:${key}`]));
    await upstashCmd(["EXPIRE", `vt:ip:${key}`, 60 * 60 * 30]);
    if (newCount > config.anonymousDailyLimit) {
      return {
        allowed: false,
        tier: "anonymous",
        limit: config.anonymousDailyLimit,
        used: config.anonymousDailyLimit,
        remaining: 0,
        windowLabel: "per day (per IP)",
        dateIst: current.dateIst,
        resetAt: current.resetAt,
      };
    }
  } else {
    const store = readFileStore();
    // Prune stale dates
    for (const k of Object.keys(store.ipDaily)) {
      if (!k.endsWith(`:${current.dateIst}`)) delete store.ipDaily[k];
    }
    store.ipDaily[key] = { count: nextUsed, updatedAt: Date.now() };
    writeFileStore(store);
  }

  return {
    allowed: true,
    tier: "anonymous",
    limit: config.anonymousDailyLimit,
    used: nextUsed,
    remaining: Math.max(0, config.anonymousDailyLimit - nextUsed),
    windowLabel: "per day (per IP)",
    dateIst: current.dateIst,
    resetAt: current.resetAt,
  };
}

async function refundIpQuota(ip) {
  const dateIst = getIstDateString();
  const key = `${hashIp(ip)}:${dateIst}`;
  if (hasUpstash()) {
    const val = Number((await upstashCmd(["GET", `vt:ip:${key}`])) || 0);
    if (val > 0) await upstashCmd(["DECR", `vt:ip:${key}`]);
    return;
  }
  const store = readFileStore();
  if (store.ipDaily[key] && store.ipDaily[key].count > 0) {
    store.ipDaily[key].count -= 1;
    writeFileStore(store);
  }
}

// ============================================================================
// AUTHENTICATED USER RATE LIMITER (3 STOCKS / MINUTE PER USER)
// ============================================================================

function computeSlidingWindow(timestamps, nowMs = Date.now()) {
  const cutoff = nowMs - config.userWindowMs;
  const active = (Array.isArray(timestamps) ? timestamps : []).filter((t) => typeof t === "number" && t > cutoff);
  const limit = config.userMinuteLimit;
  const used = active.length;
  const remaining = Math.max(0, limit - used);
  let retryAfterSeconds = 0;
  if (remaining === 0 && active.length > 0) {
    const oldest = Math.min(...active);
    retryAfterSeconds = Math.max(1, Math.ceil((oldest + config.userWindowMs - nowMs) / 1000));
  }
  return { active, used, limit, remaining, retryAfterSeconds };
}

async function getUserQuota(userId) {
  const nowMs = Date.now();
  let list = [];
  if (hasUpstash()) {
    const raw = await upstashCmd(["GET", `vt:rl:${userId}`]);
    list = raw ? JSON.parse(raw) : [];
  } else {
    const store = readFileStore();
    list = store.userMinute[userId] || [];
  }
  const stats = computeSlidingWindow(list, nowMs);
  return {
    tier: "authenticated",
    limit: stats.limit,
    used: stats.used,
    remaining: stats.remaining,
    retryAfterSeconds: stats.retryAfterSeconds,
    windowLabel: "per minute",
  };
}

async function consumeUserQuota(userId) {
  const nowMs = Date.now();
  if (hasUpstash()) {
    const raw = await upstashCmd(["GET", `vt:rl:${userId}`]);
    const list = raw ? JSON.parse(raw) : [];
    const stats = computeSlidingWindow(list, nowMs);
    if (stats.remaining <= 0) {
      return {
        allowed: false,
        tier: "authenticated",
        limit: stats.limit,
        used: stats.used,
        remaining: 0,
        retryAfterSeconds: stats.retryAfterSeconds,
        windowLabel: "per minute",
      };
    }
    const updated = [...stats.active, nowMs];
    await upstashCmd(["SET", `vt:rl:${userId}`, JSON.stringify(updated), "EX", 120]);
    return {
      allowed: true,
      tier: "authenticated",
      limit: stats.limit,
      used: updated.length,
      remaining: Math.max(0, stats.limit - updated.length),
      retryAfterSeconds: 0,
      windowLabel: "per minute",
    };
  }

  const store = readFileStore();
  const list = store.userMinute[userId] || [];
  const stats = computeSlidingWindow(list, nowMs);
  if (stats.remaining <= 0) {
    return {
      allowed: false,
      tier: "authenticated",
      limit: stats.limit,
      used: stats.used,
      remaining: 0,
      retryAfterSeconds: stats.retryAfterSeconds,
      windowLabel: "per minute",
    };
  }
  const updated = [...stats.active, nowMs];
  store.userMinute[userId] = updated;
  writeFileStore(store);
  return {
    allowed: true,
    tier: "authenticated",
    limit: stats.limit,
    used: updated.length,
    remaining: Math.max(0, stats.limit - updated.length),
    retryAfterSeconds: 0,
    windowLabel: "per minute",
  };
}

async function refundUserQuota(userId) {
  if (hasUpstash()) {
    const raw = await upstashCmd(["GET", `vt:rl:${userId}`]);
    const list = raw ? JSON.parse(raw) : [];
    if (list.length > 0) {
      list.pop();
      await upstashCmd(["SET", `vt:rl:${userId}`, JSON.stringify(list), "EX", 120]);
    }
    return;
  }
  const store = readFileStore();
  const list = store.userMinute[userId] || [];
  if (list.length > 0) {
    list.pop();
    store.userMinute[userId] = list;
    writeFileStore(store);
  }
}

module.exports = {
  registerUser,
  authenticateUser,
  getIpQuota,
  consumeIpQuota,
  refundIpQuota,
  getUserQuota,
  consumeUserQuota,
  refundUserQuota,
};
