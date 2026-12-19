import { describe, expect, it } from 'vitest';
import {
  calculateATR,
  calculateMACD,
  calculateRSI,
  calculateSMA,
  computeTechnicalIndicators,
  type OhlcvBar,
} from '../src/utils/indicators';

describe('technical indicators', () => {
  it('computes SMA accurately', () => {
    expect(calculateSMA([10, 20, 30, 40, 50], 5)).toBe(30);
    expect(calculateSMA([10, 20], 5)).toBeNull();
  });

  it('computes RSI(14) near 100 for monotonic uptrend and near 0 for downtrend', () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i * 2);
    const down = Array.from({ length: 30 }, (_, i) => 200 - i * 2);
    expect(calculateRSI(up, 14)).toBe(100);
    expect(calculateRSI(down, 14)).toBe(0);
  });

  it('computes bullish MACD on accelerating uptrend', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + i * 0.5 + (i > 40 ? (i - 40) * 1.8 : 0));
    const macd = calculateMACD(closes);
    expect(macd).not.toBeNull();
    expect(macd?.trend).toBe('BULLISH');
    expect((macd?.histogram ?? 0)).toBeGreaterThan(0);
  });

  it('computes ATR and full indicator bundle cleanly', () => {
    const bars: OhlcvBar[] = Array.from({ length: 60 }, (_, i) => ({
      open: 100 + i,
      high: 103 + i,
      low: 98 + i,
      close: 101 + i,
      volume: i === 59 ? 2000 : 1000,
    }));
    expect(calculateATR(bars, 14)).toBe(5);
    const bundle = computeTechnicalIndicators(bars);
    expect(bundle.sma20).not.toBeNull();
    expect(bundle.sma50).not.toBeNull();
    expect(bundle.volumeRatio20).toBe(2);
  });
});
