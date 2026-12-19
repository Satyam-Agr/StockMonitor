-- StockMonitor D1 Initial Schema

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone_number TEXT NOT NULL UNIQUE,
  telegram_chat_id TEXT NOT NULL UNIQUE,
  telegram_first_name TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token TEXT PRIMARY KEY,
  phone_number TEXT NOT NULL,
  telegram_chat_id TEXT,
  telegram_first_name TEXT,
  otp_hash TEXT,
  purpose TEXT NOT NULL CHECK (purpose IN ('REGISTER', 'LOGIN')),
  step TEXT NOT NULL CHECK (step IN ('AWAITING_TELEGRAM', 'AWAITING_OTP', 'VERIFIED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_phone ON auth_sessions(phone_number);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS holdings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  company_name TEXT NOT NULL,
  exchange_code TEXT NOT NULL,
  exchange_timezone TEXT NOT NULL,
  market_open_local TEXT NOT NULL,       -- HH:MM in exchange_timezone (e.g. '09:15', '09:30')
  pre_open_alert_local TEXT NOT NULL,    -- HH:MM in exchange_timezone (30 mins before open, e.g. '08:45', '09:00')
  currency TEXT NOT NULL DEFAULT 'USD',
  quantity REAL NOT NULL DEFAULT 0,
  avg_buy_price REAL,
  last_sent_at INTEGER,
  last_sent_price REAL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(user_id, symbol)
);

CREATE INDEX IF NOT EXISTS idx_holdings_user ON holdings(user_id);
CREATE INDEX IF NOT EXISTS idx_holdings_symbol ON holdings(symbol);

CREATE TABLE IF NOT EXISTS dispatch_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  symbol TEXT NOT NULL,
  trading_date TEXT NOT NULL,            -- YYYY-MM-DD in exchange_timezone
  dispatched_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(symbol, trading_date)
);
