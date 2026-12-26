# VectorTrade Public Showcase

Public-facing web terminal for querying **VectorTrade Global Strategy ML (v4.0.0)** single-stock predictions across the **207 NSE Nifty 200** equity universe via a secure server-side proxy.

## Features

- **207-Stock Searchable Universe**: Instant typeahead filter across ticker symbol, company name, and sector, plus quick-pick chips and sector filtering.
- **Tiered Rate Limiting (Enforced Before Upstream Calls)**:
  - **Guest Visitors (IP-Bound)**: `1 stock analysis per day per IP address` (IST calendar day). Attempting a second analysis prompts sign-in or free registration.
  - **Registered Members**: `3 stock analyses per minute` with no daily cap.
- **Authentication**: Dedicated `/login` and `/register` pages with `scrypt` salted password hashing and `HttpOnly` HMAC-SHA256 signed session cookies, preserving any pending stock symbol across sign-in.
- **Rich Output Visualization**: Signal & direction hero badge, proportional SVG price ladder (`Stop Loss`, `Model Entry`, `Last Close`, `Target Price`), risk-to-reward ratio, 4-metric ML confidence matrix, telemetry provenance strip, and session history cache.
- **Zero Exposed Secrets**: The browser never calls the Oracle inference server directly; all upstream requests and `ORACLE_API_KEY` injection happen exclusively on the server/serverless proxy.

## Local Development

1. Copy `.env.example` to `.env` and fill in your `ORACLE_BASE_URL`, `ORACLE_API_KEY`, and `SESSION_SECRET`.
2. Start the server (requires Node.js 20+, zero third-party npm dependencies):
   ```bash
   npm start
   ```
3. Open `http://localhost:3000`.

## Running Tests

```bash
npm test
```

## Deploying to Vercel

1. Import this repository into Vercel.
2. Set `ORACLE_BASE_URL`, `ORACLE_API_KEY`, and `SESSION_SECRET` in Vercel Project Environment Variables.
3. (Optional, recommended for globally persistent rate limits & accounts across serverless cold starts) Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
