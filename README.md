# StockMonitor AI 📈

A serverless **30-Minute Pre-Market Stock Portfolio Monitor & Multi-Agent Gemini Financial Advisor** built with **React + Vite**, **Cloudflare Workers**, **Cloudflare D1 (SQLite)**, **Yahoo Finance (`yahoo-finance2`)**, **Telegram Bot OTP**, and **Google Gemini (`@google/genai`)**.

## Core Capabilities
- **Telegram 6-Digit OTP Auth:** Passwordless registration & login using your Telegram phone number. New users confirm their phone once via a 1-tap Telegram bot link; returning users receive an instant 6-digit login OTP straight in Telegram.
- **Indian (`NSE` / `BSE`) & US (`NASDAQ` / `NYSE`) Portfolio Tracking:** Subscribe to `0` to `N` companies, set your **current share quantity** (and optional average buy price), and dynamically fetch each stock's exact exchange timezone & market opening bell time.
- **30-Minute Pre-Market AI Briefings:** Runs **30 minutes before each stock's local market opens** (`08:45 IST` for India NSE/BSE, `09:00 ET` for US NASDAQ/NYSE):
  1. **Price & Portfolio Variation:** Shows exact per-share variation (`₹` / `$` and `%`), traded range since the last briefing, and exact change in your holding value (`quantity × Δprice`).
  2. **Multi-Agent `BUY / HOLD / SELL` Committee:** Combines deterministic technical indicators (`RSI-14`, `SMA-20/50`, `MACD`, `ATR`, `Volume Ratio`), real company fundamentals (`P/E`, `Forward P/E`, `ROE`, `Profit Margins`, `Debt/Equity`, `Revenue Growth`, `Street Mean Target`), and **live Gemini Google Search Grounding** inside a structured Fundamental + Technical + Catalyst + Bull-vs-Bear Investment Committee.

---

## Documentation
- **[Architecture & System Design](docs/ARCHITECTURE.md)** — End-to-end flow, module map, pre-market scheduling, and Gemini Multi-Agent design.
- **[API Reference](docs/API.md)** — Complete REST API & Telegram Webhook contract.
- **[Deployment & CI/CD Guide](docs/DEPLOYMENT.md)** — Cloudflare D1 setup, Worker secrets, Telegram webhook registration, and GitHub Actions CI/CD secrets.

---

## Quick Start (Local Development)

### 1. Prerequisites
- Node.js 20+ (`v22` / `v24` recommended)
- A free **`GEMINI_API_KEY`** from [Google AI Studio](https://aistudio.google.com/apikey)
- A free Telegram Bot created via [`@BotFather`](https://t.me/BotFather) (`/newbot`)

### 2. Install & Configure
```powershell
npm install
Copy-Item .dev.vars.example .dev.vars
```
Edit `.dev.vars` and fill in `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, and `JWT_SECRET`.

### 3. Apply Local D1 Database Migrations
```powershell
npm run db:migrate:local
```

### 4. Run Locally
- **Terminal 1 (Build React UI + Cloudflare Worker on `http://localhost:8787`):**
  ```powershell
  npm run dev
  ```
- **Terminal 2 (Telegram Local Poller Bridge — forwards Telegram messages to localhost):**
  ```powershell
  npm run dev:poller
  ```
- *(Optional)* **Terminal 3 (Hot-reload React dev server on `http://localhost:5173` proxying `/api` to `8787`):**
  ```powershell
  npm run dev:web
  ```

---

## Scripts Reference

| Script | Description |
| :--- | :--- |
| `npm run dev` | Builds React frontend (`dist-web/`) and starts Wrangler dev server (`localhost:8787`) |
| `npm run dev:web` | Starts Vite React dev server with HMR (`localhost:5173`, proxies `/api` to `8787`) |
| `npm run dev:poller` | Polls Telegram `getUpdates` locally and forwards to `localhost:8787/api/telegram/webhook` |
| `npm run build:web` | Compiles React frontend into `dist-web/` |
| `npm run typecheck` | Runs strict TypeScript checks on both Worker (`tsconfig.json`) and React (`tsconfig.web.json`) |
| `npm test` | Runs Vitest unit test suite |
| `npm run db:migrate:local` | Applies D1 migrations to local `.wrangler` SQLite state |
| `npm run db:migrate:remote` | Applies D1 migrations to production Cloudflare D1 |
