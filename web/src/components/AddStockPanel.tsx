import { useEffect, useState, type FormEvent } from 'react';
import { api, type StockSearchItem } from '../api';

const QUICK_PICKS = [
  { symbol: 'RELIANCE.NS', name: 'Reliance Industries Ltd', flag: '🇮🇳' },
  { symbol: 'TCS.NS', name: 'Tata Consultancy Services Ltd', flag: '🇮🇳' },
  { symbol: 'HDFCBANK.NS', name: 'HDFC Bank Ltd', flag: '🇮🇳' },
  { symbol: 'INFY.NS', name: 'Infosys Ltd', flag: '🇮🇳' },
  { symbol: 'AAPL', name: 'Apple Inc.', flag: '🇺🇸' },
  { symbol: 'NVDA', name: 'NVIDIA Corp.', flag: '🇺🇸' },
  { symbol: 'MSFT', name: 'Microsoft Corp.', flag: '🇺🇸' },
  { symbol: 'TSLA', name: 'Tesla, Inc.', flag: '🇺🇸' },
];

interface AddStockPanelProps {
  onAdded: () => Promise<void>;
  onNotify: (msg: string, type: 'info' | 'success' | 'error') => void;
}

export function AddStockPanel({ onAdded, onNotify }: AddStockPanelProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<StockSearchItem[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selected, setSelected] = useState<{ symbol: string; companyName: string } | null>(null);
  const [quantity, setQuantity] = useState('0');
  const [avgBuyPrice, setAvgBuyPrice] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setDropdownOpen(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchStocks(trimmed);
        setResults(res.results || []);
        setDropdownOpen(true);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Search failed.', 'error');
      }
    }, 280);

    return () => window.clearTimeout(timer);
  }, [query, onNotify]);

  function handleSelect(symbol: string, companyName: string) {
    setSelected({ symbol, companyName });
    setQuantity('0');
    setAvgBuyPrice('');
    setQuery('');
    setDropdownOpen(false);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      const res = await api.addHolding({
        symbol: selected.symbol,
        quantity: Number(quantity),
        avgBuyPrice: avgBuyPrice.trim() ? Number(avgBuyPrice) : null,
      });
      const s = res.setupSummary;
      onNotify(
        `Added ${s.symbol}! Market opens ${s.marketOpenLocal} (${s.exchangeTimezone}) → Daily AI Briefing at ${s.preOpenAlertLocal}.`,
        'success'
      );
      setSelected(null);
      await onAdded();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add stock.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel glass">
      <div className="panel-header">
        <h2>Add Company to Monitor</h2>
        <p className="muted">
          Search any Indian (NSE/BSE) or US (NASDAQ/NYSE) stock and enter how many shares you hold.
          We automatically fetch its exact market opening time and schedule your Gemini AI briefing{' '}
          <b>30 minutes before open</b>.
        </p>
      </div>

      <div className="search-wrap">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search company or ticker (e.g., Reliance, TCS, HDFC, Apple, NVDA, Tesla)..."
          autoComplete="off"
        />
        {dropdownOpen && (
          <div className="search-dropdown">
            {results.length === 0 ? (
              <div className="search-item">
                <span className="muted">No matching Indian/US equities found.</span>
              </div>
            ) : (
              results.map((r) => (
                <button
                  key={r.symbol}
                  type="button"
                  className="search-item"
                  onClick={() => handleSelect(r.symbol, r.companyName)}
                >
                  <div>
                    <strong>{r.symbol}</strong>
                    <div className="holding-name">{r.companyName}</div>
                  </div>
                  <span className="exchange-tag">
                    {r.marketRegion === 'INDIA' ? '🇮🇳' : '🇺🇸'} {r.exchangeDisplay}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <div className="quick-picks">
        <span className="muted">Popular:</span>
        {QUICK_PICKS.map((p) => (
          <button
            key={p.symbol}
            type="button"
            className="chip"
            onClick={() => handleSelect(p.symbol, p.name)}
          >
            {p.flag} {p.symbol}
          </button>
        ))}
      </div>

      {selected && (
        <form className="add-stock-form" onSubmit={handleSave}>
          <div className="selected-banner">
            <div>
              <span className="ticker-badge">{selected.symbol}</span>
              <strong>{selected.companyName}</strong>
            </div>
            <button
              type="button"
              className="btn-icon"
              title="Cancel"
              onClick={() => setSelected(null)}
            >
              ✕
            </button>
          </div>

          <div className="form-grid">
            <label className="field">
              <span>Shares Currently Owned (0 if watching)</span>
              <input
                type="number"
                min="0"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>
                Average Buy Price <span className="muted">(Optional)</span>
              </span>
              <input
                type="number"
                min="0"
                step="any"
                value={avgBuyPrice}
                onChange={(e) => setAvgBuyPrice(e.target.value)}
                placeholder="e.g., 2850 or 185.50"
              />
            </label>
          </div>

          <button type="submit" disabled={saving} className="btn btn-primary">
            {saving ? 'Fetching market open schedule...' : 'Save & Fetch Market Opening Schedule'}
          </button>
        </form>
      )}
    </div>
  );
}
