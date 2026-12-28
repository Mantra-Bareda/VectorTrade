(function () {
  const CFG = window.VECTORTRADE_CONFIG;

  const KEYS = {
    VAULT_KEY: "vt_vault_k1",
    PENDING_SYMBOL: "vt_pending_symbol",
    HISTORY: "vt_session_history_enc",
    USERS: "vt_users_enc",
    SESSION: "vt_session_enc",
    IP_QUOTA: "vt_ip_quota_enc",
    USER_RL: "vt_user_rl_enc",
    CACHED_IP: "vt_ip_enc",
  };

  let cachedStocks = null;
  let memoryIp = null;
  let vaultCryptoKey = null;
  let vaultInitPromise = null;

  const memStore = {
    session: null,
    history: [],
    users: { byUsername: {}, byEmail: {} },
    ipQuota: {},
    userRl: {},
  };

  // =========================================================================
  // BASE64, RANDOM & WEB CRYPTO HELPERS (AES-256-GCM + PBKDF2 + ECDH P-256)
  // =========================================================================

  function bufToB64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64ToBuf(b64) {
    const bin = atob(String(b64 || ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function randomHex(bytesLen = 16) {
    const arr = new Uint8Array(bytesLen);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function getIstDateString(nowMs = Date.now()) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(nowMs));
  }

  async function hashPassword(password, saltHex) {
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(String(password)),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: new TextEncoder().encode(`vt-pwd-v2:${saltHex}`),
        iterations: 100000,
        hash: "SHA-256",
      },
      keyMaterial,
      256
    );
    return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function getVaultKey() {
    if (vaultCryptoKey) return vaultCryptoKey;
    let rawHex = "";
    try {
      rawHex = localStorage.getItem(KEYS.VAULT_KEY) || "";
      if (!rawHex || rawHex.length !== 64) {
        rawHex = randomHex(32);
        localStorage.setItem(KEYS.VAULT_KEY, rawHex);
      }
    } catch {
      rawHex = randomHex(32);
    }
    const rawBytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++) rawBytes[i] = parseInt(rawHex.slice(i * 2, i * 2 + 2), 16);

    vaultCryptoKey = await crypto.subtle.importKey(
      "raw",
      rawBytes,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    return vaultCryptoKey;
  }

  async function writeEncryptedStorage(storage, key, obj) {
    try {
      const aesKey = await getVaultKey();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const pt = new TextEncoder().encode(JSON.stringify(obj));
      const ct = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(`store:${key}`) },
        aesKey,
        pt
      );
      storage.setItem(key, JSON.stringify({ v: 1, iv: bufToB64(iv), ct: bufToB64(ct) }));
    } catch {}
  }

  async function readEncryptedStorage(storage, key, fallback) {
    try {
      const raw = storage.getItem(key);
      if (!raw) return fallback;
      const env = JSON.parse(raw);
      if (!env || !env.iv || !env.ct) return fallback;
      const aesKey = await getVaultKey();
      const pt = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: new Uint8Array(b64ToBuf(env.iv)),
          additionalData: new TextEncoder().encode(`store:${key}`),
        },
        aesKey,
        b64ToBuf(env.ct)
      );
      return JSON.parse(new TextDecoder().decode(pt));
    } catch {
      return fallback;
    }
  }

  async function ensureHydrated() {
    if (!vaultInitPromise) {
      vaultInitPromise = (async () => {
        const [sess, users, ipQuota, userRl, history] = await Promise.all([
          readEncryptedStorage(localStorage, KEYS.SESSION, null),
          readEncryptedStorage(localStorage, KEYS.USERS, { byUsername: {}, byEmail: {} }),
          readEncryptedStorage(localStorage, KEYS.IP_QUOTA, {}),
          readEncryptedStorage(localStorage, KEYS.USER_RL, {}),
          readEncryptedStorage(sessionStorage, KEYS.HISTORY, []),
        ]);
        if (sess && sess.exp && Date.now() > sess.exp) {
          localStorage.removeItem(KEYS.SESSION);
          memStore.session = null;
        } else {
          memStore.session = sess;
        }
        memStore.users = users || { byUsername: {}, byEmail: {} };
        memStore.ipQuota = ipQuota || {};
        memStore.userRl = userRl || {};
        memStore.history = Array.isArray(history) ? history : [];
      })();
    }
    return vaultInitPromise;
  }

  // =========================================================================
  // ECDH P-256 + HKDF-SHA256 + AES-256-GCM END-TO-END TRANSPORT ENCRYPTION
  // =========================================================================

  async function deriveTransportAesKey(clientPrivateKey, serverPublicKeyJwk, ticketStr) {
    const serverPubKey = await crypto.subtle.importKey(
      "jwk",
      serverPublicKeyJwk,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      []
    );
    const sharedBits = await crypto.subtle.deriveBits(
      { name: "ECDH", public: serverPubKey },
      clientPrivateKey,
      256
    );
    const hkdfBase = await crypto.subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
    const salt = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(ticketStr)));
    return crypto.subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt,
        info: new TextEncoder().encode("vt-ecdh-aes256gcm-v1"),
      },
      hkdfBase,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptedRelayRequest(payloadObj) {
    const hsRes = await fetch(`${CFG.RELAY_ENDPOINT}?handshake=1`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!hsRes.ok) {
      const errData = await hsRes.json().catch(() => ({}));
      throw new Error(errData.message || `Handshake failed (HTTP ${hsRes.status})`);
    }
    const hs = await hsRes.json();
    if (!hs || !hs.serverPublicKey || !hs.ticket) {
      throw new Error("Invalid server encryption handshake.");
    }

    const clientPair = await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"]
    );
    const clientPubJwk = await crypto.subtle.exportKey("jwk", clientPair.publicKey);
    const aesKey = await deriveTransportAesKey(clientPair.privateKey, hs.serverPublicKey, hs.ticket);

    const reqIv = crypto.getRandomValues(new Uint8Array(12));
    const plainBytes = new TextEncoder().encode(
      JSON.stringify({ ...payloadObj, ts: Date.now(), nonce: randomHex(12) })
    );
    const reqCt = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: reqIv, additionalData: new TextEncoder().encode(`req:${hs.ticket}`) },
      aesKey,
      plainBytes
    );

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    const postRes = await fetch(CFG.RELAY_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        clientPublicKey: clientPubJwk,
        ticket: hs.ticket,
        iv: bufToB64(reqIv),
        ciphertext: bufToB64(reqCt),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const env = await postRes.json();
    if (env && env.encrypted && env.iv && env.ciphertext) {
      const decBuf = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: new Uint8Array(b64ToBuf(env.iv)),
          additionalData: new TextEncoder().encode(`res:${hs.ticket}`),
        },
        aesKey,
        b64ToBuf(env.ciphertext)
      );
      return { status: postRes.status, data: JSON.parse(new TextDecoder().decode(decBuf)) };
    }

    return { status: postRes.status, data: env };
  }

  // =========================================================================
  // VISITOR IP DETECTION
  // =========================================================================

  async function detectVisitorIp() {
    if (memoryIp) return memoryIp;
    await ensureHydrated();

    const cached = await readEncryptedStorage(sessionStorage, KEYS.CACHED_IP, null);
    if (cached && cached.ip && Date.now() - cached.ts < 15 * 60 * 1000) {
      memoryIp = cached.ip;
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
            await writeEncryptedStorage(sessionStorage, KEYS.CACHED_IP, { ip: memoryIp, ts: Date.now() });
            return memoryIp;
          }
        }
      } catch {}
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
  // USER AUTHENTICATION (AES-256-GCM ENCRYPTED STORAGE + PBKDF2 PASSWORDS)
  // =========================================================================

  async function getCurrentUser() {
    await ensureHydrated();
    return memStore.session;
  }

  async function registerUser({ name, username, email, password }) {
    await ensureHydrated();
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

    const db = memStore.users;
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
    await writeEncryptedStorage(localStorage, KEYS.USERS, db);

    const sessionUser = {
      id: userRecord.id,
      name: userRecord.name,
      username: userRecord.username,
      email: userRecord.email,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    };
    memStore.session = sessionUser;
    await writeEncryptedStorage(localStorage, KEYS.SESSION, sessionUser);
    return { ok: true, user: sessionUser };
  }

  async function loginUser({ identifier, password }) {
    await ensureHydrated();
    const cleanId = String(identifier || "").trim().toLowerCase();
    const cleanPass = String(password || "");
    if (!cleanId || !cleanPass) {
      return { ok: false, message: "Please enter your username/email and password." };
    }

    const db = memStore.users;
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
    memStore.session = sessionUser;
    await writeEncryptedStorage(localStorage, KEYS.SESSION, sessionUser);
    return { ok: true, user: sessionUser };
  }

  function logoutUser() {
    memStore.session = null;
    localStorage.removeItem(KEYS.SESSION);
  }

  // =========================================================================
  // RATE LIMITERS (1/DAY PER IP ANONYMOUS · 3/MIN PER LOGGED-IN USER)
  // =========================================================================

  async function getQuotaState() {
    const user = await getCurrentUser();
    if (user) {
      const nowMs = Date.now();
      const cutoff = nowMs - CFG.USER_WINDOW_MS;
      const active = (Array.isArray(memStore.userRl[user.id]) ? memStore.userRl[user.id] : []).filter(
        (t) => t > cutoff
      );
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
    const ipMap = memStore.ipQuota;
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
      const active = (Array.isArray(memStore.userRl[state.user.id]) ? memStore.userRl[state.user.id] : []).filter(
        (t) => t > cutoff
      );
      active.push(nowMs);
      memStore.userRl[state.user.id] = active;
      await writeEncryptedStorage(localStorage, KEYS.USER_RL, memStore.userRl);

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
    const ipMap = memStore.ipQuota;
    for (const k of Object.keys(ipMap)) {
      if (ipMap[k] && ipMap[k].dateIst !== dateIst) delete ipMap[k];
    }
    ipMap[state.ip] = { dateIst, count: nextUsed };
    ipMap.__browser__ = { dateIst, count: nextUsed };
    await writeEncryptedStorage(localStorage, KEYS.IP_QUOTA, ipMap);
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

  async function refundQuota(gateState) {
    if (gateState.authenticated && gateState.user) {
      const list = memStore.userRl[gateState.user.id];
      if (Array.isArray(list) && list.length > 0) {
        list.pop();
        await writeEncryptedStorage(localStorage, KEYS.USER_RL, memStore.userRl);
      }
      return;
    }
    const dateIst = getIstDateString();
    const ipMap = memStore.ipQuota;
    if (gateState.ip && ipMap[gateState.ip] && ipMap[gateState.ip].dateIst === dateIst) {
      ipMap[gateState.ip].count = Math.max(0, ipMap[gateState.ip].count - 1);
    }
    if (ipMap.__browser__ && ipMap.__browser__.dateIst === dateIst) {
      ipMap.__browser__.count = Math.max(0, ipMap.__browser__.count - 1);
    }
    await writeEncryptedStorage(localStorage, KEYS.IP_QUOTA, ipMap);
    document.cookie = "vt_guest_used_date=; Path=/; Max-Age=0; SameSite=Lax";
  }

  // =========================================================================
  // ENCRYPTED INFERENCE CALL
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

    try {
      const { status, data } = await encryptedRelayRequest({ symbol: stockMeta.symbol });

      if (status === 429) {
        await refundQuota(gate);
        return {
          ok: false,
          status: 429,
          require_auth: false,
          quota: (await getQuotaState()).quota,
          message: "Inference engine is temporarily rate-limited. Please wait a few seconds and retry.",
        };
      }

      if (status < 200 || status >= 300 || !data || data.status !== "SUCCESS") {
        await refundQuota(gate);
        return {
          ok: false,
          status,
          quota: (await getQuotaState()).quota,
          message: (data && data.message) || `Inference failed (HTTP ${status}). Your quota was not consumed.`,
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
      await refundQuota(gate);
      return {
        ok: false,
        status: 0,
        quota: (await getQuotaState()).quota,
        message: (err && err.message) || "Could not complete encrypted inference request. Your quota was not consumed.",
      };
    }
  }

  // =========================================================================
  // PENDING SYMBOL & ENCRYPTED SESSION HISTORY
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

  async function loadHistory() {
    await ensureHydrated();
    return memStore.history;
  }

  async function saveHistoryItem(entry) {
    await ensureHydrated();
    const list = memStore.history.filter((item) => item.stock.symbol !== entry.stock.symbol);
    list.unshift(entry);
    memStore.history = list.slice(0, 12);
    await writeEncryptedStorage(sessionStorage, KEYS.HISTORY, memStore.history);
    return memStore.history;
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
