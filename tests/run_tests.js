const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");

// Isolate test storage inside temp dir before loading app modules
const STORE_PATH = path.join(__dirname, "..", "data", "runtime_store.json");
let backupStore = null;
if (fs.existsSync(STORE_PATH)) {
  backupStore = fs.readFileSync(STORE_PATH, "utf8");
  fs.unlinkSync(STORE_PATH);
}

const config = require("../lib/config");
const { createAppServer } = require("../server");

function buildMockOracleServer() {
  const calls = [];
  const server = http.createServer((req, res) => {
    calls.push({ url: req.url, auth: req.headers.authorization });
    const sym = decodeURIComponent(req.url.split("/").pop() || "RELIANCE");
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        status: "SUCCESS",
        strategy: "Global Strategy",
        model_version: "4.0.0",
        symbol: sym,
        data_source: "LOCAL_CSV",
        saved_date: "2026-12-26",
        market_phase: "WEEKEND_EOD",
        signal_date: "2026-12-24",
        execution_date: "2026-12-28",
        signal: "BUY",
        direction: "UP",
        close_price: 1450.5,
        entry_price: 1442.0,
        sl_price: 1405.0,
        target_price: 1515.0,
        risk_per_share: 37.0,
        rr_ratio: 1.97,
        prob_up_pct: 68.4,
        consensus_pct: 71.2,
        prob_overall_pct: 58.9,
        prob_sl_safe_pct: 74.1,
        pred_gain_pct: 5.06,
        pred_sl_pct: 2.57,
        cached: false,
        latency_ms: 412.5,
        from_daily_cache: false,
      })
    );
  });
  return { server, calls };
}

async function reqJson(baseUrl, pathname, { method = "GET", body, headers = {}, cookie = "" } = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  const setCookie = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  return { status: res.status, headers: res.headers, setCookie, text, json };
}

function extractCookies(setCookieArr, existing = {}) {
  const out = { ...existing };
  for (const line of setCookieArr || []) {
    const pair = line.split(";")[0];
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    if (!v || line.toLowerCase().includes("max-age=0")) delete out[k];
    else out[k] = v;
  }
  return out;
}

function cookieHeader(jar) {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

async function runTests() {
  const mockOracle = buildMockOracleServer();
  await new Promise((resolve) => mockOracle.server.listen(0, "127.0.0.1", resolve));
  const oraclePort = mockOracle.server.address().port;

  // Point config to mock oracle for deterministic rate-limit + proxy testing
  const origUrl = config.oracleBaseUrl;
  const origKey = config.oracleApiKey;
  config.oracleBaseUrl = `http://127.0.0.1:${oraclePort}`;
  config.oracleApiKey = "vt_glb_test_mock_key_only";

  const appServer = createAppServer();
  await new Promise((resolve) => appServer.listen(0, "127.0.0.1", resolve));
  const appPort = appServer.address().port;
  const baseUrl = `http://127.0.0.1:${appPort}`;

  let passed = 0;
  const test = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  try {
    await test("Static HTML pages load and never leak secrets", async () => {
      for (const route of ["/", "/login", "/register"]) {
        const res = await fetch(`${baseUrl}${route}`);
        assert.strictEqual(res.status, 200);
        const html = await res.text();
        assert(!html.includes("vt_glb_"), `Secret token leaked in ${route}`);
        assert(!html.includes("130.210.73.64"), `Oracle IP leaked in ${route}`);
      }
    });

    await test("Path traversal outside public/ is blocked", async () => {
      const res = await fetch(`${baseUrl}/../.env`);
      assert([403, 404].includes(res.status));
    });

    await test("Stocks API returns all 207 NSE stocks", async () => {
      const res = await reqJson(baseUrl, "/api/stocks");
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.json.count, 207);
      assert(res.json.stocks.some((s) => s.symbol === "RELIANCE"));
    });

    await test("Invalid symbol does not consume IP quota or call Oracle", async () => {
      const beforeCalls = mockOracle.calls.length;
      const res = await reqJson(baseUrl, "/api/analyze", {
        method: "POST",
        headers: { "X-Forwarded-For": "203.0.113.10" },
        body: { symbol: "FAKE_TICKER" },
      });
      assert.strictEqual(res.status, 400);
      assert.strictEqual(mockOracle.calls.length, beforeCalls);
    });

    await test("Anonymous IP limit: 1 stock/day allowed, 2nd blocked without calling Oracle", async () => {
      const ipHdr = { "X-Forwarded-For": "203.0.113.10" };
      const r1 = await reqJson(baseUrl, "/api/analyze", {
        method: "POST",
        headers: ipHdr,
        body: { symbol: "RELIANCE" },
      });
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(r1.json.analysis.symbol, "RELIANCE");
      assert.strictEqual(r1.json.quota.remaining, 0);
      assert.strictEqual(mockOracle.calls.length, 1);
      assert.strictEqual(mockOracle.calls[0].auth, "Bearer vt_glb_test_mock_key_only");

      // 2nd request from SAME IP (even with NO cookies) must fail with 429 and NOT hit Oracle
      const r2 = await reqJson(baseUrl, "/api/analyze", {
        method: "POST",
        headers: ipHdr,
        body: { symbol: "TCS" },
      });
      assert.strictEqual(r2.status, 429);
      assert.strictEqual(r2.json.code, "IP_DAILY_LIMIT_REACHED");
      assert.strictEqual(r2.json.require_auth, true);
      assert.strictEqual(mockOracle.calls.length, 1);

      // Different IP still gets 1 free stock/day
      const r3 = await reqJson(baseUrl, "/api/analyze", {
        method: "POST",
        headers: { "X-Forwarded-For": "203.0.113.99" },
        body: { symbol: "INFY" },
      });
      assert.strictEqual(r3.status, 200);
      assert.strictEqual(mockOracle.calls.length, 2);
    });

    let userJar = {};
    await test("Register, duplicate guard, logout, and login flow", async () => {
      const reg = await reqJson(baseUrl, "/api/auth/register", {
        method: "POST",
        body: {
          name: "Test Trader",
          username: "trader_one",
          email: "trader1@example.com",
          password: "password123",
        },
      });
      assert.strictEqual(reg.status, 201);
      userJar = extractCookies(reg.setCookie);
      assert(userJar[config.sessionCookieName], "Session cookie must be set");

      const dup = await reqJson(baseUrl, "/api/auth/register", {
        method: "POST",
        body: {
          name: "Dup",
          username: "trader_one",
          email: "other@example.com",
          password: "password123",
        },
      });
      assert.strictEqual(dup.status, 409);

      const out = await reqJson(baseUrl, "/api/auth/logout", {
        method: "POST",
        cookie: cookieHeader(userJar),
      });
      assert.strictEqual(out.status, 200);
      userJar = extractCookies(out.setCookie, userJar);
      assert(!userJar[config.sessionCookieName]);

      const badLogin = await reqJson(baseUrl, "/api/auth/login", {
        method: "POST",
        body: { identifier: "trader_one", password: "wrong" },
      });
      assert.strictEqual(badLogin.status, 401);

      const goodLogin = await reqJson(baseUrl, "/api/auth/login", {
        method: "POST",
        body: { identifier: "trader1@example.com", password: "password123" },
      });
      assert.strictEqual(goodLogin.status, 200);
      userJar = extractCookies(goodLogin.setCookie);
    });

    await test("Authenticated user limit: 3 stocks/minute allowed, 4th blocked without calling Oracle", async () => {
      const ipHdr = { "X-Forwarded-For": "203.0.113.10" }; // Even on an IP whose guest quota is spent!
      const symbols = ["TCS", "HDFCBANK", "SBIN"];
      const startCalls = mockOracle.calls.length;

      for (let i = 0; i < symbols.length; i++) {
        const res = await reqJson(baseUrl, "/api/analyze", {
          method: "POST",
          headers: ipHdr,
          cookie: cookieHeader(userJar),
          body: { symbol: symbols[i] },
        });
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.json.quota.remaining, 2 - i);
      }
      assert.strictEqual(mockOracle.calls.length, startCalls + 3);

      // 4th request in same minute must return 429 and NOT hit Oracle
      const r4 = await reqJson(baseUrl, "/api/analyze", {
        method: "POST",
        headers: ipHdr,
        cookie: cookieHeader(userJar),
        body: { symbol: "WIPRO" },
      });
      assert.strictEqual(r4.status, 429);
      assert.strictEqual(r4.json.code, "USER_MINUTE_LIMIT_REACHED");
      assert.strictEqual(r4.json.require_auth, false);
      assert(Number(r4.headers.get("retry-after")) >= 1);
      assert.strictEqual(mockOracle.calls.length, startCalls + 3);
    });

    console.log(`\nALL ${passed} TESTS PASSED`);
  } finally {
    config.oracleBaseUrl = origUrl;
    config.oracleApiKey = origKey;
    appServer.close();
    mockOracle.server.close();
    if (backupStore !== null) {
      fs.writeFileSync(STORE_PATH, backupStore, "utf8");
    } else if (fs.existsSync(STORE_PATH)) {
      fs.unlinkSync(STORE_PATH);
    }
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
