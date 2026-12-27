// Vercel Serverless HTTPS-to-HTTP relay for the Oracle ML endpoint.
// Prevents browser Mixed Content blocks when the static site is served over https:// on Vercel.

const DEFAULT_ORACLE_BASE = "http://130.210.73.64:8080";
const DEFAULT_ORACLE_KEY = "vt_glb_C2z5K6_HAJmlVerjc99o4gevCHGqzcSzial3RhDwQeY";

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ status: "ERROR", message: "Method not allowed" }));
    return;
  }

  const rawSymbol = String((req.query && req.query.symbol) || "")
    .trim()
    .toUpperCase()
    .replace(/\.(NS|BO)$/, "");

  if (!rawSymbol || !/^[A-Z0-9&._-]{1,24}$/.test(rawSymbol)) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ status: "ERROR", message: "Invalid stock symbol." }));
    return;
  }

  const oracleBase = String(process.env.ORACLE_BASE_URL || DEFAULT_ORACLE_BASE).replace(/\/+$/, "");
  const authHeader = String((req.headers && req.headers.authorization) || "").trim();
  const apiKey = process.env.ORACLE_API_KEY || (authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : DEFAULT_ORACLE_KEY);

  const targetUrl = `${oracleBase}/strategies/api/global/${encodeURIComponent(rawSymbol)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  try {
    const upstream = await fetch(targetUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    const body = await upstream.text();
    res.statusCode = upstream.status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(body || JSON.stringify({ status: "ERROR", message: `Upstream returned ${upstream.status}` }));
  } catch (err) {
    clearTimeout(timer);
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ status: "ERROR", message: "Could not reach Oracle inference server." }));
  }
};
