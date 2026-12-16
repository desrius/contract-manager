CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS contracts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  provider TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL,
  contract_number TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  billing_cycle TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT,
  cancellation_deadline TEXT,
  notice_days INTEGER NOT NULL DEFAULT 0,
  auto_renew INTEGER NOT NULL DEFAULT 1,
  payment_date INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  reminder_days TEXT NOT NULL DEFAULT '30,14,7,1',
  reminders_enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS contracts_user_status_idx
  ON contracts(user_id, status);
CREATE INDEX IF NOT EXISTS contracts_user_deadline_idx
  ON contracts(user_id, cancellation_deadline, end_date);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS documents_contract_user_idx
  ON documents(contract_id, user_id);

CREATE TABLE IF NOT EXISTS reminder_log (
  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  target_date TEXT NOT NULL,
  days_before INTEGER NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (contract_id, target_date, days_before)
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reminder_email TEXT NOT NULL,
  reminders_enabled INTEGER NOT NULL DEFAULT 1,
  timezone TEXT NOT NULL DEFAULT 'Europe/Berlin',
  updated_at TEXT NOT NULL
);

