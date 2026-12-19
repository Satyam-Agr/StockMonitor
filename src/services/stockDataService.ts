import YahooFinance from 'yahoo-finance2';
import type {
  FundamentalsSnapshot,
  StockSearchResult,
  StockSetupInfo,
  TickerDossier,
} from '../types';
import { computeTechnicalIndicators, type OhlcvBar } from '../utils/indicators';
import { extractMarketScheduleFromYahooMeta } from '../utils/marketHours';

const yf = new YahooFinance({ suppressNotices: ['yahooSurvey', 'ripHistorical'] });

const SUPPORTED_EXCHANGES: Record<string, { display: string; region: 'INDIA' | 'US' | 'GLOBAL' }> = {
  NSI: { display: 'NSE India', region: 'INDIA' },
  NSE: { display: 'NSE India', region: 'INDIA' },
  BOM: { display: 'BSE India', region: 'INDIA' },
  BSE: { display: 'BSE India', region: 'INDIA' },
  NMS: { display: 'NASDAQ', region: 'US' },
  NGM: { display: 'NASDAQ', region: 'US' },
  NCM: { display: 'NASDAQ', region: 'US' },
  NYQ: { display: 'NYSE', region: 'US' },
  ASE: { display: 'NYSE American', region: 'US' },
  PCX: { display: 'NYSE Arca', region: 'US' },
  LSE: { display: 'London SE', region: 'GLOBAL' },
};

export const POPULAR_STOCKS: StockSearchResult[] = [
  { symbol: 'RELIANCE.NS', companyName: 'Reliance Industries Ltd', exchangeCode: 'NSI', exchangeDisplay: 'NSE India', marketRegion: 'INDIA' },
  { symbol: 'TCS.NS', companyName: 'Tata Consultancy Services Ltd', exchangeCode: 'NSI', exchangeDisplay: 'NSE India', marketRegion: 'INDIA' },
  { symbol: 'HDFCBANK.NS', companyName: 'HDFC Bank Ltd', exchangeCode: 'NSI', exchangeDisplay: 'NSE India', marketRegion: 'INDIA' },
  { symbol: 'INFY.NS', companyName: 'Infosys Ltd', exchangeCode: 'NSI', exchangeDisplay: 'NSE India', marketRegion: 'INDIA' },
  { symbol: 'AAPL', companyName: 'Apple Inc.', exchangeCode: 'NMS', exchangeDisplay: 'NASDAQ', marketRegion: 'US' },
  { symbol: 'NVDA', companyName: 'NVIDIA Corporation', exchangeCode: 'NMS', exchangeDisplay: 'NASDAQ', marketRegion: 'US' },
  { symbol: 'MSFT', companyName: 'Microsoft Corporation', exchangeCode: 'NMS', exchangeDisplay: 'NASDAQ', marketRegion: 'US' },
  { symbol: 'TSLA', companyName: 'Tesla, Inc.', exchangeCode: 'NMS', exchangeDisplay: 'NASDAQ', marketRegion: 'US' },
];

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        const delayMs = 350 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 150);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastError;
}

function asFiniteNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

/**
 * Search companies across Indian (NSE/BSE) and US (NASDAQ/NYSE) equities.
 */
export async function searchStocks(query: string): Promise<StockSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return POPULAR_STOCKS;
  }

  const res = await withRetry(() =>
    yf.search(trimmed, { quotesCount: 15, newsCount: 0 })
  );

  const results: StockSearchResult[] = [];
  const seen = new Set<string>();

  for (const q of res.quotes || []) {
    if (!('symbol' in q) || typeof q.symbol !== 'string') continue;
    if ('quoteType' in q && q.quoteType !== 'EQUITY' && q.quoteType !== 'ETF') continue;

    const exchangeCode = (('exchange' in q && typeof q.exchange === 'string' ? q.exchange : '') || '').toUpperCase();
    const mapped = SUPPORTED_EXCHANGES[exchangeCode];
    if (!mapped) continue;

    const sym = q.symbol.toUpperCase();
    if (seen.has(sym)) continue;
    seen.add(sym);

    const companyName =
      ('shortname' in q && typeof q.shortname === 'string' && q.shortname) ||
      ('longname' in q && typeof q.longname === 'string' && q.longname) ||
      sym;

    results.push({
      symbol: sym,
      companyName,
      exchangeCode,
      exchangeDisplay: mapped.display,
      marketRegion: mapped.region,
    });
  }

  return results.slice(0, 10);
}

/**
 * Called immediately when a user sets up a company on the website.
 * Dynamically fetches the stock's exchange timezone, market opening time,
 * and computes the T - 30 min pre-market alert schedule.
 */
export async function inspectStockOnSetup(symbol: string): Promise<StockSetupInfo> {
  const cleanSymbol = symbol.trim().toUpperCase();
  const now = new Date();
  const fiveDaysAgo = new Date(now.getTime() - 5 * 86400 * 1000);

  const chart = await withRetry(() =>
    yf.chart(cleanSymbol, {
      period1: fiveDaysAgo,
      period2: now,
      interval: '1d',
    })
  );

  const meta = chart.meta;
  if (!meta) {
    throw new Error(`Could not resolve market metadata for ticker "${cleanSymbol}".`);
  }

  const schedule = extractMarketScheduleFromYahooMeta(cleanSymbol, meta);
  const currentPrice =
    asFiniteNumber(meta.regularMarketPrice) ??
    asFiniteNumber(chart.quotes?.[chart.quotes.length - 1]?.close) ??
    asFiniteNumber(meta.chartPreviousClose) ??
    0;

  let companyName =
    (typeof meta.shortName === 'string' && meta.shortName) ||
    (typeof meta.longName === 'string' && meta.longName) ||
    cleanSymbol;

  if (companyName === cleanSymbol) {
    try {
      const q = await yf.quote(cleanSymbol);
      if (q?.shortName || q?.longName) {
        companyName = q.shortName || q.longName || cleanSymbol;
      }
    } catch {
      // Non-fatal; keep ticker symbol
    }
  }

  return {
    symbol: cleanSymbol,
    companyName,
    currency: (meta.currency || (cleanSymbol.endsWith('.NS') || cleanSymbol.endsWith('.BO') ? 'INR' : 'USD')).toUpperCase(),
    currentPrice,
    ...schedule,
  };
}

/**
 * Harvests a complete pre-market dossier for a single ticker:
 *  1. Price bars from `sinceEpochSec` -> `nowEpochSec` (variation & range since last msg)
 *  2. Live pre-market price (for US stocks during 04:00-09:30 ET)
 *  3. 90-day daily bars -> RSI(14), SMA(20), SMA(50), MACD, ATR(14), Volume Ratio
 *  4. Company fundamentals -> P/E, Forward P/E, ROE, Profit Margins, Growth, Debt/Eq, Street Target
 *  5. Recent company headlines
 */
export async function harvestPreMarketDossier(
  symbol: string,
  sinceEpochSec: number,
  nowEpochSec: number = Math.floor(Date.now() / 1000)
): Promise<TickerDossier> {
  const cleanSymbol = symbol.trim().toUpperCase();
  const nowDate = new Date(nowEpochSec * 1000);
  const lookback90d = new Date((nowEpochSec - 100 * 86400) * 1000);
  const windowStartSec = Math.min(sinceEpochSec, nowEpochSec - 3600);
  const spanDays = (nowEpochSec - windowStartSec) / 86400;
  const windowInterval = spanDays <= 5 ? '15m' : '1h';

  const [dailyChart, windowChart, quoteRes, summaryRes, newsRes] = await Promise.all([
    withRetry(() =>
      yf.chart(cleanSymbol, {
        period1: lookback90d,
        period2: nowDate,
        interval: '1d',
      })
    ),
    withRetry(() =>
      yf.chart(cleanSymbol, {
        period1: new Date(windowStartSec * 1000),
        period2: nowDate,
        interval: windowInterval,
      })
    ).catch(() => null),
    withRetry(() => yf.quote(cleanSymbol)).catch(() => null),
    withRetry(() =>
      yf.quoteSummary(cleanSymbol, {
        modules: ['financialData', 'defaultKeyStatistics', 'summaryDetail'],
      })
    ).catch(() => null),
    withRetry(() => yf.search(cleanSymbol, { quotesCount: 0, newsCount: 5 })).catch(() => null),
  ]);

  const meta = dailyChart.meta;
  const schedule = extractMarketScheduleFromYahooMeta(cleanSymbol, meta);

  const dailyBars: OhlcvBar[] = (dailyChart.quotes || [])
    .filter(
      (b): b is typeof b & { open: number; high: number; low: number; close: number } =>
        typeof b.open === 'number' &&
        typeof b.high === 'number' &&
        typeof b.low === 'number' &&
        typeof b.close === 'number'
    )
    .map((b) => ({
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: typeof b.volume === 'number' ? b.volume : 0,
    }));

  const technicals = computeTechnicalIndicators(dailyBars);

  const regularPrice =
    asFiniteNumber(quoteRes?.regularMarketPrice) ??
    asFiniteNumber(meta?.regularMarketPrice) ??
    dailyBars[dailyBars.length - 1]?.close ??
    0;

  const previousClose =
    asFiniteNumber(quoteRes?.regularMarketPreviousClose) ??
    asFiniteNumber(meta?.chartPreviousClose) ??
    (dailyBars.length >= 2 ? dailyBars[dailyBars.length - 2].close : regularPrice);

  const preMarketPrice = asFiniteNumber(quoteRes?.preMarketPrice);
  const preMarketChangePct = asFiniteNumber(quoteRes?.preMarketChangePercent);

  const usePreMarket =
    preMarketPrice !== null &&
    preMarketPrice > 0 &&
    quoteRes?.marketState === 'PRE';

  const referencePrice = usePreMarket ? preMarketPrice : regularPrice;
  const referencePriceLabel: TickerDossier['referencePriceLabel'] = usePreMarket
    ? 'Pre-Market Price'
    : 'Last Close';

  // Compute high/low/start over [sinceEpochSec -> now]
  const windowQuotes = (windowChart?.quotes || []).filter(
    (q): q is typeof q & { high: number; low: number; close: number } =>
      typeof q.high === 'number' && typeof q.low === 'number' && typeof q.close === 'number'
  );

  let windowHigh = referencePrice;
  let windowLow = referencePrice;
  let windowStartPrice = previousClose || referencePrice;

  if (windowQuotes.length > 0) {
    windowStartPrice = windowQuotes[0].open ?? windowQuotes[0].close;
    windowHigh = Math.max(referencePrice, ...windowQuotes.map((q) => q.high));
    windowLow = Math.min(referencePrice, ...windowQuotes.map((q) => q.low));
  } else if (dailyBars.length > 0) {
    const lastBar = dailyBars[dailyBars.length - 1];
    windowHigh = Math.max(referencePrice, lastBar.high);
    windowLow = Math.min(referencePrice, lastBar.low);
  }

  const fd = summaryRes?.financialData;
  const ks = summaryRes?.defaultKeyStatistics;
  const sd = summaryRes?.summaryDetail;

  const fundamentals: FundamentalsSnapshot = {
    trailingPE: asFiniteNumber(sd?.trailingPE) ?? asFiniteNumber(quoteRes?.trailingPE),
    forwardPE: asFiniteNumber(sd?.forwardPE) ?? asFiniteNumber(ks?.forwardPE) ?? asFiniteNumber(quoteRes?.forwardPE),
    priceToBook: asFiniteNumber(ks?.priceToBook) ?? asFiniteNumber(quoteRes?.priceToBook),
    returnOnEquity: asFiniteNumber(fd?.returnOnEquity),
    profitMargins: asFiniteNumber(fd?.profitMargins) ?? asFiniteNumber(ks?.profitMargins),
    revenueGrowth: asFiniteNumber(fd?.revenueGrowth),
    earningsGrowth: asFiniteNumber(fd?.earningsGrowth),
    debtToEquity: asFiniteNumber(fd?.debtToEquity),
    freeCashflow: asFiniteNumber(fd?.freeCashflow),
    targetMeanPrice: asFiniteNumber(fd?.targetMeanPrice),
    recommendationKey: typeof fd?.recommendationKey === 'string' ? fd.recommendationKey : null,
    fiftyTwoWeekHigh: asFiniteNumber(sd?.fiftyTwoWeekHigh) ?? asFiniteNumber(quoteRes?.fiftyTwoWeekHigh),
    fiftyTwoWeekLow: asFiniteNumber(sd?.fiftyTwoWeekLow) ?? asFiniteNumber(quoteRes?.fiftyTwoWeekLow),
  };

  const recentHeadlines = (newsRes?.news || [])
    .slice(0, 5)
    .map((n) => `${n.title}${n.publisher ? ` (${n.publisher})` : ''}`);

  const companyName =
    quoteRes?.shortName ||
    quoteRes?.longName ||
    meta?.shortName ||
    meta?.longName ||
    cleanSymbol;

  const currency = (
    quoteRes?.currency ||
    meta?.currency ||
    (cleanSymbol.endsWith('.NS') || cleanSymbol.endsWith('.BO') ? 'INR' : 'USD')
  ).toUpperCase();

  return {
    symbol: cleanSymbol,
    companyName,
    exchangeCode: schedule.exchangeCode,
    exchangeTimezone: schedule.exchangeTimezone,
    marketOpenLocal: schedule.marketOpenLocal,
    currency,
    referencePrice,
    referencePriceLabel,
    previousClose,
    preMarketPrice,
    preMarketChangePct,
    windowHigh,
    windowLow,
    windowStartPrice,
    sinceTimestamp: sinceEpochSec,
    nowTimestamp: nowEpochSec,
    technicals,
    fundamentals,
    recentHeadlines,
  };
}
