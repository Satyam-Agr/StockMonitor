import { describe, expect, it } from 'vitest';
import {
  evaluatePreOpenWindow,
  extractMarketScheduleFromYahooMeta,
  subtractMinutesFromHHMM,
} from '../src/utils/marketHours';

describe('marketHours', () => {
  it('subtracts 30 minutes cleanly from exchange opening times', () => {
    expect(subtractMinutesFromHHMM('09:15', 30)).toBe('08:45');
    expect(subtractMinutesFromHHMM('09:30', 30)).toBe('09:00');
    expect(subtractMinutesFromHHMM('08:00', 30)).toBe('07:30');
    expect(subtractMinutesFromHHMM('00:10', 30)).toBe('23:40');
  });

  it('extracts NSE India 09:15 IST -> 08:45 IST pre-open schedule from Yahoo metadata', () => {
    // 2026-04-06 09:15:00 IST == 2026-04-06T03:45:00Z
    const schedule = extractMarketScheduleFromYahooMeta('RELIANCE.NS', {
      exchangeName: 'NSI',
      exchangeTimezoneName: 'Asia/Kolkata',
      currentTradingPeriod: {
        regular: { start: new Date('2026-04-06T03:45:00Z') },
      },
    });
    expect(schedule).toEqual({
      exchangeCode: 'NSI',
      exchangeTimezone: 'Asia/Kolkata',
      marketOpenLocal: '09:15',
      preOpenAlertLocal: '08:45',
    });
  });

  it('extracts US NASDAQ 09:30 ET -> 09:00 ET pre-open schedule across EDT', () => {
    // 2026-06-08 09:30:00 EDT == 2026-06-08T13:30:00Z
    const schedule = extractMarketScheduleFromYahooMeta('NVDA', {
      exchangeName: 'NMS',
      exchangeTimezoneName: 'America/New_York',
      currentTradingPeriod: {
        regular: { start: new Date('2026-06-08T13:30:00Z') },
      },
    });
    expect(schedule).toEqual({
      exchangeCode: 'NMS',
      exchangeTimezone: 'America/New_York',
      marketOpenLocal: '09:30',
      preOpenAlertLocal: '09:00',
    });
  });

  it('triggers strictly inside the 30-min pre-open window on weekdays', () => {
    // Monday 2026-04-06 08:45 IST == 03:15 UTC
    const atPreOpen = evaluatePreOpenWindow('Asia/Kolkata', '08:45', new Date('2026-04-06T03:15:00Z'));
    expect(atPreOpen.shouldTrigger).toBe(true);
    expect(atPreOpen.tradingDate).toBe('2026-04-06');

    // Monday 2026-04-06 08:40 IST (5 mins too early)
    const tooEarly = evaluatePreOpenWindow('Asia/Kolkata', '08:45', new Date('2026-04-06T03:10:00Z'));
    expect(tooEarly.shouldTrigger).toBe(false);

    // Monday 2026-04-06 15:30 IST (market close -> must NOT trigger)
    const atClose = evaluatePreOpenWindow('Asia/Kolkata', '08:45', new Date('2026-04-06T10:00:00Z'));
    expect(atClose.shouldTrigger).toBe(false);

    // Saturday 2026-04-04 08:45 IST (weekend -> must NOT trigger)
    const weekend = evaluatePreOpenWindow('Asia/Kolkata', '08:45', new Date('2026-04-04T03:15:00Z'));
    expect(weekend.shouldTrigger).toBe(false);

    // Republic Day Holiday 2026-01-26 08:45 IST -> must NOT trigger
    const holiday = evaluatePreOpenWindow('Asia/Kolkata', '08:45', new Date('2026-01-26T03:15:00Z'));
    expect(holiday.shouldTrigger).toBe(false);
  });
});
