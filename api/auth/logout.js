const config = require("../../lib/config");
const {
  isHttpsRequest,
  serializeCookie,
  appendSetCookie,
  sendJson,
} = require("../../lib/http_utils");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { status: "ERROR", message: "Method not allowed" });
  }
  appendSetCookie(
    res,
    serializeCookie(config.sessionCookieName, "", {
      maxAge: 0,
      httpOnly: true,
      sameSite: "Lax",
      secure: isHttpsRequest(req),
    })
  );
  return sendJson(res, 200, { status: "SUCCESS", message: "Signed out." });
};
