import { describe, expect, it } from 'vitest';
import {
  generateSixDigitOtp,
  hashOtp,
  normalizePhoneNumber,
  phoneNumbersMatch,
  signSessionJwt,
  verifySessionJwt,
} from '../src/utils/crypto';
import { formatPreMarketTelegramReport } from '../src/services/reportFormatter';
import type { CommitteeVerdict, TickerDossier } from '../src/types';

describe('crypto & auth utilities', () => {
  it('normalizes Indian and US phone numbers into E.164', () => {
    expect(normalizePhoneNumber('9876543210')).toBe('+919876543210');
    expect(normalizePhoneNumber('+91 98765-43210')).toBe('+919876543210');
    expect(normalizePhoneNumber('+1 (415) 555-1234')).toBe('+14155551234');
    expect(phoneNumbersMatch('9876543210', '+91 98765 43210')).toBe(true);
  });

  it('hashes OTP deterministically and verifies JWT round-trip', async () => {
    const otp = generateSixDigitOtp();
    expect(otp).toMatch(/^\d{6}$/);
    const h1 = await hashOtp(otp, 'salt123');
    const h2 = await hashOtp(otp, 'salt123');
    expect(h1).toBe(h2);

    const secret = 'super-secret-jwt-key-for-unit-testing-32chars';
    const token = await signSessionJwt(
      { userId: 7, phoneNumber: '+919876543210', telegramChatId: '123456' },
      secret
    );
    const decoded = await verifySessionJwt(token, secret);
    expect(decoded).toEqual({
      userId: 7,
      phoneNumber: '+919876543210',
      telegramChatId: '123456',
    });
  });
});

describe('Telegram Pre-Market Report Formatter', () => {
  it('calculates exact per-share variation, holding value delta, and embeds Gemini verdict', () => {
    const dossier: TickerDossier = {
      symbol: 'TCS.NS',
      companyName: 'Tata Consultancy Services',
      exchangeCode: 'NSI',
      exchangeTimezone: 'Asia/Kolkata',
      marketOpenLocal: '09:15',
      currency: 'INR',
      referencePrice: 4100,
      referencePriceLabel: 'Last Close',
      previousClose: 4000,
      preMarketPrice: null,
      preMarketChangePct: null,
      windowHigh: 4120,
      windowLow: 3990,
      windowStartPrice: 4000,
      sinceTimestamp: 1700000000,
      nowTimestamp: 1700086400,
      technicals: {
        rsi14: 61.5,
        sma20: 4020,
        sma50: 3950,
        macd: { line: 12, signal: 8, histogram: 4, trend: 'BULLISH' },
        atr14: 45,
        volumeRatio20: 1.3,
      },
      fundamentals: {
        trailingPE: 29.4,
        forwardPE: 26.1,
        priceToBook: 14.2,
        returnOnEquity: 0.51,
        profitMargins: 0.19,
        revenueGrowth: 0.08,
        earningsGrowth: 0.11,
        debtToEquity: 0.1,
        freeCashflow: 450000000000,
        targetMeanPrice: 4450,
        recommendationKey: 'buy',
        fiftyTwoWeekHigh: 4590,
        fiftyTwoWeekLow: 3600,
      },
      recentHeadlines: ['TCS wins multi-year cloud mandate'],
    };

    const verdict: CommitteeVerdict = {
      signal: 'BUY',
      conviction: 8,
      fundamentalView: 'Strong ROE 51% with 8.5% upside to Street mean target.',
      technicalView: 'Trading above 20-DMA and 50-DMA with bullish MACD.',
      catalystView: 'New cloud deal announced overnight.',
      bullVsBearDebate: 'Bullish momentum vs FX volatility.',
      keySupport: 4020,
      keyResistance: 4200,
      guidanceForHolders: 'Hold your 10 shares and consider adding above ₹4,050.',
      guidanceForWatchers: 'Look for entry near ₹4,050–₹4,100.',
      sources: [],
    };

    const html = formatPreMarketTelegramReport(
      {
        symbol: 'TCS.NS',
        company_name: 'Tata Consultancy Services',
        exchange_code: 'NSI',
        exchange_timezone: 'Asia/Kolkata',
        market_open_local: '09:15',
        currency: 'INR',
        quantity: 10,
        avg_buy_price: 3800,
        last_sent_price: 4000,
        last_sent_at: 1700000000,
      },
      dossier,
      verdict,
      false
    );

    expect(html).toContain('Opens in 30m @ 09:15 Asia/Kolkata');
    expect(html).toContain('+₹100.00 (+2.50%)');
    expect(html).toContain('Your Position (10 Shares)');
    expect(html).toContain('₹41,000.00');
    expect(html).toContain('+₹1,000.00');
    expect(html).toContain('🟢 <b>BUY</b>');
    expect(html).toContain('Hold your 10 shares');
  });
});
