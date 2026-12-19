import { GoogleGenAI, Type } from '@google/genai';
import type { CommitteeVerdict, Env, TickerDossier } from '../types';

function formatPct(val: number | null): string {
  if (val === null) return 'N/A';
  return `${(val * 100).toFixed(2)}%`;
}

function formatNum(val: number | null, suffix = ''): string {
  if (val === null) return 'N/A';
  return `${val.toFixed(2)}${suffix}`;
}

export function formatDossierForPrompt(dossier: TickerDossier): string {
  const { technicals: t, fundamentals: f } = dossier;
  const upsideToTarget =
    f.targetMeanPrice && dossier.referencePrice > 0
      ? `${(((f.targetMeanPrice - dossier.referencePrice) / dossier.referencePrice) * 100).toFixed(2)}%`
      : 'N/A';

  return [
    `TICKER: ${dossier.symbol} (${dossier.companyName})`,
    `EXCHANGE: ${dossier.exchangeCode} | TIMEZONE: ${dossier.exchangeTimezone} | MARKET OPEN: ${dossier.marketOpenLocal}`,
    `CURRENCY: ${dossier.currency}`,
    `PRICE SNAPSHOT:`,
    `- ${dossier.referencePriceLabel}: ${dossier.referencePrice.toFixed(2)}`,
    `- Previous Regular Close: ${dossier.previousClose.toFixed(2)}`,
    `- Live Pre-Market Price: ${dossier.preMarketPrice !== null ? `${dossier.preMarketPrice.toFixed(2)} (${dossier.preMarketChangePct?.toFixed(2) ?? 'N/A'}%)` : 'Not active yet'}`,
    `- Traded Range Since Last Briefing: ${dossier.windowLow.toFixed(2)} – ${dossier.windowHigh.toFixed(2)}`,
    ``,
    `TECHNICAL INDICATORS (Computed from 90-day daily bars):`,
    `- RSI(14): ${formatNum(t.rsi14)}`,
    `- SMA(20): ${formatNum(t.sma20)} | SMA(50): ${formatNum(t.sma50)}`,
    `- MACD(12,26,9): ${t.macd ? `Line ${t.macd.line}, Signal ${t.macd.signal}, Hist ${t.macd.histogram} (${t.macd.trend})` : 'N/A'}`,
    `- ATR(14) Volatility: ${formatNum(t.atr14)}`,
    `- Volume vs 20d Avg: ${formatNum(t.volumeRatio20, 'x')}`,
    ``,
    `COMPANY FUNDAMENTALS (ai-hedge-fund Valuation & Health):`,
    `- Trailing P/E: ${formatNum(f.trailingPE, 'x')} | Forward P/E: ${formatNum(f.forwardPE, 'x')} | P/B: ${formatNum(f.priceToBook, 'x')}`,
    `- ROE: ${formatPct(f.returnOnEquity)} | Profit Margin: ${formatPct(f.profitMargins)}`,
    `- Revenue Growth (YoY): ${formatPct(f.revenueGrowth)} | Earnings Growth: ${formatPct(f.earningsGrowth)}`,
    `- Debt-to-Equity: ${formatNum(f.debtToEquity)} | Free Cash Flow: ${f.freeCashflow !== null ? f.freeCashflow.toLocaleString('en-US') : 'N/A'}`,
    `- Street Mean Target: ${formatNum(f.targetMeanPrice)} (Implied Upside: ${upsideToTarget}) | Consensus: ${f.recommendationKey ?? 'N/A'}`,
    `- 52-Week Range: ${formatNum(f.fiftyTwoWeekLow)} – ${formatNum(f.fiftyTwoWeekHigh)}`,
    ``,
    `RECENT YAHOO FINANCE HEADLINES:`,
    dossier.recentHeadlines.length > 0
      ? dossier.recentHeadlines.map((h) => `- ${h}`).join('\n')
      : '- None returned',
  ].join('\n');
}

/**
 * Stage 1 (TradingAgents News & Macro Catalyst Scout):
 * Uses Gemini + Live Google Search Grounding to capture breaking overnight/morning
 * earnings, regulatory notices, RBI/Fed cues, and sector news 30 minutes before open.
 */
async function scoutPreMarketCatalysts(
  ai: GoogleGenAI,
  model: string,
  dossier: TickerDossier
): Promise<{ summary: string; sources: Array<{ title: string; uri: string }> }> {
  const prompt = [
    `You are the Pre-Market News & Macro Catalyst Analyst at an institutional trading desk.`,
    `The market for ${dossier.companyName} (${dossier.symbol}, ${dossier.exchangeCode}) opens in 30 minutes (${dossier.marketOpenLocal} ${dossier.exchangeTimezone}).`,
    `Search the web for the latest breaking news from the past 24–48 hours affecting ${dossier.companyName} (${dossier.symbol}) and its sector.`,
    `Focus strictly on: earnings releases, guidance, broker upgrades/downgrades, M&A/deals, regulatory filings (SEBI/SEC), overnight global market cues (e.g., GIFT Nifty / US futures), or major macro events.`,
    `Respond in 4 concise factual bullet points. If there is no material breaking news, state that clearly.`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      temperature: 0.1,
    },
  });

  const sources: Array<{ title: string; uri: string }> = [];
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  for (const chunk of chunks) {
    if (chunk.web?.uri) {
      sources.push({
        title: chunk.web.title || chunk.web.uri,
        uri: chunk.web.uri,
      });
    }
  }

  return {
    summary: response.text?.trim() || 'No material breaking catalysts detected overnight.',
    sources: sources.slice(0, 3),
  };
}

/**
 * Stage 2 (TradingAgents + ai-hedge-fund Investment Committee):
 * Synthesizes Fundamental Analyst, Technical Analyst, Catalyst Analyst,
 * Bull vs. Bear Researcher Debate, and Risk Manager into a strict JSON verdict.
 */
export async function runPreMarketCommittee(
  env: Env,
  dossier: TickerDossier
): Promise<CommitteeVerdict> {
  if (!env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured in Worker environment.');
  }

  const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const model = env.GEMINI_MODEL || 'gemini-2.5-flash';
  const useSearch = (env.ENABLE_SEARCH_GROUNDING ?? 'true').toLowerCase() !== 'false';

  let liveCatalystSummary = 'Live search grounding disabled; relying on ticker headlines.';
  let sources: Array<{ title: string; uri: string }> = [];

  if (useSearch) {
    try {
      const scout = await scoutPreMarketCatalysts(ai, 'gemini-2.5-flash', dossier);
      liveCatalystSummary = scout.summary;
      sources = scout.sources;
    } catch (err) {
      console.warn(`Search grounding failed for ${dossier.symbol}:`, err);
      liveCatalystSummary = 'Live web search temporarily unavailable; using Yahoo Finance headlines.';
    }
  }

  const dossierText = formatDossierForPrompt(dossier);

  const committeePrompt = [
    `You are a Multi-Agent Institutional Investment Committee (modeled on TradingAgents & AI-Hedge-Fund) preparing a 30-MINUTE PRE-MARKET ACTION BRIEFING before ${dossier.symbol} opens at ${dossier.marketOpenLocal} (${dossier.exchangeTimezone}).`,
    ``,
    `STRICT RULES:`,
    `1. ONLY cite numbers present in the VERIFIED DOSSIER below. Never invent prices, P/E ratios, or indicators.`,
    `2. Think across 4 independent roles before voting:`,
    `   - Fundamental Analyst: Judge valuation (P/E, P/B, Street Target upside) & quality (ROE, margins, debt, growth).`,
    `   - Technical Analyst: Judge trend (SMA20/50), momentum (RSI14, MACD), volatility (ATR14), and volume.`,
    `   - Catalyst Analyst: Factor in overnight/morning news and macro cues.`,
    `   - Bull vs Bear Debate & Risk Manager: Explicitly weigh the strongest bull thesis against the biggest bear risk and set concrete support/resistance levels.`,
    `3. Deliver a decisive signal ("BUY", "HOLD", or "SELL") and actionable pre-open game plans for BOTH existing shareholders and watchers holding 0 shares.`,
    `4. Keep every field crisp and Telegram-friendly (1–2 punchy sentences each).`,
    ``,
    `=== VERIFIED DATA DOSSIER ===`,
    dossierText,
    ``,
    `=== LIVE PRE-MARKET CATALYST SCOUT (GOOGLE SEARCH) ===`,
    liveCatalystSummary,
  ].join('\n');

  const response = await ai.models.generateContent({
    model,
    contents: committeePrompt,
    config: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          signal: {
            type: Type.STRING,
            enum: ['BUY', 'HOLD', 'SELL'],
          },
          conviction: {
            type: Type.INTEGER,
            description: 'Conviction score from 1 (lowest) to 10 (highest)',
          },
          fundamentalView: {
            type: Type.STRING,
            description: '1-2 concise sentences citing real valuation & quality ratios from the dossier.',
          },
          technicalView: {
            type: Type.STRING,
            description: '1-2 concise sentences citing RSI, SMA, MACD, and volume.',
          },
          catalystView: {
            type: Type.STRING,
            description: '1-2 concise sentences summarizing overnight/morning news or macro drivers.',
          },
          bullVsBearDebate: {
            type: Type.STRING,
            description: '1-2 concise sentences weighing top bull trigger vs key bear risk.',
          },
          keySupport: {
            type: Type.NUMBER,
            nullable: true,
            description: 'Key near-term price support / stop-loss reference level in stock currency.',
          },
          keyResistance: {
            type: Type.NUMBER,
            nullable: true,
            description: 'Key near-term upside resistance / target level in stock currency.',
          },
          guidanceForHolders: {
            type: Type.STRING,
            description: 'Concrete opening-bell game plan (1-2 sentences) for a user who currently OWNS shares.',
          },
          guidanceForWatchers: {
            type: Type.STRING,
            description: 'Concrete opening-bell game plan (1-2 sentences) for a user watching with 0 shares.',
          },
        },
        required: [
          'signal',
          'conviction',
          'fundamentalView',
          'technicalView',
          'catalystView',
          'bullVsBearDebate',
          'guidanceForHolders',
          'guidanceForWatchers',
        ],
      },
    },
  });

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty investment committee response.');
  }

  const parsed = JSON.parse(rawText) as Omit<CommitteeVerdict, 'sources'>;
  const clampedConviction = Math.max(1, Math.min(10, Math.round(parsed.conviction || 5)));

  return {
    signal: parsed.signal === 'BUY' || parsed.signal === 'SELL' ? parsed.signal : 'HOLD',
    conviction: clampedConviction,
    fundamentalView: parsed.fundamentalView,
    technicalView: parsed.technicalView,
    catalystView: parsed.catalystView,
    bullVsBearDebate: parsed.bullVsBearDebate,
    keySupport: typeof parsed.keySupport === 'number' ? parsed.keySupport : null,
    keyResistance: typeof parsed.keyResistance === 'number' ? parsed.keyResistance : null,
    guidanceForHolders: parsed.guidanceForHolders,
    guidanceForWatchers: parsed.guidanceForWatchers,
    sources,
  };
}
