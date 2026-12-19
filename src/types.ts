export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  GEMINI_API_KEY: string;
  GEMINI_MODEL?: string;
  ENABLE_SEARCH_GROUNDING?: string;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_BOT_USERNAME: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  JWT_SECRET: string;
}

export interface UserRow {
  id: number;
  phone_number: string;
  telegram_chat_id: string;
  telegram_first_name: string | null;
  created_at: number;
}

export interface AuthSessionRow {
  token: string;
  phone_number: string;
  telegram_chat_id: string | null;
  telegram_first_name: string | null;
  otp_hash: string | null;
  purpose: 'REGISTER' | 'LOGIN';
  step: 'AWAITING_TELEGRAM' | 'AWAITING_OTP' | 'VERIFIED';
  attempts: number;
  expires_at: number;
  created_at: number;
}

export interface HoldingRow {
  id: number;
  user_id: number;
  symbol: string;
  company_name: string;
  exchange_code: string;
  exchange_timezone: string;
  market_open_local: string;     // HH:MM
  pre_open_alert_local: string;  // HH:MM (Open - 30 mins)
  currency: string;
  quantity: number;
  avg_buy_price: number | null;
  last_sent_at: number | null;
  last_sent_price: number | null;
  created_at: number;
  updated_at: number;
}

export interface HoldingWithUser extends HoldingRow {
  telegram_chat_id: string;
  telegram_first_name: string | null;
}

export interface MarketSchedule {
  exchangeCode: string;
  exchangeTimezone: string;
  marketOpenLocal: string;    // HH:MM
  preOpenAlertLocal: string;  // HH:MM (Open - 30 mins)
}

export interface StockSearchResult {
  symbol: string;
  companyName: string;
  exchangeCode: string;
  exchangeDisplay: string;
  marketRegion: 'INDIA' | 'US' | 'GLOBAL';
}

export interface StockSetupInfo extends MarketSchedule {
  symbol: string;
  companyName: string;
  currency: string;
  currentPrice: number;
}

export interface TechnicalIndicators {
  rsi14: number | null;
  sma20: number | null;
  sma50: number | null;
  macd: {
    line: number;
    signal: number;
    histogram: number;
    trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  } | null;
  atr14: number | null;
  volumeRatio20: number | null;
}

export interface FundamentalsSnapshot {
  trailingPE: number | null;
  forwardPE: number | null;
  priceToBook: number | null;
  returnOnEquity: number | null;
  profitMargins: number | null;
  revenueGrowth: number | null;
  earningsGrowth: number | null;
  debtToEquity: number | null;
  freeCashflow: number | null;
  targetMeanPrice: number | null;
  recommendationKey: string | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
}

export interface TickerDossier {
  symbol: string;
  companyName: string;
  exchangeCode: string;
  exchangeTimezone: string;
  marketOpenLocal: string;
  currency: string;
  referencePrice: number;
  referencePriceLabel: 'Pre-Market Price' | 'Last Close';
  previousClose: number;
  preMarketPrice: number | null;
  preMarketChangePct: number | null;
  windowHigh: number;
  windowLow: number;
  windowStartPrice: number;
  sinceTimestamp: number;
  nowTimestamp: number;
  technicals: TechnicalIndicators;
  fundamentals: FundamentalsSnapshot;
  recentHeadlines: string[];
}

export interface CommitteeVerdict {
  signal: 'BUY' | 'HOLD' | 'SELL';
  conviction: number; // 1-10
  fundamentalView: string;
  technicalView: string;
  catalystView: string;
  bullVsBearDebate: string;
  keySupport: number | null;
  keyResistance: number | null;
  guidanceForHolders: string;
  guidanceForWatchers: string;
  sources: Array<{ title: string; uri: string }>;
}

export interface JwtUserPayload {
  userId: number;
  phoneNumber: string;
  telegramChatId: string;
}
