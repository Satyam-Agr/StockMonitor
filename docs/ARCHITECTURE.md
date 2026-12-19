# StockMonitor AI — Architecture & Design

## High-Level Architecture

StockMonitor AI is a **single-deployment edge application** running on **Cloudflare Workers**:
- **React + Vite SPA (`web/` $\rightarrow$ `dist-web/`):** Served natively by Cloudflare Workers Static Assets (`env.ASSETS`) with SPA fallback routing.
- **Hono REST API & Telegram Webhook (`src/routes/`, `src/index.ts`):** Handles passwordless Telegram OTP authentication, portfolio management, and incoming Telegram bot updates.
- **Cloudflare D1 SQLite (`migrations/0001_init.sql`):** Stores `users`, `auth_sessions`, `holdings` (including dynamically discovered exchange opening times), and `dispatch_log`.
- **Cloudflare Cron Trigger (`*/5 * * * *` $\rightarrow$ `src/services/schedulerService.ts`):** Evaluates every monitored stock's local exchange clock and executes the pre-market AI pipeline **30 minutes before market open**.

```mermaid
flowchart TD
    WEB["React + Vite SPA (dist-web/)"] <--> API["Cloudflare Worker (Hono API)"]
    API <--> DB[("Cloudflare D1 SQLite")]
    TG["Telegram Bot API"] <--> API

    CRON["Cron Trigger (Every 5m)"] --> SCHED["schedulerService.ts\nChecks Exchange Clock vs (Open - 30m)"]
    SCHED --> DATA["stockDataService.ts (yahoo-finance2)\n1x fetch per unique ticker"]
    DATA --> IND["indicators.ts\nRSI-14, SMA-20/50, MACD, ATR, Vol Ratio"]
    IND --> AGENT["tradingCommitteeAgent.ts (Gemini API)\nStage 1: Google Search Grounding\nStage 2: 4-Analyst + Bull/Bear JSON Verdict"]
    AGENT --> FMT["reportFormatter.ts\nPer-user qty × Δprice & HTML report"]
    FMT --> TG
```

---

## Module Map

| Path | Responsibility |
| :--- | :--- |
| `web/src/` | React 19 + TypeScript UI (`App.tsx`, `AuthCard.tsx`, `MarketClocks.tsx`, `AddStockPanel.tsx`, `HoldingsPanel.tsx`, `api.ts`) |
| `src/index.ts` | Worker `fetch` (Hono router + SPA asset fallback) and `scheduled` cron entrypoint |
| `src/middleware/authMiddleware.ts` | Reusable JWT cookie verification middleware (`requireAuth`) |
| `src/routes/auth.ts` | Unified Telegram OTP signup/login, session status polling, `/me`, `/logout` |
| `src/routes/portfolio.ts` | Ticker search, CRUD for `0..N` holdings, dynamic open-time inspection, on-demand test briefing |
| `src/utils/marketHours.ts` | Extracts exchange timezone & regular open time from Yahoo metadata; computes `Open - 30m` and holiday/weekend guards |
| `src/utils/indicators.ts` | Pure TypeScript technical indicator calculators (`RSI`, `SMA`, `EMA`, `MACD`, `ATR`, `VolumeRatio`) |
| `src/utils/crypto.ts` | Phone E.164 normalization, CSPRNG 6-digit OTPs, SHA-256 salted hashing, HS256 JWT signing |
| `src/services/stockDataService.ts` | `yahoo-finance2` v3 client with retry backoff for search, setup metadata, intraday window, 90d bars, and `quoteSummary` fundamentals |
| `src/agents/tradingCommitteeAgent.ts` | Edge-native TypeScript adaptation of `TradingAgents` + `ai-hedge-fund` powered by `@google/genai` |
| `src/services/reportFormatter.ts` | Pure HTML formatter computing per-user `quantity × Δprice`, overall P&L, and committee output |
| `src/services/telegramService.ts` | Telegram Bot API HTTP sender and incoming `/start` / contact-share / `/status` command router |
| `src/services/schedulerService.ts` | Cron orchestrator with ticker deduplication (1 Gemini run per unique stock) and per-day `dispatch_log` idempotency |

---

## Dynamic 30-Minute Pre-Market Scheduling
When a user adds any stock (`POST /api/portfolio`):
1. `inspectStockOnSetup()` queries Yahoo Finance chart metadata (`meta.exchangeTimezoneName` & `meta.currentTradingPeriod.regular.start`).
2. `extractMarketScheduleFromYahooMeta()` resolves the exchange's local opening bell (e.g., `09:15` for `Asia/Kolkata`, `09:30` for `America/New_York`) and subtracts **30 minutes** (`08:45` IST, `09:00` ET).
3. Every 5 minutes, `processPreMarketCron()` evaluates each unique ticker's `pre_open_alert_local` in its IANA timezone (DST-aware), skips weekends and known holidays, deduplicates across users, and marks `dispatch_log(symbol, trading_date)` so each stock dispatches at most once per trading day.

---

## Known Limitations
1. **Not Licensed Financial Advice:** AI signals synthesize quantitative technicals, balance-sheet fundamentals, and live web search catalysts; they cannot predict post-open black-swan shocks or guarantee returns.
2. **Pre-Market Price Feed Differences:** US equities (`09:00 ET`) include active live `preMarketPrice` ticks; Indian equities (`08:45 IST`) reference the previous closing price combined with live morning catalysts (NSE pre-open auction begins at `09:00 IST`).
3. **Unofficial Data Feed (`yahoo-finance2`):** Free global coverage (including NSE/BSE fundamentals) relies on public Yahoo Finance endpoints; mitigated via ticker deduplication and exponential retry backoff.
4. **Gemini Search Grounding Quotas:** Toggleable via `ENABLE_SEARCH_GROUNDING` (`"true"` / `"false"`) in `wrangler.jsonc`.
