(function () {
  // Public client configuration ONLY.
  // Secret API keys and upstream endpoints live strictly in server/Vercel environment variables.
  window.VECTORTRADE_CONFIG = {
    RELAY_ENDPOINT: "api/global",
    ANONYMOUS_DAILY_LIMIT: 1,
    USER_MINUTE_LIMIT: 3,
    USER_WINDOW_MS: 60 * 1000,
    IP_LOOKUP_URLS: [
      "https://api.ipify.org?format=json",
      "https://api64.ipify.org?format=json",
    ],
  };
})();
