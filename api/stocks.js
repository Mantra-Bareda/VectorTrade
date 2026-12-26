const { sendJson } = require("../lib/http_utils");
const { getAllStocks } = require("../lib/stocks");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { status: "ERROR", message: "Method not allowed" });
  }
  const stocks = getAllStocks();
  return sendJson(res, 200, {
    status: "SUCCESS",
    count: stocks.length,
    stocks,
  });
};
