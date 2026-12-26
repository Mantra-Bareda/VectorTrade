const config = require("../../lib/config");
const { signToken } = require("../../lib/crypto_utils");
const {
  isHttpsRequest,
  serializeCookie,
  appendSetCookie,
  readJsonBody,
  sendJson,
} = require("../../lib/http_utils");
const { registerUser, getUserQuota } = require("../../lib/store");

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

  const result = await registerUser({
    name: body.name,
    username: body.username,
    email: body.email,
    password: body.password,
  });

  if (!result.ok) {
    return sendJson(res, result.status || 400, {
      status: "ERROR",
      message: result.message,
    });
  }

  const user = result.user;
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
  return sendJson(res, 201, {
    status: "SUCCESS",
    message: "Account created successfully.",
    user,
    quota,
  });
};
