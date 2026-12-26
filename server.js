const http = require("http");
const fs = require("fs");
const path = require("path");
const config = require("./lib/config");
const { sendJson } = require("./lib/http_utils");

const PUBLIC_DIR = path.join(__dirname, "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

const API_ROUTES = {
  "/api/health": require("./api/health"),
  "/api/stocks": require("./api/stocks"),
  "/api/quota": require("./api/quota"),
  "/api/analyze": require("./api/analyze"),
  "/api/auth/register": require("./api/auth/register"),
  "/api/auth/login": require("./api/auth/login"),
  "/api/auth/logout": require("./api/auth/logout"),
  "/api/auth/me": require("./api/auth/me"),
};

function serveStaticFile(res, filePath) {
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.statusCode = 403;
    res.end("Forbidden");
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Not Found");
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  if (ext === ".html") {
    res.setHeader("Cache-Control", "no-cache");
  }
  fs.createReadStream(resolved).pipe(res);
}

function createAppServer() {
  return http.createServer(async (req, res) => {
    try {
      const parsed = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const pathname = parsed.pathname.replace(/\/+$/, "") || "/";

      const apiHandler = API_ROUTES[pathname];
      if (apiHandler) {
        await apiHandler(req, res);
        return;
      }

      if (pathname === "/") {
        return serveStaticFile(res, path.join(PUBLIC_DIR, "index.html"));
      }
      if (pathname === "/login") {
        return serveStaticFile(res, path.join(PUBLIC_DIR, "login.html"));
      }
      if (pathname === "/register") {
        return serveStaticFile(res, path.join(PUBLIC_DIR, "register.html"));
      }

      const relPath = pathname.replace(/^\/+/, "");
      return serveStaticFile(res, path.join(PUBLIC_DIR, relPath));
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { status: "ERROR", message: "Internal server error" });
      }
    }
  });
}

if (require.main === module) {
  const server = createAppServer();
  server.listen(config.port, () => {
    console.log(`VectorTrade Public Showcase listening at http://localhost:${config.port}`);
  });
}

module.exports = { createAppServer };
