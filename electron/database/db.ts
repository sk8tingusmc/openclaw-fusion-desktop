import Database from 'better-sqlite3';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { detectPlatform, getCLIInstallInfo } from '../platform';

const APP_DATA_DIR = '.claw-fusion-desktop';
const DB_FILE = 'claw-fusion-desktop.db';
const LEGACY_APP_DATA_DIR = '.ai-cli-switcher';
const LEGACY_DB_FILE = 'ai-cli-switcher.db';

const DB_DIR = path.join(os.homedir(), APP_DATA_DIR);
const DB_PATH = path.join(DB_DIR, DB_FILE);
const LEGACY_DB_DIR = path.join(os.homedir(), LEGACY_APP_DATA_DIR);
const LEGACY_DB_PATH = path.join(LEGACY_DB_DIR, LEGACY_DB_FILE);

let db: Database.Database | null = null;
let initializing = false;

function copyLegacyDbIfNeeded(): void {
  if (fs.existsSync(DB_PATH) || !fs.existsSync(LEGACY_DB_PATH)) {
    return;
  }

  const suffixes = ['', '-wal', '-shm'];
  for (const suffix of suffixes) {
    const source = `${LEGACY_DB_PATH}${suffix}`;
    const target = `${DB_PATH}${suffix}`;
    if (!fs.existsSync(source) || fs.existsSync(target)) {
      continue;
    }
    fs.copyFileSync(source, target);
  }
}

export function getDb(): Database.Database {
  if (db) return db;
  if (initializing) throw new Error('DB initialization already in progress');
  initializing = true;

  try {
    // Ensure directory exists
    if (!fs.existsSync(DB_DIR)) {
      fs.mkdirSync(DB_DIR, { recursive: true });
    }

    // Rebrand migration: copy legacy DB files once if new path is empty
    copyLegacyDbIfNeeded();

    db = new Database(DB_PATH);

    // Enable WAL mode for better concurrent access
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    // Initialize schema
    initSchema(db);

    // Migrate schema if needed
    migrateSchema(db);

    // Seed default data (platform-aware)
    seedDefaults(db, detectPlatform());

    return db;
  } finally {
    initializing = false;
  }
}

function initSchema(db: Database.Database): void {
  const schemaPath = path.join(__dirname, 'schema.sql');
  // If schema file isn't bundled, use inline SQL
  const schema = fs.existsSync(schemaPath)
    ? fs.readFileSync(schemaPath, 'utf-8')
    : getInlineSchema();

  db.exec(schema);
}

function getInlineSchema(): string {
  // Copy the full schema SQL here as a fallback for bundled builds
  return `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (cli_type TEXT PRIMARY KEY, bypass_mode INTEGER NOT NULL DEFAULT 0, working_dir TEXT, theme TEXT);
CREATE TABLE IF NOT EXISTS conversation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, cli_type TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('user', 'ai', 'digest')), content TEXT NOT NULL, timestamp INTEGER NOT NULL DEFAULT (strftime('%s', 'now')), session_id TEXT, bookmarked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS recent_directories (path TEXT PRIMARY KEY, last_used INTEGER NOT NULL DEFAULT (strftime('%s', 'now')));
CREATE TABLE IF NOT EXISTS custom_themes (name TEXT PRIMARY KEY, background TEXT NOT NULL, foreground TEXT NOT NULL, cursor_color TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS model_stats (model_name TEXT PRIMARY KEY, total_sessions INTEGER NOT NULL DEFAULT 0, tokens_used INTEGER NOT NULL DEFAULT 0, avg_length REAL NOT NULL DEFAULT 0, last_used INTEGER);
CREATE TABLE IF NOT EXISTS team_config (id INTEGER PRIMARY KEY CHECK(id = 1), supervisor TEXT, custom_injection TEXT, enabled INTEGER NOT NULL DEFAULT 0, consult_clis TEXT, cli_timeout INTEGER NOT NULL DEFAULT 120, min_effort_minutes INTEGER NOT NULL DEFAULT 0, handoff_threshold INTEGER NOT NULL DEFAULT 80);
CREATE TABLE IF NOT EXISTS cli_registry (cli_type TEXT NOT NULL, platform TEXT NOT NULL DEFAULT 'wsl', position INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1, installed INTEGER NOT NULL DEFAULT 0, is_builtin INTEGER NOT NULL DEFAULT 1, display_name TEXT NOT NULL, shell_command TEXT NOT NULL DEFAULT '', bypass_command TEXT NOT NULL DEFAULT '', install_command TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#8b949e', icon_url TEXT NOT NULL DEFAULT '', PRIMARY KEY (cli_type, platform));
CREATE TABLE IF NOT EXISTS heartbeat_status (cli_type TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'unknown' CHECK(status IN ('healthy', 'rate-limited', 'exhausted', 'error', 'starting', 'unknown')), last_checked INTEGER, cooldown_until INTEGER, error_count INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS platform_config (id INTEGER PRIMARY KEY CHECK(id = 1), platform_type TEXT NOT NULL DEFAULT 'wsl', wsl_available INTEGER NOT NULL DEFAULT 0, first_run_done INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS embeddings (id INTEGER PRIMARY KEY AUTOINCREMENT, log_id INTEGER REFERENCES conversation_logs(id), embedding BLOB);
CREATE TABLE IF NOT EXISTS chat_sessions (id TEXT PRIMARY KEY, cli_type TEXT NOT NULL DEFAULT 'claude', name TEXT NOT NULL DEFAULT 'Claude 1', bypass_mode INTEGER NOT NULL DEFAULT 0, working_dir TEXT, theme TEXT, created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')), position INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS cli_installations (cli_type TEXT PRIMARY KEY, version TEXT, install_path TEXT, installed_at INTEGER, last_updated INTEGER);
CREATE TABLE IF NOT EXISTS scheduled_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, task_type TEXT NOT NULL, schedule TEXT NOT NULL, last_run INTEGER, next_run INTEGER, enabled INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS skill_registry (id INTEGER PRIMARY KEY AUTOINCREMENT, skill_name TEXT NOT NULL UNIQUE, cli_type TEXT, description TEXT, enabled INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS idx_conversation_logs_cli ON conversation_logs(cli_type);
CREATE INDEX IF NOT EXISTS idx_conversation_logs_timestamp ON conversation_logs(timestamp);
CREATE INDEX IF NOT EXISTS idx_recent_directories_last_used ON recent_directories(last_used DESC);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_position ON chat_sessions(position ASC);
  `;
}

function seedDefaults(db: Database.Database, platform?: string): void {
  const insertSession = db.prepare(
    'INSERT OR IGNORE INTO sessions (cli_type, bypass_mode, working_dir, theme) VALUES (?, 0, NULL, NULL)'
  );
  const insertRegistry = db.prepare(
    'INSERT OR IGNORE INTO cli_registry (cli_type, platform, position, enabled, installed, is_builtin, display_name, shell_command, bypass_command, install_command, color) VALUES (?, ?, ?, 1, 0, 1, ?, ?, ?, ?, ?)'
  );

  const p = platform || detectPlatform();
  const defaults = [
    { cli: 'claude', pos: 0, name: 'Claude Code', cmd: 'claude', bypass: 'claude --dangerously-skip-permissions', install: getCLIInstallInfo('claude', p as any)?.install || 'npm install -g @anthropic-ai/claude-code', color: '#60a5fa' },
    { cli: 'gemini', pos: 1, name: 'Gemini CLI', cmd: 'gemini', bypass: 'gemini --yolo', install: getCLIInstallInfo('gemini', p as any)?.install || 'npm install -g @google/gemini-cli', color: '#a855f7' },
    { cli: 'codex', pos: 2, name: 'Codex CLI', cmd: 'codex', bypass: 'codex --dangerously-bypass-approvals-and-sandbox', install: getCLIInstallInfo('codex', p as any)?.install || 'npm install -g @openai/codex', color: '#22c55e' },
    { cli: 'copilot', pos: 3, name: 'Copilot CLI', cmd: 'copilot --banner', bypass: 'copilot --banner --allow-all-tools', install: getCLIInstallInfo('copilot', p as any)?.install || 'npm install -g @github/copilot', color: '#f97316' },
    { cli: 'qwen', pos: 4, name: 'Qwen Code', cmd: 'qwen', bypass: 'qwen --yolo', install: getCLIInstallInfo('qwen', p as any)?.install || 'npm install -g @qwen-code/qwen-code', color: '#ec4899' },
    { cli: 'llm', pos: 5, name: 'Local LLM', cmd: 'ollama run', bypass: 'ollama run', install: getCLIInstallInfo('llm', p as any)?.install || '', color: '#10b981' },
    { cli: 'openclaw', pos: 6, name: 'OpenClaw', cmd: 'openclaw', bypass: 'openclaw', install: getCLIInstallInfo('openclaw', p as any)?.install || 'npm install -g openclaw@latest', color: '#f43f5e' },
    { cli: 'nanoclaw', pos: 7, name: 'NanoClaw', cmd: 'nanoclaw', bypass: 'nanoclaw', install: getCLIInstallInfo('nanoclaw', p as any)?.install || '', color: '#14b8a6' },
  ];

  const transaction = db.transaction(() => {
    for (const d of defaults) {
      insertSession.run(d.cli);
      insertRegistry.run(d.cli, p, d.pos, d.name, d.cmd, d.bypass, d.install, d.color);
    }
    // Seed team_config singleton
    db.prepare('INSERT OR IGNORE INTO team_config (id, supervisor, custom_injection, enabled) VALUES (1, NULL, NULL, 0)').run();
    // Seed platform_config singleton
    db.prepare('INSERT OR IGNORE INTO platform_config (id, platform_type, wsl_available, first_run_done) VALUES (1, ?, 0, 0)').run(
      p
    );
  });

  transaction();
}

function migrateSchema(db: Database.Database): void {
  // Check if cli_registry has the 'platform' column
  const columns = db.prepare("PRAGMA table_info(cli_registry)").all() as any[];
  const hasPlatform = columns.some((c: any) => c.name === 'platform');

  if (!hasPlatform) {
    // Migration: add platform, installed, install_command columns
    // SQLite can't alter PKs so we recreate the table
    db.exec(`
      CREATE TABLE IF NOT EXISTS cli_registry_new (
        cli_type TEXT NOT NULL,
        platform TEXT NOT NULL DEFAULT 'wsl',
        position INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1,
        installed INTEGER NOT NULL DEFAULT 0,
        is_builtin INTEGER NOT NULL DEFAULT 1,
        display_name TEXT NOT NULL,
        shell_command TEXT NOT NULL DEFAULT '',
        bypass_command TEXT NOT NULL DEFAULT '',
        install_command TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '#8b949e',
        icon_url TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (cli_type, platform)
      );
      INSERT OR IGNORE INTO cli_registry_new (cli_type, platform, position, enabled, installed, is_builtin, display_name, shell_command, bypass_command, color)
        SELECT cli_type, 'wsl', position, enabled, 1, is_builtin, display_name, shell_command, bypass_command, color FROM cli_registry;
      DROP TABLE cli_registry;
      ALTER TABLE cli_registry_new RENAME TO cli_registry;
    `);
  }

  // Check if icon_url column exists and add it if missing
  const hasIconUrl = columns.some((c: any) => c.name === 'icon_url');
  if (!hasIconUrl) {
    db.exec(`ALTER TABLE cli_registry ADD COLUMN icon_url TEXT NOT NULL DEFAULT ''`);
  }

  // Add cli_timeout and min_effort_minutes columns to team_config if missing
  const teamCols = db.prepare("PRAGMA table_info(team_config)").all() as any[];
  if (!teamCols.some((c: any) => c.name === 'cli_timeout')) {
    db.exec(`ALTER TABLE team_config ADD COLUMN cli_timeout INTEGER NOT NULL DEFAULT 120`);
  }
  if (!teamCols.some((c: any) => c.name === 'min_effort_minutes')) {
    db.exec(`ALTER TABLE team_config ADD COLUMN min_effort_minutes INTEGER NOT NULL DEFAULT 0`);
  }
  if (!teamCols.some((c: any) => c.name === 'handoff_threshold')) {
    db.exec(`ALTER TABLE team_config ADD COLUMN handoff_threshold INTEGER NOT NULL DEFAULT 80`);
  }

  // Migrate: seed default chat session from existing claude session if chat_sessions is empty
  const chatSessionCount = (db.prepare('SELECT COUNT(*) as cnt FROM chat_sessions').get() as any)?.cnt ?? 0;
  if (chatSessionCount === 0) {
    const claudeSession = db.prepare('SELECT * FROM sessions WHERE cli_type = ?').get('claude') as any;
    const defaultId = 'session-' + Date.now();
    db.prepare(
      'INSERT INTO chat_sessions (id, cli_type, name, bypass_mode, working_dir, theme, created_at, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      defaultId,
      'claude',
      'Claude 1',
      claudeSession?.bypass_mode ?? 0,
      claudeSession?.working_dir ?? null,
      claudeSession?.theme ?? null,
      Math.floor(Date.now() / 1000),
      0
    );
  }

  // Add role column to chat_sessions if missing
  const chatCols = db.prepare("PRAGMA table_info(chat_sessions)").all() as any[];
  if (chatCols.length > 0 && !chatCols.some((c: any) => c.name === 'role')) {
    db.exec(`ALTER TABLE chat_sessions ADD COLUMN role TEXT DEFAULT 'general'`);
  }

  // Add resume_session_id column to chat_sessions if missing
  const chatCols2 = db.prepare("PRAGMA table_info(chat_sessions)").all() as any[];
  if (chatCols2.length > 0 && !chatCols2.some((c: any) => c.name === 'resume_session_id')) {
    db.exec(`ALTER TABLE chat_sessions ADD COLUMN resume_session_id TEXT`);
  }

  // Add jsonl_path column to chat_sessions if missing
  const chatCols3 = db.prepare("PRAGMA table_info(chat_sessions)").all() as any[];
  if (chatCols3.length > 0 && !chatCols3.some((c: any) => c.name === 'jsonl_path')) {
    db.exec(`ALTER TABLE chat_sessions ADD COLUMN jsonl_path TEXT`);
  }

  // Add model_name column to chat_sessions if missing
  const chatCols4 = db.prepare("PRAGMA table_info(chat_sessions)").all() as any[];
  if (chatCols4.length > 0 && !chatCols4.some((c: any) => c.name === 'model_name')) {
    db.exec(`ALTER TABLE chat_sessions ADD COLUMN model_name TEXT`);
  }

  // Update platform_config default
  const pcRows = db.prepare("SELECT platform_type FROM platform_config WHERE id = 1").all() as any[];
  if (pcRows.length > 0 && (pcRows[0].platform_type === 'windows-wsl' || pcRows[0].platform_type === 'linux-native' || pcRows[0].platform_type === 'windows-powershell')) {
    let newType = 'wsl';
    if (pcRows[0].platform_type === 'linux-native') newType = 'linux';
    if (pcRows[0].platform_type === 'windows-powershell') newType = 'windows';
    db.prepare("UPDATE platform_config SET platform_type = ? WHERE id = 1").run(newType);
  }
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}
