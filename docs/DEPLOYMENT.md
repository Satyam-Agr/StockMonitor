# Deployment & CI/CD Guide

This guide covers deploying **StockMonitor AI** to **Cloudflare Workers** and enabling automated **GitHub Actions CI/CD**.

---

## 1. One-Time Cloudflare Setup

### A. Create the Production D1 Database
```powershell
npx wrangler d1 create stock-monitor-db
```
Copy the returned `database_id` into `wrangler.jsonc` under `d1_databases[0].database_id`, and set your real `TELEGRAM_BOT_USERNAME` under `vars`.

### B. Apply D1 Schema to Production
```powershell
npm run db:migrate:remote
```

### C. Configure Production Worker Secrets
```powershell
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put JWT_SECRET
```

### D. Deploy Worker
```powershell
npm run build:web
npx wrangler deploy
```

### E. Register the Telegram Webhook
Once deployed (e.g. `https://stock-monitor.<your-subdomain>.workers.dev`), register your webhook once:
```powershell
curl "https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook?url=https://<YOUR_WORKER_URL>/api/telegram/webhook&secret_token=<YOUR_WEBHOOK_SECRET>"
```

---

## 2. GitHub Actions CI/CD Workflows

Two workflows are configured in `.github/workflows/`:

1. **[`.github/workflows/ci.yml`](../.github/workflows/ci.yml)** — Runs on every `push` and `pull_request` to `main`:
   - `npm ci`
   - `npm run typecheck` (Worker + React)
   - `npm test` (Vitest)
   - `npm run build:web` (Vite React production bundle)
   - `npx wrangler deploy --dry-run --outdir dist`

2. **[`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)** — Runs on `push` to `main` (or manual `workflow_dispatch`):
   - Runs all verification checks and builds the React frontend.
   - If Cloudflare secrets are present, applies remote D1 migrations and deploys to Cloudflare Workers automatically.

### Required GitHub Repository Secrets (for Auto-Deploy)
In your GitHub repo (`Settings` $\rightarrow$ `Secrets and variables` $\rightarrow$ `Actions`), add:
- `CLOUDFLARE_API_TOKEN` — API token with **Workers Scripts: Edit** and **D1: Edit** permissions.
- `CLOUDFLARE_ACCOUNT_ID` — Your Cloudflare Account ID.
