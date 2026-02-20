-- Settings table (key-value store for general config)
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Sessions table (per-CLI session config)
CREATE TABLE IF NOT EXISTS sessions (
  cli_type TEXT PRIMARY KEY,
  bypass_mode INTEGER NOT NULL DEFAULT 0,
  working_dir TEXT,
  theme TEXT
);

-- Conversation logs
CREATE TABLE IF NOT EXISTS conversation_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cli_type TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('user', 'ai', 'digest')),
  content TEXT NOT NULL,
  timestamp INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  session_id TEXT,
  bookmarked INTEGER NOT NULL DEFAULT 0
);

-- Recent directories
CREATE TABLE IF NOT EXISTS recent_directories (
  path TEXT PRIMARY KEY,
  last_used INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

-- Custom themes
CREATE TABLE IF NOT EXISTS custom_themes (
  name TEXT PRIMARY KEY,
  background TEXT NOT NULL,
  foreground TEXT NOT NULL,
  cursor_color TEXT NOT NULL
);

-- Model stats
CREATE TABLE IF NOT EXISTS model_stats (
  model_name TEXT PRIMARY KEY,
  total_sessions INTEGER NOT NULL DEFAULT 0,
  tokens_used INTEGER NOT NULL DEFAULT 0,
  avg_length REAL NOT NULL DEFAULT 0,
  last_used INTEGER
);

-- Team config (singleton row)
CREATE TABLE IF NOT EXISTS team_config (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  supervisor TEXT,
  custom_injection TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  consult_clis TEXT,
  cli_timeout INTEGER NOT NULL DEFAULT 120,
  min_effort_minutes INTEGER NOT NULL DEFAULT 0,
  handoff_threshold INTEGER NOT NULL DEFAULT 80
);

-- CLI registry
CREATE TABLE IF NOT EXISTS cli_registry (
  cli_type TEXT PRIMARY KEY,
  position INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  is_builtin INTEGER NOT NULL DEFAULT 1,
  display_name TEXT NOT NULL,
  shell_command TEXT NOT NULL DEFAULT '',
  bypass_command TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#8b949e'
);

-- Heartbeat status
CREATE TABLE IF NOT EXISTS heartbeat_status (
  cli_type TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'unknown' CHECK(status IN ('healthy', 'rate-limited', 'exhausted', 'error', 'starting', 'unknown')),
  last_checked INTEGER,
  cooldown_until INTEGER,
  error_count INTEGER NOT NULL DEFAULT 0
);

-- Platform config (singleton)
CREATE TABLE IF NOT EXISTS platform_config (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  platform_type TEXT NOT NULL DEFAULT 'windows-wsl',
  wsl_available INTEGER NOT NULL DEFAULT 0,
  first_run_done INTEGER NOT NULL DEFAULT 0
);

-- Embeddings (future-ready)
CREATE TABLE IF NOT EXISTS embeddings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  log_id INTEGER REFERENCES conversation_logs(id),
  embedding BLOB
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_conversation_logs_cli ON conversation_logs(cli_type);
CREATE INDEX IF NOT EXISTS idx_conversation_logs_timestamp ON conversation_logs(timestamp);
CREATE INDEX IF NOT EXISTS idx_recent_directories_last_used ON recent_directories(last_used DESC);
