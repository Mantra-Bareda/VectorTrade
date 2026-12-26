const fs = require("fs");
const path = require("path");

let cachedStocks = null;
let cachedMap = null;

function loadStocks() {
  if (cachedStocks && cachedMap) {
    return { list: cachedStocks, map: cachedMap };
  }
  const filePath = path.join(process.cwd(), "public", "data", "stocks.json");
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = JSON.parse(raw);
  cachedStocks = Array.isArray(parsed) ? parsed : [];
  cachedMap = new Map();
  for (const item of cachedStocks) {
    if (item && item.symbol) {
      cachedMap.set(String(item.symbol).toUpperCase(), item);
    }
  }
  return { list: cachedStocks, map: cachedMap };
}

function getAllStocks() {
  return loadStocks().list;
}

function findStock(symbol) {
  const clean = String(symbol || "")
    .trim()
    .toUpperCase()
    .replace(/\.(NS|BO)$/, "");
  if (!clean) return null;
  return loadStocks().map.get(clean) || null;
}

module.exports = { getAllStocks, findStock };
