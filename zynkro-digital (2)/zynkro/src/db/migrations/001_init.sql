CREATE TABLE admins (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL,
  is_chief INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active',
  permissions TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, last_login_at TEXT);
CREATE UNIQUE INDEX one_chief_admin ON admins (is_chief) WHERE is_chief = 1;

CREATE TABLE customers (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT, email_verified INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL, last_login_at TEXT);

CREATE TABLE oauth_identities (
  provider TEXT NOT NULL, subject TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE, created_at TEXT NOT NULL,
  PRIMARY KEY (provider, subject));

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id TEXT NOT NULL,
  impersonator_id TEXT, impersonation_reason TEXT,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, ip TEXT, user_agent TEXT);
CREATE INDEX sessions_user ON sessions (kind, user_id);

CREATE TABLE reset_tokens (
  token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id TEXT NOT NULL,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT);

CREATE TABLE email_log (
  id TEXT PRIMARY KEY, recipient TEXT NOT NULL, subject TEXT NOT NULL,
  status TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL);

CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE counters (name TEXT PRIMARY KEY, value BIGINT NOT NULL);
INSERT INTO counters (name, value) VALUES ('card', 0);

CREATE TABLE businesses (
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', badge TEXT NOT NULL DEFAULT '',
  logo_id TEXT, cover_id TEXT, theme TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active', published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE components (
  id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  type TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0, layout TEXT NOT NULL DEFAULT 'tile', data TEXT NOT NULL DEFAULT '{}');
CREATE INDEX components_business ON components (business_id, position);

CREATE TABLE media (
  id TEXT PRIMARY KEY, business_id TEXT, mime TEXT NOT NULL, size BIGINT NOT NULL,
  original_name TEXT NOT NULL, driver TEXT NOT NULL, content TEXT, created_at TEXT NOT NULL);

CREATE TABLE cards (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, business_id TEXT REFERENCES businesses(id),
  status TEXT NOT NULL DEFAULT 'active', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);

CREATE TABLE card_assignments (
  id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(id),
  business_id TEXT NOT NULL REFERENCES businesses(id),
  assigned_at TEXT NOT NULL, unassigned_at TEXT, assigned_by TEXT NOT NULL);

CREATE TABLE sales (
  id TEXT PRIMARY KEY, business_id TEXT REFERENCES businesses(id), card_id TEXT REFERENCES cards(id),
  buyer TEXT NOT NULL, amount_paise BIGINT NOT NULL, sold_on TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed', notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE UNIQUE INDEX one_live_sale_per_card ON sales (card_id) WHERE status = 'completed' AND card_id IS NOT NULL;

CREATE TABLE visits (
  id TEXT PRIMARY KEY, ts TEXT NOT NULL, day TEXT NOT NULL, business_id TEXT, card_id TEXT,
  source TEXT NOT NULL, visitor TEXT NOT NULL, is_repeat INTEGER NOT NULL DEFAULT 0);
CREATE INDEX visits_day ON visits (day);
CREATE INDEX visits_lookup ON visits (visitor, business_id, source, ts);

CREATE TABLE enquiries (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '', message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
  notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);

CREATE TABLE templates (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, design TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE ip_blocks (
  id TEXT PRIMARY KEY, ip TEXT NOT NULL UNIQUE, reason TEXT NOT NULL, admin_name TEXT NOT NULL,
  created_at TEXT NOT NULL);

CREATE TABLE activity_logs (
  id TEXT PRIMARY KEY, ts TEXT NOT NULL, actor_type TEXT NOT NULL, actor_id TEXT, actor_name TEXT NOT NULL,
  action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '', entity_id TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '',
  critical INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0);
CREATE INDEX activity_ts ON activity_logs (ts);
