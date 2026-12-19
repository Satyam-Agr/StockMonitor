# StockMonitor AI — API Reference

All API routes are served under `/api/*` from the Cloudflare Worker. Authenticated routes use an `HttpOnly`, `SameSite=Lax` JWT cookie (`sm_session`).

---

## Health

### `GET /api/health`
Returns Worker health and ISO timestamp.

---

## Authentication (`/api/auth`)

### `POST /api/auth/send-otp`
Unified registration and login entry point.
- **Request Body:** `{ "phoneNumber": "+919876543210" }` *(10-digit numbers without prefix default to `+91`)*
- **Response (Returning User):**
  ```json
  {
    "mode": "DIRECT_OTP",
    "purpose": "LOGIN",
    "token": "<session_token>",
    "phoneNumber": "+919876543210",
    "message": "A 6-digit login OTP has been sent directly to your Telegram chat."
  }
  ```
- **Response (New User):**
  ```json
  {
    "mode": "LINK_TELEGRAM",
    "purpose": "REGISTER",
    "token": "<session_token>",
    "phoneNumber": "+919876543210",
    "telegramDeepLink": "https://t.me/<BotUsername>?start=reg_<session_token>",
    "botUsername": "<BotUsername>",
    "message": "Open our Telegram bot to confirm your phone number and receive your 6-digit OTP."
  }
  ```

### `GET /api/auth/session-status?token=<token>`
Polled during first-time registration to detect when the Telegram bot has issued the 6-digit OTP.
- **Response:** `{ "status": "AWAITING_TELEGRAM" | "AWAITING_OTP" | "VERIFIED" | "EXPIRED", "purpose": "REGISTER" | "LOGIN" }`

### `POST /api/auth/verify-otp`
Verifies the 6-digit OTP (max 5 attempts, 10-minute TTL), creates the user on first signup, and sets the `sm_session` cookie.
- **Request Body:** `{ "token": "<session_token>", "otp": "123456" }`
- **Response:** `{ "user": { "id": 1, "phoneNumber": "+919876543210", "firstName": "Satyam" } }`

### `GET /api/auth/me`
Returns the currently authenticated user or `{ "user": null }`.

### `POST /api/auth/logout`
Clears the `sm_session` cookie.

---

## Portfolio (`/api/portfolio`) — Requires Auth

### `GET /api/portfolio/search?q=<query>`
Searches Indian (`NSE`/`BSE`) and US (`NASDAQ`/`NYSE`) equities. Returns popular defaults when `q` is empty.

### `GET /api/portfolio`
Lists the authenticated user's `0..N` monitored stocks, share quantities, optional average buy prices, and scheduled pre-market alert times.

### `POST /api/portfolio`
Adds (or updates) a stock in the user's portfolio and **immediately fetches its exchange timezone & market opening time** to compute the `T - 30 min` pre-market schedule.
- **Request Body:**
  ```json
  {
    "symbol": "TCS.NS",
    "quantity": 15,
    "avgBuyPrice": 3850
  }
  ```
- **Response:** Returns `{ "holding": {...}, "setupSummary": { "symbol": "TCS.NS", "marketOpenLocal": "09:15", "preOpenAlertLocal": "08:45", "exchangeTimezone": "Asia/Kolkata", ... } }`.

### `PATCH /api/portfolio/:symbol`
Updates `quantity` (`>= 0`) and optional `avgBuyPrice` (`> 0` or `null`).

### `DELETE /api/portfolio/:symbol`
Removes a stock from the user's watchlist.

### `POST /api/portfolio/:symbol/test-alert`
Runs the live Yahoo Finance dossier harvest + Gemini Multi-Agent Committee immediately and dispatches the formatted briefing to the user's Telegram chat.

---

## Telegram Webhook

### `POST /api/telegram/webhook`
Receives Telegram Bot API updates. If `TELEGRAM_WEBHOOK_SECRET` is configured, validates the `X-Telegram-Bot-Api-Secret-Token` request header.
Supported bot interactions:
- `/start reg_<token>` — Sends 1-tap `request_contact` keyboard button (or Desktop `CONFIRM` fallback).
- Contact shared / `CONFIRM` — Verifies phone number and delivers 6-digit registration OTP.
- `/status` — Replies with linked phone number and active monitored stock count.
