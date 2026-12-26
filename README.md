# VectorTrade Public Showcase

Pure static frontend terminal for **VectorTrade Global Strategy ML (v4.0.0)** across the **207 NSE Nifty 200** stock universe. Built strictly with HTML, CSS, and vanilla JavaScript (zero backend required), fetching single-stock predictions directly from the Oracle Cloud inference endpoint (protected server-side by per-key rate limits).

## Features

- **Pure Static Architecture**: Deploy directly to any static host or serve locally with `python -m http.server` / `npx serve`.
- **207-Stock Searchable Selector**: Instant filtering by symbol, company name, or sector, plus sector dropdown and quick-pick chips.
- **Client-Side IP & Account Rate Limiting (Checked Before Calling Oracle)**:
  - **Guest Visitors (IP-Bound)**: Detects visitor IP (`api.ipify.org`) and enforces `1 stock analysis per day per IP` (IST calendar day). Attempting a second stock opens the Sign In / Register gate without sending any request to Oracle.
  - **Registered Members**: Client-side accounts stored with SHA-256 salted password hashes in `localStorage`, unlocking up to `3 stock analyses per minute` with a live sliding-window cooldown timer.
- **Trade Geometry & Confidence UI**: Signal & Direction hero badge, proportional SVG price ladder (`Stop Loss`, `Entry`, `Close`, `Target`), Risk/Reward ratio, 4-metric ML probability matrix, telemetry provenance strip, and session history cache.

## Local Preview

```bash
python -m http.server 8080
```
Then open `http://localhost:8080`.

> **Note on HTTPS Origins:** Because the Oracle endpoint currently serves over `http://130.210.73.64:8080`, opening the site over `http://` (e.g., `http://localhost:8080`) allows direct browser `fetch()` without mixed-content blocking. If hosted on an `https://` domain, place an HTTPS reverse proxy (such as Cloudflare Tunnel or Nginx+Certbot) in front of the Oracle server and update `ORACLE_BASE_URL` in `assets/js/config.js`.
