import type { MarketSchedule } from '../types';

export const PRE_MARKET_LEAD_MINUTES = 30;
export const ALERT_WINDOW_GRACE_MINUTES = 15;

interface KnownExchangeDefaults {
  timezone: string;
  openLocal: string;
}

const KNOWN_EXCHANGE_DEFAULTS: Record<string, KnownExchangeDefaults> = {
  NSI: { timezone: 'Asia/Kolkata', openLocal: '09:15' },
  NSE: { timezone: 'Asia/Kolkata', openLocal: '09:15' },
  BOM: { timezone: 'Asia/Kolkata', openLocal: '09:15' },
  BSE: { timezone: 'Asia/Kolkata', openLocal: '09:15' },
  NMS: { timezone: 'America/New_York', openLocal: '09:30' },
  NGM: { timezone: 'America/New_York', openLocal: '09:30' },
  NCM: { timezone: 'America/New_York', openLocal: '09:30' },
  NYQ: { timezone: 'America/New_York', openLocal: '09:30' },
  ASE: { timezone: 'America/New_York', openLocal: '09:30' },
  PCX: { timezone: 'America/New_York', openLocal: '09:30' },
  LSE: { timezone: 'Europe/London', openLocal: '08:00' },
};

// Major fixed/known exchange holidays (YYYY-MM-DD in exchange local timezone)
const KNOWN_HOLIDAYS: Record<string, Set<string>> = {
  'Asia/Kolkata': new Set([
    '2025-01-26', '2025-02-26', '2025-03-14', '2025-03-31', '2025-04-10',
    '2025-04-14', '2025-04-18', '2025-05-01', '2025-08-15', '2025-08-27',
    '2025-10-02', '2025-10-21', '2025-10-22', '2025-11-05', '2025-12-25',
    '2026-01-26', '2026-03-03', '2026-03-26', '2026-03-31', '2026-04-03',
    '2026-04-14', '2026-05-01', '2026-08-15', '2026-10-02', '2026-11-08',
    '2026-11-09', '2026-11-24', '2026-12-25',
  ]),
  'America/New_York': new Set([
    '2025-01-01', '2025-01-20', '2025-02-17', '2025-04-18', '2025-05-26',
    '2025-06-19', '2025-07-04', '2025-09-01', '2025-11-27', '2025-12-25',
    '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
    '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  ]),
};

/**
 * Format an HH:MM string by subtracting minutes (wrapping cleanly within 24h).
 */
export function subtractMinutesFromHHMM(hhmm: string, deltaMinutes: number): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number.parseInt(hStr, 10);
  const m = Number.parseInt(mStr, 10);
  if (Number.isNaN(h) || Number.isNaN(m)) {
    throw new Error(`Invalid HH:MM time: ${hhmm}`);
  }
  const total = ((h * 60 + m - deltaMinutes) % 1440 + 1440) % 1440;
  const outH = Math.floor(total / 60);
  const outM = total % 60;
  return `${String(outH).padStart(2, '0')}:${String(outM).padStart(2, '0')}`;
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => Number.parseInt(n, 10));
  return h * 60 + m;
}

export interface LocalDateTimeParts {
  dateStr: string;      // YYYY-MM-DD
  weekday: string;      // Mon, Tue, ..., Sun
  hour: number;
  minute: number;
  totalMinutes: number;
  hhmm: string;
}

/**
 * Convert a JS Date into local date/time components for any IANA timezone (DST-aware).
 */
export function getLocalTimeInTimezone(date: Date, timeZone: string): LocalDateTimeParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = p.value;
    }
  }

  const hour = Number.parseInt(map.hour, 10) % 24;
  const minute = Number.parseInt(map.minute, 10);

  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    weekday: map.weekday,
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
    hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

export interface YahooChartMetaLike {
  symbol?: string;
  exchangeName?: string;
  exchangeTimezoneName?: string;
  currentTradingPeriod?: {
    regular?: {
      start?: Date | number;
      end?: Date | number;
    };
  };
}

/**
 * Dynamically extracts a stock's exchange timezone and local market opening time
 * from Yahoo Finance chart metadata, then computes the T - 30 min pre-market alert time.
 */
export function extractMarketScheduleFromYahooMeta(
  symbol: string,
  meta?: YahooChartMetaLike
): MarketSchedule {
  const upperSym = symbol.toUpperCase();
  let exchangeCode = (meta?.exchangeName || '').toUpperCase();

  if (!exchangeCode) {
    if (upperSym.endsWith('.NS')) exchangeCode = 'NSI';
    else if (upperSym.endsWith('.BO')) exchangeCode = 'BOM';
    else exchangeCode = 'NMS';
  }

  const defaults = KNOWN_EXCHANGE_DEFAULTS[exchangeCode] ?? {
    timezone: upperSym.endsWith('.NS') || upperSym.endsWith('.BO') ? 'Asia/Kolkata' : 'America/New_York',
    openLocal: upperSym.endsWith('.NS') || upperSym.endsWith('.BO') ? '09:15' : '09:30',
  };

  const exchangeTimezone = meta?.exchangeTimezoneName || defaults.timezone;
  let marketOpenLocal = defaults.openLocal;

  const regularStart = meta?.currentTradingPeriod?.regular?.start;
  if (regularStart !== undefined && regularStart !== null) {
    const startDate =
      regularStart instanceof Date
        ? regularStart
        : new Date(regularStart > 1e12 ? regularStart : regularStart * 1000);
    if (!Number.isNaN(startDate.getTime())) {
      const localParts = getLocalTimeInTimezone(startDate, exchangeTimezone);
      // Sanity check: regular equity market open is between 07:00 and 12:00 local time
      if (localParts.hour >= 7 && localParts.hour <= 12) {
        marketOpenLocal = localParts.hhmm;
      }
    }
  }

  const preOpenAlertLocal = subtractMinutesFromHHMM(marketOpenLocal, PRE_MARKET_LEAD_MINUTES);

  return {
    exchangeCode,
    exchangeTimezone,
    marketOpenLocal,
    preOpenAlertLocal,
  };
}

export function isMarketHoliday(timeZone: string, localDateStr: string): boolean {
  const holidaySet = KNOWN_HOLIDAYS[timeZone];
  return holidaySet ? holidaySet.has(localDateStr) : false;
}

/**
 * Returns { shouldTrigger, tradingDate } if `now` falls inside the
 * [preOpenAlertLocal, preOpenAlertLocal + graceMinutes) window on a Mon-Fri non-holiday.
 */
export function evaluatePreOpenWindow(
  exchangeTimezone: string,
  preOpenAlertLocal: string,
  now: Date = new Date(),
  graceMinutes: number = ALERT_WINDOW_GRACE_MINUTES
): { shouldTrigger: boolean; tradingDate: string; localTime: string } {
  const local = getLocalTimeInTimezone(now, exchangeTimezone);

  if (local.weekday === 'Sat' || local.weekday === 'Sun') {
    return { shouldTrigger: false, tradingDate: local.dateStr, localTime: local.hhmm };
  }

  if (isMarketHoliday(exchangeTimezone, local.dateStr)) {
    return { shouldTrigger: false, tradingDate: local.dateStr, localTime: local.hhmm };
  }

  const targetMins = hhmmToMinutes(preOpenAlertLocal);
  const diff = local.totalMinutes - targetMins;
  const shouldTrigger = diff >= 0 && diff < graceMinutes;

  return {
    shouldTrigger,
    tradingDate: local.dateStr,
    localTime: local.hhmm,
  };
}
