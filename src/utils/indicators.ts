import type { TechnicalIndicators } from '../types';

export interface OhlcvBar {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function calculateSMA(values: number[], period: number): number | null {
  if (values.length < period || period <= 0) return null;
  const slice = values.slice(values.length - period);
  const sum = slice.reduce((acc, v) => acc + v, 0);
  return round2(sum / period);
}

export function calculateEMA(values: number[], period: number): number[] {
  if (values.length < period || period <= 0) return [];
  const k = 2 / (period + 1);
  const ema: number[] = [];
  let prev = values.slice(0, period).reduce((acc, v) => acc + v, 0) / period;
  ema.push(prev);
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    ema.push(prev);
  }
  return ema;
}

/**
 * Wilder's RSI(14).
 */
export function calculateRSI(closes: number[], period = 14): number | null {
  if (closes.length <= period) return null;

  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 1; i <= period; i++) {
    const change = closes[i] - closes[i - 1];
    if (change > 0) avgGain += change;
    else avgLoss += Math.abs(change);
  }
  avgGain /= period;
  avgLoss /= period;

  for (let i = period + 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? Math.abs(change) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return round2(100 - 100 / (1 + rs));
}

/**
 * Standard MACD (12, 26, 9).
 */
export function calculateMACD(closes: number[]): TechnicalIndicators['macd'] {
  if (closes.length < 35) return null;
  const ema12 = calculateEMA(closes, 12);
  const ema26 = calculateEMA(closes, 26);

  // Align EMA12 tail to EMA26 length
  const offset = ema12.length - ema26.length;
  const macdSeries: number[] = [];
  for (let i = 0; i < ema26.length; i++) {
    macdSeries.push(ema12[i + offset] - ema26[i]);
  }

  const signalSeries = calculateEMA(macdSeries, 9);
  if (signalSeries.length === 0) return null;

  const line = macdSeries[macdSeries.length - 1];
  const signal = signalSeries[signalSeries.length - 1];
  const histogram = line - signal;

  let trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  if (histogram > 0.05) trend = 'BULLISH';
  else if (histogram < -0.05) trend = 'BEARISH';

  return {
    line: round2(line),
    signal: round2(signal),
    histogram: round2(histogram),
    trend,
  };
}

/**
 * Average True Range ATR(14) for volatility-calibrated support/resistance.
 */
export function calculateATR(bars: OhlcvBar[], period = 14): number | null {
  if (bars.length <= period) return null;
  const trueRanges: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const curr = bars[i];
    const prevClose = bars[i - 1].close;
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prevClose),
      Math.abs(curr.low - prevClose)
    );
    trueRanges.push(tr);
  }
  const recent = trueRanges.slice(trueRanges.length - period);
  const atr = recent.reduce((acc, v) => acc + v, 0) / period;
  return round2(atr);
}

export function calculateVolumeRatio(volumes: number[], period = 20): number | null {
  const valid = volumes.filter((v) => v > 0);
  if (valid.length < period + 1) return null;
  const latest = valid[valid.length - 1];
  const baseline = valid.slice(valid.length - period - 1, valid.length - 1);
  const avg = baseline.reduce((acc, v) => acc + v, 0) / baseline.length;
  if (avg <= 0) return null;
  return round2(latest / avg);
}

export function computeTechnicalIndicators(dailyBars: OhlcvBar[]): TechnicalIndicators {
  const closes = dailyBars.map((b) => b.close);
  const volumes = dailyBars.map((b) => b.volume);

  return {
    rsi14: calculateRSI(closes, 14),
    sma20: calculateSMA(closes, 20),
    sma50: calculateSMA(closes, 50),
    macd: calculateMACD(closes),
    atr14: calculateATR(dailyBars, 14),
    volumeRatio20: calculateVolumeRatio(volumes, 20),
  };
}
