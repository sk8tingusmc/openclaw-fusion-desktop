import { getDb } from './db';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

// Migrate from electron-store JSON file to SQLite
export function migrateFromElectronStore(): boolean {
  const db = getDb();

  // Check if already migrated
  const migrated = db.prepare('SELECT value FROM settings WHERE key = ?').get('migrated_from_electron_store') as any;
  if (migrated) return false;

  // Find electron-store config file (prefer rebranded path, fallback to legacy)
  const appNames = ['claw-fusion-desktop', 'ai-cli-switcher'];
  const candidatePaths = appNames.map((appName) => {
    if (process.platform === 'win32') {
      return path.join(os.homedir(), 'AppData', 'Roaming', appName, 'config.json');
    }
    if (process.platform === 'darwin') {
      return path.join(os.homedir(), 'Library', 'Application Support', appName, 'config.json');
    }
    return path.join(os.homedir(), '.config', appName, 'config.json');
  });
  const configPath = candidatePaths.find((candidate) => fs.existsSync(candidate)) || candidatePaths[0];
  if (!fs.existsSync(configPath)) {
    // No electron-store data to migrate
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('migrated_from_electron_store', '"true"');
    return false;
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf-8');
    const data = JSON.parse(raw);

    const transaction = db.transaction(() => {
      // Migrate sessions
      if (data.sessions) {
        const stmt = db.prepare(
          'INSERT OR REPLACE INTO sessions (cli_type, bypass_mode, working_dir, theme) VALUES (?, ?, ?, ?)'
        );
        for (const [cli, session] of Object.entries(data.sessions) as Array<[string, any]>) {
          stmt.run(cli, session.bypassMode ? 1 : 0, session.workingDir || null, session.theme || null);
        }
      }

      // Migrate recent directories
      if (data.recentDirectories && Array.isArray(data.recentDirectories)) {
        const stmt = db.prepare('INSERT OR REPLACE INTO recent_directories (path, last_used) VALUES (?, ?)');
        const now = Date.now();
        data.recentDirectories.forEach((dir: string, i: number) => {
          stmt.run(dir, now - i);
        });
      }

      // Migrate custom themes
      if (data.customThemes) {
        const stmt = db.prepare('INSERT OR REPLACE INTO custom_themes (name, background, foreground, cursor_color) VALUES (?, ?, ?, ?)');
        for (const [name, theme] of Object.entries(data.customThemes) as Array<[string, any]>) {
          stmt.run(name, theme.background, theme.foreground, theme.cursor);
        }
      }

      // Migrate simple settings
      const settingsStmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');

      if (data.windowBounds) settingsStmt.run('windowBounds', JSON.stringify(data.windowBounds));
      if (data.activeTheme) settingsStmt.run('activeTheme', JSON.stringify(data.activeTheme));
      if (data.llmState) {
        if (data.llmState.selectedModel) settingsStmt.run('llmState.selectedModel', JSON.stringify(data.llmState.selectedModel));
        if (data.llmState.gpuInfo) settingsStmt.run('llmState.gpuInfo', JSON.stringify(data.llmState.gpuInfo));
        if (data.llmState.installedModels) settingsStmt.run('llmState.installedModels', JSON.stringify(data.llmState.installedModels));
      }
      if (data.llmTeamConfig) settingsStmt.run('llmTeamConfig', JSON.stringify(data.llmTeamConfig));
      if (data.skillSettings) settingsStmt.run('skillSettings', JSON.stringify(data.skillSettings));

      // Migrate team mode supervisor
      if (data.teamModeSupervisor) {
        db.prepare('UPDATE team_config SET supervisor = ? WHERE id = 1').run(data.teamModeSupervisor);
      }

      // Migrate model stats
      if (data.modelStats) {
        const statsStmt = db.prepare(
          'INSERT OR REPLACE INTO model_stats (model_name, total_sessions, tokens_used, avg_length, last_used) VALUES (?, ?, ?, ?, ?)'
        );
        for (const [name, stat] of Object.entries(data.modelStats) as Array<[string, any]>) {
          statsStmt.run(name, stat.totalSessions || 0, stat.totalTokensUsed || 0, stat.avgSessionLength || 0, stat.lastUsed || null);
        }
      }

      // Mark as migrated
      settingsStmt.run('migrated_from_electron_store', '"true"');
    });

    transaction();
    return true;
  } catch (err) {
    console.error('Migration from electron-store failed:', err);
    return false;
  }
}
