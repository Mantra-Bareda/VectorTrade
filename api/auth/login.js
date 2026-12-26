const config = require("../../lib/config");
const { signToken } = require("../../lib/crypto_utils");
const {
  isHttpsRequest,
  serializeCookie,
  appendSetCookie,
  readJsonBody,
  sendJson,
} = require("../../lib/http_utils");
const { authenticateUser, getUserQuota } = require("../../lib/store");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { status: "ERROR", message: "Method not allowed" });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { status: "ERROR", message: err.message || "Invalid JSON body" });
  }

  const identifier = body.identifier || body.username || body.email || "";
  const password = body.password || "";

  const user = await authenticateUser({ identifier, password });
  if (!user) {
    return sendJson(res, 401, {
      status: "ERROR",
      message: "Invalid username/email or password.",
    });
  }

  const token = signToken({
    uid: user.id,
    username: user.username,
    name: user.name,
    email: user.email,
    exp: Date.now() + config.sessionMaxAgeSec * 1000,
  });

  appendSetCookie(
    res,
    serializeCookie(config.sessionCookieName, token, {
      maxAge: config.sessionMaxAgeSec,
      httpOnly: true,
      sameSite: "Lax",
      secure: isHttpsRequest(req),
    })
  );

  const quota = await getUserQuota(user.id);
  return sendJson(res, 200, {
    status: "SUCCESS",
    message: "Signed in successfully.",
    user,
    quota,
  });
};
