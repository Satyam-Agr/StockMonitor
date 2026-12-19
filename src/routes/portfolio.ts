import { Hono } from 'hono';
import { runPreMarketCommittee } from '../agents/tradingCommitteeAgent';
import { requireAuth, type AuthEnv } from '../middleware/authMiddleware';
import type { HoldingRow } from '../types';
import {
  harvestPreMarketDossier,
  inspectStockOnSetup,
  searchStocks,
} from '../services/stockDataService';
import {
  formatPreMarketTelegramReport,
  sendTelegramMessage,
} from '../services/telegramService';

export const portfolioRoutes = new Hono<AuthEnv>();

portfolioRoutes.use('*', requireAuth);

/**
 * GET /api/portfolio/search?q=...
 * Search Indian (NSE/BSE) & US (NASDAQ/NYSE) companies.
 */
portfolioRoutes.get('/search', async (c) => {
  try {
    const q = c.req.query('q') || '';
    const results = await searchStocks(q);
    return c.json({ results });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Search failed.';
    return c.json({ error: msg }, 500);
  }
});

/**
 * GET /api/portfolio
 * Returns the user's 0..N monitored stocks, quantities, and fetched pre-market schedules.
 */
portfolioRoutes.get('/', async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT * FROM holdings WHERE user_id = ? ORDER BY created_at DESC`
  )
    .bind(user.userId)
    .all<HoldingRow>();

  return c.json({ holdings: rows.results || [] });
});

/**
 * POST /api/portfolio
 * Adds a company + share quantity to the user's portfolio.
 * Immediately fetches the company's exchange timezone & market opening time
 * from Yahoo Finance and computes the (Open - 30 min) pre-market alert schedule!
 */
portfolioRoutes.post('/', async (c) => {
  try {
    const user = c.get('user');
    const body = await c.req.json<{
      symbol?: string;
      quantity?: number;
      avgBuyPrice?: number | null;
    }>();

    const symbol = (body.symbol || '').trim().toUpperCase();
    if (!symbol) {
      return c.json({ error: 'Stock ticker symbol is required.' }, 400);
    }

    const quantity = Number(body.quantity ?? 0);
    if (!Number.isFinite(quantity) || quantity < 0) {
      return c.json({ error: 'Quantity must be 0 or a positive number.' }, 400);
    }

    const avgBuyPrice =
      body.avgBuyPrice !== undefined && body.avgBuyPrice !== null && String(body.avgBuyPrice) !== ''
        ? Number(body.avgBuyPrice)
        : null;
    if (avgBuyPrice !== null && (!Number.isFinite(avgBuyPrice) || avgBuyPrice <= 0)) {
      return c.json({ error: 'Average buy price must be a positive number.' }, 400);
    }

    // Dynamically inspect stock & fetch exact Market Open time and timezone
    const setupInfo = await inspectStockOnSetup(symbol);
    const nowSec = Math.floor(Date.now() / 1000);

    await c.env.DB.prepare(
      `INSERT INTO holdings
       (user_id, symbol, company_name, exchange_code, exchange_timezone, market_open_local, pre_open_alert_local, currency, quantity, avg_buy_price, last_sent_price, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, symbol) DO UPDATE SET
         company_name = excluded.company_name,
         exchange_code = excluded.exchange_code,
         exchange_timezone = excluded.exchange_timezone,
         market_open_local = excluded.market_open_local,
         pre_open_alert_local = excluded.pre_open_alert_local,
         currency = excluded.currency,
         quantity = excluded.quantity,
         avg_buy_price = excluded.avg_buy_price,
         updated_at = excluded.updated_at`
    )
      .bind(
        user.userId,
        setupInfo.symbol,
        setupInfo.companyName,
        setupInfo.exchangeCode,
        setupInfo.exchangeTimezone,
        setupInfo.marketOpenLocal,
        setupInfo.preOpenAlertLocal,
        setupInfo.currency,
        quantity,
        avgBuyPrice,
        setupInfo.currentPrice || null,
        nowSec,
        nowSec
      )
      .run();

    const saved = await c.env.DB.prepare(
      `SELECT * FROM holdings WHERE user_id = ? AND symbol = ?`
    )
      .bind(user.userId, setupInfo.symbol)
      .first<HoldingRow>();

    return c.json({
      holding: saved,
      setupSummary: {
        symbol: setupInfo.symbol,
        companyName: setupInfo.companyName,
        currentPrice: setupInfo.currentPrice,
        currency: setupInfo.currency,
        exchangeCode: setupInfo.exchangeCode,
        exchangeTimezone: setupInfo.exchangeTimezone,
        marketOpenLocal: setupInfo.marketOpenLocal,
        preOpenAlertLocal: setupInfo.preOpenAlertLocal,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to add stock.';
    return c.json({ error: msg }, 400);
  }
});

/**
 * PATCH /api/portfolio/:symbol
 * Updates share quantity and/or optional average buy price.
 */
portfolioRoutes.patch('/:symbol', async (c) => {
  const user = c.get('user');
  const symbol = decodeURIComponent(c.req.param('symbol')).toUpperCase();
  const body = await c.req.json<{ quantity?: number; avgBuyPrice?: number | null }>();

  const quantity = Number(body.quantity);
  if (!Number.isFinite(quantity) || quantity < 0) {
    return c.json({ error: 'Quantity must be 0 or a positive number.' }, 400);
  }

  const avgBuyPrice =
    body.avgBuyPrice !== undefined && body.avgBuyPrice !== null && String(body.avgBuyPrice) !== ''
      ? Number(body.avgBuyPrice)
      : null;
  if (avgBuyPrice !== null && (!Number.isFinite(avgBuyPrice) || avgBuyPrice <= 0)) {
    return c.json({ error: 'Average buy price must be a positive number.' }, 400);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  await c.env.DB.prepare(
    `UPDATE holdings SET quantity = ?, avg_buy_price = ?, updated_at = ? WHERE user_id = ? AND symbol = ?`
  )
    .bind(quantity, avgBuyPrice, nowSec, user.userId, symbol)
    .run();

  const updated = await c.env.DB.prepare(
    `SELECT * FROM holdings WHERE user_id = ? AND symbol = ?`
  )
    .bind(user.userId, symbol)
    .first<HoldingRow>();

  if (!updated) {
    return c.json({ error: 'Stock not found in your portfolio.' }, 404);
  }

  return c.json({ holding: updated });
});

/**
 * DELETE /api/portfolio/:symbol
 * Removes a stock from the user's monitored list (supports going down to 0 stocks).
 */
portfolioRoutes.delete('/:symbol', async (c) => {
  const user = c.get('user');
  const symbol = decodeURIComponent(c.req.param('symbol')).toUpperCase();

  await c.env.DB.prepare(`DELETE FROM holdings WHERE user_id = ? AND symbol = ?`)
    .bind(user.userId, symbol)
    .run();

  return c.json({ ok: true, symbol });
});

/**
 * POST /api/portfolio/:symbol/test-alert
 * Immediately runs the full Yahoo Data Harvest + Gemini Investment Committee
 * and sends a live Pre-Market Briefing to the user's Telegram chat!
 */
portfolioRoutes.post('/:symbol/test-alert', async (c) => {
  try {
    const user = c.get('user');
    const symbol = decodeURIComponent(c.req.param('symbol')).toUpperCase();

    const holding = await c.env.DB.prepare(
      `SELECT * FROM holdings WHERE user_id = ? AND symbol = ?`
    )
      .bind(user.userId, symbol)
      .first<HoldingRow>();

    if (!holding) {
      return c.json({ error: 'Stock not found in your portfolio.' }, 404);
    }

    const nowEpochSec = Math.floor(Date.now() / 1000);
    const sinceEpochSec = holding.last_sent_at ?? nowEpochSec - 36 * 3600;

    const dossier = await harvestPreMarketDossier(symbol, sinceEpochSec, nowEpochSec);
    const verdict = await runPreMarketCommittee(c.env, dossier);
    const messageHtml = formatPreMarketTelegramReport(holding, dossier, verdict, true);

    await sendTelegramMessage(c.env.TELEGRAM_BOT_TOKEN, user.telegramChatId, messageHtml);

    await c.env.DB.prepare(
      `UPDATE holdings SET last_sent_at = ?, last_sent_price = ?, updated_at = ? WHERE id = ?`
    )
      .bind(nowEpochSec, dossier.referencePrice, nowEpochSec, holding.id)
      .run();

    return c.json({
      ok: true,
      symbol,
      referencePrice: dossier.referencePrice,
      signal: verdict.signal,
      conviction: verdict.conviction,
      message: `Live Gemini AI briefing for ${symbol} sent to your Telegram!`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to run test briefing.';
    return c.json({ error: msg }, 500);
  }
});
