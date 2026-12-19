import { runPreMarketCommittee } from '../agents/tradingCommitteeAgent';
import type { Env, HoldingWithUser } from '../types';
import { evaluatePreOpenWindow } from '../utils/marketHours';
import { harvestPreMarketDossier } from './stockDataService';
import { formatPreMarketTelegramReport, sendTelegramMessage } from './telegramService';

export interface DispatchSummary {
  checkedSymbols: number;
  triggeredSymbols: string[];
  messagesSent: number;
  errors: string[];
}

/**
 * Runs every 5 minutes via Cloudflare Cron Trigger.
 * Finds all monitored stocks whose dynamic (Market Open - 30m) pre-open window
 * is active right now, deduplicates by ticker so Gemini runs ONCE per unique company,
 * personalizes each user's share quantity & variation since last_sent_at, and sends via Telegram.
 */
export async function processPreMarketCron(
  env: Env,
  now: Date = new Date()
): Promise<DispatchSummary> {
  const summary: DispatchSummary = {
    checkedSymbols: 0,
    triggeredSymbols: [],
    messagesSent: 0,
    errors: [],
  };

  const rowsResult = await env.DB.prepare(
    `SELECT h.*, u.telegram_chat_id, u.telegram_first_name
     FROM holdings h
     INNER JOIN users u ON u.id = h.user_id`
  ).all<HoldingWithUser>();

  const allHoldings = rowsResult.results || [];
  if (allHoldings.length === 0) {
    return summary;
  }

  // Group holdings by unique ticker symbol
  const bySymbol = new Map<string, HoldingWithUser[]>();
  for (const row of allHoldings) {
    const list = bySymbol.get(row.symbol) || [];
    list.push(row);
    bySymbol.set(row.symbol, list);
  }

  summary.checkedSymbols = bySymbol.size;
  const nowEpochSec = Math.floor(now.getTime() / 1000);

  for (const [symbol, holders] of bySymbol.entries()) {
    const sample = holders[0];
    const windowCheck = evaluatePreOpenWindow(
      sample.exchange_timezone,
      sample.pre_open_alert_local,
      now
    );

    if (!windowCheck.shouldTrigger) {
      continue;
    }

    // Check if this ticker already dispatched for today's trading date
    const alreadySent = await env.DB.prepare(
      `SELECT id FROM dispatch_log WHERE symbol = ? AND trading_date = ?`
    )
      .bind(symbol, windowCheck.tradingDate)
      .first<{ id: number }>();

    if (alreadySent) {
      continue;
    }

    try {
      // Earliest last_sent_at across holders so the price window covers every holder
      const fallbackSince = nowEpochSec - 36 * 3600;
      const earliestSince = holders.reduce((min, h) => {
        const ts = h.last_sent_at ?? fallbackSince;
        return Math.min(min, ts);
      }, nowEpochSec - 24 * 3600);

      // 1. Harvest full technical + fundamental + price-window dossier once per unique symbol
      const dossier = await harvestPreMarketDossier(symbol, earliestSince, nowEpochSec);

      // 2. Run Gemini Multi-Agent Committee (Search Grounding + 4-Analyst Bull/Bear Verdict) once per symbol
      const verdict = await runPreMarketCommittee(env, dossier);

      // 3. Personalize & send to every subscribed user for this symbol
      for (const holder of holders) {
        try {
          const messageHtml = formatPreMarketTelegramReport(holder, dossier, verdict, false);
          await sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, holder.telegram_chat_id, messageHtml);

          await env.DB.prepare(
            `UPDATE holdings
             SET last_sent_at = ?, last_sent_price = ?, updated_at = ?
             WHERE id = ?`
          )
            .bind(nowEpochSec, dossier.referencePrice, nowEpochSec, holder.id)
            .run();

          summary.messagesSent += 1;
        } catch (userErr) {
          const errMsg = userErr instanceof Error ? userErr.message : String(userErr);
          summary.errors.push(`Send failed for ${symbol} (user ${holder.user_id}): ${errMsg}`);
        }
      }

      // Mark symbol dispatched for today
      await env.DB.prepare(
        `INSERT OR IGNORE INTO dispatch_log (symbol, trading_date, dispatched_at) VALUES (?, ?, ?)`
      )
        .bind(symbol, windowCheck.tradingDate, nowEpochSec)
        .run();

      summary.triggeredSymbols.push(symbol);
    } catch (symErr) {
      const errMsg = symErr instanceof Error ? symErr.message : String(symErr);
      summary.errors.push(`Pipeline failed for ${symbol}: ${errMsg}`);
    }
  }

  return summary;
}
