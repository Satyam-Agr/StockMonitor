import { useState, type FormEvent } from 'react';
import { api, formatCurrencyPrice, type HoldingItem } from '../api';

interface HoldingsPanelProps {
  holdings: HoldingItem[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, type: 'info' | 'success' | 'error') => void;
}

export function HoldingsPanel({ holdings, onRefresh, onNotify }: HoldingsPanelProps) {
  const [testingSymbol, setTestingSymbol] = useState<string | null>(null);
  const [editing, setEditing] = useState<HoldingItem | null>(null);
  const [editQty, setEditQty] = useState('0');
  const [editAvgPrice, setEditAvgPrice] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  async function handleTest(symbol: string) {
    setTestingSymbol(symbol);
    try {
      const res = await api.triggerTestAlert(symbol);
      onNotify(`${res.message} Verdict: ${res.signal} (${res.conviction}/10)`, 'success');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to run Gemini briefing.', 'error');
    } finally {
      setTestingSymbol(null);
    }
  }

  async function handleDelete(symbol: string) {
    if (!window.confirm(`Remove ${symbol} from your monitored stocks?`)) return;
    try {
      await api.deleteHolding(symbol);
      onNotify(`Removed ${symbol}.`, 'info');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to remove stock.', 'error');
    }
  }

  function openEdit(item: HoldingItem) {
    setEditing(item);
    setEditQty(String(item.quantity));
    setEditAvgPrice(item.avg_buy_price !== null ? String(item.avg_buy_price) : '');
  }

  async function handleEditSave(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    try {
      await api.updateHolding(editing.symbol, {
        quantity: Number(editQty),
        avgBuyPrice: editAvgPrice.trim() ? Number(editAvgPrice) : null,
      });
      onNotify(`Updated ${editing.symbol} position.`, 'success');
      setEditing(null);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update position.', 'error');
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="panel glass">
      <div className="panel-header row-between">
        <div>
          <h2>Your Monitored Stocks ({holdings.length})</h2>
          <p className="muted">
            Select 0 to many stocks. Briefings run 30 minutes before each stock&apos;s local opening
            bell.
          </p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={() => void onRefresh()}>
          ↻ Refresh
        </button>
      </div>

      {holdings.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">📭</div>
          <h3>No stocks monitored yet (0 selected)</h3>
          <p className="muted">
            Search for any Indian or US company above to start receiving daily pre-market BUY / HOLD
            / SELL briefings in Telegram.
          </p>
        </div>
      ) : (
        <div className="holdings-grid">
          {holdings.map((h) => {
            const flag = h.exchange_timezone === 'Asia/Kolkata' ? '🇮🇳' : '🇺🇸';
            const qtyText = Number(h.quantity) === 0 ? '0 (Watching)' : `${h.quantity} shares`;
            const isTesting = testingSymbol === h.symbol;

            return (
              <article key={h.symbol} className="holding-card">
                <div className="holding-top">
                  <div>
                    <div className="holding-symbol">{h.symbol}</div>
                    <div className="holding-name">{h.company_name}</div>
                  </div>
                  <span className="exchange-tag">
                    {flag} {h.exchange_code}
                  </span>
                </div>

                <div className="holding-stats">
                  <div>
                    <div className="stat-label">Shares Owned</div>
                    <div className="stat-value">{qtyText}</div>
                  </div>
                  <div>
                    <div className="stat-label">Last Ref Price</div>
                    <div className="stat-value">
                      {h.last_sent_price !== null
                        ? formatCurrencyPrice(h.last_sent_price, h.currency)
                        : 'Pending'}
                    </div>
                  </div>
                </div>

                <div className="schedule-pill">
                  ⏰ Opens <b>{h.market_open_local}</b> ({h.exchange_timezone})
                  <br />
                  🤖 Daily AI Briefing at <b>{h.pre_open_alert_local}</b> (30m before open)
                </div>

                <div className="holding-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isTesting}
                    onClick={() => void handleTest(h.symbol)}
                  >
                    {isTesting ? 'Running Gemini AI...' : '⚡ Send AI Briefing Now'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => openEdit(h)}
                  >
                    Edit Qty
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => void handleDelete(h.symbol)}
                  >
                    Remove
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal glass" onClick={(e) => e.stopPropagation()}>
            <form className="stack" onSubmit={handleEditSave}>
              <div className="row-between">
                <h3>Update Position — {editing.symbol}</h3>
                <button type="button" className="btn-icon" onClick={() => setEditing(null)}>
                  ✕
                </button>
              </div>
              <label className="field">
                <span>Shares Currently Owned</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={editQty}
                  onChange={(e) => setEditQty(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Average Buy Price (Optional)</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={editAvgPrice}
                  onChange={(e) => setEditAvgPrice(e.target.value)}
                  placeholder="Leave blank if not tracking cost basis"
                />
              </label>
              <div className="row-end">
                <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button type="submit" disabled={savingEdit} className="btn btn-primary">
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
