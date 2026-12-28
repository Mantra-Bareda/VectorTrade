# PROJECT_DETAILS.md — VectorTrade

**Last Updated:** 2026-12-28

## 1. Overview

- **Project Name:** VectorTrade
- **Summary:** A web application and 5-stage Jupyter ML pipeline that evaluates 207 NSE Nifty 200 equities using a 7-model Global Strategy ensemble (v4.0.0) and displays entry, stop-loss, target price levels, ML confidence scores, and trade trigger gates.
- **Problem It Solves:** Gives retail traders and portfolio reviewers a clean, rate-limited interface to inspect out-of-sample backtest results and query single-stock ML inference with encrypted transport and zero exposed API keys in client code.
- **Target Users & Roles:**
  - **Guest Visitor:** Views 1-year holdout performance on the overview page and runs **1 stock analysis per day** (tracked per IP address in IST).
  - **Registered Member:** Creates a free local account via self-registration to unlock up to **3 stock analyses per minute**.

---

## 2. Deployment & Live Links

| Component | Hosting Platform | Live URL | Branch / Auto-Deploy | Uptime / Note |
| :--- | :--- | :--- | :--- | :--- |
| Frontend (Static HTML/CSS/JS) | Cloudflare Pages / Vercel Static | Coming soon | `main` (GitHub Public) | Static CDN delivery |
| Encrypted Inference Relay | Vercel Serverless / Cloudflare Worker (`api/global.js`) | Coming soon | `main` (GitHub Public) | ECDH + AES-256-GCM relay; reads secrets from env vars only |
| Client Auth & Quota State | Browser `localStorage` + `sessionStorage` + Cookie | N/A (Client-side) | N/A | Encrypted at rest via Web Crypto AES-256-GCM |
| ML Training & Evaluation Pipeline | GitHub Reference Notebooks (`*.ipynb`) | Coming soon *(Offline Python)* | `main` (GitHub Public) | Runs locally on Python 3.11+ |

- **Repository Visibility:** Public

---

## 3. Key Features (Verified from Codebase)

- **1-Year Blind Holdout Overview (`index.html`, `assets/js/home.js`, `data/performance.json`):** Displays an interactive 244-point SVG equity curve (`+27.98%` return, `-6.22%` max drawdown, `4.50x` return/DD) with hover crosshair readout alongside a 6-row holdout audit table (`58.95%` win rate, `1.82` profit factor, `1 : 2.04` average reward-to-risk, `74.96%` UP precision, `-2.61%` average stop loss, `207` stocks).
- **207-Stock Searchable Selector (`analyze.html`, `assets/js/analyzer.js`, `data/stocks.json`):** Typeahead combobox filtering across ticker symbol, company name, and sector, paired with keyboard navigation, quick-pick chips, and a sector filter dropdown.
- **ML Confidence & Trade Trigger Gate Panel (`analyze.html`, `assets/js/analyzer.js`):** Displays the weighted ensemble confidence score (`consensus_pct`), trade decision (`BUY · Take trade`, `SELL · Bearish`, or `HOLD · No trade`), and live `PASS`/`FAIL` status with threshold markers for all 4 `BUY` qualification gates (`Probability Up >= 56.0%`, `Overall Conviction >= 26.0%`, `Stop-Loss Safety >= 44.0%`, `Reward to Risk >= 1 : 1.70`).
- **Price Geometry SVG Ladder & Execution Levels (`analyze.html`, `assets/js/analyzer.js`):** Plots `Stop loss`, `Entry`, `Close`, and `Target` on a proportional horizontal axis with shaded risk/reward zones, `Risk / share`, and predicted gain/risk percentages.
- **End-to-End Encrypted Relay (`api/global.js`, `assets/js/api.js`):** Performs an ephemeral **ECDH P-256 + HKDF-SHA256** key exchange (`GET /api/global?handshake=1`) with an AES-256-GCM sealed server ticket, encrypts both the stock request (`POST /api/global`) and the inference response with **AES-256-GCM** (random 12-byte IV + AAD + 60s replay window), and injects `ORACLE_API_KEY` strictly server-side from environment variables.
- **Encrypted Client Storage & PBKDF2 Auth (`login.html`, `register.html`, `assets/js/auth.js`, `assets/js/api.js`):** Hashes passwords with **PBKDF2-HMAC-SHA256** (100,000 iterations, 16-byte random salt) and encrypts `localStorage` / `sessionStorage` records (`vt_users_enc`, `vt_session_enc`, `vt_ip_quota_enc`, `vt_user_rl_enc`, `vt_session_history_enc`, `vt_ip_enc`) at rest using Web Crypto **AES-256-GCM**.
- **Tiered Rate Limiting (`assets/js/api.js`):**
  - Resolves visitor IP via `api.ipify.org` / `api64.ipify.org` and enforces `1 stock/day` per IP (`Asia/Kolkata` calendar day) before sending any inference request.
  - Enforces a `3 stocks/minute` sliding window for signed-in members with a live cooldown timer.
- **5-Stage Global ML Notebook Pipeline (`5_years_*.ipynb`):** Reproducible Jupyter workflow for downloading 5-year Nifty 200 OHLCV + Nifty 50 data, generating technical/sector/macro features, cleaning columns, training the 7-model Global Strategy V4 ensemble (`models/global_models/`), and evaluating the 1-year blind holdout.

### Planned / Roadmap
- Production Cloudflare / Vercel live deployment URLs (currently marked **Coming soon**).

---

## 4. How It Works (Architecture & Flow)

1. **Overview Flow (`index.html`):** Browser loads `data/performance.json` and renders the 244-point SVG equity curve and holdout summary table.
2. **Quota & Auth Check (`analyze.html` -> `assets/js/api.js`):**
   - Browser decrypts local encrypted vault records (`AES-256-GCM`).
   - If signed in, checks the 60-second sliding window (`3` requests max). Otherwise, detects visitor IP and checks the IST daily counter (`1` request max). Exhausted requests stop locally without contacting the relay.
3. **Encrypted Handshake & Request (`assets/js/api.js` <-> `api/global.js`):**
   - Browser calls `GET api/global?handshake=1` to receive an ephemeral ECDH P-256 public key and AES-GCM sealed server ticket.
   - Browser generates an ephemeral ECDH P-256 keypair, derives a shared AES-256-GCM key via HKDF-SHA256, encrypts `{ symbol, ts, nonce }`, and posts the ciphertext envelope to `POST api/global`.
   - `api/global.js` unseals the ticket, derives the identical AES-256-GCM key, decrypts and validates the request, calls the remote ML endpoint server-side with `ORACLE_API_KEY` from environment variables, and returns the analysis encrypted under AES-256-GCM.
4. **Visualization:** Browser decrypts the response and renders the Signal Hero, ML Confidence & Trade Trigger Gate, Price Ladder, Execution Levels, and encrypted Session History.

```text
[Browser UI: AES-256-GCM Storage + PBKDF2 Auth + Rate Limits]
   │
   ├─► GET api/global?handshake=1  (Ephemeral ECDH P-256 + Sealed Ticket)
   ├─► POST api/global             (AES-256-GCM Encrypted Request & Response)
   ▼
[Serverless Relay: api/global.js / dev-server.js]
   │ (Reads ORACLE_BASE_URL, ORACLE_API_KEY, TRANSPORT_SECRET from env)
   ▼
[Remote Global ML Inference API]
```

---

## 5. Tech Stack

| Layer | Technology |
| :--- | :--- |
| Frontend | HTML5, CSS3, Vanilla JavaScript (ES6+), SVG, Web Crypto API (`ECDH P-256`, `HKDF`, `AES-256-GCM`, `PBKDF2`) |
| Backend / Relay | Node.js Serverless (`api/global.js`) using native `crypto` (`ECDH P-256`, `HKDF`, `AES-256-GCM`) |
| Database / Storage | Encrypted browser `localStorage` & `sessionStorage` (`AES-256-GCM`), Cookie, Static JSON (`data/*.json`) |
| Authentication | Client-side `PBKDF2-HMAC-SHA256` (100k iterations + 16-byte salt) |
| ML & Data Notebooks | Python 3.11+, `pandas`, `numpy`, `yfinance`, `xgboost`, `scikit-learn` (`HistGradientBoostingClassifier`, `SimpleImputer`, `StandardScaler`), `joblib`, `requests` |
| Styling & Typography | Custom CSS (`#161615` warm graphite palette, `4px` grid), `IBM Plex Sans`, `IBM Plex Mono` |
| Deployment / Tooling | Vercel (`vercel.json`), Cloudflare Pages & Workers (target), GitHub (`main`) |

---

## 6. Project Structure

```text
VectorTrade/
├── AGENTS.md                               # Permanent agent documentation maintenance rules
├── PROJECT_DETAILS.md                      # Complete project and ML architecture reference
├── README.md                               # Quickstart, ML pipeline guide, and deployment notes
├── .env.example                            # Template for required relay environment variables
├── dev-server.js                           # Local Node static + encrypted /api/global dev server
├── vercel.json                             # Cache-Control and security headers for /api/*
├── index.html                              # Overview homepage with 1Y holdout equity curve & audit
├── analyze.html                            # Single-stock analyzer, trigger gates, and price ladder
├── login.html                              # Member sign-in page
├── register.html                           # Member registration page
├── api/
│   └── global.js                           # ECDH + AES-256-GCM encrypted inference relay
├── assets/
│   ├── css/styles.css                      # Warm graphite theme, 4px grid, and component styles
│   └── js/
│       ├── config.js                       # Public client config (relay path, quotas, IP providers)
│       ├── api.js                          # Web Crypto vault, ECDH/AES-GCM client, auth, rate limits
│       ├── home.js                         # Holdout performance loader and interactive SVG chart
│       ├── analyzer.js                     # 207-stock combobox, SVG ladder, and gate rendering
│       └── auth.js                         # Login/register form handlers and pending-stock flow
├── data/
│   ├── performance.json                    # Verified 1Y holdout summary and 244-day equity curve
│   └── stocks.json                         # 207 NSE Nifty 200 symbols, company names, and sectors
├── 5_years_1_download.ipynb                # Step 1: Download 5Y NSE Nifty 200 + Nifty 50 OHLCV
├── 5_years_2_feature_generation.ipynb      # Step 2: Compute technical, candlestick, and sector features
├── 5_years_3_data_cleaning.ipynb           # Step 3: Clean and combine into 5_year_final_data.csv
├── 5_years_4.2_global_model_training.ipynb # Step 4: Train 7-model Global Strategy V4 ensemble
└── 5_years_5.2_global_inference.ipynb      # Step 5: Score 1Y holdout and apply 4-gate consensus rules
```

---

## 7. Authentication & Roles

- **Auth Mechanism:** Email/Username + Password stored in encrypted browser storage (`vt_users_enc`, `vt_session_enc`), hashed via **PBKDF2-HMAC-SHA256** (`100,000` iterations, 16-byte random salt) and encrypted at rest with **AES-256-GCM**.
- **Self-Registration:** Enabled via `register.html` (requires full name, unique 3–24 char username, valid email, and >= 6 char password).
- **Roles & Access Rules:**
  - **Guest (Unauthenticated):** `1` stock analysis per IST day per detected IP address; 2nd attempt prompts sign-in/registration while saving the target ticker.
  - **Member (Authenticated):** `3` stock analyses per 60-second sliding window with no daily cap.

---

## 8. Environment Variables & Secrets Required

| Variable Name | Used By | Purpose |
| :--- | :--- | :--- |
| `ORACLE_BASE_URL` | Relay (`api/global.js`, `dev-server.js`) | Base URL of the remote ML inference endpoint (kept out of browser JS) |
| `ORACLE_API_KEY` | Relay (`api/global.js`, `dev-server.js`) | Bearer secret token injected server-side for ML inference |
| `TRANSPORT_SECRET` | Relay (`api/global.js`, `dev-server.js`) | 32-byte key used to seal/unseal ephemeral ECDH handshake tickets via AES-256-GCM |
| `PORT` | Local dev server (`dev-server.js`) | Optional local HTTP port (defaults to `8080`) |

*(Note: Never commit `.env` or raw secret values to the public repository.)*

---

## 9. Local Setup & Run Commands

### A. Web Application (Local Encrypted Preview)
```bash
# 1. Clone the repository
git clone git@github.com-id_1:Mantra-Bareda/VectorTrade.git
cd VectorTrade

# 2. Configure local environment variables
cp .env.example .env
# Fill in ORACLE_BASE_URL, ORACLE_API_KEY, and TRANSPORT_SECRET in .env

# 3. Start local static + encrypted relay server (Node.js 20+)
node dev-server.js

# 4. Open in your browser
# http://127.0.0.1:8080
```

### B. ML Model Training & Evaluation Notebooks
```bash
pip install pandas numpy yfinance xgboost scikit-learn joblib requests jupyter
jupyter notebook
```
Run `5_years_1_download.ipynb` → `5_years_2_feature_generation.ipynb` → `5_years_3_data_cleaning.ipynb` → `5_years_4.2_global_model_training.ipynb` → `5_years_5.2_global_inference.ipynb`.

---

## 10. Changelog / Last Updated

| Date | Change Summary | Files Touched |
| :--- | :--- | :--- |
| 2026-12-28 | Removed all plaintext secrets from public files; added ECDH P-256 + HKDF + AES-256-GCM relay encryption, PBKDF2 passwords, AES-256-GCM encrypted browser storage, and `dev-server.js` | `api/global.js`, `assets/js/config.js`, `assets/js/api.js`, `assets/js/auth.js`, `assets/js/analyzer.js`, `dev-server.js`, `.env.example`, `PROJECT_DETAILS.md`, `README.md` |
| 2026-12-27 | Added `PROJECT_DETAILS.md`, `AGENTS.md`, aligned notebooks `4.2` & `5.2` to Global Strategy V4 ensemble, and synced `README.md` | `PROJECT_DETAILS.md`, `AGENTS.md`, `README.md`, `5_years_4.2_global_model_training.ipynb`, `5_years_5.2_global_inference.ipynb` |
| 2026-12-27 | Added Vercel HTTPS-to-HTTP relay for single-stock inference | `api/global.js`, `vercel.json`, `assets/js/api.js`, `README.md` |
| 2026-12-27 | Redesigned UI with warm graphite theme (`IBM Plex`), clean overview homepage, and ML Confidence & Trade Trigger Gate panel | `index.html`, `analyze.html`, `login.html`, `register.html`, `assets/css/styles.css`, `assets/js/home.js`, `assets/js/analyzer.js`, `data/performance.json` |
| 2026-12-26 | Initialized pure static frontend with 207-stock selector, IP daily quota, and client auth | `index.html`, `login.html`, `register.html`, `assets/js/config.js`, `assets/js/api.js`, `assets/js/auth.js`, `data/stocks.json` |
