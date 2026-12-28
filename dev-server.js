const http = require("http");
const fs = require("fs");
const path = require("path");

function loadDotEnv() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

loadDotEnv();
const globalRelay = require("./api/global");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const PORT = Number(process.env.PORT || 8080);
const ROOT = path.resolve(__dirname);

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = parsed.pathname === "/" ? "/index.html" : parsed.pathname;

  if (pathname === "/api/global") {
    req.query = Object.fromEntries(parsed.searchParams.entries());
    await globalRelay(req, res);
    return;
  }

  const rel = pathname.replace(/^\/+/, "");
  const allowedStatic =
    ["index.html", "analyze.html", "login.html", "register.html"].includes(rel) ||
    rel.startsWith("assets/") ||
    rel.startsWith("data/");
  const target = path.resolve(ROOT, rel);
  if (!allowedStatic || !target.startsWith(ROOT)) {
    res.statusCode = 403;
    res.end("Forbidden");
    return;
  }
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    res.statusCode = 404;
    res.end("Not Found");
    return;
  }
  const ext = path.extname(target).toLowerCase();
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
  fs.createReadStream(target).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`VectorTrade local preview running at http://127.0.0.1:${PORT}`);
});
