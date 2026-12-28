# VectorTrade

Web interface and reproducible 5-stage Jupyter ML pipeline for evaluating **207 NSE Nifty 200** equities using the **Global Strategy XGB-Top80 V4 (`4.0.0`)** ensemble.

- **Live Deployment:** Coming soon *(Vercel / Cloudflare)*
- **Repository Visibility:** Public
- **Full Technical Reference:** See [PROJECT_DETAILS.md](./PROJECT_DETAILS.md)

---

## Security & Encryption

- **Zero Exposed Secrets in Client Code:** `ORACLE_BASE_URL`, `ORACLE_API_KEY`, and `TRANSPORT_SECRET` are stored strictly in server/Vercel environment variables (`.env` locally, gitignored) and never appear in client JavaScript or tracked Git files.
- **End-to-End Encrypted Relay (`api/global.js`):** Every analysis request uses an ephemeral **ECDH P-256 + HKDF-SHA256** handshake and **AES-256-GCM** encrypted request/response envelopes with a 60-second replay window.
- **Encrypted Client Storage (`assets/js/api.js`):** Passwords use **PBKDF2-HMAC-SHA256** (`100,000` iterations + random salt), and local auth/quota/history state is encrypted at rest via Web Crypto **AES-256-GCM**.

---

## Local Setup

### Run the Web App Locally
```bash
git clone git@github.com-id_1:Mantra-Bareda/VectorTrade.git
cd VectorTrade
cp .env.example .env
# Edit .env with your ORACLE_BASE_URL, ORACLE_API_KEY, and TRANSPORT_SECRET
node dev-server.js
```
Open `http://127.0.0.1:8080`.

### Run the ML Notebooks Locally
```bash
pip install pandas numpy yfinance xgboost scikit-learn joblib requests jupyter
jupyter notebook
```
Run `5_years_1_download.ipynb` → `5_years_2_feature_generation.ipynb` → `5_years_3_data_cleaning.ipynb` → `5_years_4.2_global_model_training.ipynb` → `5_years_5.2_global_inference.ipynb`.

---

## Deploying on Vercel

1. Import `Mantra-Bareda/VectorTrade` into Vercel (Framework Preset: **Other**, Output Directory: `.`).
2. Add **Environment Variables** in Project Settings:
   - `ORACLE_BASE_URL`
   - `ORACLE_API_KEY`
   - `TRANSPORT_SECRET`
3. Deploy — static pages and `/api/global` work automatically.
