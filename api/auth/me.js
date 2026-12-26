const { getClientIp } = require("../../lib/crypto_utils");
const { getSessionUser, getAnonCookieCount, sendJson } = require("../../lib/http_utils");
const { getIpQuota, getUserQuota } = require("../../lib/store");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { status: "ERROR", message: "Method not allowed" });
  }
  const user = getSessionUser(req);
  if (user) {
    const quota = await getUserQuota(user.id);
    return sendJson(res, 200, { status: "SUCCESS", authenticated: true, user, quota });
  }
  const ip = getClientIp(req);
  const quota = await getIpQuota(ip, getAnonCookieCount(req, ip));
  return sendJson(res, 200, { status: "SUCCESS", authenticated: false, user: null, quota });
};
