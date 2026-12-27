(function () {
  const CFG = window.VECTORTRADE_CONFIG;

  const KEYS = {
    PENDING_SYMBOL: "vt_pending_symbol",
    HISTORY: "vt_session_history",
    USERS: "vt_users_v1",
    SESSION: "vt_active_session_v1",
    IP_QUOTA: "vt_ip_quota_v1",
    USER_RL: "vt_user_rl_v1",
    CACHED_IP: "vt_detected_ip_v1",
  };

  let cachedStocks = null;
  let memoryIp = null;

  // =========================================================================
  // TIMEZONE & CRYPTO HELPERS
  // =========================================================================

  function getIstDateString(nowMs = Date.now()) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(nowMs));
  }

  function randomHex(bytesLen = 16) {
    const arr = new Uint8Array(bytesLen);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function hashPassword(password, salt) {
    const data = new TextEncoder().encode(`${salt}:${password}`);
    const buf = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function readJsonStorage(storage, key, fallback) {
    try {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJsonStorage(storage, key, value) {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch {}
  }

  // =========================================================================
  // VISITOR IP DETECTION (FOR ANONYMOUS 1/DAY PER IP RATE LIMIT)
  // =========================================================================

  async function detectVisitorIp() {
    if (memoryIp) return memoryIp;

    const sessionCached = readJsonStorage(sessionStorage, KEYS.CACHED_IP, null);
    if (sessionCached && sessionCached.ip && Date.now() - sessionCached.ts < 15 * 60 * 1000) {
      memoryIp = sessionCached.ip;
      return memoryIp;
    }

    for (const url of CFG.IP_LOOKUP_URLS) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1500);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          if (data && data.ip) {
            memoryIp = String(data.ip).trim();
            writeJsonStorage(sessionStorage, KEYS.CACHED_IP, { ip: memoryIp, ts: Date.now() });
            return memoryIp;
          }
        }
      } catch {
        // Try next IP lookup provider
      }
    }

    memoryIp = "local-browser-client";
    return memoryIp;
  }

  function getCookieFlag(name) {
    const parts = (document.cookie || "").split(";").map((s) => s.trim());
    for (const p of parts) {
      if (p.startsWith(name + "=")) return decodeURIComponent(p.slice(name.length + 1));
    }
    return "";
  }

  function setGuestDateCookie(dateIst) {
    document.cookie = `vt_guest_used_date=${encodeURIComponent(dateIst)}; Path=/; Max-Age=${60 * 60 * 26}; SameSite=Lax`;
  }

  // =========================================================================
  // STOCKS CATALOG (207 NSE NIFTY 200)
  // =========================================================================

  async function getStocks() {
    if (cachedStocks) return cachedStocks;
    const res = await fetch("data/stocks.json", { cache: "force-cache" });
    if (!res.ok) throw new Error("Failed to load 207 stock catalog.");
    const list = await res.json();
    cachedStocks = Array.isArray(list) ? list : [];
    return cachedStocks;
  }

  async function findStock(symbol) {
    const clean = String(symbol || "").trim().toUpperCase().replace(/\.(NS|BO)$/, "");
    const list = await getStocks();
    return list.find((s) => s.symbol === clean) || null;
  }

  // =========================================================================
  // USER AUTHENTICATION (PURE CLIENT JS + LOCALSTORAGE + WEB CRYPTO)
  // =========================================================================

  function getCurrentUser() {
    const sess = readJsonStorage(localStorage, KEYS.SESSION, null);
    if (!sess || !sess.id || !sess.username) return null;
    if (sess.exp && Date.now() > sess.exp) {
      localStorage.removeItem(KEYS.SESSION);
      return null;
    }
    return sess;
  }

  async function registerUser({ name, username, email, password }) {
    const cleanName = String(name || "").trim();
    const cleanUsername = String(username || "").trim().toLowerCase();
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanPass = String(password || "");

    if (cleanName.length < 2 || cleanName.length > 60) {
      return { ok: false, message: "Full name must be between 2 and 60 characters." };
    }
    if (!/^[a-z0-9_.-]{3,24}$/.test(cleanUsername)) {
      return {
        ok: false,
        message: "Username must be 3-24 characters using letters, numbers, '.', '_', or '-'.",
      };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, message: "Please enter a valid email address." };
    }
    if (cleanPass.length < 6 || cleanPass.length > 128) {
      return { ok: false, message: "Password must be at least 6 characters long." };
    }

    const db = readJsonStorage(localStorage, KEYS.USERS, { byUsername: {}, byEmail: {} });
    if (db.byUsername[cleanUsername]) {
      return { ok: false, message: "That username is already registered." };
    }
    if (db.byEmail[cleanEmail]) {
      return { ok: false, message: "An account with this email already exists." };
    }

    const salt = randomHex(16);
    const passHash = await hashPassword(cleanPass, salt);
    const userRecord = {
      id: `usr_${randomHex(8)}`,
      name: cleanName,
      username: cleanUsername,
      email: cleanEmail,
      salt,
      passHash,
      createdAt: new Date().toISOString(),
    };

    db.byUsername[cleanUsername] = userRecord;
    db.byEmail[cleanEmail] = cleanUsername;
    writeJsonStorage(localStorage, KEYS.USERS, db);

    const sessionUser = {
      id: userRecord.id,
      name: userRecord.name,
      username: userRecord.username,
      email: userRecord.email,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    };
    writeJsonStorage(localStorage, KEYS.SESSION, sessionUser);
    return { ok: true, user: sessionUser };
  }

  async function loginUser({ identifier, password }) {
    const cleanId = String(identifier || "").trim().toLowerCase();
    const cleanPass = String(password || "");
    if (!cleanId || !cleanPass) {
      return { ok: false, message: "Please enter your username/email and password." };
    }

    const db = readJsonStorage(localStorage, KEYS.USERS, { byUsername: {}, byEmail: {} });
    let uname = cleanId;
    if (cleanId.includes("@")) {
      uname = db.byEmail[cleanId];
      if (!uname) return { ok: false, message: "Invalid username/email or password." };
    }

    const userRecord = db.byUsername[uname];
    if (!userRecord) {
      return { ok: false, message: "Invalid username/email or password." };
    }

    const attemptHash = await hashPassword(cleanPass, userRecord.salt);
    if (attemptHash !== userRecord.passHash) {
      return { ok: false, message: "Invalid username/email or password." };
    }

    const sessionUser = {
      id: userRecord.id,
      name: userRecord.name,
      username: userRecord.username,
      email: userRecord.email,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    };
    writeJsonStorage(localStorage, KEYS.SESSION, sessionUser);
    return { ok: true, user: sessionUser };
  }

  function logoutUser() {
    localStorage.removeItem(KEYS.SESSION);
  }

  // =========================================================================
  // RATE LIMITERS (1/DAY PER IP ANONYMOUS · 3/MIN PER LOGGED-IN USER)
  // =========================================================================

  async function getQuotaState() {
    const user = getCurrentUser();
    if (user) {
      const nowMs = Date.now();
      const cutoff = nowMs - CFG.USER_WINDOW_MS;
      const allRl = readJsonStorage(localStorage, KEYS.USER_RL, {});
      const active = (Array.isArray(allRl[user.id]) ? allRl[user.id] : []).filter((t) => t > cutoff);
      const used = active.length;
      const limit = CFG.USER_MINUTE_LIMIT;
      const remaining = Math.max(0, limit - used);
      let retryAfterSeconds = 0;
      if (remaining === 0 && active.length > 0) {
        retryAfterSeconds = Math.max(1, Math.ceil((Math.min(...active) + CFG.USER_WINDOW_MS - nowMs) / 1000));
      }
      return {
        authenticated: true,
        user,
        quota: { tier: "authenticated", limit, used, remaining, retryAfterSeconds },
      };
    }

    const ip = await detectVisitorIp();
    const dateIst = getIstDateString();
    const ipMap = readJsonStorage(localStorage, KEYS.IP_QUOTA, {});
    const ipEntry = ipMap[ip];
    const ipUsed = ipEntry && ipEntry.dateIst === dateIst ? Number(ipEntry.count || 0) : 0;
    const browserUsed =
      (ipMap.__browser__ && ipMap.__browser__.dateIst === dateIst ? Number(ipMap.__browser__.count || 0) : 0) ||
      (getCookieFlag("vt_guest_used_date") === dateIst ? 1 : 0);

    const used = Math.max(ipUsed, browserUsed);
    const limit = CFG.ANONYMOUS_DAILY_LIMIT;
    return {
      authenticated: false,
      user: null,
      ip,
      quota: {
        tier: "anonymous",
        ip,
        dateIst,
        limit,
        used: Math.min(used, limit),
        remaining: Math.max(0, limit - used),
      },
    };
  }

  async function consumeQuota() {
    const state = await getQuotaState();
    if (state.authenticated) {
      if (state.quota.remaining <= 0) {
        return { allowed: false, requireAuth: false, ...state };
      }
      const nowMs = Date.now();
      const cutoff = nowMs - CFG.USER_WINDOW_MS;
      const allRl = readJsonStorage(localStorage, KEYS.USER_RL, {});
      const active = (Array.isArray(allRl[state.user.id]) ? allRl[state.user.id] : []).filter((t) => t > cutoff);
      active.push(nowMs);
      allRl[state.user.id] = active;
      writeJsonStorage(localStorage, KEYS.USER_RL, allRl);

      return {
        allowed: true,
        authenticated: true,
        user: state.user,
        quota: {
          tier: "authenticated",
          limit: CFG.USER_MINUTE_LIMIT,
          used: active.length,
          remaining: Math.max(0, CFG.USER_MINUTE_LIMIT - active.length),
          retryAfterSeconds: 0,
        },
      };
    }

    if (state.quota.remaining <= 0) {
      return { allowed: false, requireAuth: true, ...state };
    }

    const dateIst = state.quota.dateIst;
    const nextUsed = state.quota.used + 1;
    const ipMap = readJsonStorage(localStorage, KEYS.IP_QUOTA, {});
    // Prune older days
    for (const k of Object.keys(ipMap)) {
      if (ipMap[k] && ipMap[k].dateIst !== dateIst) delete ipMap[k];
    }
    ipMap[state.ip] = { dateIst, count: nextUsed };
    ipMap.__browser__ = { dateIst, count: nextUsed };
    writeJsonStorage(localStorage, KEYS.IP_QUOTA, ipMap);
    setGuestDateCookie(dateIst);

    return {
      allowed: true,
      authenticated: false,
      user: null,
      ip: state.ip,
      quota: {
        tier: "anonymous",
        ip: state.ip,
        dateIst,
        limit: CFG.ANONYMOUS_DAILY_LIMIT,
        used: nextUsed,
        remaining: Math.max(0, CFG.ANONYMOUS_DAILY_LIMIT - nextUsed),
      },
    };
  }

  function refundQuota(gateState) {
    if (gateState.authenticated && gateState.user) {
      const allRl = readJsonStorage(localStorage, KEYS.USER_RL, {});
      const list = allRl[gateState.user.id];
      if (Array.isArray(list) && list.length > 0) {
        list.pop();
        allRl[gateState.user.id] = list;
        writeJsonStorage(localStorage, KEYS.USER_RL, allRl);
      }
      return;
    }
    const dateIst = getIstDateString();
    const ipMap = readJsonStorage(localStorage, KEYS.IP_QUOTA, {});
    if (gateState.ip && ipMap[gateState.ip] && ipMap[gateState.ip].dateIst === dateIst) {
      ipMap[gateState.ip].count = Math.max(0, ipMap[gateState.ip].count - 1);
    }
    if (ipMap.__browser__ && ipMap.__browser__.dateIst === dateIst) {
      ipMap.__browser__.count = Math.max(0, ipMap.__browser__.count - 1);
    }
    writeJsonStorage(localStorage, KEYS.IP_QUOTA, ipMap);
    document.cookie = "vt_guest_used_date=; Path=/; Max-Age=0; SameSite=Lax";
  }

  // =========================================================================
  // DIRECT ORACLE ANALYSIS REQUEST (ONLY SENT WHEN RATE LIMIT ALLOWS)
  // =========================================================================

  async function analyzeStock(symbol) {
    const stockMeta = await findStock(symbol);
    if (!stockMeta) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_SYMBOL",
        message: "Please select a valid stock from the 207 NSE Nifty 200 universe.",
      };
    }

    const gate = await consumeQuota();
    if (!gate.allowed) {
      return {
        ok: false,
        status: 429,
        require_auth: Boolean(gate.requireAuth),
        code: gate.requireAuth ? "IP_DAILY_LIMIT_REACHED" : "USER_MINUTE_LIMIT_REACHED",
        quota: gate.quota,
        message: gate.requireAuth
          ? "Free guest allowance used (1 stock per day per IP address). Sign in or register to unlock 3 analyses per minute."
          : `Rate limit reached (3 stocks/minute). Please wait ${gate.quota.retryAfterSeconds}s before analyzing another stock.`,
      };
    }

    const useVercelRelay = window.location.protocol === "https:";
    const endpoint = useVercelRelay
      ? `api/global?symbol=${encodeURIComponent(stockMeta.symbol)}`
      : `${CFG.ORACLE_BASE_URL}/strategies/api/global/${encodeURIComponent(stockMeta.symbol)}`;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);
      const res = await fetch(endpoint, {
        method: "GET",
        headers: {
          ...(useVercelRelay ? {} : { Authorization: `Bearer ${CFG.ORACLE_API_KEY}` }),
          Accept: "application/json",
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.status === 429) {
        refundQuota(gate);
        return {
          ok: false,
          status: 429,
          require_auth: false,
          quota: (await getQuotaState()).quota,
          message: "Oracle server is temporarily rate-limited. Please wait a few seconds and retry.",
        };
      }

      if (!res.ok) {
        refundQuota(gate);
        return {
          ok: false,
          status: res.status,
          quota: (await getQuotaState()).quota,
          message: `Oracle inference returned HTTP ${res.status}. Your quota was not consumed.`,
        };
      }

      const data = await res.json();
      if (!data || data.status !== "SUCCESS") {
        refundQuota(gate);
        return {
          ok: false,
          status: 502,
          quota: (await getQuotaState()).quota,
          message: (data && data.message) || "Oracle inference failed.",
        };
      }

      return {
        ok: true,
        status: 200,
        stock: stockMeta,
        analysis: data,
        authenticated: gate.authenticated,
        quota: gate.quota,
      };
    } catch (err) {
      refundQuota(gate);
      const isHttpsMixed =
        window.location.protocol === "https:" && CFG.ORACLE_BASE_URL.startsWith("http://");
      return {
        ok: false,
        status: 0,
        quota: (await getQuotaState()).quota,
        message: isHttpsMixed
          ? "Browser blocked mixed-content HTTP request to Oracle from an HTTPS origin. Serve over HTTP or front the Oracle API with HTTPS."
          : "Could not reach the Oracle inference server. Check connectivity and try again.",
      };
    }
  }

  // =========================================================================
  // PENDING SYMBOL & SESSION HISTORY HELPERS
  // =========================================================================

  function setPendingSymbol(symbol) {
    try {
      if (symbol) localStorage.setItem(KEYS.PENDING_SYMBOL, String(symbol).toUpperCase());
      else localStorage.removeItem(KEYS.PENDING_SYMBOL);
    } catch {}
  }

  function consumePendingSymbol() {
    try {
      const val = localStorage.getItem(KEYS.PENDING_SYMBOL);
      if (val) localStorage.removeItem(KEYS.PENDING_SYMBOL);
      return val || "";
    } catch {
      return "";
    }
  }

  function peekPendingSymbol() {
    try {
      return localStorage.getItem(KEYS.PENDING_SYMBOL) || "";
    } catch {
      return "";
    }
  }

  function loadHistory() {
    const parsed = readJsonStorage(sessionStorage, KEYS.HISTORY, []);
    return Array.isArray(parsed) ? parsed : [];
  }

  function saveHistoryItem(entry) {
    const list = loadHistory().filter((item) => item.stock.symbol !== entry.stock.symbol);
    list.unshift(entry);
    const trimmed = list.slice(0, 12);
    writeJsonStorage(sessionStorage, KEYS.HISTORY, trimmed);
    return trimmed;
  }

  function formatInr(num) {
    const val = Number(num);
    if (!Number.isFinite(val)) return "--";
    return "₹" + val.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  window.VectorTradeAPI = {
    getStocks,
    getCurrentUser,
    registerUser,
    loginUser,
    logoutUser,
    getQuotaState,
    analyzeStock,
    setPendingSymbol,
    consumePendingSymbol,
    peekPendingSymbol,
    loadHistory,
    saveHistoryItem,
    formatInr,
  };
})();
