# VectorTrade Public Showcase

Static frontend terminal for **VectorTrade Global Strategy (v4.0.0)** across the **207 NSE Nifty 200** stock universe, deployed on **Vercel** while fetching live predictions from the Oracle Cloud ML engine.

## Architecture

- **Frontend (`index.html`, `analyze.html`, `login.html`, `register.html`, `assets/`, `data/`)**: Pure HTML, CSS, and vanilla JavaScript with client-side IP detection (`1 stock/day` guest limit), local member accounts (`3 stocks/minute` sliding window), holdout performance chart (`data/performance.json`), and 207-stock searchable selector (`data/stocks.json`).
- **Vercel HTTPS Relay (`api/global.js`, `vercel.json`)**: Because the Oracle inference server runs over `http://130.210.73.64:8080`, browsers block direct `http://` calls from `https://*.vercel.app` origins (Mixed Content). When served over `https://`, the frontend calls `/api/global?symbol=...`, and Vercel's lightweight serverless relay forwards the request server-side to Oracle. When served locally over `http://`, the browser calls Oracle directly.

## Local Preview

```bash
python -m http.server 8080
```
Open `http://localhost:8080`.

## Deploying on Vercel

1. Import `Mantra-Bareda/VectorTrade` into Vercel (Framework Preset: **Other**, Build Command: *(empty)*, Output Directory: `.`).
2. *(Optional)* Set `ORACLE_BASE_URL` and `ORACLE_API_KEY` in Vercel Project Environment Variables if you want to override the defaults in `api/global.js`.
3. Deploy — `index.html`, `analyze.html`, and `/api/global` work automatically with zero build step.
