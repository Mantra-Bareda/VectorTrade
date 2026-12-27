# VectorTrade

Web interface and reproducible 5-stage Jupyter ML pipeline for evaluating **207 NSE Nifty 200** equities using the **Global Strategy XGB-Top80 V4 (`4.0.0`)** ensemble.

- **Live Deployment:** Coming soon *(Cloudflare Pages + Worker / Vercel)*
- **Repository Visibility:** Public
- **Full Technical Reference:** See [PROJECT_DETAILS.md](./PROJECT_DETAILS.md)

---

## What This Project Includes

1. **Overview & Holdout Results (`index.html`)**
   - Interactive 244-day SVG equity curve (`+27.98%` 1-year blind holdout return, `-6.22%` max drawdown, `4.50x` return/DD) and holdout audit table (`58.95%` win rate, `1.82` profit factor, `1 : 2.04` average reward-to-risk, `74.96%` UP precision).
2. **Single-Stock ML Analyzer (`analyze.html`)**
   - Searchable selector across all **207 NSE Nifty 200** stocks (`data/stocks.json`) with sector filtering and quick picks.
   - Displays **ML Confidence**, the **4 Trade Trigger Gates** (`Probability Up >= 56.0%`, `Overall Conviction >= 26.0%`, `Stop-Loss Safety >= 44.0%`, `Reward to Risk >= 1 : 1.70`), an interactive **Price Geometry SVG Ladder** (`Stop loss`, `Entry`, `Close`, `Target`), execution levels, and telemetry.
3. **Authentication & Tiered Rate Limiting (`login.html`, `register.html`, `assets/js/api.js`)**
   - **Guest (IP-bound):** `1` stock analysis per day (IST) tracked before sending any inference request.
   - **Member (Registered):** Client-side `SHA-256` salted accounts with `3` stock analyses per minute.
4. **5-Stage Global ML Pipeline (`5_years_*.ipynb`)**
   - `5_years_1_download.ipynb` — Downloads 5-year historical OHLCV for Nifty 200 constituents + Nifty 50 index data via `yfinance`.
   - `5_years_2_feature_generation.ipynb` — Generates moving averages, Bollinger Bands, RSI, ATR, candlestick, volume, relative strength, and sector features.
   - `5_years_3_data_cleaning.ipynb` — Cleans and merges stock feature files into `5_year_final_data.csv`.
   - `5_years_4.2_global_model_training.ipynb` — Performs chronological Top-80 feature selection and trains the 7-model Global Strategy V4 ensemble (`up_binary_model`, `direction_3class_model`, `target_model`, `sl_model`, `sl_safe_model`, `overall_model`, `entry_model`) on a strict 1-year blind holdout split.
   - `5_years_5.2_global_inference.ipynb` — Runs ensemble inference on `5_year_holdout_1y.csv` and evaluates `BUY` / `SELL` / `HOLD` signals using the 4-gate consensus rules.

---

## Local Setup

### Run the Web App Locally
```bash
git clone git@github.com-id_1:Mantra-Bareda/VectorTrade.git
cd VectorTrade
python -m http.server 8080
```
Open `http://localhost:8080`.

### Run the ML Notebooks Locally
```bash
pip install pandas numpy yfinance xgboost scikit-learn joblib requests jupyter
jupyter notebook
```
Run notebooks `1` → `2` → `3` → `4.2` → `5.2` in order.

---

## Deployment

- **Status:** Coming soon (Cloudflare Pages + Worker / Vercel).
- Set `ORACLE_BASE_URL` and `ORACLE_API_KEY` as environment variables on your hosting platform when deploying `api/global.js` or a Cloudflare Worker relay.
