# PROJECT_DETAILS.md — VectorTrade

**Last Updated:** 2026-12-27

## 1. Overview

- **Project Name:** VectorTrade
- **Summary:** A web application and 5-stage Jupyter ML pipeline that evaluates 207 NSE Nifty 200 equities using a 7-model Global Strategy ensemble (v4.0.0) and displays entry, stop-loss, target price levels, ML confidence scores, and trade trigger gates.
- **Problem It Solves:** Gives retail traders and portfolio reviewers a clean, rate-limited interface to inspect out-of-sample backtest results and query single-stock ML inference without exposing raw model weights or permitting unbounded API traffic.
- **Target Users & Roles:**
  - **Guest Visitor:** Views 1-year holdout performance on the overview page and runs **1 stock analysis per day** (tracked per IP address in IST).
  - **Registered Member:** Creates a free local account via self-registration to unlock up to **3 stock analyses per minute**.

---

## 2. Deployment & Live Links

| Component | Hosting Platform | Live URL | Branch / Auto-Deploy | Uptime / Note |
| :--- | :--- | :--- | :--- | :--- |
| Frontend (Static HTML/CSS/JS) | Cloudflare Pages *(Vercel static also supported)* | Coming soon | `main` (GitHub Public) | Static CDN delivery |
| Inference Relay | Cloudflare Worker / Vercel Function (`api/global.js`) | Coming soon | `main` (GitHub Public) | Relays HTTPS browser calls to the inference server |
| Client Auth & Quota State | Browser `localStorage` + `sessionStorage` + Cookie | N/A (Client-side) | N/A | Zero external database required |
| ML Training & Evaluation Pipeline | GitHub Reference Notebooks (`*.ipynb`) | Coming soon *(Offline Python)* | `main` (GitHub Public) | Runs locally on Python 3.11+ |

- **Repository Visibility:** Public

---

## 3. Key Features (Verified from Codebase)

- **1-Year Blind Holdout Overview (`index.html`, `assets/js/home.js`, `data/performance.json`):** Displays an interactive 244-point SVG equity curve (`+27.98%` return, `-6.22%` max drawdown, `4.50x` return/DD) with hover crosshair readout alongside a 6-row holdout audit table (`58.95%` win rate, `1.82` profit factor, `1 : 2.04` average reward-to-risk, `74.96%` UP precision, `-2.61%` average stop loss, `207` stocks).
- **207-Stock Searchable Selector (`analyze.html`, `assets/js/analyzer.js`, `data/stocks.json`):** Typeahead combobox filtering across ticker symbol, company name, and sector, paired with keyboard navigation, quick-pick chips, and a sector filter dropdown.
- **ML Confidence & Trade Trigger Gate Panel (`analyze.html`, `assets/js/analyzer.js`):** Displays the weighted ensemble confidence score (`consensus_pct`), trade decision (`BUY · Take trade`, `SELL · Bearish`, or `HOLD · No trade`), and live `PASS`/`FAIL` status with threshold markers for all 4 `BUY` qualification gates (`Probability Up >= 56.0%`, `Overall Conviction >= 26.0%`, `Stop-Loss Safety >= 44.0%`, `Reward to Risk >= 1 : 1.70`).
- **Price Geometry SVG Ladder & Execution Levels (`analyze.html`, `assets/js/analyzer.js`):** Plots `Stop loss`, `Entry`, `Close`, and `Target` on a proportional horizontal axis with shaded risk/reward zones, `Risk / share`, and predicted gain/risk percentages.
- **Tiered Rate Limiting (`assets/js/api.js`):**
  - Resolves visitor IP via `api.ipify.org` / `api64.ipify.org` and enforces `1 stock/day` per IP (`Asia/Kolkata` calendar day) before sending any inference request.
  - Enforces a `3 stocks/minute` sliding window for signed-in members with a live cooldown timer.
- **Client-Side Registration & Sign-In (`login.html`, `register.html`, `assets/js/auth.js`, `assets/js/api.js`):** Salted `SHA-256` password hashing using Web Crypto (`crypto.subtle.digest`) with pending-symbol preservation across login/register redirects.
- **HTTPS-to-HTTP Inference Relay (`api/global.js`, `vercel.json`):** Validates ticker format and forwards `GET /api/global?symbol=<SYMBOL>` server-side when the frontend is served over `https://`.
- **5-Stage Global ML Notebook Pipeline (`5_years_*.ipynb`):** Reproducible Jupyter workflow for downloading 5-year Nifty 200 OHLCV + Nifty 50 data, generating technical/sector/macro features, cleaning columns, training the 7-model Global Strategy V4 ensemble (`models/global_models/`), and evaluating the 1-year blind holdout.

### Planned / Roadmap
- Production Cloudflare Pages + Cloudflare Worker live deployment URLs (currently marked **Coming soon**).

---

## 4. How It Works (Architecture & Flow)

1. **Overview Flow (`index.html`):** Browser loads `data/performance.json` and renders the 244-point SVG equity curve and holdout summary table.
2. **Quota & Auth Check (`analyze.html` -> `assets/js/api.js`):**
   - If a valid session exists in `localStorage` (`vt_active_session_v1`), the client checks the user's 60-second sliding window (`3` requests max).
   - Otherwise, the client detects the visitor's IP (`api.ipify.org`) and checks the IST daily counter in `localStorage` + `vt_guest_used_date` cookie (`1` request max). If exhausted, the auth gate modal opens and no inference request is sent.
3. **Inference Request:**
   - Over `https://`, `assets/js/api.js` calls same-origin `GET /api/global?symbol=<SYMBOL>`, which `api/global.js` (or Cloudflare Worker) relays with `Authorization: Bearer <ORACLE_API_KEY>` to the inference server.
   - Over local `http://`, `assets/js/api.js` requests the inference endpoint directly.
4. **Visualization:** Returned JSON fields (`signal`, `direction`, `consensus_pct`, `prob_*`, `entry_price`, `sl_price`, `target_price`, `rr_ratio`, telemetry) populate the Signal Hero, ML Confidence & Trade Trigger Gate, Price Ladder, Execution Levels, and Session History.

```text
[Browser Static UI: index.html / analyze.html / login.html / register.html]
   │
   ├─► Client Store (assets/js/api.js): Web Crypto Auth + 1/day IP & 3/min User Limits
   │
   ├─► (HTTPS Deployment) ──► [Cloudflare Worker / Vercel Relay: api/global.js]
   │                                  │ (Injects ORACLE_API_KEY from env)
   └─► (Local HTTP) ──────────────────┴──► [Remote Global ML Inference API]
```

---

## 5. Tech Stack

| Layer | Technology |
| :--- | :--- |
| Frontend | HTML5, CSS3, Vanilla JavaScript (ES6+), SVG |
| Backend / Relay | Serverless Node.js (`api/global.js`) / Cloudflare Worker (planned) |
| Database / Storage | Browser `localStorage`, `sessionStorage`, HTTP Cookies, Static JSON (`data/*.json`) |
| Authentication | Client-side Web Crypto API (`SHA-256` + 16-byte random salt) |
| ML & Data Notebooks | Python 3.11+, `pandas`, `numpy`, `yfinance`, `xgboost`, `scikit-learn` (`HistGradientBoostingClassifier`, `SimpleImputer`, `StandardScaler`), `joblib`, `requests` |
| Styling & Typography | Custom CSS (`#161615` warm graphite palette, `4px` grid), `IBM Plex Sans`, `IBM Plex Mono` |
| Deployment / Tooling | Cloudflare Pages & Workers (target), Vercel (`vercel.json`), GitHub (`main`) |

---

## 6. Project Structure

```text
VectorTrade/
├── AGENTS.md                               # Permanent agent documentation maintenance rules
├── PROJECT_DETAILS.md                      # Complete project and ML architecture reference
├── README.md                               # Quickstart, ML pipeline guide, and deployment notes
├── vercel.json                             # Cache-Control and security headers for /api/*
├── index.html                              # Overview homepage with 1Y holdout equity curve & audit
├── analyze.html                            # Single-stock analyzer, trigger gates, and price ladder
├── login.html                              # Member sign-in page
├── register.html                           # Member registration page
├── api/
│   └── global.js                           # Serverless HTTPS-to-HTTP relay for stock inference
├── assets/
│   ├── css/styles.css                      # Warm graphite theme, 4px grid, and component styles
│   └── js/
│       ├── config.js                       # Client endpoint, IP lookup URLs, and quota constants
│       ├── api.js                          # Auth store, IP/user rate limiters, and inference client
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

- **Auth Mechanism:** Email/Username + Password stored locally in the browser (`vt_users_v1` and `vt_active_session_v1` in `localStorage`), hashed with per-user 16-byte random salts via Web Crypto `SHA-256`.
- **Self-Registration:** Enabled via `register.html` (requires full name, unique 3–24 char username, valid email, and >= 6 char password).
- **Roles & Access Rules:**
  - **Guest (Unauthenticated):** `1` stock analysis per IST day per detected IP address; 2nd attempt redirects to sign-in/registration while saving the target ticker.
  - **Member (Authenticated):** `3` stock analyses per 60-second sliding window with no daily cap.

---

## 8. Environment Variables & Secrets Required

| Variable Name | Used By | Purpose |
| :--- | :--- | :--- |
| `ORACLE_BASE_URL` | Inference Relay (`api/global.js` / Cloudflare Worker) | Base URL of the remote ML inference endpoint |
| `ORACLE_API_KEY` | Inference Relay (`api/global.js` / Cloudflare Worker) | Bearer token sent server-side to authorize single-stock inference requests |

*(Note: Never commit real secret values or `.env` files to the public repository.)*

---

## 9. Local Setup & Run Commands

### A. Web Application (Local Preview)
```bash
# 1. Clone the repository
git clone git@github.com-id_1:Mantra-Bareda/VectorTrade.git
cd VectorTrade

# 2. Serve the static site over local HTTP
python -m http.server 8080

# 3. Open in your browser
# http://localhost:8080
```

### B. ML Model Training & Evaluation Notebooks
```bash
# 1. Install Python dependencies for the notebooks
pip install pandas numpy yfinance xgboost scikit-learn joblib requests jupyter

# 2. Launch Jupyter and execute notebooks in order:
#    1) 5_years_1_download.ipynb
#    2) 5_years_2_feature_generation.ipynb
#    3) 5_years_3_data_cleaning.ipynb
#    4) 5_years_4.2_global_model_training.ipynb
#    5) 5_years_5.2_global_inference.ipynb
jupyter notebook
```

---

## 10. Changelog / Last Updated

| Date | Change Summary | Files Touched |
| :--- | :--- | :--- |
| 2026-12-27 | Added `PROJECT_DETAILS.md`, `AGENTS.md`, aligned notebooks `4.2` & `5.2` to Global Strategy V4 ensemble, and synced `README.md` | `PROJECT_DETAILS.md`, `AGENTS.md`, `README.md`, `5_years_4.2_global_model_training.ipynb`, `5_years_5.2_global_inference.ipynb` |
| 2026-12-27 | Added Vercel HTTPS-to-HTTP relay for single-stock inference | `api/global.js`, `vercel.json`, `assets/js/api.js`, `README.md` |
| 2026-12-27 | Redesigned UI with warm graphite theme (`IBM Plex`), clean overview homepage, and ML Confidence & Trade Trigger Gate panel | `index.html`, `analyze.html`, `login.html`, `register.html`, `assets/css/styles.css`, `assets/js/home.js`, `assets/js/analyzer.js`, `data/performance.json` |
| 2026-12-26 | Initialized pure static frontend with 207-stock selector, IP daily quota, and client auth | `index.html`, `login.html`, `register.html`, `assets/js/config.js`, `assets/js/api.js`, `assets/js/auth.js`, `data/stocks.json` |
