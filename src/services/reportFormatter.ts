import type { CommitteeVerdict, HoldingRow, TickerDossier } from '../types';

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function currencySymbol(currency: string): string {
  switch (currency.toUpperCase()) {
    case 'INR':
      return '₹';
    case 'USD':
      return '$';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    default:
      return `${currency.toUpperCase()} `;
  }
}

export function formatMoney(amount: number, currency: string): string {
  const sym = currencySymbol(currency);
  const absFormatted = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-${sym}${absFormatted}` : `${sym}${absFormatted}`;
}

export function formatSignedMoney(amount: number, currency: string): string {
  const sym = currencySymbol(currency);
  const absFormatted = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount >= 0 ? `+${sym}${absFormatted}` : `-${sym}${absFormatted}`;
}

/**
 * Formats the personalized 30-Minute Pre-Market Telegram Report
 * combining price/holding delta since last briefing with the Gemini Committee verdict.
 */
export function formatPreMarketTelegramReport(
  holding: Pick<
    HoldingRow,
    | 'symbol'
    | 'company_name'
    | 'exchange_code'
    | 'exchange_timezone'
    | 'market_open_local'
    | 'currency'
    | 'quantity'
    | 'avg_buy_price'
    | 'last_sent_price'
    | 'last_sent_at'
  >,
  dossier: TickerDossier,
  verdict: CommitteeVerdict,
  isManualTest = false
): string {
  const cur = dossier.currency || holding.currency;
  const baselinePrice = holding.last_sent_price ?? dossier.previousClose ?? dossier.referencePrice;
  const priceDelta = dossier.referencePrice - baselinePrice;
  const pctDelta = baselinePrice > 0 ? (priceDelta / baselinePrice) * 100 : 0;
  const trendEmoji = priceDelta > 0 ? '📈' : priceDelta < 0 ? '📉' : '➖';
  const signPct = pctDelta >= 0 ? `+${pctDelta.toFixed(2)}%` : `${pctDelta.toFixed(2)}%`;

  const baselineLabel =
    holding.last_sent_price !== null ? 'Since Last Briefing' : 'vs Previous Close';

  const signalBadge =
    verdict.signal === 'BUY'
      ? '🟢 <b>BUY</b>'
      : verdict.signal === 'SELL'
        ? '🔴 <b>SELL</b>'
        : '🟡 <b>HOLD</b>';

  const headerTag = isManualTest
    ? `⚡ <b>ON-DEMAND PRE-MARKET BRIEFING</b>`
    : `⏰ <b>PRE-MARKET BRIEFING (Opens in 30m @ ${escapeHtml(holding.market_open_local)} ${escapeHtml(holding.exchange_timezone)})</b>`;

  const lines: string[] = [
    headerTag,
    `📌 <b>${escapeHtml(dossier.symbol)}</b> — ${escapeHtml(dossier.companyName)} (${escapeHtml(dossier.exchangeCode)})`,
    ``,
    `💰 <b>${escapeHtml(dossier.referencePriceLabel)}:</b> ${formatMoney(dossier.referencePrice, cur)}`,
    `${trendEmoji} <b>Variation (${baselineLabel}):</b> ${formatSignedMoney(priceDelta, cur)} (${signPct})`,
    `📊 <b>Range Since Last Msg:</b> ${formatMoney(dossier.windowLow, cur)} – ${formatMoney(dossier.windowHigh, cur)}`,
  ];

  const qty = Number(holding.quantity) || 0;
  lines.push(``);
  if (qty > 0) {
    const currentValue = qty * dossier.referencePrice;
    const valueDelta = qty * priceDelta;
    lines.push(`💼 <b>Your Position (${qty} ${qty === 1 ? 'Share' : 'Shares'}):</b>`);
    lines.push(`• Current Value: <b>${formatMoney(currentValue, cur)}</b>`);
    lines.push(`• Value Change (${baselineLabel}): <b>${formatSignedMoney(valueDelta, cur)}</b>`);
    if (holding.avg_buy_price && holding.avg_buy_price > 0) {
      const totalCost = qty * holding.avg_buy_price;
      const totalPnL = currentValue - totalCost;
      const totalPnLPct = (totalPnL / totalCost) * 100;
      const pnlSign =
        totalPnLPct >= 0 ? `+${totalPnLPct.toFixed(2)}%` : `${totalPnLPct.toFixed(2)}%`;
      lines.push(
        `• Overall P&amp;L (Avg ${formatMoney(holding.avg_buy_price, cur)}): <b>${formatSignedMoney(totalPnL, cur)} (${pnlSign})</b>`
      );
    }
  } else {
    lines.push(`👀 <b>Watchlist Position:</b> 0 Shares Held (Watching for Entry)`);
  }

  lines.push(``);
  lines.push(
    `🏛️ <b>AI Committee Verdict:</b> ${signalBadge} (Conviction: <b>${verdict.conviction}/10</b>)`
  );
  lines.push(`• <b>Fundamentals:</b> ${escapeHtml(verdict.fundamentalView)}`);
  lines.push(`• <b>Technicals:</b> ${escapeHtml(verdict.technicalView)}`);
  lines.push(`• <b>Catalysts:</b> ${escapeHtml(verdict.catalystView)}`);
  lines.push(`• <b>Bull vs Bear:</b> ${escapeHtml(verdict.bullVsBearDebate)}`);

  if (verdict.keySupport !== null || verdict.keyResistance !== null) {
    const sup = verdict.keySupport !== null ? formatMoney(verdict.keySupport, cur) : 'N/A';
    const res = verdict.keyResistance !== null ? formatMoney(verdict.keyResistance, cur) : 'N/A';
    lines.push(`• <b>Key Levels:</b> Support ${sup} | Resistance ${res}`);
  }

  const tailoredAction = qty > 0 ? verdict.guidanceForHolders : verdict.guidanceForWatchers;
  lines.push(``);
  lines.push(`🎯 <b>Opening Bell Game Plan (${escapeHtml(holding.market_open_local)}):</b>`);
  lines.push(escapeHtml(tailoredAction));

  if (verdict.sources.length > 0) {
    const sourceLinks = verdict.sources
      .slice(0, 2)
      .map((s) => `<a href="${escapeHtml(s.uri)}">${escapeHtml(s.title.slice(0, 45))}</a>`)
      .join(' • ');
    lines.push(``);
    lines.push(`🔗 Sources: ${sourceLinks}`);
  }

  lines.push(``);
  lines.push(`<i>⚠️ Multi-agent AI research — not financial advice.</i>`);

  return lines.join('\n');
}
