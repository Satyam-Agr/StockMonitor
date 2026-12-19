import { useEffect, useState } from 'react';

function formatClock(now: Date, timeZone: string, locale: string, suffix: string): string {
  return `${new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now)} ${suffix}`;
}

export function MarketClocks() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="market-clocks">
      <div className="clock-card glass">
        <div className="clock-title">🇮🇳 India (NSE / BSE)</div>
        <div className="clock-meta">
          Open: <b>09:15 IST</b> • AI Briefing: <b className="accent">08:45 IST</b>
        </div>
        <div className="clock-live">{formatClock(now, 'Asia/Kolkata', 'en-IN', 'IST')}</div>
      </div>
      <div className="clock-card glass">
        <div className="clock-title">🇺🇸 US (NASDAQ / NYSE)</div>
        <div className="clock-meta">
          Open: <b>09:30 ET</b> • AI Briefing: <b className="accent">09:00 ET</b>
        </div>
        <div className="clock-live">{formatClock(now, 'America/New_York', 'en-US', 'ET')}</div>
      </div>
    </div>
  );
}
