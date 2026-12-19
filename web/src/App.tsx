import { useCallback, useEffect, useState } from 'react';
import { api, type AuthUser, type HoldingItem } from './api';
import { AddStockPanel } from './components/AddStockPanel';
import { AuthCard } from './components/AuthCard';
import { HoldingsPanel } from './components/HoldingsPanel';
import { MarketClocks } from './components/MarketClocks';

interface ToastState {
  message: string;
  type: 'info' | 'success' | 'error';
}

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [holdings, setHoldings] = useState<HoldingItem[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);

  const notify = useCallback((message: string, type: ToastState['type'] = 'info') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(id);
  }, [toast]);

  const loadHoldings = useCallback(async () => {
    try {
      const res = await api.getHoldings();
      setHoldings(res.holdings || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load holdings.', 'error');
    }
  }, [notify]);

  useEffect(() => {
    (async () => {
      try {
        const res = await api.getMe();
        setUser(res.user);
        if (res.user) {
          await loadHoldings();
        }
      } catch {
        setUser(null);
      } finally {
        setBootstrapping(false);
      }
    })();
  }, [loadHoldings]);

  async function handleLogout() {
    await api.logout().catch(() => {});
    setUser(null);
    setHoldings([]);
  }

  return (
    <>
      <div className="bg-glow" />

      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">📈</span>
          <div>
            <h1>
              StockMonitor <span className="accent">AI</span>
            </h1>
            <p className="subtitle">30-Min Pre-Market Gemini Investment Committee</p>
          </div>
        </div>

        {user && (
          <div className="user-bar">
            <div className="user-pill">
              <span className="dot-live" />
              <span>{user.phoneNumber}</span>
            </div>
            <button type="button" className="btn btn-ghost" onClick={() => void handleLogout()}>
              Logout
            </button>
          </div>
        )}
      </header>

      <main className="container">
        {toast && (
          <div className={`toast ${toast.type}`} role="status" aria-live="polite">
            {toast.message}
          </div>
        )}

        {bootstrapping ? (
          <div className="auth-card glass" style={{ textAlign: 'center' }}>
            <span className="spinner" />
          </div>
        ) : !user ? (
          <AuthCard
            onAuthenticated={(authedUser) => {
              setUser(authedUser);
              void loadHoldings();
            }}
            onNotify={notify}
          />
        ) : (
          <section className="dashboard">
            <MarketClocks />
            <AddStockPanel onAdded={loadHoldings} onNotify={notify} />
            <HoldingsPanel holdings={holdings} onRefresh={loadHoldings} onNotify={notify} />
          </section>
        )}
      </main>
    </>
  );
}
