export interface AuthUser {
  id: number;
  phoneNumber: string;
  firstName: string | null;
}

export interface SendOtpResponse {
  mode: 'DIRECT_OTP' | 'LINK_TELEGRAM';
  purpose: 'LOGIN' | 'REGISTER';
  token: string;
  phoneNumber: string;
  telegramDeepLink?: string;
  botUsername?: string;
  message: string;
}

export interface StockSearchItem {
  symbol: string;
  companyName: string;
  exchangeCode: string;
  exchangeDisplay: string;
  marketRegion: 'INDIA' | 'US' | 'GLOBAL';
}

export interface HoldingItem {
  id: number;
  symbol: string;
  company_name: string;
  exchange_code: string;
  exchange_timezone: string;
  market_open_local: string;
  pre_open_alert_local: string;
  currency: string;
  quantity: number;
  avg_buy_price: number | null;
  last_sent_at: number | null;
  last_sent_price: number | null;
}

export interface AddHoldingResponse {
  holding: HoldingItem;
  setupSummary: {
    symbol: string;
    companyName: string;
    currentPrice: number;
    currency: string;
    exchangeCode: string;
    exchangeTimezone: string;
    marketOpenLocal: string;
    preOpenAlertLocal: string;
  };
}

export interface TestAlertResponse {
  ok: boolean;
  symbol: string;
  referencePrice: number;
  signal: 'BUY' | 'HOLD' | 'SELL';
  conviction: number;
  message: string;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getMe: () => request<{ user: AuthUser | null }>('/api/auth/me'),
  sendOtp: (phoneNumber: string) =>
    request<SendOtpResponse>('/api/auth/send-otp', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber }),
    }),
  getSessionStatus: (token: string) =>
    request<{ status: string; purpose?: string }>(
      `/api/auth/session-status?token=${encodeURIComponent(token)}`
    ),
  verifyOtp: (token: string, otp: string) =>
    request<{ user: AuthUser }>('/api/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ token, otp }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  searchStocks: (q: string) =>
    request<{ results: StockSearchItem[] }>(
      `/api/portfolio/search?q=${encodeURIComponent(q)}`
    ),
  getHoldings: () => request<{ holdings: HoldingItem[] }>('/api/portfolio'),
  addHolding: (payload: { symbol: string; quantity: number; avgBuyPrice: number | null }) =>
    request<AddHoldingResponse>('/api/portfolio', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateHolding: (symbol: string, payload: { quantity: number; avgBuyPrice: number | null }) =>
    request<{ holding: HoldingItem }>(`/api/portfolio/${encodeURIComponent(symbol)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteHolding: (symbol: string) =>
    request<{ ok: boolean }>(`/api/portfolio/${encodeURIComponent(symbol)}`, {
      method: 'DELETE',
    }),
  triggerTestAlert: (symbol: string) =>
    request<TestAlertResponse>(
      `/api/portfolio/${encodeURIComponent(symbol)}/test-alert`,
      { method: 'POST' }
    ),
};

export function formatCurrencyPrice(val: number | null | undefined, currency: string): string {
  if (val === null || val === undefined) return '—';
  const sym =
    currency === 'INR'
      ? '₹'
      : currency === 'USD'
        ? '$'
        : currency === 'GBP'
          ? '£'
          : currency === 'EUR'
            ? '€'
            : `${currency} `;
  return `${sym}${Number(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
