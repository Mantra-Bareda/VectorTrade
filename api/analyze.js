const config = require("../lib/config");
const { findStock } = require("../lib/stocks");
const { getClientIp, hashIp, signToken } = require("../lib/crypto_utils");
const {
  isHttpsRequest,
  serializeCookie,
  appendSetCookie,
  getSessionUser,
  getAnonCookieCount,
  readJsonBody,
  sendJson,
} = require("../lib/http_utils");
const {
  consumeIpQuota,
  refundIpQuota,
  consumeUserQuota,
  refundUserQuota,
} = require("../lib/store");

function getSymbolFromRequest(req, body) {
  if (body && body.symbol) return String(body.symbol);
  try {
    const parsedUrl = new URL(req.url || "/", "http://localhost");
    return String(parsedUrl.searchParams.get("symbol") || "");
  } catch {
    return "";
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST" && req.method !== "GET") {
    return sendJson(res, 405, { status: "ERROR", message: "Method not allowed" });
  }

  let body = {};
  if (req.method === "POST") {
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, 400, { status: "ERROR", message: err.message || "Invalid JSON body" });
    }
  }

  const rawSymbol = getSymbolFromRequest(req, body);
  const stockMeta = findStock(rawSymbol);
  if (!stockMeta) {
    return sendJson(res, 400, {
      status: "ERROR",
      code: "INVALID_SYMBOL",
      message: "Please select a valid stock from the 207 NSE Nifty 200 universe.",
    });
  }

  if (!config.oracleApiKey) {
    return sendJson(res, 500, {
      status: "ERROR",
      code: "PROXY_MISCONFIGURED",
      message: "Oracle API key is not configured on the proxy server.",
    });
  }

  const user = getSessionUser(req);
  const ip = getClientIp(req);
  let quotaResult = null;

  // Enforce tier rate limits BEFORE making any request to the Oracle server
  if (user) {
    quotaResult = await consumeUserQuota(user.id);
    if (!quotaResult.allowed) {
      return sendJson(
        res,
        429,
        {
          status: "RATE_LIMITED",
          code: "USER_MINUTE_LIMIT_REACHED",
          require_auth: false,
          message: `Rate limit reached (3 stocks/minute). Please wait ${quotaResult.retryAfterSeconds}s before analyzing another stock.`,
          quota: quotaResult,
        },
        {
          "Retry-After": String(quotaResult.retryAfterSeconds || 60),
          "X-RateLimit-Limit": String(quotaResult.limit),
          "X-RateLimit-Remaining": "0",
        }
      );
    }
  } else {
    const cookieCount = getAnonCookieCount(req, ip);
    quotaResult = await consumeIpQuota(ip, cookieCount);
    if (!quotaResult.allowed) {
      return sendJson(
        res,
        429,
        {
          status: "RATE_LIMITED",
          code: "IP_DAILY_LIMIT_REACHED",
          require_auth: true,
          message:
            "Free guest allowance used (1 stock per day per IP address). Sign in or register to unlock 3 analyses per minute.",
          quota: quotaResult,
        },
        {
          "X-RateLimit-Limit": String(quotaResult.limit),
          "X-RateLimit-Remaining": "0",
        }
      );
    }
  }

  // Forward request server-side to Oracle ML engine using secret key from environment
  const targetUrl = `${config.oracleBaseUrl}/strategies/api/global/${encodeURIComponent(stockMeta.symbol)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  let oracleRes;
  let oracleData;
  try {
    oracleRes = await fetch(targetUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${config.oracleApiKey}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    const text = await oracleRes.text();
    try {
      oracleData = text ? JSON.parse(text) : null;
    } catch {
      oracleData = null;
    }
  } catch (err) {
    clearTimeout(timeout);
    if (user) await refundUserQuota(user.id);
    else await refundIpQuota(ip);
    return sendJson(res, 502, {
      status: "ERROR",
      code: "ORACLE_UNREACHABLE",
      message: "Could not reach the VectorTrade Oracle inference engine. Your quota was not consumed.",
    });
  } finally {
    clearTimeout(timeout);
  }

  if (!oracleRes.ok || !oracleData || oracleData.status !== "SUCCESS") {
    if (oracleRes.status >= 500 || oracleRes.status === 401) {
      if (user) await refundUserQuota(user.id);
      else await refundIpQuota(ip);
    }
    if (oracleRes.status === 429) {
      return sendJson(res, 503, {
        status: "ERROR",
        code: "UPSTREAM_BUSY",
        message: "The ML inference engine is temporarily busy. Please retry in a few seconds.",
      });
    }
    return sendJson(res, 502, {
      status: "ERROR",
      code: "ORACLE_ERROR",
      message: (oracleData && oracleData.message) || `Inference engine returned status ${oracleRes.status}.`,
    });
  }

  // Persist signed backup quota cookie for anonymous visitors (serverless cold-start guard)
  if (!user) {
    const anonToken = signToken({
      ipHash: hashIp(ip),
      dateIst: quotaResult.dateIst,
      count: quotaResult.used,
      exp: Date.now() + 26 * 60 * 60 * 1000,
    });
    appendSetCookie(
      res,
      serializeCookie(config.anonQuotaCookieName, anonToken, {
        maxAge: 26 * 60 * 60,
        httpOnly: true,
        sameSite: "Lax",
        secure: isHttpsRequest(req),
      })
    );
  }

  return sendJson(
    res,
    200,
    {
      status: "SUCCESS",
      stock: stockMeta,
      analysis: oracleData,
      authenticated: Boolean(user),
      quota: quotaResult,
    },
    {
      "X-RateLimit-Limit": String(quotaResult.limit),
      "X-RateLimit-Remaining": String(quotaResult.remaining),
    }
  );
};
