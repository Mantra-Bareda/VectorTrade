const { sendJson } = require("../lib/http_utils");
const config = require("../lib/config");
const { getAllStocks } = require("../lib/stocks");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { status: "ERROR", message: "Method not allowed" });
  }
  return sendJson(res, 200, {
    status: "HEALTHY",
    service: "VectorTrade Public Showcase",
    stocksCount: getAllStocks().length,
    oracleConfigured: Boolean(config.oracleApiKey),
  });
};
